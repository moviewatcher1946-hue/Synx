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
  var BOX_AFTER = 1;          // box appears under the second log line
  var BOX_LINES = ['WELCOME TO', 'SYNX'];
  var MIN_MS = 16000;
  var MAX_MS = 25000;
  var CELL = 100;
  var HOLD_MS = 2200;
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

  function texture(el, c, r) {
    var rnd = rng((c + 1) * 73856093 ^ (r + 1) * 19349663);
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
          el.appendChild(px);
        }
      }
      if (i === stripeRow) {
        var line = document.createElement('i');
        line.className = 'sp-px l';
        line.style.top = (i * 12.5 + 5) + '%';
        el.appendChild(line);
      }
    }
  }

  function paint(c, r) {
    if (c < 0 || r < 0 || c >= state.cols || r >= state.rows) return;
    var key = c + ':' + r;
    if (state.lit[key]) return;
    state.lit[key] = true;
    var el = document.createElement('div');
    el.className = 'sp-blk';
    el.style.left = (c * CELL) + 'px';
    el.style.top = (r * CELL) + 'px';
    texture(el, c, r);
    cellsEl.appendChild(el);
    el.offsetWidth;
    el.classList.add('on');
    var hold = HOLD_MS + ((c * 13 + r * 7) % 9) * 120;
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

  // Builds a bordered text frame in the same style: slashes, pipes and underscores around centered lines.
  function buildBox(lines) {
    var inner = 40;
    var rule = ' ' + new Array(inner + 3).join('_') + ' ';
    var edge = '|' + new Array(inner + 3).join('/') + '|';
    var out = [rule];
    out.push('|' + new Array(inner + 3).join(' ') + '|');
    lines.forEach(function (text) {
      var left = Math.floor((inner - text.length) / 2);
      var right = inner - text.length - left;
      var body = new Array(left + 2).join(' ') + text + new Array(right + 2).join(' ');
      out.push('|' + body + '|');
    });
    out.push('|' + new Array(inner + 3).join(' ') + '|');
    out.push(edge);
    return out.join('\n');
  }

  function showStep(k) {
    var line = document.createElement('div');
    line.innerHTML = '<span class="t">' + stamp() + '</span>' + STEPS[k];
    logEl.appendChild(line);
    if (k === BOX_AFTER) {
      var box = document.createElement('pre');
      box.className = 'sp-box';
      box.setAttribute('aria-hidden', 'true');
      box.textContent = buildBox(BOX_LINES);
      logEl.appendChild(box);
    }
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
