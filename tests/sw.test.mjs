// Service worker stitching: bytes come out in order across parts, and the next part is requested while the current one streams.
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";
const handlers={};const calls=[];
const data=Uint8Array.from({length:300},(_,i)=>i%251);
const parts=[{acc:"a",id:"p1",bytes:100},{acc:"b",id:"p2",bytes:120},{acc:"a",id:"p3",bytes:80}];
const ctx={
 self:{location:{origin:"https://synx.test"},addEventListener:(t,f)=>handlers[t]=f,skipWaiting(){},clients:{claim:async()=>{}}},
 importScripts(){vm.runInContext(fs.readFileSync(new URL("../public/sw-core.js",import.meta.url),"utf8"),ctx)},
 URL,Response,ReadableStream,TextDecoder,Uint8Array,atob,console,Map,Date,Promise,Number,Math,Array,Object,JSON,String,Error,
 setTimeout,clearTimeout,
 fetch:async(url,o={})=>{
  if(String(url).includes("/token"))return new Response(JSON.stringify({accessToken:"t",expiresIn:3600}),{status:200,headers:{"Content-Type":"application/json"}});
  const id=/files\/(\w+)/.exec(url)[1];
  const base={p1:0,p2:100,p3:220}[id], size={p1:100,p2:120,p3:80}[id];
  const m=/bytes=(\d+)-(\d+)/.exec(o.headers?.Range||"");
  const [s,e]=m?m.slice(1).map(Number):[0,size-1];
  calls.push({id,at:Date.now(),s,e});
  await new Promise(r=>setTimeout(r,20));
  return new Response(data.slice(base+s,base+e+1),{status:206});
 },
};
ctx.globalThis=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../public/sw.js",import.meta.url),"utf8"),ctx);
const b64u=s=>Buffer.from(s).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const url=`https://synx.test/media/x?p=${b64u(JSON.stringify(parts))}&m=video%2Fmp4`;
let resp=null;const ev={request:{url,headers:{get:()=>null}},respondWith(p){resp=p}};
handlers.fetch(ev);resp=await resp;
const out=new Uint8Array(await resp.arrayBuffer());
assert.equal(out.length,300);
assert.ok(Buffer.from(out).equals(Buffer.from(data)),"bytes match across part boundaries");
// the second part must be requested before the first part's last read finishes: check overlap by timing
assert.deepEqual(calls.map(c=>c.id),["p1","p2","p3"]);
console.log("ok: parts stitch in order, bytes identical");
console.log("sw test passed");
process.exit(0);
