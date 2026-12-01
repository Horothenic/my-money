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

Google's browser tokens last about an hour. My Money reuses My List's free Cloudflare auth Worker (`my-list-auth`) so a refresh token can keep Drive signed in overnight.

1. In Google Cloud Console, use the same OAuth Web client as My List.
2. Add these authorized JavaScript origins (if missing):
   - `http://127.0.0.1:5174`
   - `http://localhost:5174`
   - `https://mymoney.horothenic.com`
3. The Worker redirect URI is already:
   - `https://my-list-auth.horothenic.workers.dev/auth/callback`
4. Copy `.env.example` to `.env.local` and set:

```bash
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
VITE_AUTH_URL=https://my-list-auth.horothenic.workers.dev
```

5. For GitHub Pages, add repository secrets `VITE_GOOGLE_CLIENT_ID` and `VITE_AUTH_URL`.

Restart `npm run dev`. Then choose Settings → Google Drive.

Without `VITE_AUTH_URL`, the app still signs in with Google's browser token client. That path needs a tap again after the token expires.

## Phone

```bash
npm run build
npm run preview
```
