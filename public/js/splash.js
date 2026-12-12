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
  // Measured from the reference video: line 1 at ~0.3s, line 2 at ~3s.
  // Remaining stages are spaced evenly after that.
  var STEP_AT = [300, 3000, 3900, 4800, 5700, 6600, 7500];
  var ART_AT = 4200;
  var CELL = 100;
  var MIN_MS = 8500;
  var MAX_MS = 15000;
  var grid = { cols: 0, rows: 0, lit: {} };
  var last = null;
  var faded = false;
  var minDone = false;
  var loaded = document.readyState === 'complete';
  var art = null;

  function pad(n) { return String(n).padStart(2, '0'); }
  function stamp() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function build() {
    cellsEl.innerHTML = '';
    grid.cols = Math.ceil(cellsEl.clientWidth / CELL);
    grid.rows = Math.ceil(cellsEl.clientHeight / CELL);
    grid.lit = {};
    last = null;
  }

  function cellAt(clientX, clientY) {
    var rect = cellsEl.getBoundingClientRect();
    var x = clientX - rect.left;
    var y = clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    return { c: Math.floor(x / CELL), r: Math.floor(y / CELL) };
  }

  function light(c, r) {
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return;
    var key = c + ':' + r;
    if (grid.lit[key]) return;
    var el = document.createElement('i');
    el.className = 'sp-blk';
    el.style.left = (c * CELL) + 'px';
    el.style.top = (r * CELL) + 'px';
    el.style.width = (CELL - 2) + 'px';
    el.style.height = (CELL - 2) + 'px';
    cellsEl.appendChild(el);
    el.offsetWidth;
    el.classList.add('on');
    grid.lit[key] = true;
  }

  function trail(p) {
    if (!last) {
      light(p.c, p.r);
    } else {
      var dc = p.c - last.c;
      var dr = p.r - last.r;
      var steps = Math.max(Math.abs(dc), Math.abs(dr));
      for (var i = 0; i <= steps; i++) {
        var t = steps === 0 ? 0 : i / steps;
        light(Math.round(last.c + dc * t), Math.round(last.r + dr * t));
      }
    }
    last = p;
  }

  function onPointer(e) {
    if (faded) return;
    var p = cellAt(e.clientX, e.clientY);
    if (!p) { last = null; return; }
    trail(p);
  }

  function showStep(k) {
    var line = document.createElement('div');
    line.innerHTML = '<span class="t">' + stamp() + '</span>' + STEPS[k];
    logEl.appendChild(line);
  }

  function showArt() {
    art = document.createElement('div');
    art.className = 'sp-art';
    art.setAttribute('aria-hidden', 'true');
    art.textContent = 'SYNX';
    splash.appendChild(art);
    art.offsetWidth;
    art.classList.add('on');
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
  splash.addEventListener('pointermove', onPointer);
  splash.addEventListener('pointerdown', onPointer);
  STEPS.forEach(function (_, i) {
    setTimeout(function () { showStep(i); }, STEP_AT[i]);
  });
  setTimeout(showArt, ART_AT);
  setTimeout(function () { minDone = true; maybeFade(); }, MIN_MS);
  if (!loaded) window.addEventListener('load', function () { loaded = true; maybeFade(); });
  setTimeout(fade, MAX_MS);
})();
