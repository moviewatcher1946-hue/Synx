// Synx Storage: a Render-style dark dashboard over the existing Synx backend and Drive helpers.
import { api } from "../js/api.js";
import { download, upload } from "../js/drive.js";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NAV = [["#/", "Overview", "◧"], ["#/files", "Files", "▤"], ["#/accounts", "Drives", "☁"]];
let data = null, err = null, type = "All", term = "";
// Saved file order per folder: folder path -> [file ids]. Loaded from the server once per folder.
const orders = {};
let dragging = false;
const HOLD_MS = 500;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

async function refresh() {
  try { data = await api.overview(); err = null; } catch (e) { err = e; data = null; }
}
const gb = n => (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + " GB";
const when = s => s ? new Date(s).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";
const find = id => data.files.find(f => f.id === id);
const folderNow = h => decodeURIComponent((h ?? location.hash).replace(/^#\/files\/?/, ""));

function side(h) {
  const on = h.startsWith("#/files") ? "#/files" : h;
  $("#side").innerHTML = "<h6>Storage</h6>" + NAV.map(([k, n, i]) => `<a class="nav ${on === k ? "on" : ""}" href="${k}"><i>${i}</i>${n}</a>`).join("") +
    '<h6>Links</h6><a class="nav" href="/classic"><i>↗</i>Classic Synx</a>';
}
function gate() {
  if (!err) return "";
  const signin = err.status === 401;
  return `<div class="note">${esc(err.message)} ${signin ? '<a href="/login.html" style="color:var(--accent2)">Sign in</a>' : ""}</div>`;
}

function overview() {
  const used = data.accounts.reduce((s, a) => s + a.u, 0), cap = data.accounts.reduce((s, a) => s + a.limit, 0) || 1;
  return `<h1>Overview</h1><p class="sub">Your connected Google Drives, pooled into one place.</p>
  <div class="stats">
    <div class="card stat"><small>Drives</small><div>${data.accounts.length}</div></div>
    <div class="card stat"><small>Used</small><div>${gb(used)}</div></div>
    <div class="card stat"><small>Free</small><div style="color:var(--green)">${gb(Math.max(0, cap - used))}</div></div>
    <div class="card stat"><small>Files</small><div>${data.files.length}</div></div>
  </div>
  <div class="card" style="padding:16px;margin-bottom:16px">
    <div class="bar">${data.types.map(t => `<span title="${esc(t.n)}" style="width:${(t.u / cap * 100).toFixed(2)}%;background:${esc(t.c)}"></span>`).join("")}</div>
    <div class="row dim" style="margin-top:10px;gap:16px;flex-wrap:wrap">${data.types.map(t => `<span><span style="color:${esc(t.c)}">●</span> ${esc(t.n)} ${gb(t.u)}</span>`).join("")}</div>
  </div>
  <div class="row" style="justify-content:space-between;margin-bottom:10px"><b>Recent files</b><a class="btn sm" href="#/files">View all</a></div>
  ${fileTable(data.files.slice().sort((a, b) => (b.modified || "").localeCompare(a.modified || "")).slice(0, 8), false)}
  ${data.errors?.length ? `<div class="note" style="margin-top:16px">${data.errors.length} drive(s) could not be read: ${esc(data.errors.map(e => e.acc).join(", "))}</div>` : ""}`;
}
// drag = true makes the rows reorderable (the Files page). The Overview table is not.
function fileTable(files, acts = true, drag = false) {
  const name = id => (data.accounts.find(a => a.k === id) || {}).n || id;
  if (!files.length) return '<div class="card empty">Nothing here yet.</div>';
  return `<div class="card"><table><thead><tr><th>Name</th><th class="hide-s">Drive</th><th>Size</th><th class="hide-s">Modified</th>${acts ? "<th></th>" : ""}</tr></thead><tbody${drag ? ' data-drag="1"' : ""}>
  ${files.map(f => `<tr${drag ? ` data-id="${esc(f.id)}"` : ""}><td><span class="name">${esc(f.name)}${f.ext ? "." + esc(f.ext) : ""}</span><div class="dim" style="font-size:12px">${esc(f.type)}${f.src === "pool" ? " · split across " + f.parts.length + " drives" : ""}</div></td>
  <td class="hide-s dim">${esc(name(f.acc))}</td><td class="dim">${esc(f.size)}</td><td class="hide-s dim">${when(f.modified)}</td>
  ${acts ? `<td><div class="acts"><button class="btn sm" data-dl="${esc(f.id)}">Download</button><button class="btn sm danger" data-rm="${esc(f.id)}">Delete</button></div></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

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

function files(h) {
  const cur = folderNow(h);
  const subs = [...new Set(data.folders.filter(f => (f.parent || "") === cur).map(f => f.path))];
  const all = applyOrder(data.files.filter(f => (f.path || "") === cur), cur);
  const list = all.filter(f => (type === "All" || f.type === type) && (`${f.name}.${f.ext}`).toLowerCase().includes(term));
  loadOrder(cur);
  const crumbs = ['<a href="#/files">All files</a>'];
  cur.split("/").filter(Boolean).forEach((p, i, a) => crumbs.push(`<a href="#/files/${encodeURIComponent(a.slice(0, i + 1).join("/"))}">${esc(p)}</a>`));
  const chips = ["All", "Photos", "Video", "Docs", "Other"].map(t => `<button class="chip ${type === t ? "on" : ""}" data-t="${t}">${t}</button>`).join("");
  return `<div class="crumb">${crumbs.join(" / ")}</div><h1>Files</h1><p class="sub">Drop files anywhere on this page to upload${cur ? " into " + esc(cur) : ""}.</p>
  <div class="drop">Drag and drop files here, or use Upload at the top.</div>
  <div class="chips">${chips}</div>
  ${list.length > 1 ? '<p class="dim" style="font-size:12px;margin:-4px 0 10px">Hold a file for half a second, then drag it to reorder. The order is saved.</p>' : ""}
  ${subs.length ? `<div class="card" style="margin-bottom:16px"><table><tbody>${subs.map(p => `<tr class="link" data-go="#/files/${encodeURIComponent(p)}"><td><span class="fold">▸ <span class="name">${esc(p.split("/").pop())}</span></span></td><td class="dim" style="text-align:right">${data.files.filter(f => (f.path || "") === p).length} files</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${fileTable(list, true, true)}`;
}
function accounts() {
  return `<h1>Drives</h1><p class="sub">Each connected Google account and how full it is.</p><div class="card"><table><thead><tr><th>Name</th><th style="width:38%">Usage</th><th>Used</th><th>Files</th><th></th></tr></thead><tbody>
  ${data.accounts.map(a => `<tr><td><span class="name">${esc(a.n)}</span></td><td><div class="prog" style="margin:0"><i style="width:${Math.min(100, a.u / (a.limit || 1) * 100).toFixed(1)}%"></i></div></td><td class="dim">${gb(a.u)} / ${gb(a.limit)}</td><td class="dim">${a.cnt}</td><td><div class="acts"><button class="btn sm" data-ren="${esc(a.k)}">Rename</button></div></td></tr>`).join("") || '<tr><td colspan="5" class="empty">No drives connected.</td></tr>'}
  </tbody></table></div><p class="dim" style="margin-top:14px">To connect another Google account, use <a href="/classic" style="color:var(--accent2)">classic Synx</a>.</p>`;
}

async function render() {
  const h = location.hash || "#/", v = $("#view");
  side(h);
  if (!data && !err) await refresh();
  if (!data) { v.innerHTML = gate() || '<div class="empty">Loading…</div>'; return; }
  v.innerHTML = gate() + (h === "#/" ? overview() : h.startsWith("#/files") ? files(h) : h === "#/accounts" ? accounts() : '<div class="empty">Page not found.</div>');
}

// ---------- reorder: press and hold a file for half a second, then drag it ----------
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
    // The first other row whose middle is below the pointer is where the slot goes.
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
  const visible = [...document.querySelectorAll("#view tbody[data-drag] tr[data-id]")].map(r => r.dataset.id);
  const shown = new Set(visible);
  const all = applyOrder(data.files.filter(f => (f.path || "") === cur), cur).map(f => f.id);
  let k = 0;
  const full = all.map(id => (shown.has(id) ? visible[k++] : id));
  const prev = orders[cur];
  orders[cur] = full.slice(0, 400);
  render();
  try {
    const r = await fetch("/api/order", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ folder: cur, ids: orders[cur] }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Could not save the order");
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
      el.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px"><span class="name" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><span class="dim s">0%</span></div><div class="prog"><i></i></div>`;
      tray.appendChild(el);
      const bar = el.querySelector("i"), s = el.querySelector(".s");
      try { await upload(f, p => { bar.style.width = (p * 100).toFixed(1) + "%"; s.textContent = Math.round(p * 100) + "%"; }, cur); bar.style.width = "100%"; s.textContent = "Done"; }
      catch (e) { s.textContent = "Failed"; s.style.color = "var(--red)"; el.title = e.message; el.insertAdjacentHTML("beforeend", `<div class="dim" style="font-size:12px;margin-top:4px">${esc(e.message)}</div>`); }
    }
    await refresh(); render();
    setTimeout(() => { tray.hidden = true; tray.innerHTML = ""; }, 6000);
  })();
}
$("#upbtn").onclick = () => $("#pick").click();
$("#pick").onchange = e => { if (e.target.files.length) startUploads([...e.target.files]); e.target.value = ""; };
addEventListener("dragover", e => { e.preventDefault(); document.body.classList.add("dropping"); });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", e => { e.preventDefault(); document.body.classList.remove("dropping"); if (e.dataTransfer.files.length) startUploads([...e.dataTransfer.files]); });

// ---------- actions ----------
document.addEventListener("click", async e => {
  const t = e.target.closest("button,[data-go]"); if (!t) return;
  if (t.dataset.go) location.hash = t.dataset.go;
  if (t.dataset.t) { type = t.dataset.t; render(); }
  if (t.dataset.dl) {
    const f = find(t.dataset.dl); const old = t.textContent;
    try { t.disabled = true; await download(f, p => t.textContent = Math.round(p * 100) + "%"); } catch (x) { if (x.name !== "AbortError") alert(x.message); } finally { t.disabled = false; t.textContent = old; }
  }
  if (t.dataset.rm) {
    const f = find(t.dataset.rm); if (!confirm(`Delete ${f.name}.${f.ext}? This removes it from Google Drive.`)) return;
    try { await api.remove(f.parts || [{ acc: f.acc, id: f.id }]); await refresh(); render(); } catch (x) { alert(x.message); }
  }
  if (t.dataset.ren) {
    const a = data.accounts.find(x => x.k === t.dataset.ren), n = prompt("New name", a.n);
    if (n && n.trim()) { try { await api.rename(a.k, n.trim()); await refresh(); render(); } catch (x) { alert(x.message); } }
  }
});
$("#q").addEventListener("input", e => { term = e.target.value.toLowerCase(); if (!location.hash.startsWith("#/files")) location.hash = "#/files"; else render(); });
$("#logout").onclick = async () => { try { await api.logout(); } catch {} location.href = "/login.html"; };
addEventListener("hashchange", render);
render();
