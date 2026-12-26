// Synx dashboard laid out like Render's dashboard. Uses the existing Synx backend and Drive helpers.
import { api } from "../../js/api.js";
import { download, upload, createFolder } from "../../js/drive.js";
import { openPreview, initPreview } from "../../js/preview.js";
import { downloadFolder } from "../../js/folderzip.js";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (d, n = 18) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  drive: ic('<path d="M3 15l4-9h10l4 9z"/><path d="M3 15v4h18v-4"/>'),
  file: ic('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>'),
  folder: ic('<path d="M3 6h6l2 2h10v11H3z"/>'),
  grid: ic('<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>'),
  up: ic('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
  ext: ic('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>'),
  check: ic('<path d="M5 12l5 5 9-10"/>', 14), warn: ic('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>', 14),
  back: ic('<path d="M19 12H5M11 6l-6 6 6 6"/>', 14), info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.5"/>', 16),
  copy: ic('<rect x="9" y="9" width="11" height="11"/><path d="M5 15V4h11"/>', 16), plus: ic('<path d="M12 5v14M5 12h14"/>', 16),
  collapse: ic('<rect x="4" y="4" width="16" height="16"/><path d="M9 4v16"/>', 16), out: ic('<path d="M10 4H4v16h6M16 8l4 4-4 4M20 12H9"/>', 16),
  search: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 38),
  trash: ic('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 16),
};
let data = null, err = null, type = "All", term = "", dtab = "all", pal = false, collapsed = false, promoOff = false;
// Saved file order per folder: folder path -> [file ids]. Loaded from the server once per folder.
const orders = {};
let dragging = false;
const HOLD_MS = 500;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Selected files (by id). A left-click picks a file, Ctrl/Cmd-click adds one, Shift-click picks a range.
const sel = new Set();
let lastSel = null;
// Files are shown as a list (default) or as a grid of cards. The choice is remembered on this device.
let mode = localStorage.getItem("synx.mode") === "grid" ? "grid" : "list";
// Trash: loaded when the Trash page is opened, and when a file is moved there or restored.
let trashFiles = null, trashErr = null, trashBusy = false;
// Every selectable row or card carries these attributes.
const PICK = "[data-pick][data-id]";
// Videos and audio play in classic Synx for now; the preview window handles everything else.
const PLAYABLE = /^(mp4|mov|mkv|avi|webm|m4v|wmv|flv|mpg|mpeg|3gp|mp3|wav|m4a|flac|ogg|aac|wma|opus)$/i;

async function refresh() { try { data = await api.overview(); err = null; } catch (e) { err = e; data = null; } }
const gb = n => (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + " GB";
const ago = s => { if (!s) return "—"; const m = Math.max(1, Math.round((Date.now() - new Date(s)) / 6e4)); return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };
const find = id => data.files.find(f => String(f.id) === String(id));
// Finds a file in the drives or in Trash.
const findAny = id => find(id) || (trashFiles || []).find(f => String(f.id) === String(id));
const acct = k => data.accounts.find(a => a.k === k);
const accName = k => (acct(k) || {}).n || k;
const pct = a => a.u / (a.limit || 1);
const full = a => pct(a) >= 0.9;
const hashParts = () => (location.hash || "#/").slice(2).split("/");
const folderNow = h => decodeURIComponent((h ?? location.hash ?? "").replace(/^#\/files\/?/, ""));
const j = async (path, opts = {}) => {
  const r = await fetch(path, { credentials: "same-origin", cache: "no-store", ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || "Something went wrong. Try again.");
  return b;
};

function sideRoot(h) {
  const on = h.startsWith("#/files") ? "files" : h.startsWith("#/trash") ? "trash" : "home";
  return `<a class="nav ${on === "home" ? "on" : ""}" href="#/">${I.grid}<span>Overview</span></a><a class="nav ${on === "files" ? "on" : ""}" href="#/files">${I.file}<span>Files</span></a><a class="nav ${on === "trash" ? "on" : ""}" href="#/trash">${I.trash}<span>Trash</span></a>
  <h6>Manage</h6><button class="nav" id="s-up" type="button">${I.up}<span>Upload files</span></button><button class="nav" id="s-fold" type="button">${I.folder}<span>New folder</span></button>
  <h6>Links</h6><a class="nav" href="/classic">${I.ext}<span>Classic Synx</span></a>`;
}
function sideDrive(a) {
  return `<a class="back" href="#/">${I.back}Dashboard</a><div class="sname">${I.drive}<span class="t">${esc(a.n)}</span></div>
  <a class="nav on" href="#/drive/${encodeURIComponent(a.k)}">${I.file}<span>Files</span></a><button class="nav" data-ren="${esc(a.k)}" type="button">${I.gear}<span>Rename</span></button>
  <h6>Manage</h6><button class="nav" id="s-up" type="button">${I.up}<span>Upload files</span></button>`;
}
function side(h) {
  const p = hashParts();
  const a = p[0] === "drive" && data ? acct(decodeURIComponent(p[1] || "")) : null;
  $("#side").innerHTML = (a ? sideDrive(a) : sideRoot(h)) + '<div class="sp"></div>' +
    (promoOff ? "" : `<div class="promo"><div class="pt"><span>1 / 1</span><button id="promo-x" type="button" aria-label="Dismiss">×</button></div><b>Video and previews</b><p>Playing video and the assistant live in classic Synx for now.</p><a href="/classic">Open classic Synx →</a></div>`) +
    `<div class="foot"><a class="nav" href="/classic">${I.ext}<span>Classic Synx</span></a><button class="nav" id="s-out" type="button">${I.out}<span>Sign out</span></button><button class="nav" id="s-col" type="button">${I.collapse}<span>Collapse</span></button></div>`;
  const cr = $("#crumb");
  cr.innerHTML = a ? `${I.drive}<span class="sep">›</span><a href="#/drive/${encodeURIComponent(a.k)}">${esc(a.n)}</a><span class="sep">›</span><span>Files</span>` :
    p[0] === "files" ? `${I.file}<span>Files</span>` : p[0] === "trash" ? `${I.trash}<span>Trash</span>` : `${I.drive}<span>Drives</span>`;
  $("#side").classList.remove("open");
}
const gate = () => err ? `<div class="note plain">${I.info}<span>${esc(err.message)}</span>${err.status === 401 ? '<a href="/login.html">Sign in</a>' : ""}</div>` : "";

function usage() { const used = data.accounts.reduce((s, a) => s + a.u, 0), cap = data.accounts.reduce((s, a) => s + a.limit, 0) || 1; return { used, cap }; }
function drivesTable() {
  const list = data.accounts.filter(a => (dtab === "all" || (dtab === "full") === full(a)) && a.n.toLowerCase().includes(term));
  return `<table><thead><tr><th>Drive name<span class="cnt">${list.length}</span></th><th>Status</th><th>Storage</th><th>Files</th><th></th></tr></thead><tbody>
  ${list.map(a => `<tr class="go" data-go="#/drive/${encodeURIComponent(a.k)}"><td><div class="nm">${I.drive}<span class="t">${esc(a.n)}</span></div></td>
  <td>${full(a) ? `<span class="badge bad">${I.warn} Nearly full</span>` : `<span class="badge">${I.check} Healthy</span>`}</td>
  <td>${gb(a.u)} of ${gb(a.limit)}<div class="prog ${full(a) ? "bad" : ""}"><i style="width:${Math.min(100, pct(a) * 100).toFixed(1)}%"></i></div></td><td>${a.cnt.toLocaleString()}</td>
  <td><div class="rowmenu"><button class="dots" data-menu="${esc(a.k)}" type="button" aria-label="More">···</button><div class="pop" data-pop="${esc(a.k)}" hidden><button data-go="#/drive/${encodeURIComponent(a.k)}" type="button">View files</button><button data-ren="${esc(a.k)}" type="button">Rename</button></div></div></td></tr>`).join("") || '<tr><td colspan="5" class="empty">No drives match.</td></tr>'}</tbody></table>`;
}
function overview() {
  const { used, cap } = usage(), n = data.accounts.length, nf = data.accounts.filter(full).length;
  const seg = [["all", `All (${n})`], ["ok", `Healthy (${n - nf})`], ["full", `Nearly full (${nf})`]].map(([k, l]) => `<button class="${dtab === k ? "on" : ""}" data-d="${k}" type="button">${l}</button>`).join("");
  return `<div class="head"><h1>Overview</h1><a class="link" href="/classic">${I.plus} Connect a drive</a></div>
  <h2>Storage</h2>
  <div class="banner"><div class="l"><h3>${I.drive} Your drives, pooled</h3><p>${gb(Math.max(0, cap - used))} free across ${n} drive${n === 1 ? "" : "s"}. Big files are split across drives automatically.</p><div style="display:flex;gap:18px;align-items:center"><button class="btn" id="b-up" type="button">${I.up} Upload files</button><a class="link" href="#/files">Browse files</a></div></div>
  <div class="r"><div class="panel"><small>Used</small><div class="big">${gb(used)} <span class="sub2">of ${gb(cap)}</span></div>
  <div class="bar">${data.types.map(t => `<span title="${esc(t.n)}" style="width:${(t.u / cap * 100).toFixed(2)}%;background:${esc(t.c)}"></span>`).join("")}</div>
  <div class="legend">${data.types.map(t => `<span><span style="color:${esc(t.c)}">●</span> ${esc(t.n)} ${gb(t.u)}</span>`).join("")}</div></div></div></div>
  <h2>All Drives</h2><div class="seg">${seg}</div>
  <label class="find">${ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16)}<input id="dq" placeholder="Search drives" value="${esc(term)}"></label>
  ${drivesTable()}
  ${data.errors?.length ? `<div class="note plain" style="margin-top:20px">${I.warn}<span>${data.errors.length} drive(s) could not be read: ${esc(data.errors.map(e => e.acc).join(", "))}</span></div>` : ""}`;
}
// drag = true marks the row as reorderable and selectable (the Files page list only).
function fileRow(f, withAcc, drag) {
  const picked = sel.has(String(f.id));
  return `<tr class="${picked ? "picked" : ""}" ${drag ? `data-pick="1" data-id="${esc(f.id)}"` : ""}><td><div class="nm">${I.file}<div><span class="ln"><span class="t">${esc(f.name)}${f.ext ? "." + esc(f.ext) : ""}</span></span><span class="ls">${f.src === "pool" ? "Pooled across " + f.parts.length + " drives" : esc(f.type)} · Updated ${ago(f.modified)}${withAcc ? " · " + esc(accName(f.acc)) : ""}</span></div></div></td>
  <td class="hide-s">${esc(f.type)}</td><td>${esc(f.size)}</td>
  <td><div class="acts"><button class="btn o sm" data-dl="${esc(f.id)}" type="button">Download</button><button class="btn o sm dng" data-rm="${esc(f.id)}" type="button">${drive_trash_label()}</button></div></td></tr>`;
}
const drive_trash_label = () => "Trash";
// Grid card for one file (grid mode).
function gcard(f) {
  const picked = sel.has(String(f.id));
  return `<div class="gcard${picked ? " picked" : ""}" data-pick="1" data-id="${esc(f.id)}"><div class="gthumb">${I.file}</div><div class="gname">${esc(f.name)}${f.ext ? "." + esc(f.ext) : ""}</div><div class="gmeta">${esc(f.size)} · ${ago(f.modified)}</div></div>`;
}
const filesHead = n => `<thead><tr><th>File<span class="cnt">${n}</span></th><th class="hide-s">Type</th><th>Size</th><th></th></tr></thead>`;

// ---------- selection ----------
const selFiles = () => [...sel].map(id => findAny(id)).filter(Boolean);
const inTrash = () => hashParts()[0] === "trash";
function selBarHtml() {
  const n = sel.size;
  if (!n) return "";
  const trashBtn = inTrash()
    ? `<button class="btn o sm" data-selact="restore" type="button">Restore</button><button class="btn o sm dng" data-selact="forever" type="button">Delete forever</button>`
    : `<button class="btn o sm" data-selact="trash" type="button">Move to Trash</button>`;
  return `<span>${n} selected</span><span class="grow"></span><button class="btn o sm" data-selact="dl" type="button">Download</button>${trashBtn}<button class="btn o sm" data-selact="clear" type="button">Clear</button>`;
}
// Updates the selection highlight and the bar without redrawing the list (so double-clicks still land on the same row).
function paintSel() {
  document.querySelectorAll("#view " + PICK).forEach(r => r.classList.toggle("picked", sel.has(r.dataset.id)));
  const bar = $("#selbar");
  if (bar) bar.innerHTML = selBarHtml();
  if (bar) bar.className = sel.size ? "selbar" : "selbar-empty";
}

// ---------- preview, download, rename, trash, delete, share, properties ----------
function previewFile(f) {
  const ext = String(f.ext || "").toLowerCase();
  if (PLAYABLE.test(ext)) {
    $("#pvTitle").textContent = `${f.name}.${f.ext}`;
    $("#pvBody").innerHTML = `<p class="pvnote">Video and audio play in classic Synx for now. <a href="/classic">Open classic Synx →</a></p>`;
    $("#pvm").hidden = false;
    return;
  }
  openPreview(f);
}
async function downloadMany(list) {
  for (const f of list) {
    try { await download(f, () => {}); }
    catch (x) { if (x.name !== "AbortError") { alert(x.message); return; } }
  }
}
// Moves files to Trash (or restores them from Trash). Works in batches of 50, the server's limit.
async function setTrashed(list, trashed) {
  const parts = list.flatMap(f => f.parts || [{ acc: f.acc, id: f.id }]).map(p => ({ acc: p.acc, id: p.id }));
  try {
    for (let i = 0; i < parts.length; i += 50) await api.setTrashed(parts.slice(i, i + 50), trashed);
    list.forEach(f => sel.delete(String(f.id)));
    await refresh();
    if (inTrash() || trashFiles) await loadTrash();
    render();
  } catch (x) { alert(x.message); }
}
// Deletes forever. Used for files in Trash and for folders. Folder deletion removes everything inside the folder.
async function deleteForever(parts, label) {
  if (!parts.length) return;
  if (!confirm(`Delete ${label} forever? This cannot be undone.`)) return;
  try {
    for (let i = 0; i < parts.length; i += 50) await api.remove(parts.slice(i, i + 50));
    sel.clear();
    await refresh();
    if (trashFiles) await loadTrash();
    render();
  } catch (x) { alert(x.message); }
}
async function renameFile(f) {
  if (f.parts) return alert("This file is split across drives, so it can't be renamed here.");
  const full = `${f.name}.${f.ext}`;
  const n = prompt("New name", full);
  if (!n || !n.trim() || n.trim() === full) return;
  try {
    await j("/api/files/rename", { method: "POST", body: JSON.stringify({ acc: f.acc, id: f.id, name: n.trim() }) });
    await refresh(); render();
  } catch (x) { alert(x.message); }
}
// Trash page data. Loaded from the server; it is not part of the overview, so trashed files never show in the lists.
async function loadTrash() {
  if (trashBusy) return;
  trashBusy = true;
  try {
    const r = await fetch("/api/view/trash", { credentials: "same-origin", cache: "no-store" });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(b.error || "Could not load Trash.");
    trashFiles = b.files || [];
    trashErr = null;
  } catch (e) { trashFiles = trashFiles || []; trashErr = e.message; }
  finally { trashBusy = false; }
}

// Share: who has access, link access on or off, add people by email, remove access.
// Only works for files on your own drives. Uses the same server routes as the classic page.
function showDialog(title, html, onReady) {
  document.querySelector(".dlg")?.remove();
  const d = document.createElement("div");
  d.className = "dlg";
  d.setAttribute("role", "dialog");
  d.innerHTML = `<div class="dlgbox"><div class="dlghead"><b>${esc(title)}</b><button class="btn o sm" data-close type="button">Close</button></div><div data-body>${html}</div></div>`;
  const close = () => { d.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  d.addEventListener("click", e => { if (e.target === d || e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(d);
  onReady?.(d.querySelector("[data-body]"), close);
}
function openShare(f) {
  if (f.parts) return alert("This file is split across drives, so it has no single Drive file to share.");
  const acc = f.acc, id = f.id;
  showDialog(`Share ${f.name}.${f.ext}`, `<div class="st" data-st></div>
    <div class="lbl">General access</div><div data-link></div>
    <div class="lbl">Add people</div>
    <div class="row"><input type="email" data-email placeholder="name@example.com" aria-label="Email address"><select data-role aria-label="Access"><option value="reader">Viewer</option><option value="writer">Editor</option></select><button class="btn" type="button" data-add>Share</button></div>
    <div class="lbl">Who has access</div><div data-list></div>`, (root) => {
    const st = (msg, bad) => { const s = root.querySelector("[data-st]"); s.textContent = msg; s.classList.toggle("bad", !!bad); };
    const paint = async () => {
      try {
        const { permissions } = await j(`/api/files/sharing?acc=${encodeURIComponent(acc)}&id=${encodeURIComponent(id)}`);
        const anyone = permissions.find(p => p.type === "anyone");
        root.querySelector("[data-link]").innerHTML = anyone
          ? `<div class="row" style="justify-content:space-between"><span>Anyone with the link can ${anyone.role === "writer" ? "edit" : "view"}</span><button class="btn o sm" type="button" data-link-off>Turn off</button></div>`
          : `<div class="row" style="justify-content:space-between"><span class="sub2">Restricted: only people you add</span><button class="btn o sm" type="button" data-link-on>Anyone with link can view</button></div>`;
        const people = permissions.filter(p => p.type !== "anyone");
        root.querySelector("[data-list]").innerHTML = people.length
          ? people.map(p => `<div class="row" style="justify-content:space-between;padding:8px 0;border-bottom:var(--b)"><span>${esc(p.emailAddress || p.domain || "Someone")}</span><span class="row"><span class="sub2">${p.role === "writer" ? "Editor" : "Viewer"}</span><button class="btn o sm" type="button" data-remove="${esc(p.id)}">Remove</button></span></div>`).join("")
          : `<div class="sub2">Only you have access.</div>`;
      } catch (e) { st(e.message, true); }
    };
    root.addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b) return;
      try {
        if (b.hasAttribute("data-link-on")) { st("Turning on link access…"); await j("/api/files/share", { method: "POST", body: JSON.stringify({ acc, id, mode: "anyone", role: "reader" }) }); st("Anyone with the link can view."); }
        else if (b.hasAttribute("data-link-off")) {
          const { permissions } = await j(`/api/files/sharing?acc=${encodeURIComponent(acc)}&id=${encodeURIComponent(id)}`);
          const a = permissions.find(p => p.type === "anyone");
          if (a) await j("/api/files/unshare", { method: "POST", body: JSON.stringify({ acc, id, permissionId: a.id }) });
          st("Link access is off.");
        }
        else if (b.hasAttribute("data-add")) {
          const email = root.querySelector("[data-email]").value.trim();
          const role = root.querySelector("[data-role]").value;
          if (!email) return st("Enter an email address.", true);
          st("Sharing…");
          await j("/api/files/share", { method: "POST", body: JSON.stringify({ acc, id, mode: "user", email, role }) });
          root.querySelector("[data-email]").value = "";
          st(`Shared with ${email}. They have been emailed.`);
        }
        else if (b.hasAttribute("data-remove")) {
          st("Removing access…");
          await j("/api/files/unshare", { method: "POST", body: JSON.stringify({ acc, id, permissionId: b.dataset.remove }) });
          st("Access removed.");
        }
        else return;
        await paint();
      } catch (x) { st(x.message, true); }
    });
    paint();
  });
}

function showProps(title, rows) {
  $("#pvTitle").textContent = title;
  $("#pvBody").innerHTML = `<table class="props">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`;
  $("#pvm").hidden = false;
}
function fileProps(f) {
  return [
    ["Name", `${f.name}.${f.ext}`],
    ["Type", `.${f.ext}`],
    ["Size", f.size],
    ["Modified", f.modified ? new Date(f.modified).toLocaleString() : "Unknown"],
    ["Location", `${accName(f.acc)} / ${f.path || "My Drive"}`],
    ["Storage", f.src === "pool" ? `Pooled across ${f.parts.length} drives` : "In Drive"],
  ];
}

// ---------- right-click menu ----------
let ctxEl = null;
function closeCtx() { ctxEl?.remove(); ctxEl = null; }
function openCtx(x, y, items) {
  closeCtx();
  ctxEl = document.createElement("div");
  ctxEl.className = "ctx";
  ctxEl.setAttribute("role", "menu");
  ctxEl.innerHTML = items.map((it, i) => `<button type="button" role="menuitem" data-ci="${i}" class="${it.danger ? "danger" : ""}">${esc(it.label)}</button>`).join("");
  document.body.appendChild(ctxEl);
  const w = ctxEl.offsetWidth, h = ctxEl.offsetHeight;
  ctxEl.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  ctxEl.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  ctxEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-ci]");
    if (!b) return;
    const it = items[+b.dataset.ci];
    closeCtx();
    it.run();
  });
}
addEventListener("pointerdown", e => { if (ctxEl && !ctxEl.contains(e.target)) closeCtx(); }, true);
addEventListener("scroll", closeCtx, true);
addEventListener("resize", closeCtx);

// ---------- files page ----------
// Puts files in the saved order. Files not in the saved order (new uploads) keep their place at the end.
function applyOrder(list, folder) {
  const pos = new Map((orders[folder] || []).map((id, i) => [id, i]));
  const at = f => (pos.has(f.id) ? pos.get(f.id) : Infinity);
  return list.slice().sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1));
}
async function loadOrder(folder) {
  if (folder in orders) return;
  orders[folder] = [];
  try {
    const r = await fetch(`/api/order?folder=${encodeURIComponent(folder)}`, { credentials: "same-origin" });
    if (r.ok) {
      orders[folder] = (await r.json()).ids || [];
      if (!dragging && folderNow() === folder) render();
    }
  } catch {}
}
const modeSwitch = () => `<div class="seg modes"><button class="${mode === "list" ? "on" : ""}" data-mode="list" type="button">List</button><button class="${mode === "grid" ? "on" : ""}" data-mode="grid" type="button">Grid</button></div>`;

function files(h) {
  const cur = folderNow(h);
  const subs = [...new Set(data.folders.filter(f => (f.parent || "") === cur).map(f => f.path))];
  const all = applyOrder(data.files.filter(f => (f.path || "") === cur), cur);
  const list = all.filter(f => (type === "All" || f.type === type) && (`${f.name}.${f.ext}`).toLowerCase().includes(term));
  // Forget selected files that no longer exist
  for (const id of [...sel]) if (!find(id)) sel.delete(id);
  loadOrder(cur);
  const crumbs = ['<a href="#/files">All files</a>'];
  cur.split("/").filter(Boolean).forEach((p, i, a) => crumbs.push(`<a href="#/files/${encodeURIComponent(a.slice(0, i + 1).join("/"))}">${esc(p)}</a>`));
  const seg = ["All", "Photos", "Video", "Docs", "Other"].map(t => `<button class="${type === t ? "on" : ""}" data-t="${t}" type="button">${t}${t === "All" ? " (" + data.files.length + ")" : ""}</button>`).join("");
  const subRows = subs.map(p => `<tr class="go" data-folder="${esc(p)}" data-go="#/files/${encodeURIComponent(p)}"><td><div class="nm">${I.folder}<span class="t">${esc(p.split("/").pop())}</span></div></td><td colspan="3" class="sub2">${data.files.filter(f => (f.path || "") === p).length} files</td></tr>`).join("");
  const body = mode === "grid"
    ? `<div class="gridfiles">${subs.map(p => `<div class="gcard gfolder" data-folder="${esc(p)}" data-go="#/files/${encodeURIComponent(p)}"><div class="gthumb">${I.folder}</div><div class="gname">${esc(p.split("/").pop())}</div><div class="gmeta">${data.files.filter(f => (f.path || "") === p).length} files</div></div>`).join("")}${list.map(gcard).join("")}</div>${list.length ? "" : (subs.length ? "" : '<div class="empty">Nothing here yet.</div>')}`
    : `<table class="tall">${filesHead(list.length + subs.length)}<tbody data-drag="1">${subRows}${list.map(f => fileRow(f, true, true)).join("") || (subs.length ? "" : '<tr><td colspan="4" class="empty">Nothing here yet.</td></tr>')}</tbody></table>`;
  return `<div class="crumbs">${crumbs.join(" / ")}</div><div class="head"><h1>Files</h1><button class="btn" id="b-up" type="button">${I.up} Upload files</button></div>
  <div class="drop">Drag and drop files anywhere on this page to upload${cur ? " into " + esc(cur) : ""}.</div>
  <h2>${cur ? esc(cur.split("/").pop()) : "All Files"}</h2><div class="seg">${seg}</div>
  <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:10px">
    <label class="find" style="flex:1;min-width:200px">${ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16)}<input id="fq" placeholder="Search files" value="${esc(term)}"></label>${modeSwitch()}
  </div>
  <div id="selbar" class="${sel.size ? "selbar" : "selbar-empty"}">${selBarHtml()}</div>
  ${list.length > 1 && mode === "list" ? '<p class="sub2" style="margin:-4px 0 10px;font-size:12px">Click to select, double-click to preview, right-click for more. Hold a file for half a second to drag it to reorder.</p>' : ""}
  ${body}`;
}
function trashPage() {
  const list = (trashFiles || []).filter(f => (`${f.name}.${f.ext}`).toLowerCase().includes(term));
  return `<div class="head"><h1>Trash</h1></div>
  <p class="sub2" style="margin:-28px 0 20px">Files here can be restored, or deleted forever.</p>
  ${trashErr ? `<div class="note plain">${I.warn}<span>${esc(trashErr)}</span></div>` : ""}
  <label class="find">${ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16)}<input id="fq" placeholder="Search Trash" value="${esc(term)}"></label>
  <div id="selbar" class="${sel.size ? "selbar" : "selbar-empty"}">${selBarHtml()}</div>
  ${mode === "grid"
    ? `<div class="gridfiles">${list.map(gcard).join("")}</div>${list.length ? "" : '<div class="empty">Trash is empty.</div>'}`
    : `<table class="tall">${filesHead(list.length)}<tbody>${list.map(f => fileRow(f, true, true)).join("") || '<tr><td colspan="4" class="empty">Trash is empty.</td></tr>'}</tbody></table>`}`;
}
function drivePage(k) {
  const a = acct(k); if (!a) return `<div class="empty">Drive not found. <a class="link" href="#/">Back to dashboard</a></div>`;
  const list = data.files.filter(f => (f.acc === k || f.parts?.some(p => p.acc === k)) && (`${f.name}.${f.ext}`).toLowerCase().includes(term));
  return `<div class="head tight"><div><div class="label">${I.drive.replace('width="18" height="18"', 'width="16" height="16"')} Google Drive</div>
  <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><h1>${esc(a.n)}</h1><span class="chipt">${gb(a.limit)}</span><span class="chipt p">${(pct(a) * 100).toFixed(0)}% used</span>${full(a) ? `<span class="badge bad">${I.warn} Nearly full</span>` : `<span class="badge">${I.check} Healthy</span>`}</div>
  <div class="meta"><span>Drive ID: <span style="font-family:var(--mono)">${esc(a.k)}</span></span><button class="copy" data-copy="${esc(a.k)}" type="button" aria-label="Copy ID">${I.copy}</button><span>${gb(a.u)} of ${gb(a.limit)}</span><span>${a.cnt.toLocaleString()} files</span></div></div>
  <div style="display:flex;gap:10px"><button class="btn o" data-ren="${esc(a.k)}" type="button">Rename</button><button class="btn" id="b-up" type="button">Upload files</button></div></div>
  <hr class="hline">
  ${full(a) ? `<div class="note">${I.info}<span>This drive is nearly full. New uploads go to drives that still have space.</span><a href="#/">View all drives</a></div>` : ""}
  <label class="find">${ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16)}<input id="dq2" placeholder="Search files in this drive" value="${esc(term)}"></label>
  <table class="tall">${filesHead(list.length)}<tbody>${list.map(f => fileRow(f, false, false)).join("") || '<tr><td colspan="4" class="empty">No files in this drive.</td></tr>'}</tbody></table>`;
}
function paletteView() {
  if (!term) return `<div class="art"><div class="grid"><div class="mag">${I.search}</div></div></div>`;
  const ds = data.accounts.filter(a => a.n.toLowerCase().includes(term)).slice(0, 6);
  const fs = data.files.filter(f => (`${f.name}.${f.ext}`).toLowerCase().includes(term)).slice(0, 12);
  if (!ds.length && !fs.length) return `<div class="empty" style="border:0">No results for “${esc(term)}”.</div>`;
  return `<div class="res">${ds.length ? "<h6>Drives</h6>" + ds.map(a => `<a href="#/drive/${encodeURIComponent(a.k)}" data-close>${I.drive}${esc(a.n)}</a>`).join("") : ""}
  ${fs.length ? "<h6>Files</h6>" + fs.map(f => `<a href="#/files/${encodeURIComponent(f.path || "")}" data-close>${I.file}${esc(f.name)}${f.ext ? "." + esc(f.ext) : ""}<span class="sub2" style="margin-left:auto">${esc(f.size)}</span></a>`).join("") : ""}</div>`;
}
function setPal(on) {
  pal = on; document.body.classList.toggle("pal", on); $("#sbtn").classList.toggle("act", on);
  $("#sbtn").querySelector(".st").textContent = on ? "Close search" : "Search"; $("#sbtn").querySelector("kbd").textContent = on ? "ESC" : "⌃ K";
  if (on) { term = ""; $("#q").value = ""; setTimeout(() => $("#q").focus(), 0); } else { term = ""; $("#q").value = ""; }
  render();
}
async function render() {
  const h = location.hash || "#/", v = $("#view"), p = hashParts();
  if (!data && !err) await refresh();
  side(h);
  if (!data) { v.innerHTML = gate() || '<div class="empty">Loading…</div>'; return; }
  if (pal) { v.innerHTML = paletteView(); return; }
  if (p[0] === "trash") {
    if (trashFiles === null && !trashBusy) { await loadTrash(); }
    v.innerHTML = gate() + trashPage();
  } else {
    v.innerHTML = gate() + (p[0] === "" ? overview() : p[0] === "files" ? files(h) : p[0] === "drive" ? drivePage(decodeURIComponent(p[1] || "")) : p[0] === "accounts" ? overview() : '<div class="empty">Page not found.</div>');
  }
  const f = $("#fq") || $("#dq") || $("#dq2"); if (f && term) { f.focus(); f.setSelectionRange(term.length, term.length); }
}

// ---------- selecting, opening and right-clicking files ----------
const rowFile = e => {
  const tr = e.target.closest(PICK);
  if (!tr || e.target.closest("button,a,input,label")) return null;
  return findAny(tr.dataset.id);
};
const visibleIds = () => [...document.querySelectorAll("#view " + PICK)].map(r => r.dataset.id);

$("#view").addEventListener("click", e => {
  // The bar above the list: Download, Trash, Restore, Delete forever and Clear act on every selected file.
  const act = e.target.closest("[data-selact]");
  if (act) {
    const k = act.dataset.selact;
    if (k === "clear") { sel.clear(); lastSel = null; paintSel(); }
    if (k === "dl") downloadMany(selFiles());
    if (k === "trash") setTrashed(selFiles(), true);
    if (k === "restore") setTrashed(selFiles(), false);
    if (k === "forever") { const list = selFiles(); deleteForever(list.flatMap(f => f.parts || [{ acc: f.acc, id: f.id }]), `${list.length} file${list.length > 1 ? "s" : ""}`); }
    return;
  }
  if (e.target.closest("[data-mode]")) {
    mode = e.target.closest("[data-mode]").dataset.mode;
    localStorage.setItem("synx.mode", mode);
    render();
    return;
  }
  if (e.target.closest("button,a,input,label")) return;
  const tr = e.target.closest(PICK);
  if (!tr) return;
  const id = tr.dataset.id;
  if (e.ctrlKey || e.metaKey) { sel.has(id) ? sel.delete(id) : sel.add(id); }
  else if (e.shiftKey && lastSel) {
    const ids = visibleIds(), a = ids.indexOf(lastSel), b = ids.indexOf(id);
    if (a >= 0 && b >= 0) { sel.clear(); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => sel.add(x)); }
    else { sel.clear(); sel.add(id); }
  }
  else { sel.clear(); sel.add(id); }
  lastSel = id;
  paintSel();
});
// Double-click a file to preview it (desktop)
$("#view").addEventListener("dblclick", e => {
  const f = rowFile(e);
  if (f) previewFile(f);
});
// Double-tap a file to preview it (phones). Two taps on the same file, close together, within a third of a second.
{
  let last = null;
  $("#view").addEventListener("pointerup", e => {
    if (e.pointerType !== "touch") return;
    if (e.target.closest("button,a,input,label")) return;
    const tr = e.target.closest(PICK);
    if (!tr) return;
    const id = tr.dataset.id, now = performance.now(), x = e.clientX, y = e.clientY;
    if (last && last.id === id && now - last.t < 350 && Math.hypot(x - last.x, y - last.y) < 40) {
      last = null;
      const f = findAny(id);
      if (f) previewFile(f);
    } else last = { id, t: now, x, y };
  });
}
// Right-click: files, and folders in the Files page. Drive rows are handled by menu.js.
$("#view").addEventListener("contextmenu", e => {
  const folderRow = e.target.closest("[data-folder]");
  if (folderRow && !e.target.closest(PICK)) {
    e.preventDefault();
    const p = folderRow.dataset.folder;
    const inside = data.files.filter(f => (f.path || "") === p || (f.path || "").startsWith(p + "/"));
    const folders = data.folders.filter(x => x.path === p);
    openCtx(e.clientX, e.clientY, [
      { label: `Download folder as ZIP (${inside.length})`, run: () => downloadFolder({ dir: p, files: inside, dirs: data.folders.filter(x => x.path === p || x.path.startsWith(p + "/")).map(x => x.path) }) },
      { label: "Move folder to Trash", run: () => setTrashed(folders.map(x => ({ acc: x.acc, id: x.id })), true) },
      { label: "Delete folder forever", danger: true, run: () => deleteForever(folders.map(x => ({ acc: x.acc, id: x.id })), `the folder “${p.split("/").pop()}” and everything in it`) },
      { label: "Properties", run: () => showProps(p.split("/").pop(), [["Name", p.split("/").pop()], ["Location", p], ["Files", String(inside.length)]]) },
    ]);
    return;
  }
  const tr = e.target.closest(PICK);
  if (!tr) return;
  e.preventDefault();
  const f = findAny(tr.dataset.id);
  if (!f) return;
  if (!sel.has(String(f.id))) { sel.clear(); sel.add(String(f.id)); lastSel = String(f.id); paintSel(); }
  const trash = inTrash();
  if (sel.size > 1) {
    const list = selFiles();
    openCtx(e.clientX, e.clientY, trash
      ? [
          { label: `Download ${list.length} files`, run: () => downloadMany(list) },
          { label: `Restore ${list.length} files`, run: () => setTrashed(list, false) },
          { label: `Delete ${list.length} files forever`, danger: true, run: () => deleteForever(list.flatMap(x => x.parts || [{ acc: x.acc, id: x.id }]), `${list.length} files`) },
        ]
      : [
          { label: `Download ${list.length} files`, run: () => downloadMany(list) },
          { label: `Move ${list.length} files to Trash`, danger: true, run: () => setTrashed(list, true) },
        ]);
  } else if (trash) {
    openCtx(e.clientX, e.clientY, [
      { label: "Restore", run: () => setTrashed([f], false) },
      { label: "Download", run: () => downloadMany([f]) },
      { label: "Properties", run: () => showProps("Properties", fileProps(f)) },
      { label: "Delete forever", danger: true, run: () => deleteForever(f.parts || [{ acc: f.acc, id: f.id }], `${f.name}.${f.ext}`) },
    ]);
  } else {
    openCtx(e.clientX, e.clientY, [
      { label: "Preview", run: () => previewFile(f) },
      { label: "Download", run: () => downloadMany([f]) },
      { label: "Rename", run: () => renameFile(f) },
      { label: "Share", run: () => openShare(f) },
      { label: "Properties", run: () => showProps("Properties", fileProps(f)) },
      { label: "Move to Trash", danger: true, run: () => setTrashed([f], true) },
    ]);
  }
});

// ---------- drag to reorder: press and hold a file for half a second, then drag it ----------
// After the hold, the row becomes a floating copy under the pointer. Its empty slot moves to where it would
// land, and the other rows slide out of the way. Moving more than a few pixels before the hold finishes
// cancels it, so scrolling and clicks still work.
const blockDefault = e => e.preventDefault();
$("#view").addEventListener("pointerdown", e => {
  if (e.button !== 0) return;
  const tr = e.target.closest("tbody[data-drag] tr[data-id]");
  if (!tr || e.target.closest("button,a,input,label")) return;
  // Stops the browser from starting a text selection or a native drag on this press.
  e.preventDefault();
  const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
  let timer = 0;
  const cancel = () => {
    clearTimeout(timer);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", cancel);
    removeEventListener("pointercancel", cancel);
  };
  const move = ev => { if (ev.pointerId === pid && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) cancel(); };
  timer = setTimeout(() => { cancel(); startDrag(tr, pid, sx, sy); }, HOLD_MS);
  addEventListener("pointermove", move);
  addEventListener("pointerup", cancel);
  addEventListener("pointercancel", cancel);
});

// Animates the rows that are not `skip` from their old position to their new one.
function flip(parent, mutate, skip) {
  const rows = [...parent.children];
  const before = new Map(rows.map(r => [r, r.getBoundingClientRect().top]));
  mutate();
  if (reduceMotion) return;
  for (const r of rows) {
    if (r === skip) continue;
    const d = before.get(r) - r.getBoundingClientRect().top;
    if (Math.abs(d) < 1) continue;
    r.animate([{ transform: `translateY(${d}px)` }, { transform: "translateY(0)" }],
      { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}

function startDrag(tr, pid, sx, sy) {
  const body = tr.parentElement;
  const rect = tr.getBoundingClientRect(), offY = sy - rect.top;
  const widths = [...tr.children].map(td => td.getBoundingClientRect().width);

  // Floating copy that follows the pointer.
  const ghost = document.createElement("table");
  ghost.className = "drag-ghost";
  ghost.style.width = rect.width + "px";
  ghost.style.left = rect.left + "px";
  ghost.style.top = rect.top + "px";
  const copy = tr.cloneNode(true);
  copy.removeAttribute("data-id");
  copy.classList.remove("picked");
  [...copy.children].forEach((td, i) => { td.style.width = widths[i] + "px"; });
  const tb = document.createElement("tbody");
  tb.appendChild(copy);
  ghost.appendChild(tb);
  document.body.appendChild(ghost);

  // The original row stays in the list as an empty slot.
  tr.classList.add("ph");
  document.body.classList.add("reordering");
  dragging = true;

  let y = sy;
  const place = () => {
    ghost.style.top = (y - offY) + "px";
    // The first other file row whose middle is below the pointer is where the slot goes.
    const next = [...body.children].find(r => r !== tr && r.dataset.id && y < r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2) || null;
    if (next) {
      if (tr.nextElementSibling === next) return;
      flip(body, () => body.insertBefore(tr, next), tr);
    } else {
      if (body.lastElementChild === tr) return;
      flip(body, () => body.appendChild(tr), tr);
    }
  };
  place();

  const onMove = ev => { if (ev.pointerId === pid) { y = ev.clientY; place(); } };
  // Scroll the page when the pointer is near the top or bottom edge.
  const EDGE = 90;
  const scroller = setInterval(() => {
    if (y < EDGE) { scrollBy(0, -12); place(); }
    else if (y > innerHeight - EDGE) { scrollBy(0, 12); place(); }
  }, 30);

  const finish = ev => {
    if (ev.pointerId !== pid) return;
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", finish);
    removeEventListener("pointercancel", finish);
    removeEventListener("contextmenu", blockDefault, true);
    removeEventListener("selectstart", blockDefault, true);
    removeEventListener("dragstart", blockDefault, true);
    clearInterval(scroller);
    // Glide the copy into the empty slot, then save.
    const to = tr.getBoundingClientRect(), from = ghost.getBoundingClientRect();
    const land = () => {
      ghost.remove();
      tr.classList.remove("ph");
      document.body.classList.remove("reordering");
      dragging = false;
      saveDrop();
    };
    if (reduceMotion) return land();
    const glide = ghost.animate(
      [{ transform: "none" }, { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px)` }],
      { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
    glide.onfinish = land;
  };
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", finish);
  addEventListener("pointercancel", finish);
  addEventListener("contextmenu", blockDefault, true);
  addEventListener("selectstart", blockDefault, true);
  addEventListener("dragstart", blockDefault, true);
}

// Saves the order the user dropped the file into. Files that are filtered out keep their slots.
async function saveDrop() {
  const cur = folderNow();
  const visible = visibleIds();
  const shown = new Set(visible);
  const all = applyOrder(data.files.filter(f => (f.path || "") === cur), cur).map(f => f.id);
  let k = 0;
  const merged = all.map(id => (shown.has(id) ? visible[k++] : id));
  const prev = orders[cur];
  orders[cur] = merged.slice(0, 400);
  render();
  try {
    await j("/api/order", { method: "PUT", body: JSON.stringify({ folder: cur, ids: orders[cur] }) });
  } catch (x) {
    orders[cur] = prev;
    alert(x.message);
    render();
  }
}

// ---------- uploads ----------
const tray = $("#tray");
function startUploads(list) {
  if (!data) return alert("Sign in first.");
  const cur = location.hash.startsWith("#/files/") ? decodeURIComponent(location.hash.slice(8)) : "";
  tray.hidden = false;
  (async () => {
    for (const f of list) {
      const el = document.createElement("div");
      el.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><span class="sub2 s">0%</span></div><div class="prog" style="width:100%;margin-top:6px"><i></i></div>`;
      tray.appendChild(el);
      const bar = el.querySelector("i"), s = el.querySelector(".s");
      try { await upload(f, p => { bar.style.width = (p * 100).toFixed(1) + "%"; s.textContent = Math.round(p * 100) + "%"; }, cur); bar.style.width = "100%"; s.textContent = "Done"; }
      catch (e) { s.textContent = "Failed"; s.style.color = "var(--bad)"; el.insertAdjacentHTML("beforeend", `<div class="sub2" style="margin-top:4px">${esc(e.message)}</div>`); }
    }
    await refresh(); render();
    setTimeout(() => { tray.hidden = true; tray.innerHTML = ""; }, 6000);
  })();
}
async function newFolder() {
  if (!data) return alert("Sign in first.");
  const cur = location.hash.startsWith("#/files/") ? decodeURIComponent(location.hash.slice(8)) : "";
  const n = prompt("Folder name", ""); if (!n || !n.trim()) return;
  try { await createFolder((cur ? cur + "/" : "") + n.trim().replace(/^\/+|\/+$/g, "")); await refresh(); render(); } catch (e) { alert(e.message); }
}
$("#pick").onchange = e => { if (e.target.files.length) startUploads([...e.target.files]); e.target.value = ""; };
addEventListener("dragover", e => { e.preventDefault(); document.body.classList.add("dropping"); });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", e => { e.preventDefault(); document.body.classList.remove("dropping"); if (e.dataTransfer.files.length) startUploads([...e.dataTransfer.files]); });

// ---------- actions ----------
const closeMenus = () => { $("#pop").hidden = true; document.querySelectorAll("[data-pop]").forEach(p => p.hidden = true); };
document.addEventListener("click", async e => {
  const keep = e.target.closest(".menuwrap,.rowmenu");
  if (!keep) closeMenus();
  const c = e.target.closest("[data-close]"); if (c) { setTimeout(() => setPal(false), 0); return; }
  const t = e.target.closest("button,[data-go]"); if (!t) return;
  const id = t.id;
  if (id === "new") $("#pop").hidden = !$("#pop").hidden;
  if (id === "m-up" || id === "s-up" || id === "b-up") { closeMenus(); $("#pick").click(); }
  if (id === "m-folder" || id === "s-fold") { closeMenus(); newFolder(); }
  if (id === "m-connect") location.href = "/classic";
  if (id === "menu") $("#side").classList.toggle("open");
  if (id === "sbtn") setPal(!pal);
  if (id === "s-col") { collapsed = !collapsed; $("#app").classList.toggle("collapsed", collapsed); }
  if (id === "s-out") { try { await api.logout(); } catch {} location.href = "/login.html"; }
  if (id === "logout") { try { await api.logout(); } catch {} location.href = "/login.html"; }
  if (id === "promo-x") { promoOff = true; render(); }
  if (t.dataset.menu) { const pp = document.querySelector(`[data-pop="${CSS.escape(t.dataset.menu)}"]`); const was = pp.hidden; closeMenus(); pp.hidden = !was; e.stopPropagation(); return; }
  if (t.dataset.go && !(e.target.closest("button") && e.target.closest("button") !== t)) { closeMenus(); location.hash = t.dataset.go; }
  if (t.dataset.d) { dtab = t.dataset.d; render(); }
  if (t.dataset.t) { type = t.dataset.t; render(); }
  if (t.dataset.copy) { try { await navigator.clipboard.writeText(t.dataset.copy); t.style.color = "var(--ok)"; setTimeout(() => t.style.color = "", 1200); } catch {} }
  if (t.dataset.dl) {
    const f = findAny(t.dataset.dl), old = t.textContent;
    try { t.disabled = true; await download(f, p => t.textContent = Math.round(p * 100) + "%"); } catch (x) { if (x.name !== "AbortError") alert(x.message); } finally { t.disabled = false; t.textContent = old; }
  }
  if (t.dataset.rm) {
    const f = findAny(t.dataset.rm);
    if (inTrash()) return deleteForever(f.parts || [{ acc: f.acc, id: f.id }], `${f.name}.${f.ext}`);
    return setTrashed([f], true);
  }
  if (t.dataset.ren) {
    closeMenus(); const a = acct(t.dataset.ren), n = prompt("New name", a.n);
    if (n && n.trim()) { try { await api.rename(a.k, n.trim()); await refresh(); render(); } catch (x) { alert(x.message); } }
  }
});
document.addEventListener("input", e => {
  const i = e.target.id;
  if (i === "q") { term = e.target.value.toLowerCase(); render(); }
  else if (i === "fq" || i === "dq" || i === "dq2") { term = e.target.value.toLowerCase(); render(); }
});
addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPal(!pal); }
  else if (e.key === "Escape") {
    if (ctxEl) { closeCtx(); return; }
    if (!$("#pvm").hidden) { $("#pvClose").click(); return; }
    if (pal) setPal(false);
    closeMenus();
    if (sel.size) { sel.clear(); lastSel = null; paintSel(); }
  }
});
addEventListener("hashchange", () => { term = ""; render(); });

// The preview window (images, PDFs, text, comics) is set up once the page loads.
initPreview();
render();
