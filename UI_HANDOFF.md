# NEXT CLAUDE READ THIS BEFORE DOING CHANGES

Read this whole file before you touch the look of Synx. It covers how the screens are built, where each style lives, and what to avoid.

## 1. What the app is

Synx pools several Google Drive accounts into one dashboard. The Node server handles login, OAuth, short-lived tokens, upload plans, and the Groq assistant. The browser moves file bytes directly to and from Google Drive.

## 2. How the page loads

- `public/index.html` loads the stylesheets in this order: `base.css`, `layout.css`, `components.css`, `assistant.css`, `player.css`, `responsive.css`, `motion.css`, `fix.css`.
- `fix.css` is the last one, so it wins over the earlier files. It is the only file that should hold new styles.
- `public/js/main.js` is the entry point. It builds the banner, the keyboard shortcuts, and the 30-second refresh.
- `public/css/browse.css` is not loaded by any page. It can be deleted.

## 3. Content Security Policy: the rule that bites

The server sends `style-src 'self' https://fonts.googleapis.com` with no `'unsafe-inline'` for `<style>` elements. This means:

- **Do not** create `<style>` elements from JavaScript. The browser blocks them silently, and the page looks unstyled. This caused the gray, oversized folder tiles earlier.
- **Do** put styles in a `.css` file under `public/css/` and link it in `index.html`.
- Inline `style="..."` attributes are allowed (`style-src-attr 'unsafe-inline'`), so small per-element styles in JavaScript are fine.

## 4. Where things live

| Part | Markup and logic | Styles |
| --- | --- | --- |
| Sidebar, nav, buttons | `index.html` | `layout.css`, `components.css` |
| Storage card | `components/storage.js` (one green bar, red at 80%+, no categories) | `fix.css` (`.seg`) |
| Drive cards (the colored folders) | `components/folders.js` (`.folder.glass` on desktop, `.folder.dcard` on phones) | `components.css`, `fix.css` (tab gradient) |
| Drive status badges | generated in `folders.js` but hidden | `fix.css` hides `[style*="text-transform:uppercase"]` |
| Folder tiles (Drive style subfolders) | `components/files.js` (`renderBrowse`) | `fix.css` (`.ftile`, `.fgrid`, `.dhead2`, `.back`) |
| File list (grid) | `components/files.js` (`card`) | `components.css` |
| File list (table) | `components/files.js` (`table`, `row`) | `fix.css` (`.ftab*`, `.tc-*`) |
| Upload zone and progress ring | `index.html`, `components/uploader.js` | `components.css` |
| Startup banner | `main.js` (`showBanner`), inline styles | inline |
| Live refresh | `main.js` (`refreshLive`, every 30 s) | n/a |

## 5. Colors

- Each drive has its own color from the server (`a.c`). It is set as `--c` on the card. The drive tab is a gradient from a lighter tint of `--c` to `--c`.
- Storage bar: green (`#18B07A`) normally, red (`#F0708A`) at 80% or more. Set in `storage.js`.
- Badge colors were removed from view. They still exist in `folders.js` if you bring badges back.
- Text: `var(--text)`. Muted text: `var(--muted)`. Glass surface: `var(--glass)`. Borders: `var(--line)`. These come from `base.css`.

## 6. Data flow for the dashboard

1. `load()` in `state.js` calls `/api/overview/quick` first. It returns drives and folders only, so the dashboard paints fast.
2. It then calls `/api/overview`, which lists every file and replaces the state.
3. `onChange` re-renders storage, folders, and files.
4. The server caches the full overview for 2 minutes (`overviewCache.js`). Changes made in Synx clear the cache. Changes made in Google Drive can take up to 2 minutes to show.

## 7. Known issues and cleanup

- `fix.css` uses `!important` in three places: the drive tab gradient, the status-badge hide, and the storage bar height. These are needed to beat older rules in `components.css`. Removing them means rewriting those older rules.
- The "1 files" bug is fixed in `folders.js`, but any new copy text must handle singular and plural.
- `browse.css` is unused. Delete it.
- `render.yaml` declares a Postgres database, but the app stores accounts in a JSON file (`DATA_FILE`). Check before relying on either.

## 8. Rules for future UI changes

1. Make one change at a time, and push it right away.
2. Put CSS only in `public/css/fix.css`. Don't create `<style>` tags from JavaScript.
3. Don't stack overrides on overrides. If a rule needs `!important` to win, fix the older rule instead.
4. Keep drive colors from the server. Don't flatten them to one palette without asking.
5. Test on a phone width (under 900px) as well as desktop. The drive cards use a different layout there.
6. Respect `prefers-reduced-motion`. The existing rule in `fix.css` already does this for all animations.
