// Phone gestures for the dashboard. Only active on phone-sized screens, so the desktop is not affected.
//  - Swipe right from the left edge: open the menu.
//  - Swipe left: close the menu.
//  - Tap outside the menu: close it.
//  - Swipe right anywhere on a drive page: go back to the dashboard.
const phone = matchMedia("(max-width:900px)");
const sideEl = () => document.getElementById("side");
let start = null;

function setSide(open) {
  sideEl()?.classList.toggle("open", open);
  document.body.classList.toggle("side-open", open);
}
// app.js opens and closes the menu by changing the class on #side, so the backdrop follows that class.
const watch = sideEl();
if (watch) {
  new MutationObserver(() => document.body.classList.toggle("side-open", watch.classList.contains("open")))
    .observe(watch, { attributes: true, attributeFilter: ["class"] });
}

addEventListener("touchstart", e => {
  if (!phone.matches || e.touches.length !== 1) { start = null; return; }
  const t = e.touches[0];
  start = { x: t.clientX, y: t.clientY, edge: t.clientX < 24, open: document.body.classList.contains("side-open") };
}, { passive: true });

addEventListener("touchend", e => {
  const s = start;
  start = null;
  if (!s || !phone.matches) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - s.x, dy = t.clientY - s.y;
  // Only horizontal swipes that are long enough count. Vertical scrolling is left alone.
  if (Math.abs(dy) > Math.abs(dx) * 0.7 || Math.abs(dx) < 60) return;
  if (!s.open && s.edge && dx > 0) return setSide(true);
  if (s.open && dx < 0) return setSide(false);
  if (!s.open && !s.edge && dx > 0 && location.hash.startsWith("#/drive/")) location.hash = "#/";
}, { passive: true });

document.addEventListener("click", e => {
  if (!phone.matches) return;
  if (document.body.classList.contains("side-open") && !e.target.closest("#side,#menu")) setSide(false);
}, true);
