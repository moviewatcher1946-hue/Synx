// Use the dashboard's own right-click menu on the computer. The browser's menu is hidden, except inside text boxes,
// where copy and paste still need it. This runs before the page's own handlers; it only stops the browser menu, so the
// dashboard's menu still opens as before.
const phone = matchMedia("(max-width:900px)");
addEventListener("contextmenu", e => {
  if (phone.matches) return;
  if (e.target.closest?.("input,textarea,select,[contenteditable='true']")) return;
  e.preventDefault();
}, true);
