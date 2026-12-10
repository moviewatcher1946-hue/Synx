# Synx (DrivePool) — handoff for the next Claude

Read this first. It describes the project, what is finished, what is unpushed, what is untested, and how this user works.

## 1. What the product is
Synx pools several personal Google Drive accounts into one dashboard. The browser moves file bytes **directly** to and from Google Drive. The Node server handles login, OAuth, short-lived tokens, upload plans (which account gets which byte range), file listing/deletion, and an optional Groq-powered assistant that only proposes deletions (the user always confirms). Large files are split into parts across accounts ("pooled"); part order is stored in Drive `appProperties`. Video/audio play in the browser, including split files, through a service worker (`sw.js` + `sw-core.js`) that serves byte ranges.

## 2. Architecture
Server (`server/`, Express, ESM):
- `index.js` — app wiring, security headers/CSP (`frame-src https://drive.google.com blob:`, `img-src 'self' data: blob:`), cookie renewal middleware, `/` serves the landing page (`home.html`) to signed-out visitors and the dashboard (`index.html`) to signed-in users.
- `config.js` — env vars (see §6).
- `middleware/auth.js` — password login → HMAC-signed `dp` cookie, 365-day, renewed on each request.
- `routes/auth.js`, `routes/accounts.js` (OAuth connect/callback, token, rename/icon), `routes/files.js` (`GET /overview`, `POST /files/delete`), `routes/upload.js` (`POST /upload/plan`, takes an optional `folder` path), `routes/assistant.js` (Groq).
- `services/google.js` — Drive v3 calls, token refresh, listing, resumable session creation (with optional `parent`), `findOrCreateFolder`.
- `services/folders.js` — creates and caches the Drive folder tree per account for dropped folders.
- `services/store.js` — connected accounts. Postgres when `DATABASE_URL` is set; otherwise a JSON file (`DATA_FILE`). Refresh tokens are encrypted before storage.
- `services/overview.js`, `services/plan.js` (best-fit split across accounts, interleaved), `services/quota.js` (free-space cache with reservations).

Frontend (`public/`, vanilla ES modules, no build step):
- `index.html` (dashboard), `login.html`, `home.html`, `terms.html`, `privacy.html`.
- `js/main.js` wires everything. `js/state.js` holds state. `js/api.js` is the only module that calls our backend. `js/drive.js` talks to Google directly (`download`, `upload`, `fetchBlob`). `js/gate.js` is the adaptive stream controller. `js/paths.js` reads dropped and picked folders with their paths. `js/player.js` + `sw.js` for media. `js/preview.js` previews files. `js/mock.js` is demo data.
- `js/components/`: `storage.js`, `nav.js`, `folders.js`, `files.js`, `uploader.js` (multi-file and folder upload, Files/Folder popup), `assistant.js`, `views.js`.
- CSS: `base.css` (tokens), `layout.css`, `components.css`, `responsive.css`, `assistant.css`, `legal.css`, `player.css`, `motion.css`.

Tests: `npm test` (store, media, transfer, folders, upload-route). `tests/env.mjs` provides the settings the server config needs.

## 3. Visual reference rules (the user cares a lot about this)
- Folder card = ONE literal folder shape: coloured tab flush at top-left/right with a 45° step, glass body starting at `top:39px`, square top corners, opaque body. Usage text under the tab, `•••` button, name + file count at bottom.
- Keep glass material on panels, but folder bodies are solid.
- Storage: desktop uses the donut; mobile and desktop both show the segmented bar with Photos/Video/Docs/Other percentages.
- Upload button is the one solid green control; everything else is neutral glass.
- Don't change layouts when asked for a style change.

## 4. Phone picker
Below 900px, folders are a drawer picker: the selected folder sits in the centre of a glass pill band; others stack above/below showing only tabs. Drag vertically; release snaps the nearest folder to centre. Positions are computed in JS (`setRing` in `folders.js`). Don't revert to the earlier fan or ring layouts unless asked.

## 5. Motion
Done: rolling numbers, stagger on file cards, squash on press, folder tab morph, skeletons, change highlight, origin-aware upload popup, shared-element folder→files transition, scroll snap on phones, 44px targets, hover lifts, preview pop-in, drop-zone bob, reduced-motion respected.
`motion.css` / `motion.js`: page-load sequence, file card cascade on real list changes, button ripple, focus ring, donut pop/pulse, press feedback on tabs and cards.
Not done: a sliding highlight for tabs and sidebar nav (code was started but not finished or tested).

## 6. Env vars (Render)
`APP_ORIGIN` (no trailing slash), `APP_PASSWORD`, `SESSION_SECRET` (changing it signs everyone out), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GROQ_API_KEY`, `DATABASE_URL`, optional `DB_SSL=true`, optional `TOKEN_ENCRYPTION_KEY` (falls back to SESSION_SECRET — changing it makes stored tokens unreadable), optional `DATA_FILE`, `NODE_ENV=production`.
Google OAuth redirect URI must equal `${APP_ORIGIN}/api/oauth/callback` exactly. Scope: full `drive`.
Domains in use: `https://drivepool-6jtr.onrender.com` (Render) and `https://synx.ddns.net` (No-IP).

## 7. Deployment
- Code lives in GitHub `moviewatcher1946-hue/Synx`. Render auto-deploys from `main` on every push.
- The user runs Windows with Git. Local clone at `C:\Users\raven\Synx\Synx`.
- Check that imports resolve across files when handing over changes.

## 8. Known gaps / things not yet verified
- Google Drive OAuth connect → list → upload → download → delete has NOT been verified end-to-end against real accounts. The upload-plan route and folder creation are covered by `tests/upload-route.test.mjs` and `tests/folders.test.mjs` with Drive mocked.
- Folder uploads: confirm in Google Drive that a dropped folder produces the same folder tree on the account(s) that receive its parts.
- Postgres path (`store.js`) is untested against a real DB.
- Real-phone checks not done for drawer drag, press-and-hold upload popup, animations.
- Video player: tested in headless Chromium with WebM and Range requests. MP4/H.264 playback depends on the browser.
- Transfer speed: real throughput on Google accounts is unmeasured. Check the first large upload in DevTools.
- Demo mode shows sample data to signed-out visitors (chosen on purpose).

## 9. How this user works (follow these)
- Be direct and brief. Don't pad answers.
- Ask before guessing when a request is ambiguous. Offer 2–3 concrete options.
- When the user says a visual is wrong, render it in a headless browser, look at the screenshot, and fix.
- Don't refactor or restyle beyond what was asked. Don't move layouts for a "look" request.
- Don't ask the user for secrets. Don't use their account beyond what they explicitly ask.
- The user writes casually; keep tone plain and friendly.

## 10. Quick start for the next session
1. `npm install`, then `npm test`.
2. Serve `public/` statically for UI checks. Python's `http.server` does not support Range, so use a Range-capable server for video.
3. Before handing over, run `node --check` on every JS/MJS file and check cross-file imports and exports.
