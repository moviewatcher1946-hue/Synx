// Run: node tests/media.test.mjs   (no network, no Google account needed)
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert";
import {planParts} from "../server/services/plan.js";
import {upload,tune} from "../public/js/drive.js";
tune.chunk = 1024 * 1024; tune.backoffMs = 5; const CHUNK = tune.chunk;

// 1) Range maths and part decoding used by the service worker
const ctx = {atob, TextDecoder, Uint8Array, JSON, Number, String, Array, Math};
vm.createContext(ctx); vm.runInContext(fs.readFileSync(new URL("../public/sw-core.js", import.meta.url), "utf8"), ctx);
const parts = [{acc:"a",id:"p1",bytes:100},{acc:"b",id:"p2",bytes:50},{acc:"c",id:"p3",bytes:30}];
assert.equal(ctx.totalBytes(parts), 180);
assert.deepEqual(ctx.parseRange("bytes=0-", 180), {start:0,end:179});
assert.deepEqual(ctx.parseRange("bytes=-20", 180), {start:160,end:179});
assert.deepEqual(ctx.parseRange("bytes=10-19", 180), {start:10,end:19});
assert.equal(ctx.parseRange("bytes=500-", 180), "invalid");
assert.equal(ctx.parseRange("nonsense", 180), "invalid");
// a seek into the middle of part 2 touches only part 2 and part 3
assert.deepEqual(ctx.planRange(parts, 120, 149), [{acc:"b",id:"p2",bytes:50,from:20,to:49}]);
// a range spanning all three parts
assert.deepEqual(ctx.planRange(parts, 90, 120).map(s=>[s.id,s.from,s.to]), [["p1",90,99],["p2",0,20]]);
const enc = Buffer.from(JSON.stringify(parts)).toString("base64url");
assert.deepEqual(ctx.decodeParts(enc), parts);
console.log("ok: range maths and part decoding");

// 2) Best-fit planning
const acc = (k,free)=>({a:{k},free});
const p1 = planParts([acc("big",50),acc("small",12),acc("mid",20)], 10);
assert.deepEqual(p1.map(x=>[x.a.k,x.size]), [["small",10]], "small file should go to the smallest account that fits");
// Small file: whole, on the smallest account that fits
// Big file (>= 1 GiB): split across accounts in proportion to free space, and cut into parallel parts
const G = 2 ** 30;
const p2 = planParts([acc("a",15),acc("b",15),acc("c",15)], 40);
assert.equal(p2.reduce((s,x)=>s+x.size,0), 40, "all bytes are planned");
assert.ok(new Set(p2.map(x=>x.a.k)).size === 3, "every account takes a share");
const big = planParts([acc("a",14*G),acc("b",3*G),acc("c",4*G)], 9*G);
assert.equal(big.reduce((s,x)=>s+x.size,0), 9*G, "9 GiB fully planned");
assert.ok(big.length > 3, "big files become several parallel parts");
for (const x of big) assert.ok(x.size <= 2*G, "no part is over 2 GiB");
const tiny = planParts([acc("a",10*G),acc("b",0.01*G)], 5*G);
assert.ok(tiny.every(x => x.a.k === "a"), "an account with almost no room sits out");
assert.equal(planParts([acc("a",2*G)], 5*G), null, "not enough space -> null");
console.log("ok: best-fit planning and splitting");

// 3) Resumable upload: a dropped connection resumes from the byte Google confirmed
const CH = CHUNK, S = 2 * CH + 1000;
const data = new Uint8Array(S).map((_, i) => i % 251);
const file = new Blob([data], {type:"video/mp4"}); Object.defineProperty(file, "name", {value:"clip.mp4"});
const log = []; let step = 0;
globalThis.fetch = async (url, opts = {}) => {
  if (url === "/api/upload/plan") return new Response(JSON.stringify({id:"x",count:1})+"\n"+JSON.stringify({i:0,part:{acc:"a1",offset:0,size:S,sessionUrl:"https://session"}})+"\n", {status:200,headers:{"Content-Type":"application/x-ndjson"}});
  const range = opts.headers?.["Content-Range"] ?? opts.headers?.get?.("Content-Range");
  log.push(range ?? "(none)");
  step++;
  if (step === 1) return new Response(null, {status:308, headers:{Range:`bytes=0-${CH-1}`}});  // first chunk stored
  if (step === 2) throw new TypeError("network dropped");                                   // second chunk lost
  if (step === 3) return new Response(null, {status:308, headers:{Range:`bytes=0-${2*CH-1}`}}); // status query: 2 chunks stored
  const body = new Uint8Array(await opts.body.arrayBuffer());                                // final chunk
  assert.equal(body.length, S - 2*CH, "resumed from the confirmed byte, not from the start");
  assert.deepEqual(body, data.slice(2*CH));
  return new Response(JSON.stringify({id:"drive-file-1"}), {status:200,headers:{"Content-Type":"application/json"}});
};
let last = 0; await upload(file, p => (last = p));
assert.equal(log.at(-1), `bytes ${2*CH}-${S-1}/${S}`);
assert.ok(log.includes(`bytes */${S}`), "asked Google for the stored range");
assert.equal(last, 1);
console.log("ok: interrupted upload resumes from the confirmed byte");
console.log("all media tests passed");
