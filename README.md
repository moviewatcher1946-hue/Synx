# DrivePool

Pools several Google Drive accounts into one dashboard. The browser moves file bytes **directly** to and from Google Drive. The Node server only handles login, OAuth, short-lived tokens, upload plans and the Groq assistant (all small JSON).

## Structure

```
server/
  index.js            app wiring, security headers, static files
  config.js           env vars
  middleware/auth.js  signed-cookie session
  routes/             auth, accounts (OAuth + tokens), files, upload (plans), assistant
  services/           google.js (Drive API), store.js (accounts), overview.js
public/
  index.html login.html terms.html privacy.html
  css/                base, layout, components, assistant, responsive, legal
  js/                 main, state, api (backend), drive (direct to Google), mock (demo)
  js/components/      storage, nav, folders, files, uploader, assistant, views
```

## Run locally

1. Google Cloud Console: create an OAuth client (Web), enable the Drive API, add redirect URI `http://localhost:3000/api/oauth/callback`.
2. `cp .env.example .env` and fill it in.
3. `npm install && npm run dev`, then open http://localhost:3000.

With no backend (for example `npx serve public`) the UI falls back to sample data.

## Deploy (Render)

Use `render.yaml`. Set `APP_ORIGIN` to your public URL and add `<APP_ORIGIN>/api/oauth/callback` as a redirect URI in Google.

## Before you rely on it

- **Account storage is a JSON file.** Render's free disk is wiped on redeploy, so connected accounts disappear. Swap `services/store.js` for Postgres or Redis.
- **Test CORS early.** Upload session URLs depend on the `Origin` header sent in `services/google.js`. Verify one upload and one download from your deployed URL.
- **Full Drive scope** is required to see existing files. Google may require app verification if you make the app public.
- **Large downloads** use the File System Access API (Chrome and Edge).
- **Legal pages** are filled from `CONTACT_EMAIL` and `JURISDICTION`. Have a lawyer review them before you rely on them.


## Google verification: read before you submit

- **Personal use does not need verification.** Leave the OAuth consent screen "In production" (unverified) or in Testing and connect only your own accounts. Google lists personal use as an exception.
- **This app is unlikely to pass verification.** It uses the restricted `drive` scope through a server, which requires an annual third-party security assessment, and Google's Drive policy lists tools that shard storage across accounts or get around Drive storage limits as a disallowed use. A better-written policy does not change that.
- **`*.onrender.com` cannot be verified as yours.** Google requires a homepage on a domain you own. You would need your own domain, mapped to Render and verified in Search Console (set `GOOGLE_SITE_VERIFICATION`).
- **The home page is public** (`/`), explains the app, and links to `/privacy.html` and `/terms.html`.
- **Tokens are encrypted at rest** with `TOKEN_ENCRYPTION_KEY`. Keep that key safe; losing it means reconnecting your accounts.
