// Offline support for the dashboard. Loaded first (see index.html), before extras.js and app.js.
//  - registers the service worker (public/sw.js), which keeps the pages and code for use with no connection;
//  - saves the last list of files, so the dashboard still shows it with no connection;
//  - while offline, a file that is cached on this device opens from its saved copy (comics open in the reader);
//  - the Offline cache panel gets a View button on each saved file (opens it, does not download it).
import { api } from "../../js/api.js";
import { openPreview } from "../../js/preview.js";

const SHELL = 'synx-shell-v1', CACHE = 'synx-offline-v1', IDX_KEY = 'synx.cache.index', SNAP_KEY = 'synx.snapshot.v1';
// Types a browser can show on its own in a new tab. Anything else is saved to the device instead.
const SHOWN = /^(pdf|png|jpe?g|gif|webp|svg|txt|md|json|csv|mp4|m4v|mov|webm|mp3|m4a|wav|ogg)$/i;
const SHELL_RE = /^\/(host\/|css\/|js\/|sw-core\.js$|sw\.js$|manifest\.webmanifest$|icon\.svg$)/;

const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const cached = () => read(IDX_KEY, {});

let offline = false;
const isOffline = () => offline || navigator.onLine === false;

// ---------- banner: shown above the dashboard while the saved list is in use ----------
let bar = null;
function showBar(text) {
  if (!text) { bar?.remove(); bar = null; return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'offBanner';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:relative;z-index:50;padding:8px 14px;padding-top:calc(8px + env(safe-area-inset-top,0px));background:var(--purple,#2b1a4a);color:#fff;font:500 13px/18px Inter,system-ui,sans-serif;border-bottom:.8px solid rgba(255,255,255,.2)';
    document.body.prepend(bar);
  }
  bar.textContent = text;
}
let noteT = 0;
function note(text) { showBar(text); clearTimeout(noteT); noteT = setTimeout(() => offline ? showBar(offlineText()) : showBar(''), 3500); }
function offlineText(when) {
  const d = when ? ' from ' + new Date(when).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return `Offline. Showing the list saved${d}. Cached files still open.`;
}

// ---------- saved list ----------
function saveSnap(d) {
  if (write(SNAP_KEY, { t: Date.now(), d })) return;
  // Too big for this browser's storage: keep the list and drop the per-part detail.
  write(SNAP_KEY, { t: Date.now(), d: { ...d, files: (d.files || []).map(({ parts, ...f }) => f) } });
}

const origOverview = api.overview;
api.overview = async function (...a) {
  try {
    const d = await origOverview.apply(this, a);
    if (offline) location.reload(); // back online: reload to get fresh data
    offline = false; showBar(''); saveSnap(d);
    return d;
  } catch (e) {
    const s = read(SNAP_KEY, null);
    const network = e instanceof TypeError || navigator.onLine === false;
    if (!s || !network) throw e;
    offline = true; showBar(offlineText(s.t));
    // The list is on screen from the saved copy: close the start-up splash now instead of waiting for the page's load.
    setTimeout(() => document.getElementById('splash')?.remove(), 1200);
    return s.d;
  }
};

// ---------- service worker and the app's own files ----------
// Copies the pages and code the dashboard uses into the saved app cache, so they open with no signal.
async function precache() {
  if (!('caches' in window) || !navigator.onLine) return;
  try {
    const urls = new Set(['/', '/host/index.html', '/manifest.webmanifest', '/icon.svg', '/css/splash.css', '/js/splash.js']);
    for (const e of performance.getEntriesByType('resource')) {
      const u = new URL(e.name);
      if (u.origin === location.origin && SHELL_RE.test(u.pathname)) urls.add(u.pathname);
    }
    const c = await caches.open(SHELL);
    for (const u of urls) await c.add(u).catch(() => {});
  } catch {}
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(() => setTimeout(precache, 2500)).catch(e => console.warn('offline:', e));
}
window.addEventListener('load', () => setTimeout(precache, 4000));

// ---------- viewing a saved copy: opens it, never downloads it ----------
// Comics go to the page reader (it reads the saved copy). Images, PDFs, text and video open in a new tab.
// Anything the browser cannot show is saved to the device, since there is no viewer for it.
async function openCopy(id) {
  const entry = cached()[id];
  if (!entry) return false;
  const ext = String(entry.x || '').toLowerCase();
  if (ext === 'cbz') {
    const dot = entry.n.lastIndexOf('.');
    await openPreview({ id, name: dot > 0 ? entry.n.slice(0, dot) : entry.n, ext: 'cbz', acc: entry.a, bytes: entry.b });
    return true;
  }
  const c = await caches.open(CACHE);
  const r = await c.match(`/__synx_cache__/${encodeURIComponent(id)}`);
  if (!r) return false;
  const url = URL.createObjectURL(await r.blob());
  if (SHOWN.test(ext)) {
    if (!window.open(url, '_blank')) location.href = url;
  } else {
    const a = document.createElement('a');
    a.href = url; a.download = entry.n; document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  return true;
}

// Clicking a cached file on the dashboard, while offline, opens its saved copy.
document.addEventListener('click', e => {
  if (!isOffline()) return; // online, everything works as before
  const el = e.target.closest?.('#view [data-id], #view [data-open], #recentSec [data-open]');
  if (!el) return;
  const ctl = e.target.closest('button,a,input,label');
  if (ctl && ctl !== el) return; // a control inside the row (Cache, menus) works as usual
  const id = String(el.dataset.open ?? el.dataset.id);
  if (!cached()[id]) return; // not saved here: normal behaviour (it will say it needs a connection)
  e.preventDefault();
  e.stopImmediatePropagation();
  openCopy(id).then(ok => { if (!ok) note('That copy is gone from this device.'); })
    .catch(() => note('Could not open the saved copy.'));
}, true);

// The Offline cache panel: a View button on each saved file, before Save. The panel is drawn by extras.js,
// so this adds the button after each redraw.
function addViewButtons() {
  document.querySelectorAll('.cxlist [data-save]').forEach(save => {
    const row = save.closest('.cxi');
    if (!row || row.querySelector('[data-view]')) return;
    save.insertAdjacentHTML('beforebegin', `<button class="btn o sm" type="button" data-view="${save.dataset.save}">View</button>`);
  });
}
new MutationObserver(addViewButtons).observe(document.body, { childList: true, subtree: true });

document.addEventListener('click', e => {
  const v = e.target.closest?.('[data-view]');
  if (!v) return;
  e.preventDefault();
  e.stopImmediatePropagation(); // the panel's own handlers (Save, Remove) do not run for View
  const id = v.dataset.view;
  // Close the panel so the viewer is on top.
  document.querySelector('.cxp [data-x]')?.click();
  openCopy(id).then(ok => { if (!ok) note('That copy is gone from this device.'); })
    .catch(() => note('Could not open the saved copy.'));
}, true);

window.addEventListener('online', () => { if (offline) location.reload(); });
