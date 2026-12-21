// Hide files and folders from the dashboard, and show them again with the PIN.
// Uses the existing routes in server/routes/hidden.js. Nothing here changes the server.
import { api } from "../../js/api.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let pin = null;
let target = null; // what was right-clicked: { kind: "file", id } or { kind: "folder", path }

// Remember what was right-clicked before the dashboard builds its menu.
document.addEventListener("contextmenu", e => {
  target = null;
  const row = e.target.closest("[data-pick][data-id]");
  if (row) { target = { kind: "file", id: row.dataset.id }; return; }
  const folder = e.target.closest("[data-folder]");
  if (folder) target = { kind: "folder", path: folder.dataset.folder };
}, true);

// Add a Hide item to the single-file and single-folder menus. Trash and multi-select menus don't get it.
new MutationObserver(muts => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (!(n instanceof HTMLElement) || !n.classList.contains("ctx") || !target) continue;
    const labels = [...n.querySelectorAll("button")].map(b => b.textContent.trim());
    const single = target.kind === "file" ? labels.includes("Share") : labels.includes("Move folder to Trash");
    if (!single) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.textContent = "Hide";
    b.addEventListener("click", e => {
      e.stopPropagation();
      n.remove();
      hideTarget().catch(x => alert(x.message));
    });
    n.appendChild(b);
  }
}).observe(document.body, { childList: true });

async function postHidden(body) {
  const r = await fetch("/api/hidden", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || "Could not hide this item.");
}

async function hideTarget() {
  if (!target) return;
  const data = await api.overview();
  if (target.kind === "file") {
    const f = data.files.find(x => String(x.id) === target.id);
    if (!f) throw new Error("File not found. Refresh the page and try again.");
    if (f.parts) throw new Error("Files split across drives can't be hidden yet.");
    await postHidden({ acc: f.acc, id: f.id, name: `${f.name}.${f.ext}`, kind: "file" });
  } else {
    const name = target.path.split("/").pop();
    for (const x of data.folders.filter(x => x.path === target.path)) {
      await postHidden({ acc: x.acc, id: x.id, name, kind: "folder" });
    }
  }
  location.reload();
}

// "Hidden" link in the sidebar footer, on every page.
const addNav = () => {
  const foot = document.querySelector("#side .foot");
  if (!foot || document.getElementById("hide-nav")) return;
  const a = document.createElement("a");
  a.id = "hide-nav";
  a.className = "nav";
  a.href = "#/hidden";
  a.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-2.6 3.3M6.6 6.6A16 16 0 0 0 2.5 12s3.5 6 9.5 6a9.6 9.6 0 0 0 4.1-.9"/></svg><span>Hidden</span>`;
  foot.prepend(a);
};
const side = document.getElementById("side");
if (side) new MutationObserver(addNav).observe(side, { childList: true, subtree: true });

// ---------- the Hidden page ----------
const onHidden = () => location.hash === "#/hidden";
const view = () => document.getElementById("view");
const frame = body => `<div class="head"><h1>Hidden</h1></div><p class="sub2" style="margin:-28px 0 20px">Hidden items stay off the dashboard until you show them again.</p>${body}`;

async function renderHidden() {
  const v = view();
  if (!v) return;
  if (!pin) {
    v.innerHTML = frame(`<div class="empty">Enter your PIN to see hidden items. <button class="btn" type="button" data-hide-try>Enter PIN</button></div>`);
    return;
  }
  v.innerHTML = frame(`<div class="empty">Loading…</div>`);
  const r = await fetch("/api/hidden", { credentials: "same-origin", cache: "no-store", headers: { "X-Hide-Pin": pin } });
  if (r.status === 403) {
    pin = null;
    v.innerHTML = frame(`<div class="note plain"><span>Wrong PIN.</span></div><button class="btn" type="button" data-hide-try>Try again</button>`);
    return;
  }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) {
    v.innerHTML = frame(`<div class="note plain"><span>${esc(b.error || "Could not load hidden items.")}</span></div>`);
    return;
  }
  const items = b.hidden || [];
  v.innerHTML = frame(items.length
    ? `<table class="tall"><thead><tr><th>Name<span class="cnt">${items.length}</span></th><th>Type</th><th></th></tr></thead><tbody>${items.map(it => `<tr><td><div class="nm"><span class="t">${esc(it.name || it.id)}</span></div></td><td>${esc(it.kind)}</td><td><div class="acts" style="display:flex"><button class="btn o sm" type="button" data-hide-show data-acc="${esc(it.acc)}" data-id="${esc(it.id)}">Show</button></div></td></tr>`).join("")}</tbody></table>`
    : `<div class="empty">Nothing is hidden.</div>`);
}

// Buttons on the Hidden page.
document.addEventListener("click", async e => {
  if (e.target.closest("[data-hide-try]")) {
    const p = prompt("Enter your hide PIN");
    if (!p) return;
    pin = p;
    return renderHidden();
  }
  const show = e.target.closest("[data-hide-show]");
  if (show) {
    show.disabled = true;
    try {
      const r = await fetch("/api/hidden/remove", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Hide-Pin": pin },
        body: JSON.stringify({ acc: show.dataset.acc, id: show.dataset.id }),
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        alert(b.error || "Could not show this item.");
      }
    } finally {
      show.disabled = false;
    }
    // The dashboard's file list is loaded once per page, so reload to see the restored item.
    return renderHidden();
  }
});

addEventListener("hashchange", () => { if (onHidden()) setTimeout(renderHidden, 0); });
// The dashboard's own router shows "Page not found" for unknown pages, so put the Hidden page back after it.
if (view()) new MutationObserver(() => {
  if (onHidden() && view().textContent.includes("Page not found")) renderHidden();
}).observe(view(), { childList: true, subtree: true });
if (onHidden()) renderHidden();
