// Cold-start splash for the main Synx app. Shows the log + glitch grid while the server wakes,
// then fades away once the server answers /healthz with "ok". Unlike the standalone waking page,
// it does not redirect: the app is already loaded underneath.
// Add ?preview to the URL to keep the animation running without fading.
(() => {
  const $ = id => document.getElementById(id);
  const splash = $("splash");
  if (!splash) return;
  const TARGET = location.origin;
  const PREVIEW = /[?&]preview\b/.test(location.search);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ----- log lines: grey timestamp + message -----
  const log = $("csLog");
  function line(text) {
    const p = document.createElement("p");
    const t = document.createElement("time");
    t.textContent = new Date().toLocaleTimeString("en-GB");
    p.append(t, document.createTextNode(text));
    log.append(p);
  }

  // ----- grid: stepped outline of 100px cells, anchored to the right edge -----
  const ROWS = [7, 8, 6, 6, 6, 6, 6, 3];
  const grid = $("csGrid");
  const cells = [];
  ROWS.forEach(n => {
    const row = document.createElement("div");
    row.className = "cs-row";
    for (let i = 0; i < n; i++) {
      const c = document.createElement("div");
      c.className = "cs-cell";
      row.append(c);
      cells.push(c);
    }
    grid.append(row);
  });

  // A glitch block: purple rectangle with lavender / pink slices that re-shuffle in steps.
  function glitch(cell, life) {
    const old = cell.querySelector(".cs-g");
    if (old) old.remove();
    const S = cell.clientWidth - 2;
    const w = rnd(Math.round(S * 0.25), S - 2);
    const h = rnd(Math.round(S * 0.4), S - 2);
    const g = document.createElement("i");
    g.className = "cs-g";
    g.style.cssText = `width:${w}px;height:${h}px;left:${pick([0, S - w])}px;top:${pick([0, S - h])}px`;
    const slices = () => {
      g.textContent = "";
      const n = rnd(3, 8);
      for (let k = 0; k < n; k++) {
        const b = document.createElement("b");
        b.className = Math.random() < 0.55 ? "l" : "p";
        const bw = rnd(Math.round(w * 0.3), w), bh = rnd(3, 12);
        b.style.cssText = `width:${bw}px;height:${bh}px;left:${rnd(0, w - bw)}px;top:${rnd(0, Math.max(0, h - bh))}px`;
        g.append(b);
      }
    };
    slices();
    cell.append(g);
    const tick = calm ? 0 : setInterval(slices, 120);
    setTimeout(() => {
      g.classList.add("out");
      clearInterval(tick);
      setTimeout(() => g.remove(), 220);
    }, life || rnd(900, 1700));
  }

  // Hover a box and it glitches; click and it bursts into its neighbours.
  cells.forEach((c, i) => {
    let last = 0;
    c.addEventListener("pointerenter", () => {
      const t = performance.now();
      if (t - last > 350) { last = t; glitch(c, rnd(700, 1300)); }
    });
    c.addEventListener("pointerdown", () => {
      [i - 1, i, i + 1].forEach(k => cells[k] && glitch(cells[k], rnd(900, 1800)));
    });
  });
  if (!calm) setInterval(() => glitch(pick(cells)), 650);
  for (let k = 0; k < 3; k++) glitch(pick(cells));

  // ----- wait for the server -----
  async function ping() {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 9000);
    try {
      const r = await fetch(`${TARGET}/healthz?_=${Date.now()}`, { cache: "no-store", signal: ac.signal });
      return r.ok && (await r.text()).trim() === "ok";
    } catch {
      return false;
    } finally {
      clearTimeout(t);
    }
  }

  function dismiss() {
    splash.classList.add("gone");
    setTimeout(() => splash.remove(), 450);
  }

  (async () => {
    line("Incoming HTTP request detected ...");
    setTimeout(() => line("Service waking up ..."), 3000);

    if (PREVIEW) {
      $("csStatusTxt").textContent = "Preview";
      return;
    }

    const started = Date.now();
    let warned = false;
    while (!(await ping())) {
      if (!warned && Date.now() - started > 75000) {
        warned = true;
        line("Taking longer than usual ...");
      }
      await sleep(2500);
    }

    // Let the intro breathe for a moment even when the server is already awake.
    const elapsed = Date.now() - started;
    if (elapsed < 3500) await sleep(3500 - elapsed);

    line("Service is up. Opening Synx ...");
    $("csStatusTxt").textContent = "Application ready";
    $("csStatus").classList.add("ready");
    for (let k = 0; k < 6; k++) glitch(pick(cells), 700);
    await sleep(1400);
    dismiss();
  })();
})();
