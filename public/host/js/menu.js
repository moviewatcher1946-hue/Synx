// Right-click menu for drive rows on the Overview page (Download entire drive, Properties).
// File rows are handled in app.js. This file only handles drive rows, and it runs first in the capture phase.
import { api } from "../../js/api.js";
import { download } from "../../js/drive.js";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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

// The overview's data is cached for half a minute, so opening the menu does not reload every drive.
let cache = null, cachedAt = 0;
async function overviewData() {
  if (!cache || Date.now() - cachedAt > 30000) { cache = await api.overview(); cachedAt = Date.now(); }
  return cache;
}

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
