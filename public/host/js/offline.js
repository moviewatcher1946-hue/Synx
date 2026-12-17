// Keep files offline on this device.
// Each saved file is encrypted with a key that is created on this device and cannot be exported, so a saved copy can
// only be read by this browser on this device. Nothing here is sent to any server or other app.
import { fetchBlob } from "./drive.js";
import { api } from "./api.js";

const DB = "synx-offline";
const MIME = {
  pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", flac: "audio/flac",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  cbz: "application/vnd.comicbook+zip", txt: "text/plain", md: "text/plain", csv: "text/csv", json: "application/json",
};
const mimeOf = f => MIME[String(f.ext || "").toLowerCase()] || "application/octet-stream";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = b => b >= 2 ** 30 ? (b / 2 ** 30).toFixed(2) + " GB" : b >= 2 ** 20 ? (b / 2 ** 20).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
const when = t => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// ---------- storage (IndexedDB, this origin only) ----------
let dbp = null;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("keys"); r.result.createObjectStore("files"); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

// One AES-GCM key for this device. extractable: false means the key bytes can never be read by any script or app.
let keyp = null;
function key() {
  return keyp ||= (async () => {
    const saved = await tx("keys", "readonly", s => s.get("main"));
    if (saved) return saved;
    const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await tx("keys", "readwrite", s => s.put(k, "main"));
    return k;
  })();
}

async function keep(file) {
  const mime = mimeOf(file);
  const blob = await fetchBlob(file, mime);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), await blob.arrayBuffer());
  await tx("files", "readwrite", s => s.put({
    iv, data, mime, name: file.name, ext: file.ext || "", bytes: blob.size, acc: file.acc, savedAt: Date.now(),
  }, String(file.id)));
}

async function openSaved(id) {
  const rec = await tx("files", "readonly", s => s.get(String(id)));
  if (!rec) throw new Error("This file isn't saved on this device.");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv }, await key(), rec.data);
  return { blob: new Blob([plain], { type: rec.mime }), rec };
}

async function listSaved() {
  const rows = await tx("files", "readonly", s => s.getAll());
  return rows.map(({ data, iv, ...meta }, i) => ({ ...meta, id: rowIds[i] })).sort((a, b) => b.savedAt - a.savedAt);
}
// Keys of the store, read in the same order as the rows above.
let rowIds = [];
async function savedIds() {
  const d = await db();
  return new Promise((res, rej) => {
    const req = d.transaction("files", "readonly").objectStore("files").getAllKeys();
    req.onsuccess = () => res(req.result.map(String));
    req.onerror = () => rej(req.error);
  });
}
async function listWithIds() {
  const d = await db();
  const ids = await savedIds();
  const rows = await tx("files", "readonly", s => s.getAll());
  return rows.map((r, i) => ({ id: ids[i], name: r.name, ext: r.ext, mime: r.mime, bytes: r.bytes, savedAt: r.savedAt })).sort((a, b) => b.savedAt - a.savedAt);
}

async function removeSaved(id) { await tx("files", "readwrite", s => s.delete(String(id))); }
async function wipeAll() {
  await tx("files", "readwrite", s => s.clear());
  await tx("keys", "readwrite", s => s.clear());
  keyp = null;
}

// Asks the browser to keep this data when space runs low. The browser may still refuse.
async function keepPersistent() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}
async function usage() {
  const e = (await navigator.storage?.estimate?.()) || {};
  return { used: e.usage || 0, quota: e.quota || 0 };
}

// ---------- the Offline page ----------
const view = () => document.getElementById("view");
const tray = () => document.getElementById("tray");
function status(text) {
  const t = tray();
  t.hidden = false;
  t.textContent = text;
  if (!text) t.hidden = true;
}

async function showLibrary() {
  const v = view();
  if (!v || v.querySelector("#offRows")) return;
  v.innerHTML = `<div class="head"><div><h1>Offline</h1><p>Files kept on this device. They are encrypted here and can only be opened in this browser on this device.</p></div></div>
    <div class="hint" id="offMeter">Loading…</div>
    <table class="tall"><thead><tr><th>File</th><th>Size</th><th>Saved</th><th></th></tr></thead><tbody id="offRows"></tbody></table>
    <p><button class="btn ghost" id="offWipe" type="button">Delete all saved files</button></p>`;
  const rows = await listWithIds().catch(() => []);
  const u = await usage();
  const saved = rows.reduce((s, r) => s + (r.bytes || 0), 0);
  const meter = document.getElementById("offMeter");
  if (meter) meter.textContent = `${rows.length} saved · ${fmt(saved)} on this device · browser space used ${fmt(u.used)} of ${fmt(u.quota)}`;
  const body = document.getElementById("offRows");
  if (!body) return;
  body.innerHTML = rows.length ? rows.map(r => `<tr data-id="${esc(r.id)}"><td class="nm"><span class="t">${esc(r.name)}${r.ext ? "." + esc(r.ext) : ""}</span></td><td>${fmt(r.bytes || 0)}</td><td>${when(r.savedAt)}</td><td class="acts"><button class="btn sm" data-open type="button">Open</button> <button class="btn sm ghost" data-rm type="button">Remove</button></td></tr>`).join("")
    : `<tr><td colspan="4">Nothing is saved yet. Open a drive and press Keep offline.</td></tr>`;
}

async function showSaved(id) {
  try {
    const { blob, rec } = await openSaved(id);
    const url = URL.createObjectURL(blob);
    const t = rec.mime;
    let html;
    if (t.startsWith("image/")) html = `<img class="pvimg" src="${url}" alt="">`;
    else if (t === "application/pdf") html = `<iframe class="pvframe" src="${url}"></iframe>`;
    else if (t.startsWith("video/")) html = `<video class="pvimg" src="${url}" controls playsinline></video>`;
    else if (t.startsWith("audio/")) html = `<audio src="${url}" controls></audio>`;
    else if (t.startsWith("text/") || t === "application/json") html = `<pre class="pvtxt">${esc(await blob.slice(0, 512 * 1024).text())}</pre>`;
    else html = `<p class="pvnote">No preview for this type.</p><a class="btn" href="${url}" download="${esc(rec.name)}${rec.ext ? "." + esc(rec.ext) : ""}">Save file</a>`;
    document.getElementById("pvTitle").textContent = rec.name + (rec.ext ? "." + rec.ext : "");
    document.getElementById("pvBody").innerHTML = html;
    document.getElementById("pvm").hidden = false;
    const close = () => { URL.revokeObjectURL(url); document.getElementById("pvClose").removeEventListener("click", close); };
    document.getElementById("pvClose").addEventListener("click", close);
  } catch (e) { status(e.message); }
}

// Clicks on the Offline page.
document.addEventListener("click", async e => {
  const row = e.target.closest?.("#offRows tr[data-id]");
  if (e.target.closest?.("#offWipe")) {
    if (!confirm("Delete every file saved on this device? This cannot be undone.")) return;
    await wipeAll().catch(err => status(err.message));
    status("");
    document.getElementById("offRows") && (view().innerHTML = "", await showLibrary());
    return;
  }
  if (!row) return;
  if (e.target.closest("[data-rm]")) {
    await removeSaved(row.dataset.id).catch(err => status(err.message));
    row.remove();
    return;
  }
  if (e.target.closest("[data-open]")) showSaved(row.dataset.id);
});

// ---------- Keep a whole drive offline ----------
async function keepDrive(k) {
  const data = await api.overview();
  const files = data.files.filter(f => f.acc === k || f.parts?.some(p => p.acc === k));
  const total = files.reduce((s, f) => s + (f.bytes || 0), 0);
  if (!confirm(`Keep ${files.length} file${files.length === 1 ? "" : "s"} (${fmt(total)}) on this device?`)) return;
  await keepPersistent();
  const already = new Set(await savedIds());
  let n = 0;
  for (const f of files) {
    if (already.has(String(f.id))) continue;
    status(`Saving ${++n} of ${files.length}: ${f.name}${f.ext ? "." + f.ext : ""}`);
    try { await keep(f); } catch (err) { console.error(err); }
  }
  status(`Saved ${n} new file${n === 1 ? "" : "s"}. Open Offline to see them.`);
  setTimeout(() => status(""), 4000);
}

// ---------- buttons: sidebar "Offline" and "Keep offline" on a drive page ----------
const ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a8 8 0 0 1 16 0v6H4z"/><path d="M9 19v2M15 19v2"/></svg>';
function addButtons() {
  const up = document.getElementById("s-up");
  if (up && !document.getElementById("s-offline")) {
    const b = document.createElement("button");
    b.className = "nav";
    b.id = "s-offline";
    b.type = "button";
    b.innerHTML = `${ICON}<span>Offline</span>`;
    up.parentNode.insertBefore(b, up.nextSibling);
  }
  const m = /^#\/drive\/(.+)$/.exec(location.hash);
  const head = document.querySelector("#view .head");
  if (m && head && !document.getElementById("b-keep")) {
    const b = document.createElement("button");
    b.className = "btn";
    b.id = "b-keep";
    b.type = "button";
    b.textContent = "Keep offline";
    b.addEventListener("click", () => keepDrive(decodeURIComponent(m[1])).catch(err => alert(err.message)));
    head.appendChild(b);
  }
  if (location.hash === "#/offline" && !document.getElementById("offRows")) showLibrary();
}

let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; addButtons(); });
}).observe(document.body, { childList: true, subtree: true });

document.addEventListener("click", e => {
  if (!e.target.closest?.("#s-offline")) return;
  document.getElementById("side")?.classList.remove("open");
  location.hash = "#/offline";
});
addEventListener("hashchange", () => { if (location.hash === "#/offline") showLibrary(); });

// With no connection on the dashboard's front page, open the saved files instead.
if (!navigator.onLine && (location.hash === "" || location.hash === "#/")) location.hash = "#/offline";
addButtons();
