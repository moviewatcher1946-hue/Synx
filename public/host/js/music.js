// Music player, Spotify's layout with Render's colours.
//  - Computer: a bottom bar with the now-playing song on the left, shuffle / previous / play / next / repeat and a seek bar
//    in the middle, and the queue and volume on the right. Double-click a song to play it.
//  - Phone: a compact bar above the tabs (title, play, next). Tap a song to play it. Tap the bar to open the full screen.
//  - The queue is the songs in the list you started from, in order. Shuffle keeps the current song playing.
//  - Audio streams through the service worker, the same as video.
import { api } from "../../js/api.js";
import { streamUrl } from "../../js/player.js";

const AUDIO = /^(mp3|m4a|aac|wav|ogg|opus|flac)$/i;
const isAudio = f => AUDIO.test(String(f.ext || ""));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const phone = matchMedia("(max-width:900px)");
const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.5" height="14" rx="1.2"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.2"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5.5v13a1 1 0 0 0 1.6.8l8.6-6.5a1 1 0 0 0 0-1.6L7.6 4.7A1 1 0 0 0 6 5.5z"/><rect x="17" y="5" width="2.6" height="14" rx="1"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 5.5v13a1 1 0 0 1-1.6.8l-8.6-6.5a1 1 0 0 1 0-1.6l8.6-6.5A1 1 0 0 1 18 5.5z"/><rect x="4.4" y="5" width="2.6" height="14" rx="1"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h12M4 12h12M4 18h8M18 15v6M15 18h6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
};

// ---------- styles: Render's colours (from render.com) with Spotify's player layout ----------
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
:root{--m-bg:#0d0d0d;--m-panel:#141414;--m-hover:#1f1f1f;--m-line:#2a2a2a;--m-text:#ffffff;--m-muted:#a8a8a8;--m-dim:#6b6b6b;--m-accent:#6c35f5}
.mx{position:fixed;left:0;right:0;bottom:0;z-index:44;height:88px;display:grid;grid-template-columns:minmax(180px,1fr) minmax(320px,2fr) minmax(180px,1fr);align-items:center;gap:16px;padding:0 18px;background:var(--m-panel);border-top:1px solid var(--m-line);color:var(--m-text);font:13px/18px Inter,system-ui,-apple-system,"Segoe UI",sans-serif;animation:mx-in .35s cubic-bezier(.16,1,.3,1) both}
.mx[hidden]{display:none}
.mx-now{display:flex;align-items:center;gap:12px;min-width:0}
.mx-art,.np-art{background:linear-gradient(135deg,#2a1656,#6c35f5 55%,#e96770);color:#fff;display:grid;place-items:center;flex:none}
.mx-art{width:56px;height:56px;font-size:20px}
.mx-t{min-width:0}
.mx-t b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-t span{display:block;color:var(--m-muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-c{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.mx-btns{display:flex;align-items:center;gap:18px}
.mx-b{width:32px;height:32px;display:grid;place-items:center;background:none;border:0;color:var(--m-muted);cursor:pointer;border-radius:50%;transition:color .15s ease,transform .14s cubic-bezier(.16,1,.3,1),opacity .15s ease}
.mx-b:hover{color:#fff}
.mx-b:active{transform:scale(.92)}
.mx-b.on{color:var(--m-accent)}
.mx-b svg{width:18px;height:18px}
.mx-play{width:36px;height:36px;background:#fff;color:#0d0d0d}
.mx-play:hover{color:#0d0d0d;opacity:.9}
.mx-play svg{width:16px;height:16px}
.mx-seek{display:flex;align-items:center;gap:10px;width:100%;max-width:560px;color:var(--m-dim);font:500 11px/14px "DM Mono",ui-monospace,monospace}
.mx-seek input{flex:1;min-width:0}
.mx-r{display:flex;align-items:center;justify-content:flex-end;gap:12px;color:var(--m-muted)}
.mx-r input{width:110px}
input[type=range]{-webkit-appearance:none;appearance:none;height:4px;background:transparent;cursor:pointer}
input[type=range]::-webkit-slider-runnable-track{height:4px;background:linear-gradient(90deg,#fff var(--p,0%),#3a3a3a var(--p,0%));border-radius:2px}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;border-radius:50%;background:#fff;margin-top:-4px;opacity:0;transition:opacity .15s ease}
input[type=range]:hover::-webkit-slider-thumb,input[type=range]:focus::-webkit-slider-thumb{opacity:1}
input[type=range]::-moz-range-track{height:4px;background:#3a3a3a;border-radius:2px}
input[type=range]::-moz-range-progress{height:4px;background:#fff;border-radius:2px}
input[type=range]::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:#fff;opacity:0}
input[type=range]:hover::-moz-range-thumb{opacity:1}
.np{position:fixed;inset:0;z-index:60;background:var(--m-bg);overflow:auto;display:flex;justify-content:center;color:var(--m-text);font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;animation:np-up .32s cubic-bezier(.16,1,.3,1) both}
.np[hidden]{display:none}
.np-in{width:100%;max-width:440px;padding:18px 22px 40px;display:flex;flex-direction:column;gap:18px}
.np-top{display:flex;align-items:center;justify-content:space-between;color:var(--m-dim);font:12px/16px "DM Mono",ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase}
.np-top button{background:none;border:0;color:var(--m-text);cursor:pointer;width:40px;height:40px;display:grid;place-items:center;border-radius:50%}
.np-top button svg{width:22px;height:22px}
.np-art{width:100%;aspect-ratio:1/1;font-size:88px;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.np-meta b{display:block;font:600 22px/28px Inter,system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.np-meta span{display:block;color:var(--m-muted);font-size:14px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.np-seek input{width:100%}
.np-times{display:flex;justify-content:space-between;font:12px/16px "DM Mono",ui-monospace,monospace;color:var(--m-dim);margin-top:4px}
.np-ctl{display:flex;align-items:center;justify-content:space-between}
.np-ctl .mx-b{width:52px;height:52px}
.np-ctl .mx-b svg{width:26px;height:26px}
.np-ctl .mx-play{width:72px;height:72px}
.np-ctl .mx-play svg{width:30px;height:30px}
.np-ctl .mx-b.on{color:var(--m-accent)}
.np-q{border-top:1px solid var(--m-line);padding-top:12px}
.np-q h4{margin:0 0 8px;font:500 13px/18px Inter,system-ui,sans-serif;color:var(--m-muted)}
.np-q button{display:flex;width:100%;align-items:center;gap:10px;background:none;border:0;color:var(--m-text);padding:8px 4px;text-align:left;cursor:pointer;font:13px/18px Inter,system-ui,sans-serif;border-radius:0}
.np-q button:hover{background:var(--m-hover)}
.np-q button span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.np-q button em{font-style:normal;color:var(--m-dim);font-size:12px}
@keyframes mx-in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes np-up{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}
/* The page keeps clear of the bar */
html.mx-on .main,html.mx-on .wrap,html.mx-on main{padding-bottom:112px!important}
/* Phone: a compact bar above the tab bar */
@media (max-width:900px){
  .mx{grid-template-columns:1fr auto;height:60px;gap:8px;padding:0 10px;left:8px;right:8px;bottom:calc(72px + env(safe-area-inset-bottom,0px));border:1px solid var(--m-line);box-shadow:0 10px 28px rgba(0,0,0,.5)}
  .mx-c,.mx-r,.mx-seek{display:none}
  .mx-art{width:40px;height:40px}
  .mx-btns{gap:0}
  .mx-btns .mx-b:not(.mx-play){display:none}
  .mx-play{width:40px;height:40px}
  html.mx-on .wrap,html.mx-on main{padding-bottom:150px!important}
}
@media (prefers-reduced-motion:reduce){.mx,.np{animation:none}}
`);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

// ---------- the bar and the full screen ----------
const bar = document.createElement("div");
bar.id = "mx"; bar.className = "mx"; bar.hidden = true;
bar.innerHTML = `
  <div class="mx-now"><div class="mx-art" aria-hidden="true">♪</div><button class="mx-t" id="mxOpen" type="button" aria-label="Open now playing" style="all:unset;cursor:pointer;min-width:0"><b id="mxTitle"></b><span id="mxArtist"></span></button></div>
  <div class="mx-c">
    <div class="mx-btns">
      <button class="mx-b" id="mxShuffle" type="button" aria-label="Shuffle">${ICON.shuffle}</button>
      <button class="mx-b" id="mxPrev" type="button" aria-label="Previous">${ICON.prev}</button>
      <button class="mx-b mx-play" id="mxPlay" type="button" aria-label="Play">${ICON.play}</button>
      <button class="mx-b" id="mxNext" type="button" aria-label="Next">${ICON.next}</button>
      <button class="mx-b" id="mxRepeat" type="button" aria-label="Repeat">${ICON.repeat}</button>
    </div>
    <div class="mx-seek"><span id="mxNow">0:00</span><input type="range" id="mxSeek" min="0" max="1000" value="0" aria-label="Seek"><span id="mxLen">0:00</span></div>
  </div>
  <div class="mx-r"><button class="mx-b" id="mxQueue" type="button" aria-label="Queue">${ICON.queue}</button><input type="range" id="mxVol" min="0" max="1" step="0.01" value="1" aria-label="Volume"></div>`;
const np = document.createElement("div");
np.id = "np"; np.className = "np"; np.hidden = true; np.setAttribute("role", "dialog"); np.setAttribute("aria-label", "Now playing");
np.innerHTML = `<div class="np-in">
  <div class="np-top"><button id="npClose" type="button" aria-label="Close">${ICON.down}</button><span>Now playing</span><span style="width:40px"></span></div>
  <div class="np-art" id="npArt">♪</div>
  <div class="np-meta"><b id="npTitle"></b><span id="npArtist"></span></div>
  <div class="np-seek"><input type="range" id="npSeek" min="0" max="1000" value="0" aria-label="Seek"><div class="np-times"><span id="npNow">0:00</span><span id="npLen">0:00</span></div></div>
  <div class="np-ctl">
    <button class="mx-b" id="npShuffle" type="button" aria-label="Shuffle">${ICON.shuffle}</button>
    <button class="mx-b" id="npPrev" type="button" aria-label="Previous">${ICON.prev}</button>
    <button class="mx-b mx-play" id="npPlay" type="button" aria-label="Play">${ICON.play}</button>
    <button class="mx-b" id="npNext" type="button" aria-label="Next">${ICON.next}</button>
    <button class="mx-b" id="npRepeat" type="button" aria-label="Repeat">${ICON.repeat}</button>
  </div>
  <div class="np-q"><h4>Up next</h4><div id="npQueue"></div></div>
</div>`;
document.body.append(bar, np);

const $ = id => document.getElementById(id);
const audio = new Audio();
audio.preload = "auto";

// ---------- state ----------
// queue: the songs in list order. order: the play order (indexes into queue). pos: where we are in order.
const S = { queue: [], order: [], pos: -1, shuffle: false, repeat: "off", accs: {}, data: null, dragging: null };
const current = () => S.queue[S.order[S.pos]] || null;

// Keeps the overview data so the click handler can decide at once whether a row is a song.
api.overview().then(d => { S.data = d; S.accs = Object.fromEntries(d.accounts.map(a => [a.k, a.n])); }).catch(() => {});
const songById = id => S.data?.files.find(f => String(f.id) === String(id) && isAudio(f)) || null;

async function swReady() {
  if (navigator.serviceWorker?.controller) return true;
  if (!("serviceWorker" in navigator)) return false;
  return new Promise(res => {
    const t = setTimeout(() => res(false), 4000);
    navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(t); res(true); }, { once: true });
  });
}
function note(text) {
  const t = $("tray");
  t.hidden = !text;
  t.textContent = text || "";
  if (text) setTimeout(() => { if (t.textContent === text) { t.hidden = true; t.textContent = ""; } }, 3000);
}

async function playAt(p) {
  if (p < 0 || p >= S.order.length) return stop();
  S.pos = p;
  const f = current();
  const ok = await swReady();
  if (!ok) return note("Music is still starting. Try again in a moment.");
  audio.src = streamUrl(f);
  audio.play().catch(() => {});
  mediaSession(f);
  render();
}
function stop() {
  audio.pause();
  audio.currentTime = 0;
  render();
}
function next() {
  if (S.pos + 1 < S.order.length) return playAt(S.pos + 1);
  if (S.repeat === "all") return playAt(0);
  stop();
}
function prev() {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  playAt(Math.max(0, S.pos - 1));
}
function togglePlay() {
  if (!audio.src) return;
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}

// Shuffle: the play order is randomised, with the song that is playing kept first, so it does not restart.
function shuffled(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
function makeOrder(startIdx) {
  const all = S.queue.map((_, i) => i);
  if (!S.shuffle) { S.order = all; return all.indexOf(startIdx); }
  S.order = [startIdx, ...shuffled(all.filter(i => i !== startIdx))];
  return 0;
}
function toggleShuffle() {
  const cur = S.order[S.pos];
  S.shuffle = !S.shuffle;
  if (cur !== undefined) S.pos = makeOrder(cur);
  render();
}
function cycleRepeat() {
  S.repeat = S.repeat === "off" ? "all" : S.repeat === "all" ? "one" : "off";
  render();
}

// Lock screen and headphone controls.
function mediaSession(f) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: f.name, artist: S.accs[f.acc] || "Synx", album: "Synx" });
}
if ("mediaSession" in navigator) {
  const h = { play: () => audio.play(), pause: () => audio.pause(), nexttrack: next, previoustrack: prev };
  for (const [k, fn] of Object.entries(h)) { try { navigator.mediaSession.setActionHandler(k, fn); } catch {} }
}

// Starts a queue from a row: the songs in that list, in order, from the one chosen.
function startFrom(el) {
  const id = el.dataset.id ?? el.dataset.open;
  const start = songById(id);
  if (!start) return false;
  const scope = el.closest("#view") || document.body;
  const ids = [...new Set([...scope.querySelectorAll("[data-pick][data-id], .rc[data-open]")].map(x => String(x.dataset.id ?? x.dataset.open)))];
  S.queue = ids.map(i => songById(i)).filter(Boolean);
  const si = S.queue.indexOf(start);
  if (si < 0) return false;
  S.pos = makeOrder(si);
  playAt(S.pos);
  return true;
}

// ---------- drawing ----------
function paintRange(el, pct) { el.style.setProperty("--p", pct + "%"); }
function render() {
  const f = current();
  const playing = !audio.paused && !audio.ended && !!audio.src;
  bar.hidden = !f;
  document.documentElement.classList.toggle("mx-on", !!f);
  if (f) {
    $("mxTitle").textContent = f.name;
    $("mxArtist").textContent = S.accs[f.acc] || "";
    $("npTitle").textContent = f.name;
    $("npArtist").textContent = S.accs[f.acc] || "";
  }
  for (const id of ["mxPlay", "npPlay"]) { $(id).innerHTML = playing ? ICON.pause : ICON.play; $(id).setAttribute("aria-label", playing ? "Pause" : "Play"); }
  for (const id of ["mxShuffle", "npShuffle"]) $(id).classList.toggle("on", S.shuffle);
  for (const id of ["mxRepeat", "npRepeat"]) {
    $(id).classList.toggle("on", S.repeat !== "off");
    $(id).setAttribute("aria-label", S.repeat === "off" ? "Repeat off" : S.repeat === "all" ? "Repeat all" : "Repeat one");
  }
  const d = audio.duration || 0;
  const pct = d ? audio.currentTime / d * 100 : 0;
  for (const [t, l] of [["mxNow", "mxLen"], ["npNow", "npLen"]]) { $(t).textContent = fmt(audio.currentTime); $(l).textContent = fmt(d); }
  for (const id of ["mxSeek", "npSeek"]) if (S.dragging !== id) { $(id).value = Math.round(pct * 10); paintRange($(id), pct); }
  drawQueue();
}
function drawQueue() {
  const box = $("npQueue");
  const rows = [];
  for (let p = S.pos + 1; p < S.order.length && rows.length < 60; p++) rows.push(p);
  box.innerHTML = rows.length
    ? rows.map(p => `<button type="button" data-p="${p}"><span>${esc(S.queue[S.order[p]].name)}</span><em>${esc(S.accs[S.queue[S.order[p]].acc] || "")}</em></button>`).join("")
    : '<button type="button" disabled><span style="color:var(--m-dim)">Nothing else in this list</span></button>';
}

// ---------- events ----------
for (const ev of ["play", "pause", "ended", "timeupdate", "durationchange", "loadedmetadata", "seeked"]) audio.addEventListener(ev, render);
audio.addEventListener("ended", () => { if (S.repeat === "one") { audio.currentTime = 0; audio.play().catch(() => {}); } else next(); });
audio.addEventListener("error", () => { note("This song couldn't be played. Skipping."); next(); });

for (const id of ["mxPlay", "npPlay"]) $(id).onclick = togglePlay;
for (const id of ["mxPrev", "npPrev"]) $(id).onclick = prev;
for (const id of ["mxNext", "npNext"]) $(id).onclick = next;
for (const id of ["mxShuffle", "npShuffle"]) $(id).onclick = toggleShuffle;
for (const id of ["mxRepeat", "npRepeat"]) $(id).onclick = cycleRepeat;
$("mxOpen").onclick = () => { np.hidden = false; render(); };
$("npClose").onclick = () => { np.hidden = true; };
$("mxQueue").onclick = () => { np.hidden = false; render(); };
addEventListener("keydown", e => { if (e.key === "Escape" && !np.hidden) np.hidden = true; });

// Seeking: the bar follows the song, and only moves when you let go or drag it.
for (const id of ["mxSeek", "npSeek"]) {
  const el = $(id);
  el.addEventListener("pointerdown", () => { S.dragging = id; });
  el.addEventListener("input", () => { paintRange(el, el.value / 10); const t = el.value / 1000 * (audio.duration || 0); (id === "mxSeek" ? $("mxNow") : $("npNow")).textContent = fmt(t); });
  el.addEventListener("change", () => { if (audio.duration) audio.currentTime = el.value / 1000 * audio.duration; S.dragging = null; });
}
addEventListener("pointerup", () => { S.dragging = null; });
$("mxVol").addEventListener("input", e => { audio.volume = +e.target.value; paintRange(e.target, e.target.value * 100); });
audio.volume = 1; paintRange($("mxVol"), 100);

$("npQueue").addEventListener("click", e => {
  const b = e.target.closest("button[data-p]");
  if (b) playAt(+b.dataset.p);
});

// Starting a song. Desktop: double-click. Phone: tap. Runs first (window, capture) so the file preview does not open.
window.addEventListener("dblclick", e => {
  if (phone.matches) return;
  const el = e.target.closest?.("[data-pick][data-id], .rc[data-open]");
  if (!el || e.target.closest?.("button,a,input,label")) return;
  if (!songById(el.dataset.id ?? el.dataset.open)) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  startFrom(el);
}, true);
window.addEventListener("click", e => {
  if (!phone.matches) return;
  const el = e.target.closest?.("#view [data-pick][data-id], #view .rc[data-open]");
  if (!el || e.target.closest?.("button,a,input,label")) return;
  if (!songById(el.dataset.id ?? el.dataset.open)) return;
  // A song: this tap plays it, and the file preview does not open.
  e.stopImmediatePropagation();
  e.preventDefault();
  startFrom(el);
}, true);
