// The splash only shows on the Overview (the main dashboard page). Other pages, such as Files and a drive's page,
// skip it. This runs before splash.js, which returns early when the splash element is gone.
(function () {
  var h = location.hash;
  if (h && h !== '#' && h !== '#/') {
    var s = document.getElementById('splash');
    if (s) s.remove();
  }
})();
