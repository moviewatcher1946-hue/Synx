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
  // Timing measured from the reference video: line 1 ~0.3s, line 2 ~3s; rest spaced evenly.
  var STEP_AT = [300, 3000, 3900, 4800, 5700, 6600, 7500];
  var ART_AT = 4200;
  var MIN_MS = 8500;
  var MAX_MS = 15000;
  var GRID = 100;   // visible grid spacing
  var TILE = 25;    // painted tile size (a quarter of a grid cell)
  var HOLD_MS = 1800; // how long a painted tile stays before it clears
  var TEXTURES = ['', 's', 'd', 'c'];
  var state = { cols: 0, rows: 0, lit: {}, last: null };
  var faded = false;
  var minDone = false;
  var loaded = document.readyState === 'complete';

  function pad(n) { return String(n).padStart(2, '0'); }
  function stamp() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function build() {
    cellsEl.querySelectorAll('.sp-blk').forEach(function (n) { n.remove(); });
    state.cols = Math.ceil(cellsEl.clientWidth / TILE);
    state.rows = Math.ceil(cellsEl.clientHeight / TILE);
    state.lit = {};
    state.last = null;
  }

  function cellAt(clientX, clientY) {
    var rect = cellsEl.getBoundingClientRect();
    var x = clientX - rect.left;
    var y = clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    return { c: Math.floor(x / TILE), r: Math.floor(y / TILE) };
  }

  function paint(c, r) {
    if (c < 0 || r < 0 || c >= state.cols || r >= state.rows) return;
    var key = c + ':' + r;
    if (state.lit[key]) return;
    state.lit[key] = true;
    var el = document.createElement('i');
    var tex = TEXTURES[(c * 31 + r * 17) % TEXTURES.length];
    el.className = 'sp-blk' + (tex ? ' ' + tex : '');
    el.style.left = (c * TILE) + 'px';
    el.style.top = (r * TILE) + 'px';
    el.style.width = (TILE - 1) + 'px';
    el.style.height = (TILE - 1) + 'px';
    cellsEl.appendChild(el);
    el.offsetWidth;
    el.classList.add('on');
    var hold = HOLD_MS + ((c * 13 + r * 7) % 9) * 100;
    setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { el.remove(); delete state.lit[key]; }, 400);
    }, hold);
  }

  function trail(p) {
    if (!state.last) {
      paint(p.c, p.r);
    } else {
      var dc = p.c - state.last.c;
      var dr = p.r - state.last.r;
      var steps = Math.max(Math.abs(dc), Math.abs(dr));
      for (var i = 0; i <= steps; i++) {
        var t = steps === 0 ? 0 : i / steps;
        paint(Math.round(state.last.c + dc * t), Math.round(state.last.r + dr * t));
      }
    }
    state.last = p;
  }

  function onPointer(e) {
    if (faded) return;
    var p = cellAt(e.clientX, e.clientY);
    if (!p) { state.last = null; return; }
    trail(p);
  }

  function showStep(k) {
    var line = document.createElement('div');
    line.innerHTML = '<span class="t">' + stamp() + '</span>' + STEPS[k];
    logEl.appendChild(line);
  }

  function showArt() {
    var art = document.createElement('div');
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
