// Nimbus: demo hosting dashboard. Services are stored in this browser (localStorage); no real builds run.
// The Storage page reads live data from the Synx backend (/api/overview) when you are signed in to Synx.
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KEY = "nimbus.services.v1";
const TYPES = [
  { id: "web", n: "Web service", i: "◎", d: "Dynamic apps and APIs with a public URL." },
  { id: "static", n: "Static site", i: "▤", d: "HTML, CSS and JS served from a CDN." },
  { id: "worker", n: "Background worker", i: "⚙", d: "Long-running jobs that consume queues." },
  { id: "cron", n: "Cron job", i: "◷", d: "Run a command on a schedule." },
  { id: "pg", n: "Postgres", i: "⛁", d: "Managed relational database." },
  { id: "kv", n: "Key Value", i: "⌘", d: "Fast in-memory cache and queue store." },
];
const tname = id => (TYPES.find(t => t.id === id) || {}).n || id;
const seed = () => [
  mk("storefront", "static", "acme/storefront", "main", "oregon", "live"),
  mk("api", "web", "acme/api", "main", "oregon", "live"),
  mk("orders-db", "pg", "", "", "frankfurt", "live"),
];
function mk(name, type, repo, branch, region, status) {
  const id = "srv-" + Math.random().toString(36).slice(2, 9);
  return { id, name, type, repo, branch, region, status, url: type === "web" || type === "static" ? `https://${name}.nimbus.app` : "",
    build: "npm ci && npm run build", start: "npm start", env: [{ k: "NODE_ENV", v: "production" }],
    deploys: [{ id: "dep-" + id.slice(4), commit: Math.random().toString(16).slice(2, 9), msg: "Initial deploy", status: "live", at: Date.now() - 36e5 * 5 }],
    logs: [] };
}
let services = load();
function load() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v) && v.length) return v; } catch {} return seed(); }
function save() { try { localStorage.setItem(KEY, JSON.stringify(services)); } catch {} }
const ago = t => { const m = Math.max(1, Math.round((Date.now() - t) / 6e4)); return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };
const badge = s => `<span class="badge ${s}">${s === "building" ? "Deploying" : s[0].toUpperCase() + s.slice(1)}</span>`;

const NAV = [["#/", "Overview", "◧"], ["#/services", "Services", "▦"], ["#/new", "New", "＋"], ["#/storage", "Storage (Synx)", "☁"]];
function side(route) {
  $("#side").innerHTML = '<h6>Workspace</h6>' + NAV.map(([h, n, i]) =>
    `<a class="nav ${route === h ? "on" : ""}" href="${h}"><i>${i}</i>${n}</a>`).join("") +
    '<h6>Resources</h6><a class="nav" href="/"><i>↗</i>Synx dashboard</a>';
}

// ---------- views ----------
function overview() {
  const c = s => services.filter(x => x.status === s).length;
  return `<h1>Overview</h1><p class="sub">Everything running in your workspace.</p>
  <div class="stats">
    <div class="card stat"><small>Services</small><div>${services.length}</div></div>
    <div class="card stat"><small>Live</small><div style="color:var(--green)">${c("live")}</div></div>
    <div class="card stat"><small>Deploying</small><div style="color:var(--amber)">${c("building")}</div></div>
    <div class="card stat"><small>Failed</small><div style="color:var(--red)">${c("failed")}</div></div>
  </div>${list()}`;
}
let filter = "all", term = "";
function list() {
  const rows = services.filter(s => (filter === "all" || s.status === filter) && s.name.includes(term));
  const chips = ["all", "live", "building", "failed"].map(f => `<button class="chip ${filter === f ? "on" : ""}" data-f="${f}">${f === "all" ? "All" : f === "building" ? "Deploying" : f[0].toUpperCase() + f.slice(1)}</button>`).join("");
  return `<div class="row" style="justify-content:space-between"><div class="chips">${chips}</div><a class="btn pri" href="#/new">New service</a></div>
  <div class="card"><table><thead><tr><th>Name</th><th>Status</th><th class="hide-s">Type</th><th class="hide-s">Region</th><th>Updated</th></tr></thead><tbody>
  ${rows.map(s => `<tr class="link" data-go="#/service/${s.id}"><td><span class="name">${esc(s.name)}</span><div class="dim mono">${esc(s.url || s.repo || "—")}</div></td><td>${badge(s.status)}</td><td class="hide-s dim">${tname(s.type)}</td><td class="hide-s dim">${esc(s.region)}</td><td class="dim">${ago(s.deploys[0].at)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">No services match.</td></tr>`}
  </tbody></table></div>`;
}
function services_() { return `<h1>Services</h1><p class="sub">Apps, databases and jobs.</p>` + list(); }
function newPick() {
  return `<h1>New</h1><p class="sub">Choose what to create.</p><div class="grid3">${TYPES.map(t =>
    `<div class="card type" data-go="#/new/${t.id}"><div class="ico">${t.i}</div><h3>${t.n}</h3><p>${t.d}</p></div>`).join("")}</div>`;
}
function newForm(type) {
  const needsRepo = !["pg", "kv"].includes(type);
  return `<div class="crumb"><a href="#/new">New</a> / ${tname(type)}</div><h1>${tname(type)}</h1><p class="sub">Configure and deploy.</p>
  <form class="f" id="nf">
    <label>Name<input name="name" required pattern="[a-z0-9-]{2,40}" placeholder="my-app"></label>
    ${needsRepo ? `<label>Repository<input name="repo" required placeholder="owner/repo"></label><label>Branch<input name="branch" value="main"></label>` : ""}
    <label>Region<select name="region"><option>oregon</option><option>ohio</option><option>frankfurt</option><option>singapore</option></select></label>
    ${needsRepo ? `<label>Build command<input name="build" value="npm ci &amp;&amp; npm run build"></label>` : ""}
    ${["web", "worker"].includes(type) ? `<label>Start command<input name="start" value="npm start"></label>` : ""}
    <div><button class="btn pri" type="submit">Deploy</button></div>
  </form>`;
}
function detail(id, tab = "events") {
  const s = services.find(x => x.id === id);
  if (!s) return `<div class="empty">Service not found. <a href="#/services">Back</a></div>`;
  const tabs = ["events", "logs", "environment"].map(t => `<button class="tab ${tab === t ? "on" : ""}" data-tab="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("");
  let body = "";
  if (tab === "events") body = `<div class="card"><table><thead><tr><th>Deploy</th><th>Commit</th><th>Status</th><th>When</th></tr></thead><tbody>${s.deploys.map(d => `<tr><td>${esc(d.msg)}</td><td class="mono dim">${esc(d.commit)}</td><td>${badge(d.status)}</td><td class="dim">${ago(d.at)}</td></tr>`).join("")}</tbody></table></div>`;
  if (tab === "logs") body = `<div class="log" id="log">${s.logs.map(l => esc(l)).join("\n") || '<span class="t">No logs yet.</span>'}</div>`;
  if (tab === "environment") body = `<div class="card"><table><thead><tr><th>Key</th><th>Value</th></tr></thead><tbody>${s.env.map(e => `<tr><td class="mono">${esc(e.k)}</td><td class="mono dim">••••••••</td></tr>`).join("")}</tbody></table></div><p class="dim">Values are hidden. Demo mode keeps them in this browser only.</p>`;
  return `<div class="crumb"><a href="#/services">Services</a> / ${esc(s.name)}</div>
  <div class="row"><h1 style="margin:0">${esc(s.name)}</h1>${badge(s.status)}<div class="spacer"></div><button class="btn" id="redeploy">Redeploy</button></div>
  <p class="sub mono" style="margin-top:6px">${esc(s.url || s.repo || tname(s.type))}</p>
  <div class="tabs">${tabs}</div>${body}`;
}
async function storage() {
  let data = null, err = "";
  try { const r = await fetch("/api/overview", { credentials: "same-origin" }); if (r.ok) data = await r.json(); else err = r.status === 401 ? "Sign in to Synx to see your pooled storage." : "Synx returned " + r.status + "."; } catch { err = "Synx backend not reachable. Showing demo numbers."; }
  const demo = !data;
  if (demo) data = { accounts: [{ n: "Drive A", u: 6.2, limit: 15 }, { n: "Drive B", u: 11.4, limit: 15 }], types: [{ n: "Photos", c: "#9B87F5", u: 5 }, { n: "Video", c: "#FDBA5C", u: 9 }, { n: "Docs", c: "#EF6461", u: 1.6 }, { n: "Other", c: "#2EC4A0", u: 2 }], files: [], errors: [] };
  const used = data.accounts.reduce((s, a) => s + a.u, 0), cap = data.accounts.reduce((s, a) => s + a.limit, 0) || 1;
  return `<h1>Storage</h1><p class="sub">Your pooled Google Drive space from Synx, usable for deploy artifacts and uploads.</p>
  ${err ? `<div class="note">${esc(err)}</div>` : ""}
  <div class="stats"><div class="card stat"><small>Accounts</small><div>${data.accounts.length}</div></div><div class="card stat"><small>Used</small><div>${used.toFixed(1)} GB</div></div><div class="card stat"><small>Capacity</small><div>${cap.toFixed(0)} GB</div></div><div class="card stat"><small>Files</small><div>${data.files.length}</div></div></div>
  <div class="card" style="padding:16px;margin-bottom:16px"><div class="bar">${data.types.map(t => `<span title="${esc(t.n)}" style="width:${(t.u / cap * 100).toFixed(2)}%;background:${esc(t.c)}"></span>`).join("")}</div>
  <div class="row dim" style="margin-top:10px;gap:16px;flex-wrap:wrap">${data.types.map(t => `<span><span style="color:${esc(t.c)}">●</span> ${esc(t.n)} ${t.u.toFixed(1)} GB</span>`).join("")}</div></div>
  <div class="card"><table><thead><tr><th>Account</th><th>Used</th><th>Limit</th></tr></thead><tbody>${data.accounts.map(a => `<tr><td>${esc(a.n)}</td><td class="dim">${a.u.toFixed(2)} GB</td><td class="dim">${a.limit.toFixed(0)} GB</td></tr>`).join("")}</tbody></table></div>
  ${demo ? "" : '<p class="dim" style="margin-top:14px">Live data from your Synx backend.</p>'}`;
}

// ---------- deploy simulation ----------
function deploy(s, msg) {
  const d = { id: "dep-" + Math.random().toString(36).slice(2, 8), commit: Math.random().toString(16).slice(2, 9), msg, status: "building", at: Date.now() };
  s.deploys.unshift(d); s.status = "building"; s.logs = [];
  const steps = [`==> Cloning ${s.repo || "template"} (${s.branch || "main"})`, `==> Using Node.js 22`, `==> Running build: ${s.build}`, `==> Uploading build output`, `==> Starting service`, `==> Your service is live`];
  steps.forEach((l, i) => setTimeout(() => {
    s.logs.push(l);
    if (i === steps.length - 1) { d.status = "live"; s.status = "live"; }
    save();
    const lg = $("#log"); if (lg && location.hash.includes(s.id)) { lg.textContent = s.logs.join("\n"); lg.scrollTop = 1e9; }
    if (i === steps.length - 1 && /#\/(service|$|services)/.test(location.hash)) render();
  }, 700 * (i + 1)));
  save();
}

// ---------- router ----------
async function render() {
  const h = location.hash || "#/", v = $("#view");
  side(h.startsWith("#/service/") ? "#/services" : h.startsWith("#/new") ? "#/new" : h);
  let m;
  if (h === "#/") v.innerHTML = overview();
  else if (h === "#/services") v.innerHTML = services_();
  else if (h === "#/new") v.innerHTML = newPick();
  else if ((m = h.match(/^#\/new\/(\w+)$/))) v.innerHTML = newForm(m[1]);
  else if ((m = h.match(/^#\/service\/([\w-]+)(?:\/(\w+))?$/))) v.innerHTML = detail(m[1], m[2] || "events");
  else if (h === "#/storage") { v.innerHTML = '<div class="empty">Loading…</div>'; v.innerHTML = await storage(); }
  else v.innerHTML = '<div class="empty">Page not found.</div>';
  const nf = $("#nf");
  if (nf) nf.onsubmit = e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(nf)), type = h.split("/")[2];
    if (services.some(s => s.name === f.name)) { alert("A service with that name already exists."); return; }
    const s = mk(f.name, type, f.repo || "", f.branch || "", f.region, "building"); s.deploys = [];
    if (f.build) s.build = f.build; if (f.start) s.start = f.start;
    services.unshift(s); deploy(s, "Initial deploy"); location.hash = `#/service/${s.id}/logs`;
  };
  const rd = $("#redeploy"); if (rd) rd.onclick = () => { const s = services.find(x => x.id === h.split("/")[2]); deploy(s, "Manual redeploy"); location.hash = `#/service/${s.id}/logs`; render(); };
}
document.addEventListener("click", e => {
  const g = e.target.closest("[data-go]"); if (g) location.hash = g.dataset.go;
  const f = e.target.closest("[data-f]"); if (f) { filter = f.dataset.f; render(); }
  const t = e.target.closest("[data-tab]"); if (t) location.hash = location.hash.split("/").slice(0, 3).join("/") + "/" + t.dataset.tab;
});
$("#q").addEventListener("input", e => { term = e.target.value.toLowerCase(); if (!location.hash.startsWith("#/service")) { if (location.hash !== "#/services") location.hash = "#/services"; else render(); } });
window.addEventListener("hashchange", render);
render();
