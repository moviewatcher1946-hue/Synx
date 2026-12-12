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
  // The welcome banner now appears after the last startup line, so it never runs at the same time as "Service waking up".
  var BANNER_AT = 13000;
  var MIN_MS = 18000;
  var MAX_MS = 28000;
  // The reference grid is 8 columns across, anchored to the right edge of the panel.
  var COLS_ACROSS = 8;
  // Reference cell size: 84 px in a 1568 px wide window, so a cell is 84 / 1568 = 5.36% of the window width.
  var CELL_W_RATIO = 84 / 1568;
  var KEEP = 0.85;    // chance a stair-step cell is painted, so the shape stays mostly connected
  var HOLD_MS = 3400; // how long a painted block stays before it slides out
  var STAGGER_MS = 260; // each block starts a little apart from its neighbours, so they never move in sync
  var BANNER = [
    '||                                               ||',
    '||   █   █ █████ █      ████  ███  █   █ █████   ||',
    '||   █   █ █     █     █     █   █ ██ ██ █       ||',
    '||   █ █ █ ████  █     █     █   █ █ █ █ ████    ||',
    '||   ██ ██ █     █     █     █   █ █   █ █       ||',
    '||   █   █ █████ █████  ████  ███  █   █ █████   ||',
    '||                                               ||',
    '||   █████  ███      █████ █   █ █   █ █   █     ||',
    '||     █   █   █     █      █ █  ██  █  █ █      ||',
    '||     █   █   █      ████   █   █ █ █   █       ||',
    '||     █   █   █         █   █   █  ██  █ █      ||',
    '||     █    ███      █████   █   █   █ █   █     ||',
    '||                                               ||'
  ];
  var state = { cell: 100, ox: 0, oy: 0, cols: 0, rows: 0, lit: {}, last: null };
  // Grid from the reference screenshot, measured from its leftmost column (column 0).
  // For each row, the column where its first cell starts. Every row runs to the right edge.
  // Cells outside this shape never exist, so they never draw and never paint.
  var GRID_START = [1, 0, 2, 2, 2, 3, 2, 5];
  var ROWS_ACROSS = GRID_START.length;
  // Cells removed from the shape, as "column:row". Row 3, column 2 was marked for removal.
  var HOLES = { '2:3': true };

  // Five repeating textures taken from the reference. a = green, b = pink, c = pale lavender.
  // Each is an 8x8 pixel map: '.' is empty, and the bands are full-width rows.
  var PATTERNS = [
    ['........', 'cccccc..', '........', 'cccccccc', '........', '........', 'cc......', '........'],
    ['..bb....', '..bb....', '........', '....cc..', '....cc..', '........', 'a.a.a.a.', '........'],
    ['aa.aa.aa', 'a.aa.aa.', '..a..a..', '........', '........', '........', '........', '........'],
    ['........', '........', '........', 'bbbbbbbb', '........', 'cccc....', '........', '........'],
    ['c.c.c.c.', '.c.c.c.c', 'c.c.c.c.', '.c.c.c.c', '........', '........', '........', '........']
  ];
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
    if (r < 0 || r >= GRID_START.length) return false;
    if (c < GRID_START[r] || c >= state.cols) return false;
    return !HOLES[c + ':' + r];
  }

  // Every cell and block is placed from one shared origin (state.ox, state.oy), so grid and blocks always line up.
  function place(el, c, r) {
    el.style.left = (state.ox + c * state.cell) + 'px';
    el.style.top = (state.oy + r * state.cell) + 'px';
    el.style.width = state.cell + 'px';
    el.style.height = state.cell + 'px';
  }

  // Draws each cell as its own box. Each edge is drawn once: top and left always, bottom and right only where nothing is drawn beyond.
  function drawGrid() {
    cellsEl.querySelectorAll('.sp-cell').forEach(function (n) { n.remove(); });
    for (var r = 0; r < GRID_START.length; r++) {
      for (var c = GRID_START[r]; c < state.cols; c++) {
        if (!inGrid(c, r)) continue;
        var el = document.createElement('div');
        el.className = 'sp-cell';
        if (!inGrid(c, r + 1)) el.classList.add('b');
        if (!inGrid(c + 1, r)) el.classList.add('r');
        place(el, c, r);
        cellsEl.appendChild(el);
      }
    }
  }

  function build() {
    cellsEl.querySelectorAll('.sp-blk').forEach(function (n) { n.remove(); });
    var w = cellsEl.clientWidth;
    // Cell size is set by the window width, like the reference. It only shrinks if the 8 columns would not fit the panel.
    var byWindow = window.innerWidth * CELL_W_RATIO;
    var byPanel = w / COLS_ACROSS;
    state.cell = Math.max(1, Math.floor(Math.min(byWindow, byPanel)));
    state.cols = COLS_ACROSS;
    state.rows = ROWS_ACROSS;
    // Anchor the grid to the panel's right edge and top, so it sits where the reference sits.
    state.ox = w - COLS_ACROSS * state.cell;
    state.oy = 0;
    state.lit = {};
    state.last = null;
    drawGrid();
  }

  function cellAt(clientX, clientY) {
    var rect = cellsEl.getBoundingClientRect();
    var x = clientX - rect.left - state.ox;
    var y = clientY - rect.top - state.oy;
    if (x < 0 || y < 0) return null;
    var c = Math.floor(x / state.cell);
    var r = Math.floor(y / state.cell);
    if (c >= state.cols || r >= state.rows) return null;
    return { c: c, r: r };
  }

  // Each cell takes one of the five patterns, chosen from its position, so the same shapes repeat across the grid.
  function fill(wrap, c, r) {
    var rnd = rng((c + 1) * 73856093 ^ (r + 1) * 19349663);
    var inner = document.createElement('div');
    inner.className = 'sp-fill';
    // Small per-block delay so neighbouring blocks never move together.
    inner.style.transitionDelay = Math.round(rnd() * STAGGER_MS) + 'ms';
    wrap.appendChild(inner);
    var pattern = PATTERNS[(c * 3 + r * 2) % PATTERNS.length];
    for (var i = 0; i < 8; i++) {
      for (var j = 0; j < 8; j++) {
        var ch = pattern[i].charAt(j);
        if (ch === '.') continue;
        var px = document.createElement('i');
        px.className = 'sp-px ' + (ch === 'a' ? 'a' : ch === 'b' ? 'b' : 'c');
        px.style.left = (j * 12.5) + '%';
        px.style.top = (i * 12.5) + '%';
        inner.appendChild(px);
      }
    }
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
    var el = document.createElement('div');
    el.className = 'sp-blk';
    place(el, c, r);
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

  function showBanner() {
    var pre = document.createElement('pre');
    pre.setAttribute('aria-hidden', 'true');
    pre.style.cssText = 'margin:18px 0 22px;white-space:pre;font-family:"Courier New",Courier,monospace;font-size:clamp(9px,1.9vw,17px);line-height:1.15;color:#8a8a8a;text-shadow:0 0 4px rgba(180,180,180,0.35);animation:sp-in .6s ease both;';
    pre.textContent = BANNER.join('\n');
    logEl.appendChild(pre);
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
  setTimeout(showBanner, BANNER_AT);
  setTimeout(function () { minDone = true; maybeFade(); }, MIN_MS);
  if (!loaded) window.addEventListener('load', function () { loaded = true; maybeFade(); });
  setTimeout(fade, MAX_MS);
})();
