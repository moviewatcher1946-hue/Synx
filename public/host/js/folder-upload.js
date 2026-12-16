// Folder upload for the dashboard. Keeps the folder structure: each file goes into the folder it came from,
// and empty folders are created too. Works from the "Upload folder" buttons and from dragging a folder onto the page.
// Plain file drops and the "Upload files" button are left to app.js.
import { upload, createFolder } from "../../js/drive.js";

const dirPick = document.getElementById("dirpick");
const tray = document.getElementById("tray");
let busy = false;

// The folder the Files page is showing ("" for the top level). Same rule app.js uses.
const currentFolder = () => (location.hash.startsWith("#/files/") ? decodeURIComponent(location.hash.slice(8)) : "");
const join = (a, b) => [a, b].filter(Boolean).join("/");

// Walks a dropped folder tree. Each file is recorded with the folder it sits in, relative to the dropped item.
async function walk(entry, parent, out) {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    out.files.push({ file, dir: parent });
    return;
  }
  const dir = join(parent, entry.name);
  out.dirs.add(dir);
  const reader = entry.createReader();
  for (;;) {
    // readEntries returns a batch at a time, so keep asking until it comes back empty.
    const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    for (const child of batch) await walk(child, dir, out);
  }
}

// Reads the folder picker's files. Each file has webkitRelativePath, like "homework/week 1/notes.pdf".
function fromInput(list) {
  const out = { files: [], dirs: new Set() };
  for (const file of list) {
    const parts = (file.webkitRelativePath || file.name).split("/");
    const folders = parts.slice(0, -1);
    let acc = "";
    for (const p of folders) { acc = join(acc, p); out.dirs.add(acc); }
    out.files.push({ file, dir: folders.join("/") });
  }
  return out;
}

async function run(out) {
  if (busy) return alert("An upload is already running. Wait for it to finish.");
  busy = true;
  const base = currentFolder();
  const jobs = out.files;
  const status = document.createElement("div");
  status.className = "sub2";
  tray.replaceChildren(status);
  tray.hidden = false;
  let failed = 0;
  try {
    // Create folders from the top down first, so empty folders exist even when nothing goes inside them.
    const dirs = [...out.dirs].sort((a, b) => a.split("/").length - b.split("/").length);
    for (const d of dirs) {
      status.textContent = `Creating folder ${d.split("/").pop()}`;
      try { await createFolder(join(base, d)); } catch {}
    }
    for (let i = 0; i < jobs.length; i++) {
      const { file, dir } = jobs[i];
      const label = `${i + 1} of ${jobs.length}: ${join(dir, file.name)}`;
      status.textContent = `Uploading ${label}`;
      try {
        await upload(file, p => { status.textContent = `Uploading ${label} (${Math.round(p * 100)}%)`; }, join(base, dir));
      } catch (e) {
        failed++;
        console.error(e);
      }
    }
    status.textContent = failed
      ? `${jobs.length - failed} uploaded, ${failed} failed. Check the console for details.`
      : `Uploaded ${jobs.length} file${jobs.length === 1 ? "" : "s"}. Refreshing…`;
  } finally {
    busy = false;
  }
  if (!failed) setTimeout(() => location.reload(), 1200);
}

// Dropping a folder: take the entries synchronously (the browser clears them after the event), then walk them.
// Drops that are only files are not handled here, so app.js keeps its normal file upload.
addEventListener("drop", async e => {
  const entries = [...(e.dataTransfer?.items || [])]
    .filter(i => i.kind === "file")
    .map(i => i.webkitGetAsEntry?.())
    .filter(Boolean);
  if (!entries.some(en => en.isDirectory)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  document.body.classList.remove("dropping");
  const out = { files: [], dirs: new Set() };
  for (const en of entries) await walk(en, "", out);
  run(out);
}, true);

// The folder picker.
dirPick.onchange = e => {
  const files = [...e.target.files];
  e.target.value = "";
  if (files.length) run(fromInput(files));
};
document.addEventListener("click", e => {
  if (e.target.closest("#s-updir, #b-updir")) dirPick.click();
});

// Adds the "Upload folder" buttons beside the file ones. The page redraws itself often, so this runs again after changes.
const FOLDER_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/><path d="M12 17v-5M9.5 14.5L12 12l2.5 2.5"/></svg>';
function addButtons() {
  const sideUp = document.getElementById("s-up");
  if (sideUp && !document.getElementById("s-updir")) {
    const b = document.createElement("button");
    b.className = "nav";
    b.id = "s-updir";
    b.type = "button";
    b.innerHTML = `${FOLDER_ICON}<span>Upload folder</span>`;
    sideUp.after(b);
  }
  const bigUp = document.getElementById("b-up");
  if (bigUp && !document.getElementById("b-updir")) {
    const b = document.createElement("button");
    b.className = "btn";
    b.id = "b-updir";
    b.type = "button";
    b.style.marginLeft = "10px";
    b.textContent = "Upload folder";
    bigUp.after(b);
  }
}
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; addButtons(); });
}).observe(document.body, { childList: true, subtree: true });
addButtons();
