// Run: node tests/transfer.test.mjs   (no network needed)
import assert from "node:assert";
import {createGate,createMeter} from "../public/js/gate.js";
import {planParts} from "../server/services/plan.js";
import {createFreeSpace} from "../server/services/quota.js";
import {upload,download,tune} from "../public/js/drive.js";
const MiB = 2 ** 20, G = 2 ** 30;
tune.backoffMs = 2;

// 1) Gate: finds the number of streams a link can use, and backs off when Google throttles
{
  let t = 0; const U = 50 * MiB, perStream = 3 * MiB; // 50 MB/s link, 3 MB/s per stream -> about 17 streams
  const gate = createGate({start:4, min:2, max:32, windowMs:3000, now:() => t, auto:false});
  for (let i = 0; i < 60; i++) gate.acquire(); // plenty of waiting work
  let seed = 7; const noise = () => 1 + ((seed = (seed * 16807) % 2147483647) / 2147483647 - .5) * .04;
  const shed = g => { while (g.active > g.limit) g.release(); }; // real streams finish and are not replaced
  const run = n => { for (let i = 0; i < n; i++) { shed(gate); gate.add(Math.min(U, gate.active * perStream) * 3 * noise()); t += 3000; gate.tick(); } };
  run(40);
  assert.ok(gate.limit >= 15 && gate.limit <= 22, `converges near the useful stream count, got ${gate.limit}`);
  const before = gate.limit; gate.bad(); shed(gate);
  assert.ok(gate.limit < before, "throttle response cuts streams");
  run(60);
  assert.ok(gate.limit >= 15 && gate.limit <= 22, `recovers after throttling, got ${gate.limit}`);
  // a slow link: few streams are enough, the gate must not run away to the maximum
  const slow = createGate({start:4, min:2, max:32, windowMs:3000, now:() => t, auto:false});
  for (let i = 0; i < 60; i++) slow.acquire();
  for (let i = 0; i < 80; i++) { shed(slow); slow.add(Math.min(2 * MiB, slow.active * perStream) * 3 * noise()); t += 3000; slow.tick(); }
  assert.ok(slow.limit <= 8, `does not pile streams on a saturated link, got ${slow.limit}`);
  console.log("ok: gate adapts to the link and to throttling");
}

// 2) Gate priority: earlier files/parts are served first
{
  const g = createGate({start:1, auto:false}), order = [];
  await g.acquire(0);
  const w = [5, 1, 3, 1].map((p, i) => g.acquire(p).then(() => { order.push(`${p}.${i}`); g.release(); }));
  g.release(); await Promise.all(w);
  assert.deepEqual(order, ["1.1", "1.3", "3.2", "5.0"]);
  console.log("ok: gate serves lower priority numbers first, stable");
}

// 3) Meter
{
  let t = 0; const m = createMeter(5000, () => t);
  m.push(0); t = 1000; m.push(10 * MiB); t = 2000; m.push(30 * MiB);
  assert.ok(Math.abs(m.rate - 15 * MiB) < 1, "rate over the window");
  console.log("ok: speed meter");
}

// 4) Plan interleaves accounts so every Google account starts working at once
{
  const acc = (k, free) => ({a:{k}, free});
  const plan = planParts([acc("a", 20 * G), acc("b", 20 * G), acc("c", 20 * G)], 12 * G);
  assert.equal(plan.reduce((s, x) => s + x.size, 0), 12 * G);
  assert.deepEqual(plan.slice(0, 6).map(x => x.a.k), ["a", "b", "c", "a", "b", "c"], "accounts alternate");
  assert.ok(plan.length >= 16, "enough parts to keep many streams busy");
  const one = planParts([acc("a", 20 * G)], 6 * G);
  assert.ok(one.length >= 8 && one.every(x => x.size <= 2 * G), "single account still gets parallel parts");
  console.log("ok: parts interleave accounts and stay parallel");
}

// 5) Quota cache: one Google lookup per account, and concurrent plans cannot claim the same space
{
  let calls = 0; const accs = [{k:"a"}];
  const fs = createFreeSpace({load: async () => { calls++; return {limit: 10 * G, used: 0}; }, margin: 0});
  const [p1, p2] = await Promise.all([fs.plan(accs, 6 * G, planParts), fs.plan(accs, 6 * G, planParts)]);
  assert.ok(p1 && !p2, "the second plan sees the first one's reservation");
  assert.equal(calls, 1, "quota fetched once, not per file");
  console.log("ok: quota cache with reservations");
}

// 6) Download: parallel ranges across accounts, streamed to the right positions, survives 429 and a cut connection
{
  const SIZE = 40 * MiB + 12345, data = new Uint8Array(SIZE).map((_, i) => (i * 7) % 251);
  const cut = [0, 20 * MiB, 30 * MiB]; // part boundaries: a(0..20M) b(20M..30M) a(30M..end)
  const files = {p1:data.slice(0, cut[1]), p2:data.slice(cut[1], cut[2]), p3:data.slice(cut[2])};
  const out = new Uint8Array(SIZE); let closed = false, aborted = false, throttled = 0, cutOnce = false;
  globalThis.window = {showSaveFilePicker: async () => ({createWritable: async () => ({
    write: async ({position, data}) => { out.set(new Uint8Array(await data.arrayBuffer()), position); },
    close: async () => { closed = true; }, abort: async () => { aborted = true; }})})};
  const seen = new Set();
  globalThis.fetch = async (url, o = {}) => {
    if (String(url).startsWith("/api/")) return new Response(JSON.stringify({accessToken:"t", expiresIn:3600}), {status:200, headers:{"Content-Type":"application/json"}});
    const id = /files\/(\w+)\?/.exec(url)[1], buf = files[id], [s, e] = /bytes=(\d+)-(\d+)/.exec(o.headers.Range).slice(1).map(Number);
    seen.add(id);
    if (id === "p2" && !throttled++) return new Response(JSON.stringify({error:{errors:[{reason:"userRateLimitExceeded"}]}}), {status:403});
    const body = buf.slice(s, e + 1);
    if (id === "p3" && s === 8 * MiB && !cutOnce) { // connection drops half way through this range
      cutOnce = true;
      const half = body.slice(0, body.length >> 1);
      return new Response(new ReadableStream({start(c) { c.enqueue(half); c.error(new TypeError("network dropped")); }}), {status:206});
    }
    return new Response(body, {status:206});
  };
  const parts = [{acc:"a", id:"p1", bytes:cut[1]}, {acc:"b", id:"p2", bytes:cut[2] - cut[1]}, {acc:"a", id:"p3", bytes:SIZE - cut[2]}];
  const prog = []; await download({name:"big", ext:"bin", parts, bytes:SIZE}, p => prog.push(p));
  assert.ok(closed && !aborted);
  assert.ok(Buffer.from(out).equals(Buffer.from(data)), "saved file is byte-for-byte identical");
  assert.equal(prog.at(-1), 1); assert.ok(throttled >= 2, "throttled range was retried");
  assert.ok(cutOnce, "cut connection was exercised");
  console.log("ok: parallel streamed download survives throttling and dropped connections");
  // a fatal error aborts and discards the partial file
  closed = false; aborted = false;
  globalThis.fetch = async url => String(url).startsWith("/api/") ? new Response(JSON.stringify({accessToken:"t", expiresIn:3600}), {status:200, headers:{"Content-Type":"application/json"}}) : new Response("{}", {status:404});
  await assert.rejects(download({name:"x", ext:"b", acc:"a", id:"p1", bytes:100}), /not found/i);
  assert.ok(aborted && !closed);
  console.log("ok: fatal error discards the partial file");
}

// 7) Upload through XHR (the browser path): progress is smooth, resume works
{
  const S = 3 * MiB + 500, data = new Uint8Array(S).map((_, i) => i % 249);
  const file = new Blob([data]); Object.defineProperty(file, "name", {value:"v.mkv"});
  let n = 0; const ranges = [];
  globalThis.XMLHttpRequest = class {
    constructor() { this.upload = {}; this.h = {}; }
    open(m, u) { this.m = m; this.u = u; } setRequestHeader(k, v) { this.h[k] = v; }
    getResponseHeader(k) { return this.resp?.[k] ?? null; }
    abort() { this.onabort?.(); }
    send(body) {
      const r = this.h["Content-Range"]; ranges.push(r); const k = ++n;
      queueMicrotask(async () => {
        if (body) { this.upload.onprogress?.({loaded: body.size >> 1}); this.upload.onprogress?.({loaded: body.size}); this.upload.onload?.(); }
        if (k === 2) return this.onerror?.();                       // second chunk fails
        if (k === 3) { this.status = 308; this.resp = {Range: `bytes=0-${tune.chunk * 2 - 1}`}; return this.onload(); } // status query
        const last = /\/(\d+)$/.exec(r)[1] - 1 === +/-(\d+)\//.exec(r)?.[1];
        if (r.startsWith("bytes */") ) { this.status = 308; this.resp = {}; return this.onload(); }
        if (last) { this.status = 200; this.responseText = JSON.stringify({id:"drive-x"}); return this.onload(); }
        this.status = 308; this.resp = {Range: `bytes=0-${/-(\d+)\//.exec(r)[1]}`}; this.onload();
      });
    }
  };
  tune.chunk = MiB;
  globalThis.fetch = async url => new Response(JSON.stringify({id:"x",count:1})+"\n"+JSON.stringify({i:0,part:{acc:"a",offset:0,size:S,sessionUrl:"https://session"}})+"\n", {status:200, headers:{"Content-Type":"application/x-ndjson"}});
  const seen = []; await upload(file, p => seen.push(p));
  assert.equal(seen.at(-1), 1);
  assert.ok(seen.every((p, i) => i === 0 || p >= 0) && seen.some(p => p > 0 && p < 1), "progress moves between chunk boundaries");
  assert.ok(ranges.some(r => r.startsWith("bytes */")), "resumed via a status query after the failed chunk");
  delete globalThis.XMLHttpRequest;
  console.log("ok: XHR upload reports live progress and resumes");
}
console.log("all transfer tests passed");
