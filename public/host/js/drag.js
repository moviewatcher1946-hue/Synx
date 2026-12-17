// Drag to move: lift a file (or several selected files) and drop it on a drive to move it there.
//  - Pooled files (split across drives) cannot be moved this way.
//  - Files already on that drive, and files over 1 GB, are skipped (the whole file is held in this browser while it moves).
//  - The copy is uploaded to the drive first. Only after it is complete is the original moved to Trash, so nothing is lost
//    if a copy fails.
import { api } from "../../js/api.js";
import { fetchBlob, upload } from "../../js/drive.js";

const MAX_BYTES = 1024 ** 3;
const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", mp4: "video/mp4", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", txt: "text/plain", md: "text/plain", csv: "text/csv", json: "application/json", zip: "application/zip", cbz: "application/vnd.comicbook+zip" };
const mimeOf = f => MIME[String(f.ext || "").toLowerCase()] || "application/octet-stream";
const nameOf = f => `${f.name}${f.ext ? "." + f.ext : ""}`;
const pooled = f => (f.parts?.length || 0) > 1;
const view = () => document.getElementById("view");

// Styles are added through the stylesheet API (the page's security policy blocks <style> tags).
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
.dl-ghost{position:fixed;top:-500px;left:-500px;max-width:260px;padding:8px 12px;background:#141414;border:1px solid #8a8a8a;color:#f0f0f0;font:13px/18px Inter,system-ui,-apple-system,"Segoe UI",sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 16px 40px rgba(0,0,0,.6);transform:rotate(-1deg) scale(1.04)}
#view [data-pick][data-id]{cursor:grab}
#view [data-pick][data-id].dl-lifting{opacity:.4;transition:opacity .18s ease}
#view tr.dl-lifting td{background:#141414}
#view .gcard.dl-lifting{opacity:.6;transform:translateY(-4px) scale(1.02);box-shadow:0 14px 30px rgba(0,0,0,.55);transition:transform .18s cubic-bezier(.16,1,.3,1),box-shadow .18s ease,opacity .18s ease}
#view [data-go^="#/drive/"].dl-drop td{background:rgba(139,92,246,.2)!important;box-shadow:inset 0 0 0 1px #8b5cf6}
#view .gcard[data-go^="#/drive/"].dl-drop{outline:1px solid #8b5cf6;outline-offset:-1px}
`);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

// Files get draggable as the page draws them (app.js redraws the page often, so this runs again after changes).
let queued = false;
function markDraggable() {
  document.querySelectorAll("#view [data-pick][data-id]:not([draggable])").forEach(el => el.setAttribute("draggable", "true"));
}
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; markDraggable(); });
}).observe(document.body, { childList: true, subtree: true });
markDraggable();

let dragging = null; // ids being dragged
const picked = () => [...view().querySelectorAll(".picked[data-id]")].map(el => el.dataset.id);
const driveRow = el => el?.closest?.('#view [data-go^="#/drive/"]');
const driveKey = row => decodeURIComponent(/^#\/drive\/(.+)$/.exec(row.dataset.go)?.[1] || "");

function lift(ids) {
  ids.forEach(id => document.querySelectorAll(`#view [data-pick][data-id="${CSS.escape(String(id))}"]`).forEach(el => el.classList.add("dl-lifting")));
}
function clearLift() {
  document.querySelectorAll(".dl-lifting").forEach(el => el.classList.remove("dl-lifting"));
  document.querySelectorAll(".dl-drop").forEach(el => el.classList.remove("dl-drop"));
}

document.addEventListener("dragstart", e => {
  const src = e.target.closest?.("#view [data-pick][data-id]");
  if (!src || location.hash.startsWith("#/trash")) return;
  const ids = src.classList.contains("picked") ? picked() : [src.dataset.id];
  dragging = ids;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("application/x-synx-file", ids.join(","));
  // The drag preview: a small card with the name (or the count), slightly tilted so it reads as lifted.
  const ghost = document.createElement("div");
  ghost.className = "dl-ghost";
  ghost.textContent = ids.length === 1 ? (src.querySelector(".nm .t, .gname")?.textContent.trim() || "1 file") : `${ids.length} files`;
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, 14, 14);
  setTimeout(() => ghost.remove(), 0);
  requestAnimationFrame(() => lift(ids));
});
document.addEventListener("dragend", () => { dragging = null; clearLift(); });

// A drive row lights up while a dragged file is over it.
document.addEventListener("dragover", e => {
  if (!dragging) return;
  const row = driveRow(e.target);
  document.querySelectorAll(".dl-drop").forEach(el => el !== row && el.classList.remove("dl-drop"));
  if (!row) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  row.classList.add("dl-drop");
}, true);
document.addEventListener("dragleave", e => {
  if (!dragging) return;
  const row = driveRow(e.target);
  if (row && !row.contains(e.relatedTarget)) row.classList.remove("dl-drop");
}, true);

document.addEventListener("drop", e => {
  if (!dragging) return;
  const row = driveRow(e.target);
  const ids = dragging;
  dragging = null;
  clearLift();
  if (!row) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  moveFiles(ids, driveKey(row));
}, true);

// ---------- status line (the same tray the uploads use) ----------
function status(text, bad) {
  const t = document.getElementById("tray");
  t.hidden = !text;
  t.textContent = text || "";
  t.classList.toggle("bad", !!bad);
}

// ---------- the move ----------
async function moveOne(f, key, onP) {
  const blob = await fetchBlob(f, mimeOf(f));
  const copy = new File([blob], nameOf(f), { type: mimeOf(f) });
  await upload(copy, onP, f.path || "", key);                  // the copy goes to the new drive first
  await api.setTrashed([{ acc: f.acc, id: f.id }], true);      // then the original goes to Trash
}

async function moveFiles(ids, key) {
  const d = await api.overview().catch(() => null);
  if (!d) return status("Could not load your files. Try again.", true);
  const byId = new Map(d.files.map(f => [String(f.id), f]));
  const files = ids.map(id => byId.get(String(id))).filter(Boolean);
  const label = d.accounts.find(a => a.k === key)?.n || "that drive";
  const split = files.filter(pooled);
  const same = files.filter(f => !pooled(f) && f.acc === key);
  const big = files.filter(f => !pooled(f) && f.acc !== key && (f.bytes || 0) > MAX_BYTES);
  const todo = files.filter(f => !split.includes(f) && !same.includes(f) && !big.includes(f));
  const notes = [];
  if (split.length) notes.push(`${split.length} split across drives can't be moved by drag`);
  if (same.length) notes.push(`${same.length} already on ${label}`);
  if (big.length) notes.push(`${big.length} over 1 GB can't be moved by drag`);
  if (!todo.length) return status(notes.join(". ") + ".", true);
  const n = todo.length;
  if (!confirm(`Move ${n} file${n === 1 ? "" : "s"} to ${label}? Each original goes to Trash once its copy is complete.`)) return status("");
  let ok = 0, fail = "";
  for (let i = 0; i < n; i++) {
    const f = todo[i];
    try {
      await moveOne(f, key, p => status(`Moving ${i + 1} of ${n}: ${nameOf(f)} (${Math.round(p * 100)}%)`));
      ok++;
    } catch (err) {
      fail = fail || `${nameOf(f)}: ${err.message}`;
    }
  }
  let msg = `Moved ${ok} of ${n} to ${label}.`;
  if (notes.length) msg += " " + notes.join(". ") + ".";
  if (fail) msg += " " + fail;
  status(msg, !!fail);
  if (ok) setTimeout(() => location.reload(), 1500);
}
