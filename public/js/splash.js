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
  // The welcome banner appears straight after the second line ("SERVICE WAKING UP"), before the third line.
  var BANNER_AT = 3400;
  var MIN_MS = 18000;
  // If the files have not appeared by this time, the splash says they are slow.
  var SLOW_MS = 30000;
  // Last resort: after this long the splash fades anyway, so a stuck request cannot keep it up forever.
  var GIVE_UP_MS = 45000;
  var COLS_ACROSS = 8;
  // Reference cell size: 84 px in a 1568 px wide window, so a cell is 84 / 1568 = 5.36% of the window width.
  var CELL_W_RATIO = 84 / 1568;
  var KEEP = 0.85;
  // Hold time: a base of 2.4s plus a random 0 to 2.4s per block, so the grid does not pulse in sync.
  var HOLD_BASE_MS = 2400;
  var HOLD_RANDOM_MS = 2400;
  // Slide-in delay: a random 0 to 600 ms per block, so blocks do not appear in the cursor's order.
  var STAGGER_MS = 600;
  // A block is only removed once its slide-back has finished. The slide-back waits up to STAGGER_MS, then takes 400 ms
  // (see splash.css), so removing it earlier cut it off mid-slide.
  var SLIDE_OUT_MS = STAGGER_MS + 400 + 100;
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
  var GRID_START = [1, 0, 2, 2, 2, 3, 2, 5];
  var ROWS_ACROSS = GRID_START.length;
  // Cells removed from the shape, as "column:row". Row 3, column 2 was marked for removal.
  var HOLES = { '2:3': true };

  // Designs. Each is an 8x8 map: '.' empty, 'l' lavender band (full-width row), 'L' lavender block,
  // 'g' green, 'k' pink, 'w' pale checker.
  // Designs 1-5 are approximations read from the reference screenshot.
  // Designs 6-8 are my own, not from the reference.
  var DESIGNS = [
    // 1. Lavender bands (reference)
    ['........', 'llllllll', '........', 'lll.....', '........', 'llllllll', '........', 'kkk.....'],
    // 2. Lavender blocks (reference)
    ['........', 'LLLL....', 'LLLL....', 'LLLL....', '........', '........', 'w.w.w.w.', '.w.w.w.w'],
    // 3. Pink square (reference)
    ['........', '..kk....', '..kk....', '........', '........', 'w.w.w.w.', '.w.w.w.w', 'w.w.w.w.'],
    // 4. Green chevrons (reference)
    ['........', '........', 'gg.gg.gg', '.g.gg.g.', '..g..g..', '........', 'gg.gg.gg', '..g..g..'],
    // 5. Pale checker (reference)
    ['.......w', '......w.', '.......w', '......w.', '.......w', '......w.', '.......w', '......w.'],
    // 6. Lavender staircase (mine)
    ['L.......', 'LL......', 'LLL.....', 'LLLL....', '.LLL....', '..LL....', '...L....', '........'],
    // 7. Green frame with a pink centre (mine)
    ['gggggggg', 'g......g', 'g.kk...g', 'g.kk...g', 'g......g', 'g......g', 'g......g', 'gggggggg'],
    // 8. Pink dots with lavender lines (mine)
    ['k.k.k.k.', '.k.k.k.k', 'l.......', '........', '.......l', '........', 'k.k.k.k.', '.k.k.k.k']
  ];
  var faded = false;
  var minDone = false;
  var loaded = document.readyState === 'complete';
  // The overview also waits for its minimum time. Every page waits until its files are on screen.
  var onOverview = location.hash === '' || location.hash === '#' || location.hash === '#/';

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

  function place(el, c, r) {
    el.style.left = (state.ox + c * state.cell) + 'px';
    el.style.top = (state.oy + r * state.cell) + 'px';
    el.style.width = state.cell + 'px';
    el.style.height = state.cell + 'px';
  }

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
    var byWindow = window.innerWidth * CELL_W_RATIO;
    var byPanel = w / COLS_ACROSS;
    state.cell = Math.max(1, Math.floor(Math.min(byWindow, byPanel)));
    state.cols = COLS_ACROSS;
    state.rows = ROWS_ACROSS;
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

  // Each block picks one of the designs at random, then may be mirrored left-right and/or flipped top-bottom.
  // Each block picks them fresh every time it appears.
  function fill(wrap, c, r, rnd) {
    var inner = document.createElement('div');
    inner.className = 'sp-fill';
    inner.style.transitionDelay = Math.round(rnd() * STAGGER_MS) + 'ms';
    wrap.appendChild(inner);
    var design = DESIGNS[Math.floor(rnd() * DESIGNS.length)];
    var flipH = rnd() < 0.5;
    var flipV = rnd() < 0.5;
    for (var i = 0; i < 8; i++) {
      var srcRow = flipV ? 7 - i : i;
      for (var j = 0; j < 8; j++) {
        var srcCol = flipH ? 7 - j : j;
        var ch = design[srcRow].charAt(srcCol);
        if (ch === '.') continue;
        var px = document.createElement('i');
        var cls = ch === 'g' ? 'a' : ch === 'k' ? 'b' : ch === 'l' ? 'l' : 'c';
        px.className = 'sp-px ' + cls;
        if (ch === 'l') {
          px.style.top = (i * 12.5 + 3) + '%';
          px.style.height = '6%';
        } else {
          px.style.left = (j * 12.5) + '%';
          px.style.top = (i * 12.5) + '%';
        }
        inner.appendChild(px);
      }
    }
  }

  function paint(c, r, force) {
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
    var rnd = rng(Date.now() ^ ((c + 1) * 73856093) ^ ((r + 1) * 19349663));
    fill(el, c, r, rnd);
    cellsEl.appendChild(el);
    el.offsetWidth;
    el.classList.add('on');
    var hold = HOLD_BASE_MS + rnd() * HOLD_RANDOM_MS;
    setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { el.remove(); delete state.lit[key]; }, SLIDE_OUT_MS);
    }, hold);
  }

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

  function addLine(text) {
    var line = document.createElement('div');
    line.innerHTML = '<span class="t">' + stamp() + '</span>' + text;
    logEl.appendChild(line);
  }
  function showStep(k) { addLine(STEPS[k]); }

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

  // True once the file views have drawn something real (app.js shows "Loading…" until its data arrives).
  function viewReady() {
    var v = document.getElementById('view');
    return !!v && v.children.length > 0 && !/Loading/.test(v.textContent);
  }

  // The splash only goes once the files are on screen. The overview also needs its minimum time and the page load.
  function maybeFade() {
    if (!viewReady()) return;
    if (onOverview && !(minDone && loaded)) return;
    fade();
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
  var view = document.getElementById('view');
  if (view) new MutationObserver(maybeFade).observe(view, { childList: true, subtree: true });
  setTimeout(function () {
    if (!faded) addLine('FILES ARE TAKING LONGER THAN USUAL ...');
  }, SLOW_MS);
  setTimeout(function () {
    if (!faded) { addLine('SHOWING WHAT IS AVAILABLE ...'); fade(); }
  }, GIVE_UP_MS);
  maybeFade();
})();
