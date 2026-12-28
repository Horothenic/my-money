# My Money

Budget, debts, and loans kept in files you own. Same crest family as My Git and My List; the mark is a compact dollar inside the shield.

The public site is [https://mymoney.horothenic.com/](https://mymoney.horothenic.com/).

## Run

```bash
npm install
npm run dev
```

## Google Drive

Drive is optional. This browser stays the source until you sign in. The app uses the `drive.file` scope, so it only sees the files it creates or that you pick for it: your `my-money.json` and, if you share a budget, `my-money-family.json`.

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

## Family budget

A second budget in its own Drive file, `my-money-family.json`, shared between Google accounts. The personal file, debts and loans are never shared.

1. In the same Google Cloud project as the OAuth client, enable the **Google Picker API**. While the consent screen is in **Testing**, add each family member as a test user.
2. Owner: Settings → Create family budget → invite by Google email. Google sends the message with a link.
3. Member: sign in with Google Drive, then Settings → Join family budget and pick the file. With `drive.file`, a shared file stays invisible until it is picked once. After that, their other devices should find it on their own.

If Google asks for a developer key in the picker, create an API key restricted to the Picker API and the site's origin, then set `VITE_GOOGLE_API_KEY` locally and as a repository secret.

Both people can edit at the same time: every item carries the time it last changed, the newest change wins, and deletions are recorded (`src/family.ts`).

## Phone

```bash
npm run build
npm run preview
```
