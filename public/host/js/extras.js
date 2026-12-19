// Synx host dashboard extras: offline Cache, Recently opened / Recently added, a phone tab bar, and folder caching.
// app.js is NOT edited. This file watches the page instead:
//  - it reads the overview data as app.js loads it (it wraps api.overview, so there is no extra network call),
//  - it adds buttons to what app.js draws into #view and #side, and puts them back after every redraw.
// It must load BEFORE app.js (see index.html), so it is in place for app.js's first api.overview() call.
import { api } from "../../js/api.js";
import { fetchBlob } from "../../js/drive.js";
import { openPreview } from "../../js/preview.js";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (d, n = 18) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const P = {
  home: '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  up: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  dl: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  ok: '<path d="M5 12l5 5 9-10"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
};

// No limit is set by Synx. The browser still caps how much it stores for this site, and a copy that does not fit is refused.
const MB = 1024 * 1024;
const CACHE_NAME = "synx-offline-v1", IDX_KEY = "synx.cache.index", OPEN_KEY = "synx.recent.opened";
const PLAYABLE = /^(mp4|mov|mkv|avi|webm|m4v|wmv|flv|mpg|mpeg|3gp|mp3|wav|m4a|flac|ogg|aac|wma|opus)$/i;
const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", txt: "text/plain", md: "text/plain", json: "application/json", csv: "text/csv", mp4: "video/mp4", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", zip: "application/zip" };
const phone = matchMedia("(max-width:900px)");

const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const fmt = b => b <= 0 ? "0 MB" : b >= MB ? `${(b / MB).toFixed(b >= 10 * MB ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const nameOf = f => `${f.name}${f.ext ? "." + f.ext : ""}`;
const urlOf = id => `/__synx_cache__/${encodeURIComponent(id)}`;
function ago(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = s / 60; if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60; if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24; if (d < 30) return `${Math.floor(d)}d ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// ---------- data: read from api.overview, no extra request ----------
let data = null, byIdMap = new Map();
const byId = id => byIdMap.get(String(id));
const take = d => { data = d; byIdMap = new Map((d.files || []).map(f => [String(f.id), f])); schedule(); };
const origOverview = api.overview;
api.overview = async function (...a) {
  const d = await origOverview.apply(this, a);
  try { take(d); } catch (e) { console.warn("extras:", e); } // never let this file break app.js
  return d;
};
// Safety net: if app.js somehow asked for the data before this file loaded, ask once.
setTimeout(() => { if (!data) origOverview.call(api).then(take).catch(() => {}); }, 4000);
const accName = k => (data?.accounts || []).find(a => a.k === k)?.n || k || "";

// ---------- toast ----------
let toastEl = null, toastT = 0;
function say(msg, bad, sticky) {
  toastEl?.remove();
  toastEl = document.createElement("div");
  toastEl.className = "xt" + (bad ? " bad" : "");
  toastEl.setAttribute("role", "status");
  toastEl.textContent = msg;
  document.body.appendChild(toastEl);
  clearTimeout(toastT);
  if (!sticky) toastT = setTimeout(() => { toastEl?.remove(); toastEl = null; }, bad ? 5200 : 3200);
}

// ---------- offline cache ----------
// Copies live in the browser's Cache Storage; the list (name, size, time) is in localStorage. Classic Synx and
// offline.js use the same cache and list, so the list is re-read from storage before every change (never a stale copy).
let index = read(IDX_KEY, {});
const sync = () => { index = read(IDX_KEY, {}); };
const used = () => Object.values(index).reduce((s, e) => s + (+e.b || 0), 0);
const isCached = id => !!index[String(id)];
const busy = new Set();
const sizeOf = f => {
  if (f.bytes != null && Number.isFinite(+f.bytes)) return +f.bytes;
  if (f.parts?.length && f.parts.every(p => p.bytes != null && Number.isFinite(+p.bytes))) return f.parts.reduce((s, p) => s + (+p.bytes), 0);
  return NaN;
};
const persist = () => write(IDX_KEY, index);

async function uncache(id) {
  sync();
  try { const c = await caches.open(CACHE_NAME); await c.delete(urlOf(id)); } catch {}
  delete index[id]; persist(); refreshUI();
}
async function clearAll() {
  try { await caches.delete(CACHE_NAME); } catch {}
  index = {}; persist(); refreshUI();
}
// Caches one file. Returns { ok, size } or { err, full?, fatal? }. It never shows a message itself.
async function cacheOne(f) {
  const id = String(f.id);
  sync();
  if (busy.has(id)) return { err: "Already caching that file." };
  if (!("caches" in window)) return { err: "This browser can't keep an offline cache.", fatal: true };
  const size = sizeOf(f);
  if (!Number.isFinite(size)) return { err: `The size of ${nameOf(f)} is not known yet. Refresh and try again.` };
  busy.add(id); schedule();
  try {
    const type = MIME[String(f.ext || "").toLowerCase()] || "application/octet-stream";
    const blob = await fetchBlob(f, type);
    const c = await caches.open(CACHE_NAME);
    await c.put(urlOf(id), new Response(blob, { headers: { "Content-Type": type, "Content-Length": String(blob.size) } }));
    sync();
    index[id] = { n: nameOf(f), b: blob.size, t: Date.now(), x: f.ext, a: f.acc };
    if (!persist()) { delete index[id]; await c.delete(urlOf(id)); throw new Error("Could not save the cache list on this device."); }
    return { ok: true, size: blob.size };
  } catch (e) {
    // The browser refuses when its own storage for this site is full. Say so plainly.
    const full = /quota|storage|space/i.test(String(e?.name || "") + String(e?.message || ""));
    return { err: full ? `This browser has no room left for ${nameOf(f)}. Remove something from Offline cache first.` : (e?.message || `Could not cache ${nameOf(f)}.`), full };
  } finally {
    busy.delete(id); refreshUI();
  }
}
// Cache or un-cache everything that is selected: if every selected file is cached it removes them, otherwise it caches the rest.
async function cacheSelected() {
  const files = selectedFiles();
  if (!files.length) return say("Select a file first.", true);
  sync();
  if (files.every(f => isCached(f.id))) {
    for (const f of files) await uncache(String(f.id));
    return say(files.length === 1 ? `Removed ${nameOf(files[0])} from the offline cache.` : `Removed ${files.length} files from the offline cache.`);
  }
  const todo = files.filter(f => !isCached(f.id));
  let ok = 0, bytes = 0, firstErr = "";
  for (let i = 0; i < todo.length; i++) {
    say(`Caching ${todo.length > 1 ? `${i + 1} of ${todo.length}: ` : ""}${nameOf(todo[i])}…`, false, true);
    const r = await cacheOne(todo[i]);
    if (r.ok) { ok++; bytes += r.size; } else { firstErr = firstErr || r.err; if (r.full || r.fatal) break; }
  }
  if (ok && !firstErr) say(ok === 1 ? `Cached ${nameOf(todo[0])} (${fmt(bytes)}).` : `Cached ${ok} files (${fmt(bytes)}).`);
  else if (ok) say(`Cached ${ok} of ${todo.length}. ${firstErr}`, true);
  else say(firstErr || "Nothing was cached.", true);
}
async function saveCopy(id) {
  sync();
  const e = index[id]; if (!e) return;
  try {
    const c = await caches.open(CACHE_NAME), r = await c.match(urlOf(id));
    if (!r) { delete index[id]; persist(); refreshUI(); return say("That cached copy is gone.", true); }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a"); a.href = url; a.download = e.n; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) { say(err?.message || "Could not open the cached copy.", true); }
}
// Makes the list match what is really stored, and drops anything that is not on the list.
async function prune() {
  if (!("caches" in window)) return;
  sync();
  try {
    const c = await caches.open(CACHE_NAME), keys = await c.keys();
    const want = new Set(Object.keys(index).map(urlOf)), have = new Set();
    for (const r of keys) { const p = new URL(r.url).pathname; if (want.has(p)) have.add(p); else await c.delete(r); }
    let changed = false;
    for (const id of Object.keys(index)) if (!have.has(urlOf(id))) { delete index[id]; changed = true; }
    if (changed) persist();
    refreshUI();
  } catch {}
}

// ---------- folders: a Cache button on each folder keeps every file inside it, subfolders included ----------
// A button, not a selection: on a phone a tap on a folder opens it, so folders cannot be selected that way.
const folderFiles = p => data ? data.files.filter(f => (f.path || "") === p || (f.path || "").startsWith(p + "/")) : [];
const folderLabel = p => p.split("/").pop() || p;
let folderBusy = false;
async function cacheFolder(p) {
  if (folderBusy) return say("Already caching a folder. Wait for it to finish.", true);
  const all = folderFiles(p), name = folderLabel(p);
  if (!all.length) return say(`${name} has no files to cache.`, true);
  sync();
  if (all.every(f => isCached(f.id))) {
    for (const f of all) await uncache(String(f.id));
    return say(`Removed ${all.length} file${all.length === 1 ? "" : "s"} in ${name} from the offline cache.`);
  }
  const todo = all.filter(f => !isCached(f.id));
  let ok = 0, bytes = 0, firstErr = "";
  folderBusy = true; paintFolders();
  try {
    for (let i = 0; i < todo.length; i++) {
      say(`Caching ${name}: ${i + 1} of ${todo.length}…`, false, true);
      const r = await cacheOne(todo[i]);
      if (r.ok) { ok++; bytes += r.size; } else { firstErr = firstErr || r.err; if (r.full || r.fatal) break; }
    }
  } finally { folderBusy = false; paintFolders(); }
  if (!firstErr) say(`Cached ${name}: ${ok} file${ok === 1 ? "" : "s"} (${fmt(bytes)}).`);
  else say(`Cached ${ok} of ${todo.length} in ${name}. ${firstErr}`, true);
}
function paintFolders() {
  $$("#view [data-folder]").forEach(el => {
    const p = el.dataset.folder;
    const host = el.matches("tr") ? el.querySelector(".nm") : el;
    if (!host) return;
    const all = folderFiles(p);
    const done = all.length > 0 && all.every(f => isCached(f.id));
    const some = !done && all.some(f => isCached(f.id));
    const sig = `${done}${some}${folderBusy}`;
    const label = folderBusy ? "Caching…" : done ? "Cached" : some ? "Partly" : "Cache";
    const title = done ? "Remove the offline copies of everything in this folder" : "Keep a copy of every file in this folder, subfolders included";
    let b = host.querySelector(":scope > .fcbtn");
    if (b && b.dataset.sig === sig) return;
    const html = `<button type="button" class="btn o sm fcbtn${done ? " on" : ""}" data-fcache="${esc(p)}" data-sig="${sig}" title="${esc(title)}"${folderBusy ? " disabled" : ""}>${label}</button>`;
    if (b) b.outerHTML = html; else host.insertAdjacentHTML("beforeend", html);
  });
}

// ---------- selection (read from the page: app.js marks selected rows and cards with .picked) ----------
const selectedFiles = () => $$("#view tr.picked[data-id], #view .gcard.picked[data-id]").map(el => byId(el.dataset.id)).filter(Boolean);
function trackSelected() { selectedFiles().forEach(track); }

// ---------- recently opened ----------
function track(f) {
  if (!f || f.id == null) return;
  const id = String(f.id);
  const L = read(OPEN_KEY, []).filter(x => x.id !== id);
  L.unshift({ id, t: Date.now() });
  write(OPEN_KEY, L.slice(0, 20));
  schedule();
}
let want = null;
function openFile(f) {
  want = f;
  if (PLAYABLE.test(String(f.ext || ""))) {
    // Same note app.js shows for video and audio.
    $("#pvTitle").textContent = nameOf(f);
    $("#pvBody").innerHTML = '<p class="pvnote">Video and audio play in classic Synx for now. <a href="/classic">Open classic Synx →</a></p>';
    $("#pvm").hidden = false;
    return;
  }
  openPreview(f);
}
// A file counts as opened when the preview window shows it (double-tap, Preview in the menu, or a Recent card).
{
  const pvm = $("#pvm"), pvt = $("#pvTitle");
  let last = "";
  const onPv = () => {
    if (pvm.hidden) { last = ""; return; }
    const t = (pvt.textContent || "").trim();
    if (!t || !data || t === last) return;
    const cand = data.files.filter(f => nameOf(f) === t);
    if (!cand.length) return;
    last = t;
    const picked = new Set($$("#view .picked").map(x => x.dataset.id));
    track((want && nameOf(want) === t && want) || cand.find(f => picked.has(String(f.id))) || cand[0]);
    want = null;
  };
  if (pvm && pvt) {
    new MutationObserver(onPv).observe(pvm, { attributes: true, attributeFilter: ["hidden"] });
    new MutationObserver(onPv).observe(pvt, { childList: true, characterData: true, subtree: true });
  }
}

// ---------- painting: runs after every redraw ----------
let q = 0;
function schedule() { if (q) return; q = requestAnimationFrame(() => { q = 0; try { paintAll(); } catch (e) { console.warn("extras:", e); } }); }
function refreshUI() { sync(); schedule(); renderPanel(); }
const selObs = new MutationObserver(() => { try { paintSel(); } catch {} });

function paintAll() {
  sync();
  paintRecent(); paintSide(); paintTabs(); paintHints(); paintTags(); paintFolders();
  selObs.disconnect();
  const sb = $("#selbar");
  if (sb) { selObs.observe(sb, { childList: true }); paintSel(); }
}

// "Cache" button in the selection bar (Download, Move to Trash, Cache, Clear). It is redrawn by app.js on every selection change.
function paintSel() {
  const bar = $("#selbar");
  if (!bar || !bar.classList.contains("selbar") || location.hash.startsWith("#/trash")) return;
  let b = bar.querySelector("[data-xsel]");
  if (!b) {
    const clear = bar.querySelector('[data-selact="clear"]'); if (!clear) return;
    clear.insertAdjacentHTML("beforebegin", '<button class="btn o sm" data-xsel type="button"></button>');
    b = bar.querySelector("[data-xsel]");
  }
  const files = selectedFiles(), all = files.length > 0 && files.every(f => isCached(f.id));
  b.textContent = busy.size ? "Caching…" : all ? "Uncache" : "Cache";
  b.disabled = busy.size > 0;
  b.title = all ? "Remove the offline copies" : "Keep an offline copy on this device";
}
// Long-press or right-click menu on a file: add "Cache offline" after Download.
new MutationObserver(ms => {
  for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList?.contains("ctx")) decorateCtx(n);
}).observe(document.body, { childList: true });
function decorateCtx(ctx) {
  if (location.hash.startsWith("#/trash")) return;
  const btns = [...ctx.querySelectorAll("button")], labels = btns.map(b => b.textContent.trim());
  const fileMenu = labels.includes("Preview") || labels.some(t => /^Download \d+ files$/.test(t));
  const files = selectedFiles();
  if (!fileMenu || !files.length) return;
  const dl = btns.find(b => /^Download/.test(b.textContent.trim())); if (!dl) return;
  const all = files.every(f => isCached(f.id));
  dl.insertAdjacentHTML("afterend", `<button type="button" role="menuitem" data-xctx>${all ? "Remove from offline cache" : "Cache offline"}</button>`);
  const r = ctx.getBoundingClientRect(); // the menu got taller: keep it on screen
  if (r.bottom > innerHeight - 8) ctx.style.top = Math.max(8, innerHeight - r.height - 8) + "px";
}
// "Cached" tag on files that have an offline copy.
function paintTags() {
  $$("#view .xtag").forEach(x => x.remove());
  const ids = Object.keys(index);
  if (!ids.length || location.hash.startsWith("#/trash")) return;
  for (const id of ids) for (const el of $$(`#view [data-id="${CSS.escape(id)}"]`)) {
    const host = el.querySelector(".ls, .gmeta"); if (host) host.insertAdjacentHTML("beforeend", ' <span class="xtag">Cached</span>');
  }
}
// Wording for phones (the page text talks about double-click and right-click).
function paintHints() {
  if (!phone.matches) return;
  $$("#view p.sub2").forEach(p => { if (/double-click/.test(p.textContent)) p.textContent = "Tap a file to select it. Double-tap to preview. Hold for more options."; });
}

// ---------- Recently opened / Recently added (Overview page) ----------
let recentSeen = "", addedFor = null, addedList = [];
function rcard(f, i, when) {
  const ext = String(f.ext || "").toUpperCase().slice(0, 4) || "FILE";
  return `<button type="button" class="rc" data-open="${esc(f.id)}" style="--i:${i}"><span class="rc-ic">${esc(ext)}</span><span class="rc-t"><b title="${esc(nameOf(f))}">${esc(nameOf(f))}</b><span>${esc(f.size)} · ${esc(accName(f.acc))}</span></span><span class="rc-m"><span>${esc(when)}</span>${isCached(f.id) ? '<i class="rc-ok">Cached</i>' : ""}</span></button>`;
}
function paintRecent() {
  const banner = $("#view .banner");
  let sec = $("#recentSec");
  if (!banner || !data) { sec?.remove(); return; }
  const opened = read(OPEN_KEY, []).map(x => ({ f: byId(x.id), t: x.t })).filter(x => x.f).slice(0, 10);
  if (addedFor !== data) { addedFor = data; addedList = data.files.filter(f => f.modified).slice().sort((a, b) => String(b.modified).localeCompare(String(a.modified))).slice(0, 12); }
  if (!opened.length && !addedList.length) { sec?.remove(); return; }
  const sig = [opened.map(x => x.f.id + ":" + isCached(x.f.id)).join(), addedList.map(f => f.id + ":" + isCached(f.id)).join()].join("|");
  if (!sec) { sec = document.createElement("section"); sec.id = "recentSec"; sec.className = "rs"; sec.setAttribute("aria-label", "Recent files"); banner.after(sec); }
  const animate = sig !== recentSeen; recentSeen = sig; // the cards slide in once, not on every redraw
  sec.classList.toggle("rs-anim", animate);
  if (sec.dataset.sig === sig) return;
  sec.dataset.sig = sig;
  let html = "";
  if (opened.length) html += `<div class="rs-row"><div class="rs-h"><h2>Recently opened</h2><span>${opened.length}</span></div><div class="rs-strip">${opened.map((x, i) => rcard(x.f, i, ago(x.t))).join("")}</div></div>`;
  html += `<div class="rs-row"><div class="rs-h"><h2>Recently added</h2><span>${addedList.length}</span></div><div class="rs-strip">${addedList.map((f, i) => rcard(f, i, ago(Date.parse(f.modified) || Date.now()))).join("")}</div></div>`;
  sec.innerHTML = html;
}

// ---------- sidebar entry ----------
function paintSide() {
  if (!$("#x-cache")) {
    const anchor = $("#s-fold") || $("#s-up"); if (!anchor) return;
    anchor.insertAdjacentHTML("afterend", `<button class="nav" id="x-cache" type="button">${ic(P.dl)}<span>Offline cache</span><em id="x-use"></em></button>`);
  }
  const u = $("#x-use"); if (u) u.textContent = `${fmt(used())} cached`;
}

// ---------- phone tab bar ----------
let tabbar = null;
function buildTabs() {
  tabbar = document.createElement("nav");
  tabbar.className = "tabbar"; tabbar.setAttribute("aria-label", "Sections");
  const T = [["#/", "Home", P.home], ["#/files", "Files", P.file], ["up", "Upload", P.up], ["cache", "Cache", P.dl], ["#/trash", "Trash", P.trash]];
  tabbar.innerHTML = T.map(([k, l, p]) => `<button type="button" data-t="${k}" class="${k === "up" ? "tb-up" : ""}" aria-label="${l}"><span class="ico">${ic(p, k === "up" ? 20 : 22)}</span><span class="lb">${l}</span></button>`).join("");
  document.body.appendChild(tabbar);
  tabbar.addEventListener("click", e => {
    const b = e.target.closest("button[data-t]"); if (!b) return;
    const k = b.dataset.t;
    try { navigator.vibrate?.(8); } catch {}
    if (k === "up") $("#pick")?.click();
    else if (k === "cache") openPanel();
    else location.hash = k;
  });
}
function paintTabs() {
  if (!tabbar) return;
  const h = location.hash || "#/";
  const on = h.startsWith("#/files") ? "#/files" : h.startsWith("#/trash") ? "#/trash" : "#/";
  tabbar.querySelectorAll("button[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === on));
}

// ---------- cache panel (a centered box on a computer, a bottom sheet on a phone) ----------
let panel = null;
function renderPanel() {
  if (!panel) return;
  sync();
  const u = used(), ids = Object.keys(index).sort((a, b) => index[b].t - index[a].t);
  const bar = panel.querySelector(".cxbar"); bar.hidden = true; // there is no fixed size to show a bar against
  panel.querySelector(".cxtxt").innerHTML = `<span>${esc(fmt(u))} used</span><span>No limit set by Synx</span>`;
  panel.querySelector(".cxlist").innerHTML = ids.length
    ? ids.map(id => {
        const e = index[id];
        return `<div class="cxi"><div class="cxn"><b title="${esc(e.n)}">${esc(e.n)}</b><em>${esc(fmt(e.b))} · ${esc(ago(e.t))}${e.a ? ` · ${esc(accName(e.a))}` : ""}</em></div><button class="btn o sm" type="button" data-save="${esc(id)}">Save</button><button class="btn o sm dng" type="button" data-rm="${esc(id)}">Remove</button></div>`;
      }).join("")
    : '<div class="cxe">Nothing cached yet. Select a file and tap Cache to keep a copy on this device.</div>';
  panel.querySelector("[data-clear]").hidden = !ids.length;
}
function closePanel() { panel?.remove(); panel = null; }
function openPanel() {
  if (panel) return;
  $("#side")?.classList.remove("open");
  panel = document.createElement("div");
  panel.className = "cxp"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-label", "Offline cache");
  panel.innerHTML = '<div class="cxbox"><div class="cxh"><h3>Offline cache</h3><button class="btn o sm" type="button" data-x>Close</button></div><div class="cxmeter"><div class="cxbar"><i></i></div><div class="cxtxt"></div></div><div class="cxlist"></div><div class="cxf"><span>Copies stay in this browser, on this device.</span><button class="btn o sm dng" type="button" data-clear>Clear all</button></div></div>';
  panel.addEventListener("click", async e => {
    if (e.target === panel || e.target.closest("[data-x]")) return closePanel();
    const s = e.target.closest("[data-save]"), r = e.target.closest("[data-rm]");
    if (s) return saveCopy(s.dataset.save);
    if (r) return uncache(r.dataset.rm);
    if (e.target.closest("[data-clear]")) { await clearAll(); say("Offline cache cleared."); }
  });
  document.body.appendChild(panel);
  renderPanel();
  panel.querySelector("[data-x]").focus();
}
addEventListener("keydown", e => { if (e.key === "Escape" && panel) closePanel(); });

// ---------- clicks ----------
// Tracking runs first (capture), so it still sees the click when app.js closes a menu.
document.addEventListener("click", e => {
  const t = e.target;
  if (t.closest?.('[data-selact="dl"]')) trackSelected();
  const cb = t.closest?.(".ctx button");
  if (cb && /^Download/.test(cb.textContent.trim())) trackSelected();
  const dl = t.closest?.("[data-dl]");
  if (dl) { const f = byId(dl.dataset.dl); if (f) track(f); }
}, true);
document.addEventListener("click", e => {
  const t = e.target;
  const fb = t.closest?.("[data-fcache]");
  if (fb) { cacheFolder(fb.dataset.fcache); return; }
  if (t.closest?.("[data-xsel]")) return void cacheSelected();
  if (t.closest?.("[data-xctx]")) { $(".ctx")?.remove(); return void cacheSelected(); }
  if (t.closest?.("#x-cache")) return void openPanel();
  const rc = t.closest?.("[data-open]");
  if (rc) { const f = byId(rc.dataset.open); if (f) openFile(f); return; }
  // A drive's own page has no row selection, so on a phone a tap on a file opens its preview.
  if (phone.matches && location.hash.startsWith("#/drive/")) {
    const tr = t.closest?.("#view tbody tr");
    if (tr && !t.closest("button,a,input,label")) {
      const id = tr.querySelector("[data-dl]")?.dataset.dl, f = id && byId(id);
      if (f) openFile(f);
    }
  }
});

buildTabs();
new MutationObserver(schedule).observe($("#view"), { childList: true });
new MutationObserver(schedule).observe($("#side"), { childList: true });
addEventListener("hashchange", schedule);
addEventListener("storage", refreshUI); // another tab changed the cache
phone.addEventListener?.("change", schedule);
prune();
schedule();
