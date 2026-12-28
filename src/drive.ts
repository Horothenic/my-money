import {
  emptyMoneyDocument,
  mergeMoneyDocuments,
  moneyHasData,
  parseMoneyDocument,
  serializeMoney,
  withUpdatedAt,
  type MoneyDocument,
} from "./document"

const SCOPE = "https://www.googleapis.com/auth/drive.file"
const FILE_NAME = "my-money.json"
const APP_KEY = "my-money"
const AUTH_MESSAGE_SOURCE = "my-money-auth"

export type DriveLink = { id: string; name: string }

export type DriveSync =
  | { kind: "in-sync"; link: DriveLink; base: string }
  | { kind: "opened"; link: DriveLink; document: MoneyDocument; base: string }
  | { kind: "conflict"; link: DriveLink; document: MoneyDocument; driveText: string }

type TokenResponse = {
  access_token?: string
  expires_in?: number
  error?: string
}

type TokenClient = {
  requestAccessToken: (override?: { prompt?: string }) => void
}

type GoogleIdentity = {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string
        scope: string
        callback: (response: TokenResponse) => void
        error_callback?: (error: { type?: string }) => void
      }) => TokenClient
      revoke: (token: string) => void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentity
  }
}

type CachedToken = { value: string; expiresAt: number }

const TOKEN_KEY = "my-money-drive-token"
const SESSION_KEY = "my-money-drive-session"

const SILENT_TIMEOUT_MS = 45_000
const SILENT_COOLDOWN_MS = 60_000
const TOKEN_REFRESH_MS = 5 * 60_000

let scriptPromise: Promise<void> | null = null
let cachedToken: CachedToken | null = null
let silentBlockedUntil = 0
let renewPromise: Promise<string | null> | null = null

export function googleClientId(): string {
  return import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ""
}

export function authUrl(): string {
  return import.meta.env.VITE_AUTH_URL?.trim().replace(/\/$/, "") ?? ""
}

export function driveConfigured(): boolean {
  return authUrl() !== "" || googleClientId() !== ""
}

/** One-time handoff from the auth redirect fallback. Never accepts a raw session id (fixation). */
export async function claimDriveSessionFromUrl(): Promise<void> {
  try {
    const url = new URL(window.location.href)
    const handoff = url.searchParams.get("drive_handoff")
    const legacySession = url.searchParams.get("drive_session")
    const error = url.searchParams.get("drive_error")
    if (!handoff && !legacySession && !error) return
    url.searchParams.delete("drive_handoff")
    url.searchParams.delete("drive_session")
    url.searchParams.delete("drive_error")
    window.history.replaceState({}, "", url.toString())
    // Ignore legacy ?drive_session= entirely — it was forgeable and sticky.
    if (!handoff) return
    // Do not overwrite an existing session with a planted handoff link.
    if (readSession()) return
    await exchangeHandoff(handoff)
  } catch {
    /* Ignore malformed addresses / failed handoff. */
  }
}

export function decideSync(
  currentText: string,
  driveText: string,
  base: string | null,
): "same" | "upload" | "download" | "conflict" {
  const current = comparable(currentText) ?? currentText
  const drive = comparable(driveText) ?? driveText
  const synced = base === null ? null : (comparable(base) ?? base)
  if (drive === current) return "same"
  if (synced === null || current === synced) return "download"
  if (drive === synced) return "upload"
  return "conflict"
}

function comparable(text: string): string | null {
  const doc = parseMoneyDocument(text)
  if (!doc) return null
  return serializeMoney({ ...doc, updatedAt: "" })
}

/** Download Drive first, three-way merge if it changed, then upload with a fresh updatedAt. */
export async function commitDriveMoney(
  token: string,
  link: DriveLink,
  local: MoneyDocument,
  base: string | null,
): Promise<{ document: MoneyDocument; base: string }> {
  const driveText = await downloadDriveText(token, link.id)
  const remote = parseMoneyDocument(driveText)
  if (!remote) throw new Error("invalid")
  let next = local
  if (base !== null && driveText !== base) {
    const baseDoc = parseMoneyDocument(base) ?? emptyMoneyDocument()
    next = mergeMoneyDocuments(baseDoc, local, remote)
  } else if (base === null && serializeMoney({ ...remote, updatedAt: "" }) !== serializeMoney({ ...local, updatedAt: "" })) {
    next = mergeMoneyDocuments(emptyMoneyDocument(), local, remote)
  }
  next = withUpdatedAt(next)
  await uploadDriveFile(token, link.id, next)
  return { document: next, base: serializeMoney(next) }
}

const SIGN_IN_ERRORS = new Set([
  "auth",
  "need_consent",
  "popup_closed",
  "popup_closed_by_user",
  "popup_failed_to_open",
  "access_denied",
  "interaction_required",
  "consent_required",
  "login_required",
  "immediate_failed",
])

export function driveSignInCancelled(error: unknown): boolean {
  return error instanceof Error && (error.message === "popup_closed" || error.message === "popup_closed_by_user" || error.message === "access_denied")
}

export function driveNeedsSignIn(error: unknown): boolean {
  return error instanceof Error && SIGN_IN_ERRORS.has(error.message)
}

export function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script")
    script.src = "https://accounts.google.com/gsi/client"
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      reject(new Error("google-script"))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

export function currentDriveToken(): string | null {
  if (!cachedToken) cachedToken = readStoredToken()
  if (!cachedToken) return null
  if (Date.now() >= cachedToken.expiresAt) {
    cachedToken = null
    forgetStoredToken()
    return null
  }
  return cachedToken.value
}

export function driveTokenFresh(): boolean {
  if (!cachedToken) cachedToken = readStoredToken()
  if (!cachedToken) return false
  return cachedToken.expiresAt - Date.now() > TOKEN_REFRESH_MS
}

export function hasDriveSession(): boolean {
  return readSession() !== null
}

export function clearDriveToken() {
  const value = currentDriveToken()
  const session = readSession()
  cachedToken = null
  silentBlockedUntil = 0
  renewPromise = null
  forgetStoredToken()
  forgetSession()
  if (session && authUrl()) {
    void fetch(`${authUrl()}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session }),
    }).catch(() => undefined)
  }
  if (value && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(value)
}

export async function ensureDriveToken(retry = false): Promise<string | null> {
  const existing = currentDriveToken()
  if (existing && (driveTokenFresh() || !retry)) return existing
  if (!driveConfigured()) return null
  if (!retry && Date.now() < silentBlockedUntil) return existing
  if (renewPromise) return renewPromise
  renewPromise = (async () => {
    try {
      return await requestDriveToken("")
    } catch (error) {
      if (isFatalAuthError(error)) {
        silentBlockedUntil = Date.now() + SILENT_COOLDOWN_MS
      }
      return currentDriveToken()
    } finally {
      renewPromise = null
    }
  })()
  return renewPromise
}

function isFatalAuthError(error: unknown): boolean {
  return error instanceof Error && (error.message === "auth" || error.message === "forbidden")
}

function rememberToken(token: CachedToken) {
  silentBlockedUntil = 0
  cachedToken = token
  const raw = JSON.stringify(token)
  try {
    localStorage.setItem(TOKEN_KEY, raw)
  } catch {
    // The token still works for this page load.
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, raw)
  } catch {
    // A private window can block storage.
  }
}

function readStoredToken(): CachedToken | null {
  return readTokenStore(localStorage) ?? readTokenStore(sessionStorage)
}

function readTokenStore(store: Storage): CachedToken | null {
  try {
    const raw = store.getItem(TOKEN_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { value?: unknown; expiresAt?: unknown }
    if (typeof parsed.value !== "string" || typeof parsed.expiresAt !== "number") return null
    if (Date.now() >= parsed.expiresAt) return null
    return { value: parsed.value, expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}

function forgetStoredToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* Storage can be blocked in a private window. */
  }
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function requestDriveToken(prompt: "" | "select_account"): Promise<string> {
  if (authUrl()) {
    const pending = requestAuthWorkerToken(prompt === "select_account")
    return prompt === "" ? withTimeout(pending, SILENT_TIMEOUT_MS) : pending
  }
  const clientId = googleClientId()
  if (!clientId) return Promise.reject(new Error("missing-client"))
  const pending = loadGoogleIdentity().then(
    () =>
      new Promise<string>((resolve, reject) => {
        const google = window.google
        if (!google?.accounts?.oauth2) {
          reject(new Error("google-script"))
          return
        }
        let settled = false
        const finish = (error?: string, accessToken?: string, expiresIn?: number) => {
          if (settled) return
          settled = true
          if (!accessToken) {
            reject(new Error(error || "auth"))
            return
          }
          rememberToken({ value: accessToken, expiresAt: Date.now() + (expiresIn ?? 3600) * 1000 - 60_000 })
          resolve(accessToken)
        }
        const client = google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          callback: (response) => finish(response.error, response.access_token, response.expires_in),
          error_callback: (error) => finish(error.type),
        })
        client.requestAccessToken({ prompt })
      }),
  )
  return prompt === "" ? withTimeout(pending, SILENT_TIMEOUT_MS) : pending
}

async function requestAuthWorkerToken(interactive: boolean): Promise<string> {
  const base = authUrl()
  if (!base) throw new Error("missing-client")
  const session = readSession()
  if (session) {
    try {
      return await fetchWorkerAccessToken(session)
    } catch (error) {
      // Keep the refresh session on network blips / timeouts; only drop it when the Worker says auth is dead.
      if (isFatalAuthError(error)) forgetSession()
      if (!interactive) throw error
      if (!isFatalAuthError(error)) throw error
    }
  }
  if (!interactive) throw new Error("auth")
  // Prefer select_account so we do not mint a new refresh token on every login.
  // Only force consent when Google did not return a refresh token (need_consent).
  try {
    return await completeAuthPopup(base, false)
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "need_consent") throw error
    return completeAuthPopup(base, true)
  }
}

async function completeAuthPopup(base: string, forceConsent: boolean): Promise<string> {
  const result = await openAuthPopup(base, forceConsent)
  if (result.session) rememberSession(result.session)
  rememberToken({ value: result.accessToken, expiresAt: Date.now() + result.expiresIn * 1000 - 60_000 })
  return result.accessToken
}

async function exchangeHandoff(handoff: string): Promise<void> {
  const base = authUrl()
  if (!base) return
  let response: Response
  try {
    response = await fetch(`${base}/auth/handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handoff }),
    })
  } catch {
    return
  }
  const data = (await response.json().catch(() => null)) as {
    session?: string
    access_token?: string
    expires_in?: number
  } | null
  if (!response.ok || !data?.session || !data.access_token) return
  rememberSession(data.session)
  rememberToken({ value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 - 60_000 })
}

async function fetchWorkerAccessToken(session: string): Promise<string> {
  let response: Response
  try {
    response = await fetch(`${authUrl()}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session }),
    })
  } catch {
    throw new Error("network")
  }
  const data = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null
  if (response.status === 401 || data?.error === "auth") throw new Error("auth")
  if (data?.error === "origin") throw new Error("forbidden")
  if (!response.ok || !data?.access_token) throw new Error(response.ok ? "auth" : "network")
  rememberSession(session)
  rememberToken({ value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 - 60_000 })
  return data.access_token
}

function openAuthPopup(
  base: string,
  forceConsent: boolean,
): Promise<{ session: string | null; accessToken: string; expiresIn: number }> {
  return new Promise((resolve, reject) => {
    const returnTo = `${window.location.origin}${window.location.pathname}`
    const prompt = forceConsent ? "consent" : "select_account"
    const start = `${base}/auth/start?return_to=${encodeURIComponent(returnTo)}&prompt=${encodeURIComponent(prompt)}`
    const popup = window.open(start, "my-money-auth", "popup=yes,width=480,height=720")
    if (!popup) {
      reject(new Error("popup_failed_to_open"))
      return
    }
    let settled = false
    const finish = (error?: string, accessToken?: string, expiresIn?: number, session?: string | null) => {
      if (settled) return
      settled = true
      window.clearInterval(timer)
      window.removeEventListener("message", onMessage)
      if (!accessToken) {
        reject(new Error(error || "auth"))
        return
      }
      resolve({ session: session ?? null, accessToken, expiresIn: expiresIn ?? 3600 })
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== new URL(base).origin) return
      const data = event.data as {
        source?: string
        error?: string | null
        session?: string | null
        accessToken?: string | null
        expiresIn?: number | null
      }
      if (!data || data.source !== AUTH_MESSAGE_SOURCE) return
      finish(data.error || undefined, data.accessToken || undefined, data.expiresIn || undefined, data.session)
    }
    const timer = window.setInterval(() => {
      if (!popup.closed) return
      finish("popup_closed")
    }, 400)
    window.addEventListener("message", onMessage)
  })
}

function rememberSession(session: string) {
  try {
    localStorage.setItem(SESSION_KEY, session)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

function readSession(): string | null {
  try {
    const value = localStorage.getItem(SESSION_KEY)
    return value && value.trim() !== "" ? value : null
  } catch {
    return null
  }
}

function forgetSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

export async function driveTokenForSave(): Promise<string | null> {
  return ensureDriveToken(true)
}

export async function openDriveMoney(
  token: string,
  current: MoneyDocument,
  link: DriveLink | null,
  base: string | null,
): Promise<DriveSync> {
  const stamped = current.updatedAt ? current : withUpdatedAt(current)
  const currentText = serializeMoney(stamped)
  let resolved = link ? await getDriveFile(token, link.id) : null
  if (!resolved) resolved = await findDriveFile(token)
  if (!resolved) {
    const created = await createDriveFile(token, stamped)
    return { kind: "in-sync", link: created, base: currentText }
  }
  const driveText = await downloadDriveText(token, resolved.id)
  const document = parseMoneyDocument(driveText)
  if (!document) throw new Error("invalid")
  const decision = decideSync(currentText, driveText, base)
  if (decision === "upload") {
    if (!moneyHasData(stamped) && moneyHasData(document)) {
      // Never replace real Drive data with an empty browser document.
      return { kind: "opened", link: resolved, document, base: driveText }
    }
    const committed = await commitDriveMoney(token, resolved, stamped, base)
    if (comparable(serializeMoney(committed.document)) !== comparable(currentText)) {
      return { kind: "opened", link: resolved, document: committed.document, base: committed.base }
    }
    return { kind: "in-sync", link: resolved, base: committed.base }
  }
  if (decision === "same") {
    return { kind: "in-sync", link: resolved, base: driveText }
  }
  if (decision === "download") return { kind: "opened", link: resolved, document, base: driveText }
  return { kind: "conflict", link: resolved, document, driveText }
}

export async function uploadDriveFile(token: string, id: string, doc: MoneyDocument): Promise<void> {
  await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, token, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: serializeMoney(doc),
  })
}

async function getDriveFile(token: string, id: string): Promise<DriveLink | null> {
  try {
    const response = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,trashed`,
      token,
    )
    const file = (await response.json()) as { id?: string; name?: string; trashed?: boolean }
    if (!file.id || file.trashed) return null
    return { id: file.id, name: file.name || FILE_NAME }
  } catch (error) {
    if (error instanceof Error && error.message === "missing") return null
    throw error
  }
}

async function findDriveFile(token: string): Promise<DriveLink | null> {
  const query = `trashed = false and appProperties has { key='app' and value='${APP_KEY}' }`
  const url = `https://www.googleapis.com/drive/v3/files?spaces=drive&pageSize=1&orderBy=${encodeURIComponent("modifiedTime desc")}&fields=files(id,name)&q=${encodeURIComponent(query)}`
  const response = await driveFetch(url, token)
  const data = (await response.json()) as { files?: Array<{ id?: string; name?: string }> }
  const file = data.files?.find((item) => item.id)
  if (!file?.id) return null
  return { id: file.id, name: file.name || FILE_NAME }
}

async function createDriveFile(token: string, doc: MoneyDocument): Promise<DriveLink> {
  const boundary = "my-money-boundary"
  const metadata = { name: FILE_NAME, mimeType: "application/json", appProperties: { app: APP_KEY } }
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: application/json",
    "",
    serializeMoney(doc),
    `--${boundary}--`,
    "",
  ].join("\r\n")
  const response = await driveFetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name", token, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  })
  const file = (await response.json()) as { id?: string; name?: string }
  if (!file.id) throw new Error("network")
  return { id: file.id, name: file.name || FILE_NAME }
}

export async function downloadDriveText(token: string, id: string): Promise<string> {
  const response = await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, token)
  return response.text()
}

export async function driveFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...init?.headers },
    })
  } catch {
    throw new Error("network")
  }
  if (response.status === 401) throw new Error("auth")
  if (response.status === 403) throw new Error("forbidden")
  if (response.status === 404) throw new Error("missing")
  if (response.status === 400) throw new Error("rejected")
  if (!response.ok) throw new Error("network")
  return response
}

export function driveErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback
  if (error.message === "forbidden") return "Google Drive blocked this request."
  if (error.message === "network" || error.message === "timeout") return "Could not reach Google Drive."
  if (error.message === "invalid") return "The Drive file is not a valid My Money file."
  if (error.message === "missing-client") return "Google Drive is not configured for this build."
  if (error.message === "auth") return "Sign in to Google Drive to continue."
  return fallback
}
