// Extra behaviour for the dashboard that lives outside app.js:
//  - The file rows have no Download or Trash buttons. Their actions are in the right-click menu.
//  - The file right-click menu is the classic one: Download, Rename, Share, Properties, Delete.
//  - On the Files page and on a drive's page: thumbnails (images and comic covers), and selection.
//  - On the Files page and on a drive's page: List / Grid icon buttons at the right of the title row.
//  - Right-click on a drive card (Download entire drive, Properties).
//  - Video and audio play in the built-in player: double-click, double-tap, or Play in the file's right-click menu.
import { api } from "../../js/api.js";
import { download, fetchBlob } from "../../js/drive.js";
import { playable, openPlayer, initPlayer } from "../../js/player.js";
import { comicCover } from "../../js/preview.js";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Streaming needs the service worker (it serves /media). Register it, then set up the player.
navigator.serviceWorker?.register("/sw.js").catch(() => {});
initPlayer();

// ---------- the overview snapshot, cached for half a minute ----------
let snap = null, snapAt = 0, snapById = new Map();
async function overviewData() {
  if (!snap || Date.now() - snapAt > 30000) {
    snap = await api.overview();
    snapAt = Date.now();
    snapById = new Map(snap.files.map(f => [String(f.id), f]));
  }
  return snap;
}
overviewData().catch(() => {});

const PICKS = "#view [data-pick][data-id]";
const playFile = f => openPlayer(f).catch(x => alert(x.message));
const ago = s => { if (!s) return "—"; const m = Math.max(1, Math.round((Date.now() - new Date(s)) / 6e4)); return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };

// ---------- styles added through the stylesheet API (the page's security policy blocks <style> tags) ----------
const dashSheet = new CSSStyleSheet();
const rules = [
  // Row buttons are hidden: their actions are in the right-click menu.
  "#view .acts{display:none!important}",
  // Selected rows and cards
  "#view tr.picked td{background:rgba(139,92,246,.16)}",
  "#view tr.picked td:first-child{box-shadow:inset 3px 0 0 #8b5cf6}",
  // Selection bar: readable buttons (they were too dim)
  "#selbar{margin:0 0 12px}",
  "#selbar .btn{min-height:30px;padding:4px 12px;font-size:13px;line-height:18px;color:#f0f0f0;background:transparent;border:.8px solid rgba(255,255,255,.55);border-radius:0}",
  "#selbar .btn:hover:not(:disabled){background:#272727;border-color:#fff;color:#fff}",
  "#selbar .btn.dng{color:#f0989e;border-color:rgba(240,152,158,.6)}",
  "#selbar .btn.dng:hover:not(:disabled){background:#272727;border-color:#f0989e;color:#f0989e}",
  // Right-click menus: slim, square, #0d0d0d panel
  ".ctx{position:fixed;z-index:80;display:flex;flex-direction:column;min-width:170px;padding:4px;background:#0d0d0d;border:.8px solid #4d4d4d;border-radius:0;box-shadow:0 4px 3px rgba(0,0,0,.07),0 2px 2px rgba(0,0,0,.06)}",
  ".ctx button{display:block;width:100%;height:30px;min-height:30px;padding:4px 10px;margin:0;text-align:left;background:none;border:0;border-radius:0;color:#e3e3e3;font:400 13px/18px Inter,system-ui,-apple-system,'Segoe UI',sans-serif;letter-spacing:.01em;cursor:pointer;white-space:nowrap}",
  ".ctx button:hover{background:#272727;color:#fff}",
  ".ctx button.danger{color:#f0989e}",
  ".ctx button.danger:hover{background:#272727;color:#f0989e}",
  // List / Grid icon buttons, at the right of the title row (like the Drives header)
  "#modetoggle{display:inline-flex;gap:8px;align-items:center;margin-left:auto;flex:none}",
  "#modetoggle button{width:40px;height:40px;display:grid;place-items:center;padding:0;background:transparent;border:.8px solid #4d4d4d;border-radius:0;color:#c7c7c7;cursor:pointer}",
  "#modetoggle button:hover{color:#fff;border-color:#8a8a8a}",
  "#modetoggle button.on{background:#2a0052;border-color:#2a0052;color:#fff}",
  // The old text toggles are replaced by the icons above
  ".seg.modes,#drivemode{display:none!important}",
  // Thumbnails
  ".thumbimg{width:100%;height:100%;object-fit:cover;display:block}",
  ".lthumb{width:34px;height:34px;flex:none;display:inline-grid;place-items:center;margin-right:10px;overflow:hidden;background:#141414;color:#8a8a8a;vertical-align:middle}",
  ".lthumb .thumbimg{width:34px;height:34px}",
  ".gthumb{height:120px;display:grid;place-items:center;background:#0d0d0d;color:#8a8a8a;overflow:hidden}",
  "#gridwrap{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;margin-bottom:24px}",
  "#gridwrap .gcard{border:.8px solid #4d4d4d;background:#141414;cursor:pointer;padding:10px}",
  "#gridwrap .gcard:hover{background:#1c1c1c}",
  "#gridwrap .gname{margin-top:10px;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#f0f0f0}",
  "#gridwrap .gmeta{font-size:12px;color:#b3b3b3;margin-top:2px}",
];
rules.forEach((r, i) => dashSheet.insertRule(r, i));
document.adoptedStyleSheets = [...document.adoptedStyleSheets, dashSheet];

// ---------- thumbnails: images, and the first page of comics ----------
// Thumbnails are loaded one at a time (three at once at most), only when they scroll into view. Each one is kept,
// so it is not fetched twice. Images above 15 MB are skipped. Comics read only the pages they need.
const IMAGE_MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif" };
const THUMB_MAX = 15 * 2 ** 20;
const extOf = f => String(f.ext || "").toLowerCase();
const isThumb = f => !!IMAGE_MIME[extOf(f)] || extOf(f) === "cbz";
const thumbUrl = new Map();
const thumbQueue = [];
let thumbActive = 0;
function paintThumb(id, url) {
  document.querySelectorAll(`[data-thumb="${CSS.escape(String(id))}"]`).forEach(el => {
    if (el.querySelector("img")) return;
    const img = document.createElement("img");
    img.className = "thumbimg";
    img.alt = "";
    img.src = url;
    el.textContent = "";
    el.appendChild(img);
  });
}
function pumpThumbs() {
  while (thumbActive < 3 && thumbQueue.length) {
    const f = thumbQueue.shift();
    thumbActive++;
    (async () => {
      try {
        const b = extOf(f) === "cbz" ? await comicCover(f) : await fetchBlob(f, IMAGE_MIME[extOf(f)]);
        if (!b) return;
        const url = URL.createObjectURL(b);
        thumbUrl.set(String(f.id), url);
        paintThumb(f.id, url);
      } catch {} finally { thumbActive--; pumpThumbs(); }
    })();
  }
}
const thumbWatch = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    thumbWatch.unobserve(e.target);
    const id = String(e.target.dataset.thumb);
    if (thumbUrl.has(id)) { paintThumb(id, thumbUrl.get(id)); continue; }
    const f = snapById.get(id);
    if (!f || !isThumb(f)) continue;
    if (extOf(f) !== "cbz" && f.bytes > THUMB_MAX) continue;
    if (thumbQueue.some(q => String(q.id) === id)) continue;
    thumbQueue.push(f);
    pumpThumbs();
  }
}, { rootMargin: "200px" });
function watchThumbs(root) {
  root.querySelectorAll("[data-thumb]:not([data-watch])").forEach(el => {
    el.dataset.watch = "1";
    thumbWatch.observe(el);
  });
}

const view = document.getElementById("view");
const icon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>`;

// ---------- List / Grid icons ----------
const KEY = "synx.mode";
const modeNow = () => (localStorage.getItem(KEY) === "grid" ? "grid" : "list");
const ICON_GRID = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/></svg>';
const ICON_LIST = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
function modeToggle() {
  let t = document.getElementById("modetoggle");
  if (!t) {
    t = document.createElement("div");
    t.id = "modetoggle";
    t.innerHTML = `<button type="button" data-mode="grid" aria-label="Grid view" title="Grid">${ICON_GRID}</button><button type="button" data-mode="list" aria-label="List view" title="List">${ICON_LIST}</button>`;
    // app.js handles the click on the Files page (it re-draws the page). This only remembers the choice here.
    t.addEventListener("click", e => {
      const b = e.target.closest("button[data-mode]");
      if (!b) return;
      localStorage.setItem(KEY, b.dataset.mode);
      refreshModes();
    });
  }
  t.querySelectorAll("button[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === modeNow()));
  return t;
}
function refreshModes() { tagDrivePage(); tagFilesPage(); }

// Files page and Trash page: add thumbnail slots to the rows and cards that have a file the app knows about.
// Rows and cards are only marked here; nothing is downloaded until a thumbnail scrolls into view.
function tagFilesPage() {
  const h = location.hash;
  if (!(h.startsWith("#/files") || h.startsWith("#/trash"))) return;
  if (h.startsWith("#/files")) {
    const head = view.querySelector(".head");
    if (head) {
      const t = modeToggle();
      if (t.parentNode !== head) head.appendChild(t);
    }
  }
  view.querySelectorAll("[data-pick][data-id]").forEach(el => {
    const f = snapById.get(String(el.dataset.id));
    if (!f || !isThumb(f)) return;
    if (el.classList.contains("gcard")) {
      const t = el.querySelector(".gthumb");
      if (t && !t.dataset.thumb) t.dataset.thumb = String(f.id);
    } else {
      const nm = el.querySelector(".nm");
      if (nm && !nm.querySelector("[data-thumb]")) {
        const s = document.createElement("span");
        s.className = "lthumb";
        s.dataset.thumb = String(f.id);
        s.innerHTML = icon;
        nm.insertBefore(s, nm.firstChild);
      }
    }
  });
  watchThumbs(view);
}

// ---------- drive pages: selection, thumbnails, List / Grid ----------
const driveKey = () => { const m = /^#\/drive\/(.+)$/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };

async function tagDrivePage() {
  const k = driveKey();
  if (!k) return;
  const table = view.querySelector("table.tall");
  if (!table) return;

  // The bar above the list (filled in by app.js when files are selected), and the List / Grid icons at the
  // right of the title row. These do not need the file data, so they appear with the table, straight away.
  if (!document.getElementById("selbar")) {
    const bar = document.createElement("div");
    bar.id = "selbar";
    bar.className = "selbar-empty";
    table.parentNode.insertBefore(bar, table);
  }
  const head = view.querySelector(".head");
  if (head) {
    const t = modeToggle();
    if (t.parentNode !== head) head.appendChild(t);
  }

  // List rows: selectable
  table.querySelectorAll("tbody tr").forEach(tr => {
    if (tr.hasAttribute("data-pick")) return;
    const b = tr.querySelector("button[data-dl]");
    if (!b) return;
    tr.setAttribute("data-pick", "1");
    tr.setAttribute("data-id", b.dataset.dl);
  });
  tagFilesPage();
  watchThumbs(table);

  // Thumbnails and the grid need the file data. Only these wait for it.
  const data = await overviewData().catch(() => null);
  if (!data || driveKey() !== k) return;
  let gw = document.getElementById("gridwrap");
  if (modeNow() === "grid") {
    const files = data.files.filter(f => (f.acc === k || f.parts?.some(p => p.acc === k)));
    const key = k + "|" + files.length;
    if (!gw || gw.dataset.key !== key) {
      if (!gw) { gw = document.createElement("div"); gw.id = "gridwrap"; table.parentNode.insertBefore(gw, table); }
      gw.dataset.key = key;
      gw.innerHTML = files.map(f => {
        const thumb = isThumb(f);
        return `<div class="gcard" data-pick="1" data-id="${esc(f.id)}"><div class="gthumb" ${thumb ? `data-thumb="${esc(f.id)}"` : ""}>${icon}</div><div class="gname">${esc(f.name)}${f.ext ? "." + esc(f.ext) : ""}</div><div class="gmeta">${esc(f.size)} · ${ago(f.modified)}</div></div>`;
      }).join("") || `<div class="empty">No files in this drive.</div>`;
    }
    gw.hidden = false;
    table.style.display = "none";
    watchThumbs(gw);
  } else {
    if (gw) gw.hidden = true;
    table.style.display = "";
  }
}

// Runs after every change app.js makes to the page, and after its own changes. Opening a drive can make thousands
// of changes in a row, so the work is batched: one pass per animation frame, not one per change. Each pass checks
// what is already there first, so it settles without looping.
let passQueued = false;
function runPass() { passQueued = false; tagDrivePage(); tagFilesPage(); }
function queuePass() { if (!passQueued) { passQueued = true; requestAnimationFrame(runPass); } }
new MutationObserver(queuePass).observe(view, { childList: true, subtree: true });
addEventListener("hashchange", () => setTimeout(queuePass, 0));

// ---------- double-click and double-tap: play video and audio ----------
// Runs first (capture phase). Other files keep their normal double-click (the preview window).
document.addEventListener("dblclick", e => {
  const row = e.target.closest(PICKS);
  if (!row || e.target.closest("button,a,input,label")) return;
  const f = snapById.get(row.dataset.id);
  if (!f || !playable(extOf(f))) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  playFile(f);
}, true);

let lastTap = null;
document.addEventListener("pointerup", e => {
  if (e.pointerType !== "touch") return;
  const row = e.target.closest(PICKS);
  if (!row || e.target.closest("button,a,input,label")) { lastTap = null; return; }
  const f = snapById.get(row.dataset.id);
  if (!f || !playable(extOf(f))) return;
  const now = performance.now();
  if (lastTap && lastTap.id === row.dataset.id && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
    lastTap = null;
    e.stopImmediatePropagation();
    playFile(f);
  } else lastTap = { id: row.dataset.id, t: now, x: e.clientX, y: e.clientY };
}, true);

// ---------- the file right-click menu ----------
// app.js builds the menu. Here it is adjusted as it opens: Preview is removed, "Move to Trash" is shown as
// "Delete" (the same action as the classic page's Delete), and Play is added for video and audio.
let ctxId = null;
document.addEventListener("contextmenu", e => {
  const row = e.target.closest(PICKS);
  ctxId = row ? row.dataset.id : null;
}, true);
new MutationObserver(muts => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (!(n instanceof HTMLElement) || !n.classList.contains("ctx")) continue;
    const labels = [...n.querySelectorAll("button")].map(b => b.textContent.trim());
    if (labels.includes("Move to Trash")) {
      for (const b of n.querySelectorAll("button[data-ci]")) {
        const t = b.textContent.trim();
        if (t === "Preview") b.remove();
        else if (t === "Move to Trash") b.textContent = "Delete";
      }
    }
    const f = ctxId && snapById.get(ctxId);
    if (!f || !playable(extOf(f))) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.dataset.play = "1";
    b.textContent = "Play";
    n.insertBefore(b, n.firstChild);
    n.addEventListener("click", e => {
      if (!e.target.closest("button[data-play]")) return;
      e.stopImmediatePropagation();
      n.remove();
      playFile(f);
    }, true);
  }
}).observe(document.body, { childList: true });

// ---------- right-click on a drive card ----------
let menu = null;
const closeMenu = () => { menu?.remove(); menu = null; };
function openMenu(x, y, items) {
  closeMenu();
  menu = document.createElement("div");
  menu.className = "ctx";
  menu.setAttribute("role", "menu");
  menu.innerHTML = items.map((it, i) => `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? "danger" : ""}">${esc(it.label)}</button>`).join("");
  document.body.appendChild(menu);
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  menu.addEventListener("click", e => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    const it = items[+b.dataset.i];
    closeMenu();
    it.run();
  });
}
addEventListener("pointerdown", e => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
addEventListener("scroll", closeMenu, true);
addEventListener("resize", closeMenu);
addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });

function showProps(title, rows) {
  $("#pvTitle").textContent = title;
  $("#pvBody").innerHTML = `<table class="props">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`;
  $("#pvm").hidden = false;
}

document.addEventListener("contextmenu", async e => {
  const row = e.target.closest("#view tr.go[data-go]");
  if (!row) return;
  const m = /^#\/drive\/(.+)$/.exec(row.dataset.go);
  if (!m) return; // not a drive row: leave it to app.js
  e.preventDefault();
  e.stopImmediatePropagation();
  const k = decodeURIComponent(m[1]);
  let d;
  try { d = await overviewData(); } catch (err) { alert(err.message); return; }
  const acc = d.accounts.find(a => a.k === k);
  if (!acc) return;
  const list = d.files.filter(f => f.acc === k || f.parts?.some(p => p.acc === k));
  openMenu(e.clientX, e.clientY, [
    {
      label: `Download entire drive (${list.length})`,
      run: async () => {
        for (const f of list) {
          try { await download(f, () => {}); }
          catch (x) { if (x.name !== "AbortError") { alert(x.message); return; } }
        }
      },
    },
    {
      label: "Properties",
      run: () => showProps(acc.n, [
        ["Name", acc.n],
        ["Files", String(list.length)],
        ["Used", `${acc.u.toFixed(2)} GB of ${Math.round(acc.limit)} GB`],
        ["Storage", "Google Drive account"],
      ]),
    },
  ]);
}, true);
