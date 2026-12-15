// Extra behaviour for the dashboard that lives outside app.js:
//  - The file rows have no Download or Trash buttons. Their actions are in the right-click menu.
//  - The file right-click menu is the classic one: Download, Rename, Share, Properties, Delete.
//  - Left-click selection and right-click menus on a drive's own page (the drive's file list).
//  - Right-click on a drive card (Download entire drive, Properties).
//  - Video and audio play in the built-in player: double-click, double-tap, or Play in the file's right-click menu.
import { api } from "../../js/api.js";
import { download } from "../../js/drive.js";
import { playable, openPlayer, initPlayer } from "../../js/player.js";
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

// ---------- styles added through the stylesheet API (the page's security policy blocks <style> tags) ----------
// Row buttons are hidden: their actions are in the right-click menu.
// The drive page's selected rows get the same highlight as the Files page.
// Right-click menus use the classic page's look: square, #0d0d0d panel, hairline border, 36px items.
const dashSheet = new CSSStyleSheet();
dashSheet.insertRule("#view .acts{display:none!important}", 0);
dashSheet.insertRule("#view tr.picked td{background:rgba(139,92,246,.16)}", 1);
dashSheet.insertRule("#view tr.picked td:first-child{box-shadow:inset 3px 0 0 #8b5cf6}", 2);
dashSheet.insertRule(".ctx{position:fixed;z-index:80;display:flex;flex-direction:column;min-width:220px;padding:16px;background:#0d0d0d;border:.8px solid #4d4d4d;border-radius:0;box-shadow:0 4px 3px rgba(0,0,0,.07),0 2px 2px rgba(0,0,0,.06)}", 3);
dashSheet.insertRule(".ctx button{display:block;width:100%;height:36px;min-height:36px;padding:8px 12px;margin:0;text-align:left;background:none;border:0;border-radius:0;color:#e3e3e3;font:400 14px/20px Inter,system-ui,-apple-system,'Segoe UI',sans-serif;letter-spacing:.01em;cursor:pointer;white-space:nowrap}", 4);
dashSheet.insertRule(".ctx button:hover{background:#272727;color:#fff}", 5);
dashSheet.insertRule(".ctx button.danger{color:#f0989e}", 6);
dashSheet.insertRule(".ctx button.danger:hover{background:#272727;color:#f0989e}", 7);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, dashSheet];

// ---------- drive pages: make the file rows selectable, like the Files page ----------
// The drive page's rows carry a Download button with the file's id. That id is copied onto the row so the
// selection and right-click code in app.js can use it.
const view = document.getElementById("view");
function tagDrivePage() {
  if (!location.hash.startsWith("#/drive/")) return;
  const table = view.querySelector("table.tall");
  if (!table) return;
  // The bar above the list (filled in by app.js when files are selected)
  if (!document.getElementById("selbar")) {
    const bar = document.createElement("div");
    bar.id = "selbar";
    bar.className = "selbar-empty";
    table.parentNode.insertBefore(bar, table);
  }
  table.querySelectorAll("tbody tr").forEach(tr => {
    const b = tr.querySelector("button[data-dl]");
    if (b && !tr.hasAttribute("data-pick")) {
      tr.setAttribute("data-pick", "1");
      tr.setAttribute("data-id", b.dataset.dl);
    }
  });
}
new MutationObserver(tagDrivePage).observe(view, { childList: true, subtree: true });
addEventListener("hashchange", () => setTimeout(tagDrivePage, 0));

// ---------- double-click and double-tap: play video and audio ----------
// Runs first (capture phase). Other files keep their normal double-click (the preview window).
document.addEventListener("dblclick", e => {
  const row = e.target.closest(PICKS);
  if (!row || e.target.closest("button,a,input,label")) return;
  const f = snapById.get(row.dataset.id);
  if (!f || !playable(String(f.ext || "").toLowerCase())) return;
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
  if (!f || !playable(String(f.ext || "").toLowerCase())) return;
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
    if (!f || !playable(String(f.ext || "").toLowerCase())) continue;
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
