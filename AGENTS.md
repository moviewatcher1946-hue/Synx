# AGENTS.md: notes for the next session

Read this first. It covers what is in the repo, how it is deployed, and the traps that cost time before. Only open the files it points to when you need them.

## What this is

Synx (also called DrivePool in the README) pools several Google Drive accounts into one dashboard.

- Browser to Google Drive: file bytes go directly between the browser and Google. The server only handles login, OAuth, short-lived access tokens, upload plans, and the assistant.
- Server: Node (Express-style) in `server/`. Connected accounts are stored in a JSON file, which is wiped on every Render redeploy on the free disk. The README suggests Postgres or Redis.
- Live site: https://synx.ddns.net (the Render service is named `synx`; see `render.yaml`).

## Branch and access

- Work on branch `nimbus-host`. `main` is not the live branch as far as I know. Confirm before assuming the live site follows `nimbus-host`.
- Repo: `moviewatcher1946-hue/Synx`.
- Use the Git(admin) tools (`mcp__Git_admin__*`). Load them with `tool_search` first. `get_file_contents` reads files. `push_files` replaces the full content of each file you send, so copy the whole file or it will be lost. Each push is a commit.
- Do not commit unless the user asks.
- `web_fetch` on github.com is blocked by robots.txt. Use Git(admin) instead.

## Layout

- `public/` serves the site.
  - `index.html`: the classic Synx page (the old UI). It has a splash and uses `sw.js`.
  - `host/`: the new dashboard, served at `/`. Its `index.html` loads `host/js/offline.js`, then `extras.js`, `app.js`, `menu.js`, `folder-upload.js`, `drive-loader.js`, and `mobile.js`.
  - `host/css/`: `host.css` (base tokens, colours in CSS variables), `extra.css`, `player.css`, `fixes.css`, `loader.css`, `mobile.css`, `extras.css`. Later files win.
  - `host/js/extras.js`: Recently opened and Recently added strips, the offline Cache button and panel, the phone tab bar, and the selection-bar Cache button. It wraps `api.overview` to read data without an extra request.
  - `host/js/offline.js`: registers `/sw.js`, saves the file-list snapshot (`synx.snapshot.v1`), shows the offline banner, and opens cached copies while offline. It also wraps `api.overview`. Load order matters: it must run before `extras.js` so that `extras.js` wraps its wrapper.
  - `host/js/app.js`: the main dashboard logic, written by the original author. Do not edit it. Add behaviour in separate files, which watch the DOM and wrap api calls.
  - `js/`: shared code used by both pages. `api.js` (the `api` object), `drive.js` (`fetchBlob` and `download`), `preview.js` (`openPreview`), `splash.js`, `config.js`, `state.js`, `utils.js`, `preferences.js`, `components/`.
  - `css/`: classic page styles, including `render.css` (Render-style tokens) and `splash.css`.
  - `sw.js`: service worker. It plays pooled media from `/media/<id>` by streaming Drive byte ranges, and caches the app shell (`synx-shell-v1`) when online. `sw-core.js` is imported by it.
  - `manifest.webmanifest` and `icon.svg`: the home-screen app. There is no PNG icon yet; iOS needs a PNG for `apple-touch-icon`.
- `server/`: backend routes and Drive/storage services.
- `tests/`: test suite.
- `render.yaml`: Render service definition.
- `HANDOFF.md`, `UI_HANDOFF.md`: older handoff notes. `UI_HANDOFF.md` is the source for the CSS and CSP rules.

## Rules and constraints

- Content Security Policy: JavaScript must not create `<style>` tags. Put CSS in a stylesheet file and link it, the way `extras.js` links `/css/extras.css` or `/host/css/extras.css`.
- The offline cache must never exceed 100 MB. The cap is enforced in `extras.js` (`CAP`) and in `offline.js` through the shared index in `localStorage`. Both share one index key (`synx.cache.index`) and one Cache Storage name (`synx-offline-v1`).
- Never delete `synx-offline-v1` in the service worker. Its activate step must keep both `synx-shell-v1` and `synx-offline-v1`. This was a real bug that was fixed.
- `splash.js` only fades after the page `load` event and the file view has content, with a 45 second fallback. Offline, `offline.js` removes the splash itself after about 1.2 seconds.
- The classic page and the host dashboard share the same cache and the same 100 MB budget.
- Google Fonts are loaded from `fonts.googleapis.com`. They fail offline, and the fallback font is used.
- Drive file objects can have `bytes` or `parts`. Split files (`parts`) have a size only when every part has `bytes`. Caching refuses files whose size is unknown.
- Video and audio do not play in the new dashboard. It shows a note with a link to classic Synx at `/classic`.
- Demo mode (no backend) uses sample data. Caching and downloads are disabled in demo mode, so you cannot test a real cache there.

## Testing

- Browser: the Playwright MCP tools (`mcp__playwright__*`). Load them with `tool_search`. The browser tabs change between calls, so navigate to the URL you need again. Use `browser_run_code_unsafe` to wait and to read state.
- Offline test: `page.context().setOffline(true)`, then reload. The file list and cached file downloads have been tested this way.
- Phone size: 390x844.
- Render free tier sleeps. The first request can take 30 to 60 seconds. Wait for the splash to finish before you judge anything.
- Not yet tested: any real iPhone, including Add to Home Screen, offline opening, and cached video.
- Final phone layout: the table-to-card CSS in `extras.css` and `mobile.css` was checked earlier with injected CSS. Verify it on the live site before you trust it.

## Known gaps (next work)

- PNG icon (180x180) for iOS.
- Offline selection: a tap on a cached file opens it, so you cannot select it for other actions.
- Cached video may not open in a new tab on iOS.
- The account data file is wiped on Render's free disk. It needs Postgres or Redis.
- Google verification: the README says the restricted Drive scope is unlikely to pass.

## Handoff to the next agent

Before you change anything, confirm what the user wants. Check whether the live site runs your commit. Test changes in a phone-sized browser. Report what you tested and what you did not.
