(function () {
  var splash = document.getElementById('splash');
  if (!splash) return;
  var cellsEl = document.getElementById('spCells');
  var logEl = document.getElementById('spLog');
  var STEPS = [
    'INCOMING HTTP REQUEST DETECTED ...',
    'SERVICE WAKING UP ...',
    'ALLOCATING COMPUTE RESOURCES ...',
    'PREPARING INSTANCE FOR INITIALIZATION ...',
    'STARTING THE INSTANCE ...',
    'ENVIRONMENT VARIABLES INJECTED ...',
    'FINALIZING STARTUP ...'
  ];
  var CELL = 36;
  var MIN_MS = 7500;
  var MAX_MS = 15000;
  var cells = [];
  var stage = -1;
  var faded = false;
  var minDone = false;
  var loaded = document.readyState === 'complete';

  function pad(n) { return String(n).padStart(2, '0'); }
  function stamp() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function lightTo(k) {
    if (k < 0) return;
    var t = (k + 1) / STEPS.length;
    cells.forEach(function (o) {
      if (o.norm <= t) o.el.classList.add('on');
      else o.el.classList.remove('on');
    });
  }

  function build() {
    cellsEl.innerHTML = '';
    cells = [];
    var w = cellsEl.clientWidth;
    var h = cellsEl.clientHeight;
    var cols = Math.ceil(w / CELL);
    var rows = Math.ceil(h / CELL);
    var min = Infinity;
    var max = -Infinity;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        if ((c * 3 + r * 5) % 7 === 0) continue;
        var x = c / Math.max(1, cols - 1);
        var y = 1 - r / Math.max(1, rows - 1);
        var score = x * 0.55 + y * 0.45 + (((c * 7 + r * 13) % 10) / 25);
        var el = document.createElement('i');
        el.className = 'sp-blk';
        el.style.left = (c * CELL) + 'px';
        el.style.top = (r * CELL) + 'px';
        el.style.width = (CELL - 2) + 'px';
        el.style.height = (CELL - 2) + 'px';
        cellsEl.appendChild(el);
        cells.push({ el: el, score: score });
        if (score < min) min = score;
        if (score > max) max = score;
      }
    }
    var span = (max - min) || 1;
    cells.forEach(function (o) { o.norm = (o.score - min) / span; });
    lightTo(stage);
  }

  function showStep(k) {
    stage = k;
    var line = document.createElement('div');
    line.innerHTML = '<span class="t">' + stamp() + '</span>' + STEPS[k];
    logEl.appendChild(line);
    requestAnimationFrame(function () { line.classList.add('on'); });
    lightTo(k);
  }

  function fade() {
    if (faded) return;
    faded = true;
    splash.classList.add('gone');
    setTimeout(function () { splash.remove(); }, 450);
  }

  function maybeFade() {
    if (minDone && loaded) fade();
  }

  build();
  window.addEventListener('resize', build);
  STEPS.forEach(function (_, i) {
    setTimeout(function () { showStep(i); }, 300 + i * 900);
  });
  setTimeout(function () { minDone = true; maybeFade(); }, MIN_MS);
  if (!loaded) window.addEventListener('load', function () { loaded = true; maybeFade(); });
  setTimeout(fade, MAX_MS);
})();
