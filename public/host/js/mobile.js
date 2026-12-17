// Phone gestures for the dashboard. Only active on phone-sized screens, so the desktop is not affected.
//  - Swipe right from the left edge: open the menu.
//  - Swipe left: close the menu.
//  - Tap outside the menu: close it.
//  - Swipe right anywhere on a drive page: go back to the dashboard.
//  - Press and hold a file or drive: the same menu as a right-click on the desktop.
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

// ---------- long press = right-click ----------
// Phones have no right button. Holding a finger on a row or card for half a second opens the same menu.
const HOLD_MS = 500, MOVE_PX = 10;
let hold = null, suppressClick = 0;
function cancelHold() { if (hold) { clearTimeout(hold.timer); hold = null; } }

addEventListener("touchstart", e => {
  cancelHold();
  if (!phone.matches || e.touches.length !== 1) { start = null; return; }
  const t = e.touches[0];
  start = { x: t.clientX, y: t.clientY, edge: t.clientX < 24, open: document.body.classList.contains("side-open") };
  const target = e.target.closest?.("#view [data-pick][data-id], #view tr.go[data-go]");
  if (target) {
    hold = {
      x: t.clientX, y: t.clientY,
      timer: setTimeout(() => {
        hold = null;
        suppressClick = Date.now() + 600;
        if (navigator.vibrate) navigator.vibrate(12);
        target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY, view: window }));
      }, HOLD_MS),
    };
  }
}, { passive: true });

addEventListener("touchmove", e => {
  if (!hold) return;
  const t = e.touches[0];
  if (Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > MOVE_PX) cancelHold();
}, { passive: true });

// The tap that ends a long press must not also open the file or drive.
document.addEventListener("click", e => {
  if (Date.now() < suppressClick) { e.stopImmediatePropagation(); e.preventDefault(); }
}, true);

addEventListener("touchend", e => {
  cancelHold();
  const s = start;
  start = null;
  if (!s || !phone.matches) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - s.x, dy = t.clientY - s.y;
  // Only horizontal swipes that are long enough count. Vertical scrolling is left alone.
  if (Math.abs(dy) > Math.abs(dx) * 0.7 || Math.abs(dx) < 60) return;
  if (!s.open && s.edge && dx > 0) return setSide(true);
  if (s.open && dx < 0) return setSide(false);
  // Swiping inside a table or the comic reader is for scrolling or turning pages, not for going back.
  if (!s.open && !s.edge && dx > 0 && location.hash.startsWith("#/drive/") && !e.target.closest?.("table, .cbz, dialog, .pv")) location.hash = "#/";
}, { passive: true });
addEventListener("touchcancel", () => { cancelHold(); start = null; }, { passive: true });

document.addEventListener("click", e => {
  if (!phone.matches) return;
  if (document.body.classList.contains("side-open") && !e.target.closest("#side,#menu")) setSide(false);
}, true);
