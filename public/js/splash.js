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
  // Timing from the reference frames: the 10.5s frame already shows lines 1-5,
  // so line 1 ~0.3s and line 5 is in place by ~10s. Lines 6-7 are estimates.
  var STEP_AT = [300, 2800, 4800, 6600, 8400, 10000, 11500];
  var MIN_MS = 18000;
  var MAX_MS = 28000;
  var CELL = 100;
  // Arrangement from the reference screenshot, in cell offsets (col, row).
  // Approximate: the screenshot is small, so refine this against a larger one.
  var ARRANGEMENT = [
    [0, 0], [1, 0], [2, 0],
    [2, 1], [3, 1],
    [1, 2], [2, 2], [3, 2],
    [3, 3], [4, 3], [5, 3],
    [3, 4], [4, 4],
    [2, 5], [3, 5],
    [2, 6], [3, 6],
    [2, 7], [3, 7]
  ];
  var ARRANGE_AT = 2000;      // when the arrangement starts revealing
  var ARRANGE_STAGGER = 180;  // ms between cells, slow enough to read each reveal
  var ARRANGE_HOLD = 4500;    // how long the arrangement stays before it clears
  var KEEP = 0.85;
  var HOLD_MS = 3400;
  var state = { cols: 0, rows: 0, lit: {}, last: null };
  var faded = false;
  var minDone = false;
  var loaded = document.readyState === 'complete';

  function pad(n) { return String(n).padStart(2, '0'); }
  function stamp() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function build() {
    cellsEl.querySelectorAll('.sp-blk').forEach(function (n) { n.remove(); });
    state.cols = Math.ceil(cellsEl.clientWidth / CELL);
    state.rows = Math.ceil(cellsEl.clientHeight / CELL);
    state.lit = {};
    state.last = null;
  }

  function cellAt(clientX, clientY) {
    var rect = cellsEl.getBoundingClientRect();
    var x = clientX - rect.left;
    var y = clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    return { c: Math.floor(x / CELL), r: Math.floor(y / CELL) };
  }

  // The cell wrapper is clipped; the purple fill slides inside it. Only the texture varies per cell.
  function fill(wrap, c, r) {
    var rnd = rng((c + 1) * 73856093 ^ (r + 1) * 19349663);
    var inner = document.createElement('div');
    inner.className = 'sp-fill';
    wrap.appendChild(inner);
    var stripeRow = rnd() < 0.35 ? Math.floor(rnd() * 8) : -1;
    for (var i = 0; i < 8; i++) {
      for (var j = 0; j < 8; j++) {
        var roll = rnd();
        var kind = roll < 0.1 ? 'a' : roll < 0.14 ? 'b' : roll < 0.2 ? 'c' : '';
        if (kind) {
          var px = document.createElement('i');
          px.className = 'sp-px ' + kind;
          px.style.left = (j * 12.5) + '%';
          px.style.top = (i * 12.5) + '%';
          inner.appendChild(px);
        }
      }
      if (i === stripeRow) {
        var line = document.createElement('i');
        line.className = 'sp-px l';
        line.style.top = (i * 12.5 + 5) + '%';
        inner.appendChild(line);
      }
    }
  }

  function paint(c, r, force, holdOverride) {
    if (c < 0 || r < 0 || c >= state.cols || r >= state.rows) return;
    var key = c + ':' + r;
    if (state.lit[key]) return;
    if (!force) {
      var keepRoll = rng((c + 7) * 2654435761 ^ (r + 3) * 40503)();
      if (keepRoll > KEEP) return;
    }
    state.lit[key] = true;
    var el = document.createElement('div');
    el.className = 'sp-blk';
    el.style.left = (c * CELL) + 'px';
    el.style.top = (r * CELL) + 'px';
    fill(el, c, r);
    cellsEl.appendChild(el);
    el.offsetWidth;
    el.classList.add('on');
    var hold = holdOverride || (HOLD_MS + ((c * 13 + r * 7) % 9) * 120);
    setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { el.remove(); delete state.lit[key]; }, 600);
    }, hold);
  }

  // Paints the reference arrangement, anchored in the upper-middle of the grid.
  function paintArrangement() {
    var ox = Math.max(0, Math.floor(state.cols * 0.2));
    var oy = Math.max(0, Math.floor(state.rows * 0.12));
    ARRANGEMENT.forEach(function (p, i) {
      setTimeout(function () {
        paint(ox + p[0], oy + p[1], true, ARRANGE_HOLD + i * 40);
      }, ARRANGE_AT + i * ARRANGE_STAGGER);
    });
  }

  // Moving between cells paints the cells of a stair step, so the painted shape stays connected.
  function trail(p) {
    var last = state.last;
    paint(p.c, p.r, true);
    if (last && (last.c !== p.c || last.r !== p.r)) {
      var dc = p.c - last.c;
      var dr = p.r - last.r;
      var steps = Math.max(Math.abs(dc), Math.abs(dr));
      for (var i = 1; i < steps; i++) {
        var t = i / steps;
        paint(Math.round(last.c + dc * t), Math.round(last.r + dr * t), false);
      }
      if (dc !== 0 && dr !== 0) {
        paint(p.c, last.r, false);
      }
    }
    state.last = p;
  }

  function onPointer(e) {
    if (faded) return;
    var p = cellAt(e.clientX, e.clientY);
    if (!p) { state.last = null; return; }
    if (!state.last || state.last.c !== p.c || state.last.r !== p.r) {
      trail(p);
    }
  }

  function showStep(k) {
    var line = document.createElement('div');
    line.innerHTML = '<span class="t">' + stamp() + '</span>' + STEPS[k];
    logEl.appendChild(line);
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
  paintArrangement();
  setTimeout(function () { minDone = true; maybeFade(); }, MIN_MS);
  if (!loaded) window.addEventListener('load', function () { loaded = true; maybeFade(); });
  setTimeout(fade, MAX_MS);
})();
