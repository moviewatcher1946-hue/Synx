# NEXT CLAUDE READ THIS BEFORE DOING CHANGES

Read this whole file before you touch Synx. It says how to push, how the UI is built, what has been done, what was tried and went wrong, and what is still open.

## 0. How to push (read first)

- Repo: `moviewatcher1946-hue/Synx`, branch `main`. Render auto-deploys every push to `main` (service `Synx`, id `srv-dcbu2pkipgvc738a8gig`).
- **Write with the `Git(admin)` connector** (`mcp__Git_admin__create_or_update_file`). The plain `github` connector can read but its writes returned `403 Resource not accessible by integration`.
- Before every edit, fetch the file's current `sha` (`mcp__Git_admin__get_file_contents`). Pushing with an old sha fails. Edit from the file as it is now, because the owner has changed files outside the chat before (for example `index.html` now loads `fix.css`, and `overviewCache.js` was changed to 2 minutes).
- The owner wants changes pushed right after each one, and wants you to do the work, not describe it. Say plainly what you pushed and the commit.
- You usually cannot see the live page. Never claim it looks right. Ask for a screenshot and fix what is shown.
- Render env vars are already set. `GROQ_MODEL` is `qwen/qwen3.8-27b` (Groq's docs list `qwen/qwen3.6-27b` and `qwen/qwen3.8-27b`; there is no "Qwen 4"). If the assistant breaks, check the model name first.

## 1. What the app is

Synx pools several Google Drive accounts into one dashboard. The Node server handles login, OAuth, short-lived tokens, upload plans, and the Groq assistant. The browser moves file bytes directly to and from Google Drive. The colored folder cards are **drives (connected accounts)**, not Drive folders. Never delete or rename them.

## 2. How the page loads

- `public/index.html` loads the stylesheets in this order: `base.css`, `layout.css`, `components.css`, `assistant.css`, `player.css`, `responsive.css`, `motion.css`, `fix.css`.
- `fix.css` loads last, so it wins. It is the only file that should hold new styles.
- `public/js/main.js` is the entry point: startup banner, keyboard shortcuts, 30-second refresh.
- `public/css/browse.css` is not loaded by any page. Delete it.
- `server/index.js` sends JS, CSS and HTML with `Cache-Control: no-cache`, so a new deploy shows on reload.

## 3. Content Security Policy: the rule that bites

The server sends `style-src 'self' https://fonts.googleapis.com` with no `'unsafe-inline'` for `<style>` elements.

- **Never** create `<style>` elements from JavaScript. The browser blocks them silently and the page looks unstyled. This made the folder tiles gray and giant earlier.
- Put styles in a `.css` file under `public/css/` that `index.html` links.
- Inline `style="..."` attributes are allowed (`style-src-attr 'unsafe-inline'`), so small per-element styles in JavaScript work. The startup banner uses them.

## 4. Where things live

| Part | Markup and logic | Styles |
| --- | --- | --- |
| Sidebar, nav, buttons | `index.html` | `layout.css`, `components.css`, `fix.css` |
| Storage card | `components/storage.js`: one bar, green, red at 80%+, no categories | `fix.css` (`.seg`) |
| Drive cards | `components/folders.js` (`.folder.glass` desktop, `.folder.dcard` phone) | `components.css`, `fix.css` |
| Drive status badges | still generated in `folders.js`, hidden by CSS | `fix.css` hides `[style*="text-transform:uppercase"]` |
| Subfolder tiles, back arrow | `components/files.js` (`renderBrowse`) | `fix.css` (`.ftile`, `.fgrid`, `.dhead2`, `.back`) |
| File grid cards | `components/files.js` (`card`) | `components.css`, `fix.css` |
| File table (list view) | `components/files.js` (`table`, `row`) | `fix.css` (`.ftab*`, `.tc-*`) |
| Search | `components/files.js` (`visibleList`, `renderFiles`) | n/a |
| Upload zone and progress ring | `index.html`, `components/uploader.js` | `components.css`, `fix.css` |
| Startup banner | `main.js` (`showBanner`), inline styles | inline |
| Live refresh | `main.js` (`refreshLive`, every 30 s, skipped while renaming a drive) | n/a |
| Delete on one file | `main.js` (`deleteOne`): Trash, or delete forever when already in Trash | n/a |

Important id clash that was fixed: `#browse` is the **Upload button**. The folder area uses `#browseBox`. Never reuse `#browse`.

## 5. The current look

- **Cockpit panel theme** (latest, commit `32cd853`, in `fix.css`): metal side panel with corner screws, raised monospace keys that sink when pressed (`:active` removes the bottom border and moves 3px down), backlit green primary buttons, glowing "lit" active nav item and tab, stenciled headings with an indicator light, recessed search box and upload zone, gauge-style bars.
- Each drive keeps its own color from the server (`a.c`, set as `--c`). The drive tab is a gradient from a lighter tint of `--c` to `--c`.
- Storage bar is green, and red at 80% or more.
- Static effects only. The dashboard refreshes every 30 seconds and re-creates elements, so CSS animations on bars or cards would replay every refresh.
- The owner has not seen the cockpit theme yet. It may need tuning against older rules in `components.css`.

## 6. Data flow

1. `load()` in `state.js` calls `/api/overview/quick` (drives plus folders, no files) and paints.
2. It then calls `/api/overview` (all files) and replaces the state.
3. If both fail, `load()` falls back to sample data (`state.demo=true`), so check `state.demo`, not `state.loaded`, to know whether the real data arrived.
4. The server caches the full overview (`overviewCache.js`, 2 minutes). Changes made in Synx clear it. Changes made in Google Drive can take up to 2 minutes to show.
5. `buildOverview()` logs and returns per-account Drive errors in an `errors` field instead of dropping accounts silently. Check Render logs for `overview: account ... failed`.
6. Drive queries use `'me' in owners`, so files shared with an account but owned by another are not listed.

## 7. Speed rules already applied

- Search waits 150 ms after the last keystroke.
- At most 300 files are drawn at once (`LIMIT` in `files.js`). A note says how many are hidden. "Select all" only selects what is shown, so bulk delete can never touch hidden files. Keep this rule.

## 8. Done so far (newest first)

- Cockpit panel look (`fix.css`).
- Speed: debounced search and a 300 file draw limit; gradient and glow on usage bars.
- Search across all drives from the search box (`files.js`).
- Gradient drive tabs, one-bar storage card, status badges hidden.
- Drive-style folder tiles with back arrow; Drive-style file table.
- Delete no longer opens the assistant; Upload button no longer overwritten by the folder area.
- Startup banner with progress bar; keyboard shortcuts (`/` search, `Esc`); 30-second live refresh.
- Fast first paint via `/api/overview/quick`.

## 9. Still open

Ask the owner which to do next. Do one per push.

- Folder zip download (a `...` menu on each subfolder tile).
- New folder, rename and move.
- Activity log of uploads, downloads and deletes.
- Faster uploads and downloads. Measure on real drives first.
- Drive cards with usage bars and page transitions.
- Optional click sound for the cockpit keys (short mechanical click, with an off switch). Not built. Ask first.
- Delete `browse.css`; clean the `!important` rules in `fix.css` (tab gradient, badge hide, storage height).
- `render.yaml` declares a Postgres database but the app stores accounts in a JSON file (`DATA_FILE`), which Render's free disk wipes on redeploy. Decide which to use.
- The Google OAuth scope is the full Drive scope. Google may not verify it for a pooling app. Personal use only.

## 10. Mistakes made earlier. Do not repeat them.

1. **Flattening the palette.** The owner said "remove this palette" and I turned every drive gray. They had meant something else. If a request is ambiguous about what to remove, ask one short question first.
2. **Stacking overrides with `!important`.** The owner called it over-engineered, and it was. Replace the rule that loses instead of adding another on top.
3. **Claiming a fix without seeing it.** I blamed the browser cache and the service worker. The service worker only handles media. The real cause was the CSP blocking injected styles.
4. **Looping on cache explanations** after the owner had said refreshing did nothing. Check the code and the deploy status instead.
5. **Large rewrites through a connector that fails on big files.** If a push errors, check whether it landed, re-fetch the sha, and retry through `Git(admin)`.

## 11. Rules for UI changes

1. One change at a time. Push each one right away.
2. CSS goes only in `public/css/fix.css`. No `<style>` tags from JavaScript.
3. Keep server drive colors.
4. Test the phone layout (under 900px) as well as desktop. The drive cards use a different layout there.
5. Respect `prefers-reduced-motion`; the rule in `fix.css` covers all animation.
6. After pushing, tell the owner the commit and to reload, then ask for a screenshot if the look matters.
