// Music player, in the style of Spotify: a now-playing bar, a full now-playing screen, the queue, shuffle, repeat,
// next and previous, and lock-screen controls. Audio streams through the service worker, the same as video.
//  - Desktop: double-click a song to play it. The rest of the list, in order, becomes the queue.
//  - Phone: tap a song to play it.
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
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
};

// ---------- styles (added through the stylesheet API, the page's security policy blocks <style> tags) ----------
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
.mx{position:fixed;left:16px;right:16px;bottom:16px;z-index:44;display:flex;align-items:center;gap:6px;padding:8px 10px;background:#101014;border:1px solid #2a2a33;box-shadow:0 12px 32px rgba(0,0,0,.5);color:#e3e3e3;font:13px/18px Inter,system-ui,-apple-system,"Segoe UI",sans-serif;animation:mx-in .35s cubic-bezier(.16,1,.3,1) both}
.mx[hidden]{display:none}
.mx-main{flex:1;min-width:0;display:flex;align-items:center;gap:10px;background:none;border:0;color:inherit;text-align:left;cursor:pointer;padding:0}
.mx-art,.np-art{background:linear-gradient(135deg,#2a1656,#8b5cf6 55%,#e96770);color:#fff;display:grid;place-items:center;flex:none}
.mx-art{width:40px;height:40px;font-size:18px}
.mx-t{min-width:0}
.mx-t b{display:block;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-t span{display:block;color:#9a9aa6;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-b{width:40px;height:40px;display:grid;place-items:center;background:none;border:0;color:#e3e3e3;cursor:pointer;flex:none;border-radius:50%}
.mx-b:hover{background:#1f1f26}
.mx-b svg{width:20px;height:20px}
.np{position:fixed;inset:0;z-index:60;background:#0b0b0e;overflow:auto;display:flex;justify-content:center;color:#e3e3e3;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;animation:np-up .32s cubic-bezier(.16,1,.3,1) both}
.np[hidden]{display:none}
.np-in{width:100%;max-width:440px;padding:18px 22px 40px;display:flex;flex-direction:column;gap:18px}
.np-top{display:flex;align-items:center;justify-content:space-between;color:#9a9aa6;font:12px/16px "DM Mono",ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase}
.np-top button{background:none;border:0;color:#e3e3e3;cursor:pointer;width:40px;height:40px;display:grid;place-items:center;border-radius:50%}
.np-top button svg{width:22px;height:22px}
.np-art{width:100%;aspect-ratio:1/1;font-size:88px;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.np-meta b{display:block;font:600 22px/28px Inter,system-ui,sans-serif;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.np-meta span{display:block;color:#9a9aa6;font-size:14px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.np-seek input{width:100%;accent-color:#fff;margin:0}
.np-times{display:flex;justify-content:space-between;font:12px/16px "DM Mono",ui-monospace,monospace;color:#9a9aa6;margin-top:4px}
.np-ctl{display:flex;align-items:center;justify-content:space-between}
.np-ctl button{background:none;border:0;color:#e3e3e3;cursor:pointer;width:52px;height:52px;display:grid;place-items:center;border-radius:50%;transition:transform .14s cubic-bezier(.16,1,.3,1),color .2s ease}
.np-ctl button:active{transform:scale(.92)}
.np-ctl svg{width:26px;height:26px}
.np-ctl .np-big{width:72px;height:72px;background:#fff;color:#0b0b0e}
.np-ctl .np-big svg{width:30px;height:30px}
.np-ctl .np-s.on{color:#8b5cf6}
.np-ctl .np-s .tag{position:absolute;margin:-30px 0 0 30px;font:10px/10px "DM Mono",monospace;color:#8b5cf6}
.np-q{border-top:1px solid #2a2a33;padding-top:12px}
.np-q h4{margin:0 0 8px;font:500 13px/18px Inter,system-ui,sans-serif;color:#9a9aa6}
.np-q button{display:flex;width:100%;align-items:center;gap:10px;background:none;border:0;color:#e3e3e3;padding:8px 4px;text-align:left;cursor:pointer;font:13px/18px Inter,system-ui,sans-serif;border-radius:6px}
.np-q button:hover{background:#1a1a20}
.np-q button span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.np-q button em{font-style:normal;color:#6b6b78;font-size:12px}
.np-q .now{color:#8b5cf6}
@keyframes mx-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes np-up{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}
@media (min-width:901px){.np{align-items:flex-start}.np-in{padding-top:40px}}
@media (max-width:900px){.mx{bottom:calc(76px + env(safe-area-inset-bottom,0px));left:10px;right:10px}}
@media (prefers-reduced-motion:reduce){.mx,.np{animation:none}}
`);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

// ---------- the page: the bar and the full screen ----------
const mx = document.createElement("div");
mx.id = "mx"; mx.className = "mx"; mx.hidden = true;
mx.innerHTML = `<button class="mx-main" id="mxOpen" type="button" aria-label="Open now playing"><span class="mx-art">♪</span><span class="mx-t"><b id="mxTitle"></b><span id="mxArtist"></span></span></button><button class="mx-b" id="mxPrev" type="button" aria-label="Previous">${ICON.prev}</button><button class="mx-b" id="mxPlay" type="button" aria-label="Play">${ICON.play}</button><button class="mx-b" id="mxNext" type="button" aria-label="Next">${ICON.next}</button>`;
const np = document.createElement("div");
np.id = "np"; np.className = "np"; np.hidden = true; np.setAttribute("role", "dialog"); np.setAttribute("aria-label", "Now playing");
np.innerHTML = `<div class="np-in">
  <div class="np-top"><button id="npClose" type="button" aria-label="Close">${ICON.down}</button><span>Now playing</span><span style="width:40px"></span></div>
  <div class="np-art" id="npArt">♪</div>
  <div class="np-meta"><b id="npTitle"></b><span id="npArtist"></span></div>
  <div class="np-seek"><input type="range" id="npSeek" min="0" max="1000" value="0" aria-label="Seek"><div class="np-times"><span id="npNow">0:00</span><span id="npLen">0:00</span></div></div>
  <div class="np-ctl">
    <button class="np-s" id="npShuffle" type="button" aria-label="Shuffle">${ICON.shuffle}</button>
    <button id="npPrev" type="button" aria-label="Previous">${ICON.prev}</button>
    <button class="np-big" id="npPlay" type="button" aria-label="Play">${ICON.play}</button>
    <button id="npNext" type="button" aria-label="Next">${ICON.next}</button>
    <button class="np-s" id="npRepeat" type="button" aria-label="Repeat">${ICON.repeat}</button>
  </div>
  <div class="np-q"><h4>Up next</h4><div id="npQueue"></div></div>
</div>`;
document.body.append(mx, np);

const $ = id => document.getElementById(id);
const audio = new Audio();
audio.preload = "auto";

// ---------- state ----------
// queue: the songs in list order. order: the play order (indexes into queue). pos: where we are in order.
const S = { queue: [], order: [], pos: -1, shuffle: false, repeat: "off", accs: {}, dragging: false };
const current = () => S.queue[S.order[S.pos]] || null;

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
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: f.name, artist: S.accs[f.acc] || "Synx", album: "Synx" });
}
if ("mediaSession" in navigator) {
  const h = { play: () => audio.play(), pause: () => audio.pause(), nexttrack: next, previoustrack: prev };
  for (const [k, fn] of Object.entries(h)) { try { navigator.mediaSession.setActionHandler(k, fn); } catch {} }
}

// Starts a queue from a row: the songs in that list, in order, from the one tapped.
async function startFrom(el) {
  const d = await api.overview().catch(() => null);
  if (!d) return note("Could not load your music. Try again.");
  S.accs = Object.fromEntries(d.accounts.map(a => [a.k, a.n]));
  const byId = new Map(d.files.map(f => [String(f.id), f]));
  const start = byId.get(String(el.dataset.id ?? el.dataset.open));
  if (!start || !isAudio(start)) return;
  const scope = el.closest("#view") || document.body;
  const ids = [...new Set([...scope.querySelectorAll("[data-pick][data-id], .rc[data-open]")].map(x => String(x.dataset.id ?? x.dataset.open)))];
  S.queue = ids.map(i => byId.get(i)).filter(f => f && isAudio(f));
  const si = S.queue.indexOf(start);
  if (si < 0) return;
  S.pos = makeOrder(si);
  playAt(S.pos);
}

// ---------- drawing ----------
function render() {
  const f = current();
  const playing = !audio.paused && !audio.ended && !!audio.src;
  mx.hidden = !f;
  if (f) {
    $("mxTitle").textContent = f.name;
    $("mxArtist").textContent = S.accs[f.acc] || "";
    $("npTitle").textContent = f.name;
    $("npArtist").textContent = S.accs[f.acc] || "";
  }
  const label = playing ? "Pause" : "Play";
  for (const id of ["mxPlay", "npPlay"]) { $(id).innerHTML = playing ? ICON.pause : ICON.play; $(id).setAttribute("aria-label", label); }
  $("npShuffle").classList.toggle("on", S.shuffle);
  $("npRepeat").classList.toggle("on", S.repeat !== "off");
  $("npRepeat").innerHTML = ICON.repeat + (S.repeat === "one" ? '<span class="tag">1</span>' : "");
  $("npRepeat").setAttribute("aria-label", S.repeat === "off" ? "Repeat off" : S.repeat === "all" ? "Repeat all" : "Repeat one");
  const d = audio.duration || 0;
  $("npNow").textContent = fmt(audio.currentTime);
  $("npLen").textContent = fmt(d);
  if (!S.dragging) $("npSeek").value = d ? Math.round(audio.currentTime / d * 1000) : 0;
  drawQueue();
}
function drawQueue() {
  const box = $("npQueue");
  const rows = [];
  for (let p = S.pos + 1; p < S.order.length && rows.length < 60; p++) rows.push(p);
  box.innerHTML = rows.length
    ? rows.map(p => `<button type="button" data-p="${p}"><span>${esc(S.queue[S.order[p]].name)}</span><em>${esc(S.accs[S.queue[S.order[p]].acc] || "")}</em></button>`).join("")
    : '<button type="button" disabled><span style="color:#6b6b78">Nothing else in this list</span></button>';
}

// ---------- events ----------
for (const ev of ["play", "pause", "ended", "timeupdate", "durationchange", "loadedmetadata", "seeked"]) audio.addEventListener(ev, render);
audio.addEventListener("ended", () => { if (S.repeat === "one") { audio.currentTime = 0; audio.play().catch(() => {}); } else next(); });
audio.addEventListener("error", () => note("This song couldn't be played. Skipping.") || next());

$("mxPlay").onclick = togglePlay;
$("npPlay").onclick = togglePlay;
$("mxPrev").onclick = prev;
$("npPrev").onclick = prev;
$("mxNext").onclick = next;
$("npNext").onclick = next;
$("npShuffle").onclick = toggleShuffle;
$("npRepeat").onclick = cycleRepeat;
$("mxOpen").onclick = () => { np.hidden = false; render(); };
$("npClose").onclick = () => { np.hidden = true; };
addEventListener("keydown", e => { if (e.key === "Escape" && !np.hidden) np.hidden = true; });

// Seeking: the bar follows the song, and only moves when you let go or drag it.
const seek = $("npSeek");
seek.addEventListener("pointerdown", () => { S.dragging = true; });
seek.addEventListener("input", () => { $("npNow").textContent = fmt(seek.value / 1000 * (audio.duration || 0)); });
seek.addEventListener("change", () => { if (audio.duration) audio.currentTime = seek.value / 1000 * audio.duration; S.dragging = false; });
addEventListener("pointerup", () => { S.dragging = false; });

$("npQueue").addEventListener("click", e => {
  const b = e.target.closest("button[data-p]");
  if (b) playAt(+b.dataset.p);
});

// Starting a song. Desktop: double-click. Phone: tap. Runs first (window, capture) so the file preview does not open.
window.addEventListener("dblclick", e => {
  if (phone.matches) return;
  const el = e.target.closest?.("[data-pick][data-id], .rc[data-open]");
  if (!el || e.target.closest?.("button,a,input,label")) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  startFrom(el);
}, true);
window.addEventListener("click", e => {
  if (!phone.matches) return;
  const el = e.target.closest?.("#view [data-pick][data-id], #view .rc[data-open]");
  if (!el || e.target.closest?.("button,a,input,label")) return;
  // Only songs take over the tap. Other files keep their normal behaviour.
  const id = el.dataset.id ?? el.dataset.open;
  api.overview().then(d => {
    const f = d.files.find(x => String(x.id) === String(id));
    if (f && isAudio(f)) startFrom(el);
  }).catch(() => {});
  if (el.dataset.open === undefined) return; // data-pick rows: the cached overview decides below
}, true);
