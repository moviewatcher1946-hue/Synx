(function () {
  var splash = document.getElementById('splash');
  if (!splash) return;
  var cellsEl = document.getElementById('spCells');
  var logEl = document.getElementById('spLog');
  var tagEl = splash.querySelector('.sp-tag');
  if (tagEl) tagEl.textContent = 'START STORING IN SYNX TODAY';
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
  // The reference grid is 8 columns across and 8 rows down, from its left edge to the screen edge.
  var COLS_ACROSS = 8;
  var KEEP = 0.85;    // chance a stair-step cell is painted, so the shape stays mostly connected
  var HOLD_MS = 3400; // how long a painted block stays before it slides out
  var STAGGER_MS = 260; // each block starts a little apart from its neighbours, so they never move in sync
  // Grid from the reference screenshot, measured from its leftmost column (column 0).
  // For each row, the column where its first cell starts. Every row runs to the right edge.
  // Cells outside this shape never exist, so they never draw and never paint.
  var GRID_START = [1, 0, 2, 2, 2, 3, 2, 5];
  var ROWS_ACROSS = GRID_START.length;
  var state = { cell: 100, cols: 0, rows: 0, lit: {}, last: null };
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

  function inGrid(c, r) {
    return r >= 0 && r < GRID_START.length && c >= GRID_START[r] && c < state.cols;
  }

  // Draws each cell as its own box. Each edge is drawn once: top and left always, bottom and right only where nothing is drawn beyond.
  function drawGrid() {
    cellsEl.querySelectorAll('.sp-cell').forEach(function (n) { n.remove(); });
    var cell = state.cell;
    for (var r = 0; r < GRID_START.length; r++) {
      for (var c = GRID_START[r]; c < state.cols; c++) {
        var el = document.createElement('div');
        el.className = 'sp-cell';
        if (!inGrid(c, r + 1)) el.classList.add('b');
        if (!inGrid(c + 1, r)) el.classList.add('r');
        el.style.left = (c * cell) + 'px';
        el.style.top = (r * cell) + 'px';
        el.style.width = cell + 'px';
        el.style.height = cell + 'px';
        cellsEl.appendChild(el);
      }
    }
  }

  function build() {
    cellsEl.querySelectorAll('.sp-blk').forEach(function (n) { n.remove(); });
    var w = cellsEl.clientWidth;
    var h = cellsEl.clientHeight;
    // Pick the cell size so all 8 columns and all 8 rows fit inside the panel, so nothing is cut off.
    state.cell = Math.max(1, Math.floor(Math.min(w / COLS_ACROSS, h / ROWS_ACROSS)));
    state.cols = COLS_ACROSS;
    state.rows = ROWS_ACROSS;
    state.lit = {};
    state.last = null;
    drawGrid();
  }

  function cellAt(clientX, clientY) {
    var rect = cellsEl.getBoundingClientRect();
    var x = clientX - rect.left;
    var y = clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    return { c: Math.floor(x / state.cell), r: Math.floor(y / state.cell) };
  }

  function add(parent, cls, left, top, width, height) {
    var d = document.createElement('i');
    d.className = cls;
    d.style.left = left + '%';
    d.style.top = top + '%';
    if (width !== undefined) d.style.width = width + '%';
    if (height !== undefined) d.style.height = height + '%';
    parent.appendChild(d);
  }

  // Three fixed patterns, built from aligned stripes, bars and accents, never random noise.
  var PATTERNS = [
    // A: two lavender stripes across, cyan block top-left, pink blocks along the bottom.
    function (inner) {
      add(inner, 'sp-px l', 0, 22, 100);
      add(inner, 'sp-px l', 0, 62, 100);
      add(inner, 'sp-px a', 10, 6, 12.5, 12.5);
      add(inner, 'sp-px b', 62, 87, 12.5, 12.5);
      add(inner, 'sp-px b', 80, 87, 12.5, 12.5);
    },
    // B: lavender bar down the left third, cyan strip across the middle, pink accent at the bottom right.
    function (inner) {
      add(inner, 'sp-px c', 12, 12, 25, 76);
      add(inner, 'sp-px a', 0, 48, 100, 8);
      add(inner, 'sp-px b', 75, 80, 12.5, 12.5);
    },
    // C: lavender bar on the right, stepped cyan squares on the left, one stripe under the top.
    function (inner) {
      add(inner, 'sp-px c', 62, 0, 25, 100);
      add(inner, 'sp-px a', 12.5, 12.5, 12.5, 12.5);
      add(inner, 'sp-px a', 25, 37.5, 12.5, 12.5);
      add(inner, 'sp-px a', 37.5, 62.5, 12.5, 12.5);
      add(inner, 'sp-px l', 0, 30, 60);
    }
  ];

  // The clipped cell holds the sliding fill; the pattern is picked per cell, so the layout repeats predictably.
  function fill(wrap, c, r) {
    var rnd = rng((c + 1) * 73856093 ^ (r + 1) * 19349663);
    var inner = document.createElement('div');
    inner.className = 'sp-fill';
    // Small per-block delay so neighbouring blocks never move together.
    inner.style.transitionDelay = Math.round(rnd() * STAGGER_MS) + 'ms';
    wrap.appendChild(inner);
    PATTERNS[Math.floor(rnd() * PATTERNS.length)](inner);
  }

  function paint(c, r, force) {
    // Missing cells stay missing: nothing is ever painted outside the grid shape.
    if (!inGrid(c, r)) return;
    var key = c + ':' + r;
    if (state.lit[key]) return;
    if (!force) {
      var keepRoll = rng((c + 7) * 2654435761 ^ (r + 3) * 40503)();
      if (keepRoll > KEEP) return;
    }
    state.lit[key] = true;
    var cell = state.cell;
    var el = document.createElement('div');
    el.className = 'sp-blk';
    // Sit exactly inside the grid lines, so the block edges line up with the cell borders.
    el.style.left = (c * cell + 1) + 'px';
    el.style.top = (r * cell + 1) + 'px';
    el.style.width = (cell - 1) + 'px';
    el.style.height = (cell - 1) + 'px';
    fill(el, c, r);
    cellsEl.appendChild(el);
    el.offsetWidth;
    el.classList.add('on');
    var hold = HOLD_MS + ((c * 13 + r * 7) % 9) * 160;
    setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { el.remove(); delete state.lit[key]; }, 700);
    }, hold);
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
  setTimeout(function () { minDone = true; maybeFade(); }, MIN_MS);
  if (!loaded) window.addEventListener('load', function () { loaded = true; maybeFade(); });
  setTimeout(fade, MAX_MS);
})();
