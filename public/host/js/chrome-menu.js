// Sets the page name on <body> (data-page) from the address, so the background can sit in a different place on each page.
// Also turns the browser's right-click menu off on the computer, except inside text boxes, so the dashboard's own menu is used.
const phone = matchMedia("(max-width:900px)");
function setPage() {
  const h = location.hash || "#/";
  const p = h.startsWith("#/files") ? "files" : h.startsWith("#/drive/") ? "drive" : h.startsWith("#/trash") ? "trash" : h.startsWith("#/offline") ? "offline" : "overview";
  document.body.dataset.page = p;
}
addEventListener("hashchange", setPage);
setPage();

addEventListener("contextmenu", e => {
  if (phone.matches) return;
  if (e.target.closest?.("input,textarea,select,[contenteditable='true']")) return;
  e.preventDefault();
}, true);
