const SCOPE = "https://www.googleapis.com/auth/drive.file"
const STATE_TTL = 600
const SESSION_TTL = 60 * 60 * 24 * 180
const HANDOFF_TTL = 120

type Env = {
  SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  ALLOWED_ORIGINS: string
}

type AuthState = {
  verifier: string
  returnTo: string
  origin: string
}

type SessionRecord = {
  refreshToken: string
}

type HandoffRecord = {
  session: string
  accessToken: string
  expiresIn: number
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === "OPTIONS") return cors(request, env, new Response(null, { status: 204 }))

    try {
      if (url.pathname === "/auth/start" && request.method === "GET") return startAuth(request, env, url)
      if (url.pathname === "/auth/callback" && request.method === "GET") return finishAuth(request, env, url)
      if (url.pathname === "/auth/token" && request.method === "POST") return refreshAccess(request, env)
      if (url.pathname === "/auth/handoff" && request.method === "POST") return claimHandoff(request, env)
      if (url.pathname === "/auth/logout" && request.method === "POST") return logout(request, env)
      if (url.pathname === "/" && request.method === "GET") {
        return json({ ok: true, service: "my-money-auth" })
      }
      return json({ error: "not-found" }, 404)
    } catch (error) {
      const message = error instanceof Error ? error.message : "error"
      return cors(request, env, json({ error: message }, message === "origin" || message === "auth" ? 401 : 400))
    }
  },
}

async function startAuth(request: Request, env: Env, url: URL): Promise<Response> {
  requireSecrets(env)
  const returnTo = url.searchParams.get("return_to") || ""
  const origin = originOf(returnTo)
  if (!origin || !allowedOrigin(env, origin)) throw new Error("origin")

  const verifier = randomId(48)
  const challenge = await pkceChallenge(verifier)
  const state = randomId(24)
  const record: AuthState = { verifier, returnTo, origin }
  await env.SESSIONS.put(`state:${state}`, JSON.stringify(record), { expirationTtl: STATE_TTL })

  // Only force consent when the client asks — minting a refresh token every login
  // burns Google's per-client refresh-token quota and invalidates older sessions.
  const prompt = url.searchParams.get("prompt") === "consent" ? "consent select_account" : "select_account"

  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  google.searchParams.set("client_id", env.GOOGLE_CLIENT_ID)
  google.searchParams.set("redirect_uri", callbackUrl(url))
  google.searchParams.set("response_type", "code")
  google.searchParams.set("scope", SCOPE)
  google.searchParams.set("access_type", "offline")
  google.searchParams.set("include_granted_scopes", "true")
  google.searchParams.set("prompt", prompt)
  google.searchParams.set("state", state)
  google.searchParams.set("code_challenge", challenge)
  google.searchParams.set("code_challenge_method", "S256")
  return Response.redirect(google.toString(), 302)
}

async function finishAuth(request: Request, env: Env, url: URL): Promise<Response> {
  requireSecrets(env)
  const error = url.searchParams.get("error")
  const state = url.searchParams.get("state") || ""
  const code = url.searchParams.get("code") || ""
  const raw = await env.SESSIONS.get(`state:${state}`)
  await env.SESSIONS.delete(`state:${state}`)
  if (!raw) return closePopup(null, "auth")
  const record = JSON.parse(raw) as AuthState
  if (error || !code) return closePopup(record.returnTo, error || "auth")

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code,
      code_verifier: record.verifier,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl(url),
    }),
  })
  const tokens = (await tokenResponse.json()) as {
    access_token?: string
    expires_in?: number
    refresh_token?: string
    error?: string
  }
  if (!tokenResponse.ok || !tokens.access_token) {
    return closePopup(record.returnTo, tokens.error || "auth")
  }
  if (!tokens.refresh_token) {
    // Already granted before — client should retry once with prompt=consent.
    return closePopup(record.returnTo, "need_consent")
  }

  const sessionId = randomId(32)
  const session: SessionRecord = { refreshToken: tokens.refresh_token }
  await env.SESSIONS.put(`session:${sessionId}`, JSON.stringify(session), { expirationTtl: SESSION_TTL })

  return closePopup(record.returnTo, null, {
    session: sessionId,
    accessToken: tokens.access_token,
    expiresIn: tokens.expires_in ?? 3600,
  }, env)
}

async function refreshAccess(request: Request, env: Env): Promise<Response> {
  requireSecrets(env)
  const origin = request.headers.get("Origin")
  if (origin && !allowedOrigin(env, origin)) throw new Error("origin")

  const body = (await request.json().catch(() => null)) as { session?: unknown } | null
  const sessionId = typeof body?.session === "string" ? body.session : ""
  if (!sessionId) throw new Error("auth")

  const raw = await env.SESSIONS.get(`session:${sessionId}`)
  if (!raw) throw new Error("auth")
  const session = JSON.parse(raw) as SessionRecord

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: session.refreshToken,
      grant_type: "refresh_token",
    }),
  })
  const tokens = (await tokenResponse.json()) as {
    access_token?: string
    expires_in?: number
    refresh_token?: string
    error?: string
  }
  if (!tokenResponse.ok || !tokens.access_token) {
    // Only burn the stored session when Google says the refresh token is dead.
    if (tokens.error === "invalid_grant" || tokens.error === "invalid_token") {
      await env.SESSIONS.delete(`session:${sessionId}`)
      throw new Error("auth")
    }
    throw new Error("network")
  }
  if (tokens.refresh_token) {
    await env.SESSIONS.put(`session:${sessionId}`, JSON.stringify({ refreshToken: tokens.refresh_token }), {
      expirationTtl: SESSION_TTL,
    })
  } else {
    await env.SESSIONS.put(`session:${sessionId}`, raw, { expirationTtl: SESSION_TTL })
  }

  return cors(
    request,
    env,
    json({
      access_token: tokens.access_token,
      expires_in: tokens.expires_in ?? 3600,
    }),
  )
}

async function claimHandoff(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get("Origin")
  if (origin && !allowedOrigin(env, origin)) throw new Error("origin")

  const body = (await request.json().catch(() => null)) as { handoff?: unknown } | null
  const handoffId = typeof body?.handoff === "string" ? body.handoff : ""
  if (!handoffId) throw new Error("auth")

  const key = `handoff:${handoffId}`
  const raw = await env.SESSIONS.get(key)
  await env.SESSIONS.delete(key)
  if (!raw) throw new Error("auth")
  const handoff = JSON.parse(raw) as HandoffRecord
  if (!handoff.session || !handoff.accessToken) throw new Error("auth")

  return cors(
    request,
    env,
    json({
      session: handoff.session,
      access_token: handoff.accessToken,
      expires_in: handoff.expiresIn,
    }),
  )
}

async function logout(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get("Origin")
  if (origin && !allowedOrigin(env, origin)) throw new Error("origin")
  const body = (await request.json().catch(() => null)) as { session?: unknown } | null
  const sessionId = typeof body?.session === "string" ? body.session : ""
  if (sessionId) await env.SESSIONS.delete(`session:${sessionId}`)
  return cors(request, env, json({ ok: true }))
}

async function closePopup(
  returnTo: string | null,
  error: string | null,
  payload?: { session: string | null; accessToken: string; expiresIn: number },
  env?: Env,
): Promise<Response> {
  let handoff: string | null = null
  if (!error && payload?.session && payload.accessToken && env) {
    handoff = randomId(24)
    const record: HandoffRecord = {
      session: payload.session,
      accessToken: payload.accessToken,
      expiresIn: payload.expiresIn,
    }
    await env.SESSIONS.put(`handoff:${handoff}`, JSON.stringify(record), { expirationTtl: HANDOFF_TTL })
  }

  const message = {
    source: "my-money-auth",
    error,
    session: payload?.session ?? null,
    accessToken: payload?.accessToken ?? null,
    expiresIn: payload?.expiresIn ?? null,
    handoff,
    returnTo,
  }
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>My Money</title></head>
<body>
<script>
  const message = ${JSON.stringify(message)};
  if (window.opener) {
    window.opener.postMessage(message, message.returnTo ? new URL(message.returnTo).origin : "*");
    window.close();
  } else if (message.returnTo) {
    const url = new URL(message.returnTo);
    // Never put the long-lived session id in the URL (fixation / history leak).
    if (message.handoff) url.searchParams.set("drive_handoff", message.handoff);
    if (message.error) url.searchParams.set("drive_error", message.error);
    location.replace(url.toString());
  } else {
    document.body.textContent = message.error || "Signed in.";
  }
</script>
</body></html>`
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}

function requireSecrets(env: Env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new Error("missing-client")
}

function callbackUrl(url: URL): string {
  return `${url.origin}/auth/callback`
}

function allowedOrigin(env: Env, origin: string): boolean {
  return env.ALLOWED_ORIGINS.split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .includes(origin)
}

function originOf(value: string): string | null {
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

function cors(request: Request, env: Env, response: Response): Response {
  const origin = request.headers.get("Origin")
  if (!origin || !allowedOrigin(env, origin)) return response
  const headers = new Headers(response.headers)
  headers.set("Access-Control-Allow-Origin", origin)
  headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
  headers.set("Access-Control-Allow-Headers", "Content-Type")
  headers.set("Vary", "Origin")
  return new Response(response.body, { status: response.status, headers })
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  })
}

function randomId(bytes: number): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes))
  return [...data].map((value) => value.toString(16).padStart(2, "0")).join("")
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  const bytes = new Uint8Array(digest)
  let binary = ""
  for (const value of bytes) binary += String.fromCharCode(value)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}
