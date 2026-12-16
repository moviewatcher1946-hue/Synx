// The loading log: when a drive is opened, a small terminal log types out in the corner while its files load.
// It fades away once the file list is on screen. Other pages don't show it.
let panel = null, timers = [], obs = null, done = false;
const view = () => document.getElementById("view");
const driveKey = () => { const m = /^#\/drive\/(.+)$/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };
const stamp = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, "0")).join(":"); };
const later = (ms, fn) => timers.push(setTimeout(fn, ms));

function stop() {
  timers.forEach(clearTimeout);
  timers = [];
  obs?.disconnect();
  obs = null;
}
function line(text, cls) {
  const d = document.createElement("div");
  d.className = "ll-line" + (cls ? " " + cls : "");
  const t = document.createElement("span");
  t.className = "ll-t";
  t.textContent = stamp();
  d.append(t, document.createTextNode(text));
  panel.appendChild(d);
}
function hide() {
  stop();
  if (panel) { panel.hidden = true; panel.replaceChildren(); }
}
// The drive page draws a table once its files are here (even an empty one).
const ready = () => !!view()?.querySelector("table.tall");

function finish() {
  if (done) return;
  done = true;
  obs?.disconnect();
  obs = null;
  line("file list ready", "done");
  later(700, () => { panel.classList.add("out"); later(450, hide); });
}

function start() {
  stop();
  const key = driveKey();
  if (!key) return hide();
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "loadlog";
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "polite");
    document.body.appendChild(panel);
  }
  panel.hidden = false;
  panel.classList.remove("out");
  panel.replaceChildren();
  done = false;
  const steps = ["connecting to Google Drive", `opening drive ${key.slice(0, 18)}`, "requesting file list", "reading folders", "building file index"];
  steps.forEach((s, i) => later(i * 380, () => line(s)));
  const v = view();
  if (v) {
    obs = new MutationObserver(() => { if (ready()) finish(); });
    obs.observe(v, { childList: true, subtree: true });
  }
  later(steps.length * 380 + 150, () => { if (ready()) finish(); });
  later(20000, () => { if (!done) line("still waiting for Drive …"); });
}

addEventListener("hashchange", start);
start();
