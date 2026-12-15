// Right-click menu for the dashboard. Files and drive cards get a menu that reuses the buttons and actions
// the page already has. Left-click behaviour is unchanged. Only the /host/ page loads this file.
import {say} from "./utils.js";
import {state} from "./state.js";
import {download} from "./drive.js";

const LABEL = {play: "Play", pv: "Preview", dl: "Download", rm: "Delete", restore: "Restore"};

const menu = document.createElement("div");
menu.id = "ctxMenu";
menu.hidden = true;
menu.setAttribute("role", "menu");
menu.style.cssText = "position:fixed;z-index:200;min-width:240px;padding:6px 0;border-radius:10px;background:#1c1c20;border:1px solid #2e2e36;box-shadow:0 10px 30px rgba(0,0,0,.5);color:#e8e8ee;font:500 14px Inter,system-ui,sans-serif";
document.body.appendChild(menu);

const hide = () => { menu.hidden = true; menu.replaceChildren(); };

function option(label, fn, disabled) {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", "menuitem");
  b.textContent = label;
  b.disabled = !!disabled;
  b.style.cssText = "display:block;width:100%;text-align:left;background:none;border:0;color:inherit;padding:9px 16px;font:inherit;cursor:pointer";
  b.onmouseenter = () => { b.style.background = "#2a2a32"; };
  b.onmouseleave = () => { b.style.background = "none"; };
  b.onclick = () => { hide(); fn(); };
  return b;
}

function divider() {
  const d = document.createElement("div");
  d.style.cssText = "height:1px;margin:6px 0;background:#2e2e36";
  return d;
}

function openAt(x, y, nodes) {
  menu.replaceChildren(...nodes);
  menu.hidden = false;
  // Keep the menu inside the screen.
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + "px";
  menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + "px";
}

// ----- files: reuse the card or row buttons, so each action runs exactly as it does on left-click -----
function fileMenu(row, id, x, y) {
  const nodes = [...row.querySelectorAll("button[data-a][data-id]")]
    .filter(b => b.dataset.id === id)
    .map(b => option(LABEL[b.dataset.a] || b.textContent, () => b.click()));
  if (!nodes.length) return false;
  const f = [...state.files, ...state.viewFiles].find(x => x.id === id);
  const head = document.createElement("div");
  head.textContent = f ? `${f.name}.${f.ext}` : "File";
  head.style.cssText = "padding:6px 16px 8px;color:#8a8a94;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:320px";
  openAt(x, y, [head, divider(), ...nodes]);
  return true;
}

// ----- drive cards: download the whole drive, show its details, or rename it -----
async function downloadDrive(acc) {
  const files = state.files.filter(f => f.acc === acc.k);
  if (state.demo) return say("Demo mode: downloads are disabled.");
  if (!files.length) return say(`${acc.n} has no files to download.`, true);
  for (let i = 0; i < files.length; i++) {
    say(`Downloading ${i + 1} of ${files.length} from ${acc.n}`);
    try {
      await download(files[i], () => {});
    } catch (e) {
      if (e.name === "AbortError") return say("Download cancelled.");
      return say(e.message, true);
    }
  }
  say(`Downloaded ${files.length} file${files.length === 1 ? "" : "s"} from ${acc.n}.`);
}

function driveMenu(card, k, x, y) {
  const acc = state.accounts.find(a => a.k === k);
  if (!acc) return false;
  const count = state.files.filter(f => f.acc === k).length;
  const gb = n => (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + " GB";
  openAt(x, y, [
    option(`Download entire drive (${count})`, () => downloadDrive(acc), !count),
    option("Properties", () => say(`${acc.n}: ${gb(acc.u)} used of ${gb(acc.limit || 0)} · ${acc.cnt} file${acc.cnt === 1 ? "" : "s"}`)),
    option("Rename", () => card.querySelector(".more")?.click()),
  ]);
  return true;
}

document.addEventListener("contextmenu", e => {
  const fileRow = e.target.closest("#files .fcard, #files tbody tr");
  if (fileRow) {
    const id = fileRow.querySelector("[data-sel]")?.dataset.sel;
    if (id && fileMenu(fileRow, id, e.clientX, e.clientY)) { e.preventDefault(); return; }
  }
  const card = e.target.closest("#folders .folder[data-k]");
  if (card && !card.classList.contains("skel")) {
    if (driveMenu(card, card.dataset.k, e.clientX, e.clientY)) { e.preventDefault(); }
  }
});

document.addEventListener("pointerdown", e => { if (!menu.hidden && !menu.contains(e.target)) hide(); });
addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
addEventListener("scroll", hide, true);
addEventListener("resize", hide);
