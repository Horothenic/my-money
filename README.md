# My Money

Budget, debts, and loans kept in files you own. Same crest family as My Git and My List; the mark is a compact dollar inside the shield.

The public site is [https://mymoney.horothenic.com/](https://mymoney.horothenic.com/).

## Run

```bash
npm install
npm run dev
```

## Google Drive

Drive is optional. This browser stays the source until you sign in. The app uses the `drive.file` scope, so it only sees the one `my-money.json` it creates.

### Long sign-in (Cloudflare Worker)

Google's browser tokens last about an hour. The free Cloudflare Worker in `worker/` keeps a refresh token so the phone can wake up and sync without signing in again.

1. In Google Cloud Console, enable the Google Drive API.
2. Set up the OAuth consent screen. While it is in **Testing**, add your Google account as a test user — and know that Google **expires refresh tokens after 7 days** in Testing. Publish the app (Production) when you want stay-signed-in to last months.
3. Create an OAuth client ID of type **Web application** (or reuse My List’s client).
4. Add these authorized JavaScript origins:
   - `http://127.0.0.1:5174`
   - `http://localhost:5174`
   - `https://mymoney.horothenic.com`
5. Add these authorized redirect URIs (replace with your Worker URL after deploy):
   - `http://127.0.0.1:8787/auth/callback`
   - `https://my-money-auth.horothenic.workers.dev/auth/callback`
6. Create a KV namespace and put its ids in `worker/wrangler.toml`:

```bash
cd worker
npm install
npx wrangler login
npx wrangler kv namespace create SESSIONS
npx wrangler kv namespace create SESSIONS --preview
```

7. Set the Google secrets on the Worker:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler deploy
```

GitHub Pages only deploys the frontend. After merging Worker auth changes, redeploy explicitly:

```bash
cd worker && npx wrangler deploy
```

8. Copy `.env.example` to `.env.local` and set:

```bash
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
VITE_AUTH_URL=https://my-money-auth.horothenic.workers.dev
```

9. For GitHub Pages, add repository secrets `VITE_GOOGLE_CLIENT_ID` and `VITE_AUTH_URL`.

Restart `npm run dev`. Then choose Settings → Google Drive.

Without `VITE_AUTH_URL`, the app still signs in with Google's browser token client. That path needs a tap again after the token expires.

## Phone

```bash
npm run build
npm run preview
```
