// The loading panel: a calm status card in the corner while a drive's files load. It shows only when a drive is
// opened. If the files are already here (the server cache is warm), it goes straight to "ready" instead of playing
// the whole sequence.
let panel = null, head = null, body = null, fill = null;
let stepTimers = [], timers = [], obs = null, done = false;
const view = () => document.getElementById("view");
const driveKey = () => { const m = /^#\/drive\/(.+)$/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };
const stamp = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, "0")).join(":"); };
const later = (ms, fn) => timers.push(setTimeout(fn, ms));
const stepLater = (ms, fn) => stepTimers.push(setTimeout(fn, ms));
const clearSteps = () => { stepTimers.forEach(clearTimeout); stepTimers = []; };

function stop() {
  clearSteps();
  timers.forEach(clearTimeout);
  timers = [];
  obs?.disconnect();
  obs = null;
}
function hide() {
  stop();
  if (panel) { panel.hidden = true; panel.replaceChildren(); }
}
function line(text, cls) {
  const d = document.createElement("div");
  d.className = "ll-line" + (cls ? " " + cls : "");
  const t = document.createElement("span");
  t.className = "ll-t";
  t.textContent = stamp();
  d.append(t, document.createTextNode(text));
  body.appendChild(d);
}
function progress(p) { fill.style.width = p + "%"; }
// The drive page draws a table once its files are here (even an empty one).
const ready = () => !!view()?.querySelector("table.tall");

function finish() {
  if (done) return;
  done = true;
  clearSteps();
  obs?.disconnect();
  obs = null;
  line("file list ready", "done");
  progress(100);
  head.classList.add("done");
  head.querySelector(".ll-title").textContent = "Ready";
  later(1800, () => { panel.classList.add("out"); later(700, hide); });
}

function build(key) {
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "loadlog";
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "polite");
    document.body.appendChild(panel);
  }
  panel.replaceChildren();
  head = document.createElement("div");
  head.className = "ll-head";
  head.innerHTML = '<span class="ll-dot"></span><span class="ll-title">Loading drive</span><span class="ll-key"></span>';
  head.querySelector(".ll-key").textContent = key.length > 12 ? key.slice(0, 12) + "…" : key;
  body = document.createElement("div");
  body.className = "ll-body";
  const bar = document.createElement("div");
  bar.className = "ll-bar";
  fill = document.createElement("i");
  bar.appendChild(fill);
  panel.append(head, body, bar);
  panel.hidden = false;
  panel.classList.remove("out");
  progress(0);
}

function start() {
  stop();
  const key = driveKey();
  if (!key) return hide();
  done = false;
  build(key);
  const steps = ["connecting to Google Drive", "requesting file list", "reading folders", "building file index"];
  // One line about every 900 ms: slow enough to read, quick enough to keep moving.
  steps.forEach((s, i) => stepLater(i * 900, () => { line(s); progress(Math.round((i + 1) / steps.length * 75)); }));
  const v = view();
  if (v) {
    obs = new MutationObserver(() => { if (ready()) finish(); });
    obs.observe(v, { childList: true, subtree: true });
  }
  // Already loaded (cache warm): skip the rest of the sequence.
  later(300, () => { if (ready()) finish(); });
  later(20000, () => { if (!done) line("still waiting for Drive …"); });
}

addEventListener("hashchange", start);
start();
