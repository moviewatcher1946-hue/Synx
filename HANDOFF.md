# Synx (DrivePool) — handoff for the next Claude

Read this first. It describes the project, what is finished, what is unpushed, what is untested, and how this user works.

## 1. What the product is
Synx pools several personal Google Drive accounts into one dashboard. The browser moves file bytes **directly** to and from Google Drive. The Node server handles login, OAuth, short-lived tokens, upload plans (which account gets which byte range), file listing/deletion, and an optional Groq-powered assistant that only proposes deletions (the user always confirms). Large files are split into parts across accounts ("pooled"); part order is stored in Drive `appProperties`. Video/audio play in the browser, including split files, through a service worker (`sw.js` + `sw-core.js`) that serves byte ranges.

## 2. Architecture
Server (`server/`, Express, ESM):
- `index.js` — app wiring, security headers/CSP (`frame-src https://drive.google.com blob:`, `img-src 'self' data: blob:`), cookie renewal middleware, `/` serves the landing page (`home.html`) to signed-out visitors and the dashboard (`index.html`) to signed-in users.
- `config.js` — env vars (see §6).
- `middleware/auth.js` — password login → HMAC-signed `dp` cookie, 365-day, renewed on each request. `Secure` only when the request is HTTPS (`req.secure` or `x-forwarded-proto`).
- `routes/auth.js` (`POST /api/login`, rate-limited, requires Terms checkbox), `routes/accounts.js` (OAuth connect/callback, `POST /accounts/:k/token`, `PATCH /accounts/:k` for name and/or icon), `routes/files.js` (`GET /overview`, `POST /files/delete`), `routes/upload.js` (`POST /upload/plan`), `routes/assistant.js` (Groq).
- `services/google.js` — Drive v3 calls, refresh-token → access-token, listing filtered to `'me' in owners` (no shared-with-me files), resumable upload session creation.
- `services/store.js` — connected accounts. Postgres when `DATABASE_URL` (or `DATABASE_URL_FILE`) is set; otherwise a JSON file (`DATA_FILE`). Refresh tokens are encrypted before storage. Reconnects on auth errors so rotated DB passwords work. Table `accounts(k,n,c,email unique,rt,icon,created_at)`; `icon` column added with `alter table ... add column if not exists`.
- `services/overview.js` — builds accounts/files/types for the dashboard.
- `services/plan.js` — best-fit split of a file across accounts.

Frontend (`public/`, vanilla ES modules, no build step):
- `index.html` (dashboard), `login.html`, `home.html` (landing), `terms.html`, `privacy.html`.
- `js/main.js` wires everything. `js/state.js` holds state (`accounts`, `files`, `accF` = selected folder, `loaded`, `demo`, `locked`). `js/api.js` is the only module that calls our backend (JSON only). `js/drive.js` talks to Google directly (`fetchBlob`, `download`, `upload`). `js/player.js` + `sw.js` for media. `js/preview.js` previews any file type. `js/mock.js` is sample data for demo mode (signed-out visitors and "no backend").
- `js/components/`: `storage.js` (donut + bar), `nav.js`, `folders.js` (account cards, icon/rename edit panel, skeletons, rolling numbers, change highlight, shared-element view transition, phone drawer picker and drag), `files.js` (file cards: Play/Preview/Download/Delete), `uploader.js` (multi-file + folder upload, drag-drop folder walk, Files/Folder popup on hover/press), `assistant.js`, `views.js`.
- CSS: `base.css` (tokens: `--main --card --line --text --muted --green --glass --hi --ring`, `--rs` radius scale), `layout.css`, `components.css` (all component + motion rules, appended in sections), `responsive.css` (≤900px phone layout), `assistant.css`, `legal.css`, `player.css`.

Tests: `node --test tests/store.test.mjs tests/media.test.mjs` (both pass as of this handoff).

## 3. Visual reference rules (the user cares a lot about this)
- Folder card = ONE literal folder shape: coloured tab flush at top-left/right with a 45° step, glass body starting at `top:39px`, square top corners on the body, body is opaque so nothing shows through. Usage text under the tab, `•••` button, name + file count at bottom. `.paper` is a white sheet *behind* the folder, visible only in the notch beside the tab step; it appears only when `cnt>0`.
- Keep glass material (`backdrop-filter`) on panels, but folder bodies are solid.
- Storage: desktop uses the donut; the user's screenshot shows the segmented bar with Photos/Video/Docs/Other percentages — mobile and desktop both must look like that card.
- Upload button is the one solid green control (Von Restorff); everything else is neutral glass.
- Don't change layouts when asked for a style change. The user has been upset when a whole layout changed for a "look" request.

## 4. Phone picker (current state)
Below 900px, folders are a **drawer picker**: the selected folder sits in the centre of a glass pill band (like an iOS timer selection); other folders stack above/below showing only their tabs (`TAB=36px`). Drag vertically to move; release snaps the nearest folder to centre and selects it (`suppressClick` stops the drag from also clicking). Positions are computed in JS (`setRing` in `folders.js`) from `p = i + ry/step`. Desktop is the normal grid. The earlier horizontal fan and circular ring were replaced — don't revert to them unless asked.

## 5. Motion (all in `components.css` "Micro interactions" section + folders/uploader JS)
Done: rolling numbers (`tween` in utils.js), stagger (`.fcard` `--i`), squash/anticipation on `:active`, morphing folder tab on select, skeletons while `!state.loaded`, change highlight (`.folder.changed`), success pop on `#note.ok`, origin-aware popup (`transform-origin` from pointer x), interruptible popup (CSS transitions via `.open` class), shared-element folder→files via `document.startViewTransition`, scroll snap on phones, larger tap targets (44px), hover lifts (`@media (hover:hover)`), preview pop-in, drop-zone bob, reduced-motion respected via base.css.
Native (not built): rubber-band overscroll and fling — the phone browser provides these.
Not done: change-blindness highlight for individual file cards (folders only).

## 6. Env vars (Render)
`APP_ORIGIN` (no trailing slash), `APP_PASSWORD`, `SESSION_SECRET` (changing it signs everyone out), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GROQ_API_KEY`, `DATABASE_URL` (Render Postgres internal URL), optional `DB_SSL=true` (external DBs), optional `TOKEN_ENCRYPTION_KEY` (falls back to SESSION_SECRET — changing it makes stored tokens unreadable), optional `DATA_FILE`, `NODE_ENV=production`.
Google OAuth redirect URI must equal `${APP_ORIGIN}/api/oauth/callback` exactly. Scope: full `drive` (needed to list existing files); the app is unverified, so Google shows a warning screen; publishing (not verification) stops 7-day token expiry.
Domains in use: `https://drivepool-6jtr.onrender.com` (Render, owned by the user's Render account "Movie's workspace") and `https://synx.ddns.net` (No-IP — cannot be verified by Google, so verification/branding is blocked until the user buys a real domain).

## 7. Deployment and the user's repo
- Code lives in GitHub `moviewatcher1946-hue/Synx`, cloned locally at `C:\Users\raven\Synx\Synx`, user runs Windows + cmd/PowerShell + Git (already installed and configured; email moviewatcher1946@gmail.com). Render auto-deploys from that repo on push.
- The AI cannot push or access GitHub. Provide zips/files and an exact command. The working command has been:
  `xcopy "C:\Users\raven\Downloads\<folder>" "C:\Users\raven\Synx\Synx" /E /Y /I && cd /d C:\Users\raven\Synx\Synx && git pull --no-rebase --no-edit -X ours && git add -A && git commit -m "..." && git push`
  (`xcopy /Y` only overwrites; `-X ours` keeps local side on conflicts. Use `&&`.)
- **The uploaded repo zip was behind** (it lacked the Postgres store, icon support, cookie fix, and the newest folder/upload/motion code). That caused a blank page (`folders.js` imported `setIcon` from `state.js`, which the old `state.js` didn't export). Always check that imports resolve across files when handing over changes.
- The user has asked NOT to push the animation/folder batch yet ("I'll wait till it stacks"). Track changes since the last push and offer one combined zip when asked. The `PUSH_POINT.txt` marker in the outputs marks the start of the current unpushed batch.

## 8. Known gaps / things not yet verified
- Google Drive OAuth connect → list → upload → download → delete has NOT been verified end-to-end by the AI. Earlier the user saw `redirect_uri_mismatch`, then "Drive 404" (Drive API not enabled), then "not registered" (Render account mismatch). The current instance reportedly works for sign-in.
- Postgres path (`store.js`) is untested against a real DB; `pg` is in package.json. The user must set `DATABASE_URL`; Render free Postgres expires after 30 days (plan `free` in `render.yaml`'s database block; `basic-256mb` is paid).
- Folder icon upload (client resize to 96px JPEG, `PATCH` with `icon`, 18 KB limit) is untested live.
- Real-phone checks not done for: drawer drag, press-and-hold upload popup, animations.
- Demo mode shows sample data to signed-out visitors (user chose this on purpose).
- Login: a "signed in but didn't land" report was investigated; the cookie logic was tested in isolation and is fine; the likely cause is browser/address (cookie domain or HTTP vs HTTPS). Ask for the `set-cookie` header and the URL bar if it recurs.
- Synthetic test caveat: the AI checks UI with Playwright against static files (`python -m http.server`); `/api/*` returns 404 there, which the UI treats as demo mode. The server was never run end-to-end here (no `express`/network in the sandbox).

## 9. How this user works (follow these)
- Be direct and brief. Don't pad answers.
- **Ask before guessing when a request is ambiguous.** The user has rejected several wrong guesses. Describe what you see and offer 2–3 concrete options.
- When the user says a visual is wrong, render it in a headless browser, look at the screenshot, and fix. Show the result as an image.
- Always deliver changed files as downloadable files (present_files) with exact replacement paths; say which files to replace, then the commit command only if asked. Never assume they pushed.
- Don't refactor or restyle beyond what was asked. Don't move layouts for a "look" request.
- Keep files named predictably (`folders.js`, `components.css`…) and note name collisions (two `auth.js` files exist: `middleware/auth.js` and `routes/auth.js`; outputs use prefixes like `middleware-auth.js`).
- Don't ask the user for secrets or GitHub access. Don't use their account.
- Mark push points when asked (`PUSH_POINT.txt`).
- The user writes casually ("bro", "dude"); keep tone plain and friendly, no lecturing.

## 10. Quick start for the next session
1. Extract the zip. `npm install`. `node --test tests/store.test.mjs tests/media.test.mjs`.
2. Serve `public/` statically to check UI (`python -m http.server`), and use Playwright (mobile viewport 390×844, dpr 2, `is_mobile`, `has_touch`) to screenshot. Click `.folder[data-k=a1]` by visible coordinates, not by selector, when folders overlap.
3. Before handing over, run `node --check` on every JS/MJS file and check cross-file imports/exports.

## Transfer speed engine (added in the speed pass)
- `public/js/gate.js`: adaptive concurrency. Measures real throughput every 3 s and adds/removes parallel streams (2..32);
  `bad()` is called on 429/503/rate-limit 403 and cuts streams, then it ramps back. Lower `prio` is served first
  (earlier files, then earlier parts). Also exports `createMeter` (rolling 5 s speed for the UI).
- `public/js/drive.js`: uploads use XHR in browsers (real byte progress; fetch fallback keeps tests/Node working), 128 MiB
  requests, 45 s stall watchdog, jittered retries up to 10. Downloads stream each 8-64 MiB range to disk as it arrives
  (4 MiB write buffer), alternate ranges between accounts, validate length, retry from the last written byte, and abort
  and discard the file on a fatal error. Tunables live in the exported `tune` object.
- `server/services/plan.js`: parts of ~256 MiB, up to 8 per account, **interleaved across accounts** (A,B,C,A,B,C...).
  Offsets follow plan order, so joining is unchanged.
- `server/services/quota.js`: 15 s free-space cache + reservation ledger, so folder uploads stop re-querying Google per file
  and concurrent plans cannot claim the same space. Session creation is limited to 8 at a time.
- Progress callbacks now pass `(fraction, {bps, eta, streams})` for downloads. `say(text, err, quiet)` skips the pop animation.
- Tests: `npm test` (store, media, transfer). Not verified live: real Google throughput, XHR 308 handling and the
  `Range` response header being readable (CORS expose) in a real browser. Check the first real upload in DevTools.
