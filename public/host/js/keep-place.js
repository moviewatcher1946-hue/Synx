// Keeps your place when the page reloads: the scroll position and the tab you were on (All / Pooled / In Drive, Healthy, and
// so on). It is stored in this browser's session only, so it clears when the tab is closed.
// Not kept: selected files and the search box. Restoring a selection would mean clicking rows back into place, and a saved
// search would open the global search results.
const KEY = "synx.place";
const MAX_AGE = 30 * 60 * 1000;
let restoring = true;

// The scrolling element: on a computer the page area (main) scrolls; on a phone the whole page does.
const scroller = () => {
  const m = document.querySelector("main");
  return m && getComputedStyle(m).overflowY !== "visible" && m.scrollHeight > m.clientHeight + 1 ? m : null;
};
const scrollTop = () => scroller()?.scrollTop ?? window.scrollY;
const activeTab = () => document.querySelector(".tab.on[data-f], .seg button.on[data-f]")?.dataset.f || null;

function save() {
  if (restoring) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ hash: location.hash || "#/", y: scrollTop(), tab: activeTab(), t: Date.now() }));
  } catch {}
}

let timer = 0;
addEventListener("scroll", () => { clearTimeout(timer); timer = setTimeout(save, 150); }, true);
addEventListener("pagehide", save);
addEventListener("beforeunload", save);
document.addEventListener("click", e => {
  if (e.target.closest?.(".tab, .seg button")) setTimeout(save, 60);
}, true);

// Put the page back the way it was: the tab first, then the scroll position once the list is tall enough.
function restore(st) {
  let frames = 0;
  const waitForView = () => {
    const v = document.getElementById("view");
    const ready = v && v.children.length && !/Loading/.test(v.textContent);
    if (!ready) {
      if (++frames < 600) return requestAnimationFrame(waitForView); // about 10 seconds
      return done();
    }
    if (st.tab && activeTab() !== st.tab) document.querySelector(`[data-f="${CSS.escape(st.tab)}"]`)?.click();
    let tries = 0;
    const scroll = () => {
      const s = scroller();
      if (s) s.scrollTop = st.y; else window.scrollTo(0, st.y);
      const now = s ? s.scrollTop : window.scrollY;
      if (Math.abs(now - st.y) > 2 && ++tries < 180) return requestAnimationFrame(scroll); // the list may still be drawing
      done();
    };
    scroll();
  };
  const done = () => { restoring = false; save(); };
  waitForView();
}

let st = null;
try { st = JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch {}
if (st && st.hash === (location.hash || "#/") && Date.now() - st.t < MAX_AGE) restore(st);
else restoring = false;
