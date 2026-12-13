// Browser <-> Google Drive directly. The backend only hands out tokens and upload plans.
// Speed design (see gate.js): adaptive parallel streams, accounts interleaved so every Google account works at once,
// big requests (fewer round trips), streamed writes (low memory, smooth progress), stall watchdogs, jittered retries.
// The numbers below come from the speed profile chosen in Settings (gentle, balanced or fast).
import {api} from "./api.js";
import {createGate,createMeter} from "./gate.js";
import {prefs,speed} from "./preferences.js";
const MiB=2**20,DRIVE="https://www.googleapis.com/drive/v3/files/";
const S=speed();
// Tunables. `chunk` must stay a multiple of 256 KiB (Drive requirement). Tests shrink these.
export const tune={chunk:S.chunkMiB*MiB,range:[8*MiB,64*MiB],writeBuf:S.writeMiB*MiB,stallMs:S.stallMs,backoffMs:1000};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const jitter=ms=>ms*(.6+Math.random()*.4);

// One token refresh in flight per account, so 30 parallel streams do not trigger 30 refreshes.
const cache={},pending={};
function token(k,fresh){
 if(fresh)delete cache[k];
 const c=cache[k];if(c&&c.exp>Date.now()+6e4)return Promise.resolve(c.t);
 return pending[k]??=api.token(k).then(r=>{cache[k]={t:r.accessToken,exp:Date.now()+r.expiresIn*1000};return r.accessToken}).finally(()=>{delete pending[k]});
}

// ---------- folders ----------
// Creates an empty folder (one with no files in it) on Drive, so it appears even if nothing goes inside it.
export async function createFolder(dir){
 await api.folder(dir);
}

// ---------- download ----------
const dlGate=createGate(S.streams);
async function httpError(r){
 const why=await r.json().then(j=>j?.error?.errors?.[0]?.reason||"").catch(()=>"");
 const e=new Error(r.status===404?"File not found in Drive (deleted or moved?)":`Google Drive returned ${r.status}${why?` (${why})`:""}`);
 e.throttle=r.status===429||r.status===503||(r.status===403&&/ratelimit/i.test(why));
 e.auth=r.status===401;
 e.fatal=!e.throttle&&!e.auth&&r.status<500&&r.status!==408; // other 4xx will not improve by retrying
 return e;
}

// Reads byte ranges in parallel and writes each one to its own position in the saved file.
// Ranges alternate between Google accounts, and each range is streamed to disk as it arrives.
export async function download(file,onProgress){
 if(!window.showSaveFilePicker)throw new Error("Large downloads need Chrome or Edge (File System Access API).");
 const parts=file.parts||[{acc:file.acc,id:file.id,bytes:file.bytes}];
 const sizes=parts.map(p=>p.bytes??(parts.length===1?file.bytes:NaN));
 if(sizes.some(s=>!(s>=0)))throw new Error("This file is missing part sizes. Refresh and try again.");
 const h=await window.showSaveFilePicker({suggestedName:`${file.name}.${file.ext}`});
 const w=await h.createWritable();
 const total=sizes.reduce((a,b)=>a+b,0);
 const span=Math.min(tune.range[1],Math.max(tune.range[0],Math.ceil(total/32/MiB)*MiB));
 // Jobs: [part, start in part, end in part, offset in saved file]; one lane per account, lanes taken in turn.
 const lanes=new Map();let base=0;
 parts.forEach((p,i)=>{
  const lane=lanes.get(p.acc)||[];lanes.set(p.acc,lane);
  for(let s=0;s<sizes[i];s+=span)lane.push({p,s0:s,e0:Math.min(sizes[i],s+span)-1,at:base+s,end:sizes[i]});
  base+=sizes[i];
 });
 const jobs=[];
 for(let i=0;;i++){let any=false;for(const l of lanes.values())if(i<l.length){jobs.push(l[i]);any=true}if(!any)break}

 const meter=createMeter();let got=0,lastEmit=0,failed=null,next=0;
 const emit=force=>{
  const t=performance.now();if(!force&&t-lastEmit<250)return;lastEmit=t;meter.push(got);
  const bps=meter.rate;onProgress?.(total?got/total:1,{bps,eta:bps>0?Math.ceil((total-got)/bps):null,streams:dlGate.limit});
 };
 const live=new Set();
 const fail=e=>{if(!failed){failed=e;for(const a of live)a.abort()}};

 async function fetchRange(j){
  let off=0,counted=0,fresh=false;          // off = bytes of this range already safely on disk
  const need=j.e0-j.s0+1;
  for(let tries=0;;tries++){
   if(failed)throw failed;
   const ac=new AbortController();live.add(ac);
   let timer=0;const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>ac.abort(new Error("Download stalled")),tune.stallMs)};
   try{
    arm();
    const from=j.s0+off;
    const r=await fetch(`${DRIVE}${j.p.id}?alt=media`,{signal:ac.signal,cache:"no-store",headers:{Authorization:`Bearer ${await token(j.p.acc,fresh)}`,Range:`bytes=${from}-${j.e0}`}});
    fresh=false;
    const whole=r.status===200&&from===0&&j.e0+1===j.end; // Drive may answer 200 when the range is the whole file
    if(r.status!==206&&!whole)throw await httpError(r);
    const rd=r.body.getReader();let buf=[],bl=0;
    const flush=async()=>{
     if(!bl)return;clearTimeout(timer);
     const data=new Blob(buf),at=j.at+off,n=bl;buf=[];bl=0;
     await w.write({type:"write",position:at,data});off+=n;arm();
    };
    for(;;){
     const {done,value}=await rd.read();if(done)break;
     arm();buf.push(value);bl+=value.length;counted+=value.length;got+=value.length;dlGate.add(value.length);emit();
     if(bl>=tune.writeBuf)await flush();
    }
    await flush();clearTimeout(timer);live.delete(ac);
    if(off!==need)throw new Error("Download ended early");
    return;
   }catch(e){
    clearTimeout(timer);live.delete(ac);
    got-=counted-off;counted=off;           // received but never written: will be fetched again, so take it back out
    if(failed)throw failed;
    if(e.fatal||tries>=8)throw e;
    if(e.throttle)dlGate.bad();
    if(e.auth)fresh=true;
    await sleep(e.auth?0:jitter(Math.min(30000,tune.backoffMs*2**tries)));
   }
  }
 }
 const worker=async()=>{
  for(;;){
   await dlGate.acquire();
   const j=failed?null:jobs[next++];
   if(!j){dlGate.release();return}
   try{await fetchRange(j)}catch(e){fail(e);return}finally{dlGate.release()}
  }
 };
 try{
  await Promise.all(Array.from({length:Math.min(jobs.length,dlGate.max)},worker));
  if(failed)throw failed;
  if(got!==total)throw new Error("Download incomplete. Try again.");
  await w.close();emit(true);
 }catch(e){await w.abort().catch(()=>{});throw e}
}

// ---------- upload ----------
const MAX_TRIES=10,TERMINAL=[400,401,403,404,410];
const upGate=createGate(S.streams);let seq=0;
// Google replies 308 with "Range: bytes=0-N" meaning bytes 0..N are stored.
const stored=(r,fallback)=>{const m=/bytes=0-(\d+)/.exec(r.headers.get("Range")||"");return m?+m[1]+1:fallback};

// XHR (browsers) gives real upload progress, so the speed readout and the gate see bytes as they leave.
function xhrPut(url,body,range,onBytes){
 return new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest();x.open("PUT",url);x.setRequestHeader("Content-Range",range);
  let last=0,timer=0;
  const arm=ms=>{clearTimeout(timer);timer=setTimeout(()=>x.abort(),ms)};
  x.upload.onprogress=e=>{onBytes(e.loaded-last);last=e.loaded;arm(tune.stallMs)};
  x.upload.onload=()=>arm(300000);          // all bytes sent: Google may need a while to finalise a big chunk
  x.onload=()=>{clearTimeout(timer);const t=x.responseText;resolve({status:x.status,headers:{get:h=>x.getResponseHeader(h)},text:async()=>t,json:async()=>JSON.parse(t)})};
  x.onerror=x.onabort=()=>{clearTimeout(timer);reject(new Error("network"))};
  arm(body?tune.stallMs:20000);x.send(body);
 });
}
async function fetchPut(url,body,range,onBytes){
 const r=await fetch(url,{method:"PUT",headers:{"Content-Range":range},body});
 if(body)onBytes(body.size||0);return r;
}

// Uploads one part, resuming after failures. Returns the Drive file id once Google has stored every byte.
async function uploadPart(p,file,prio,report){
 let o=0,tries=0,inflight=0;
 const put=async(body,range)=>{
  await upGate.acquire(prio);
  try{
   inflight=0;
   return await (typeof XMLHttpRequest!=="undefined"?xhrPut:fetchPut)(p.sessionUrl,body,range,n=>{upGate.add(n);inflight+=n;report(Math.min(p.size,o+inflight))});
  }finally{upGate.release()}
 };
 for(;;){
  if(o>=p.size){
   // Every byte is sent, but the final reply was lost: ask Google whether the file exists.
   const s=await put(undefined,`bytes */${p.size}`).catch(()=>null);
   if(s&&(s.status===200||s.status===201)){report(p.size);return (await s.json()).id}
   if(s&&s.status===308){o=stored(s,0);continue}
  }else{
   const end=Math.min(o+tune.chunk,p.size);
   let r=null;
   try{r=await put(file.slice(p.offset+o,p.offset+end),`bytes ${o}-${end-1}/${p.size}`)}catch{r=null}
   if(r&&(r.status===200||r.status===201)){report(p.size);return (await r.json()).id}
   if(r&&r.status===308){o=stored(r,end);tries=0;report(o);continue}
   if(r&&(r.status===429||r.status===503)){upGate.bad();r=null}
   else if(r&&r.status===403){
    if(/ratelimit/i.test(await r.text().catch(()=>""))){upGate.bad();r=null}
    else throw new Error("Upload failed (403)");
   }
   if(r&&TERMINAL.includes(r.status))
    throw new Error(r.status===404||r.status===410?"Upload session expired. Start the upload again.":`Upload failed (${r.status})`);
   report(o);
  }
  // Network error, stall, 5xx or 429: back off, then ask Google how much it already has.
  if(++tries>MAX_TRIES)throw new Error("Upload stopped after repeated network errors. Check your connection and try again.");
  await sleep(jitter(Math.min(32000,tune.backoffMs*2**tries)));
  const s=await put(undefined,`bytes */${p.size}`).catch(()=>null);
  if(s&&(s.status===200||s.status===201)){report(p.size);return (await s.json()).id}
  if(s&&s.status===308){o=stored(s,0);report(o)}
 }
}

// Uploads one file. The server streams the plan (one line per part, each with its Drive session), so parts start
// as soon as their session is ready instead of after the whole plan. `folder` is the path the file goes in.
// `target` (optional) is a drive key: the whole file goes on that drive. Otherwise the drive order from Settings is used.
export async function upload(file,onProgress,folder="",target=null){
 const parts=[];let count=-1;
 const p=prefs();
 await api.planStream({name:file.name,size:file.size,mime:file.type||"application/octet-stream",folder,target,strategy:p.uploadStrategy,order:p.uploadOrder},
  h=>{count=h.count},
  (i,part)=>{parts[i]=part});
 if(count<0||parts.length!==count||parts.some(p=>!p))throw new Error("Upload plan incomplete. Try again.");
 const plan={parts};
 const done=[],sent=new Array(plan.parts.length).fill(0),mine=++seq*1e4; // earlier files, then earlier parts, go first
 const tick=()=>onProgress?.(sent.reduce((a,b)=>a+b,0)/file.size);
 // Every part is started at once: each has its own resumable session. The gate decides how many send at a time.
 const jobs=plan.parts.map((p,i)=>uploadPart(p,file,mine+i,b=>{sent[i]=b;tick()}).then(id=>{const r={acc:p.acc,id};done.push(r);return r}));
 try{await Promise.all(jobs)}
 catch(e){
  // Let the rest settle, then remove the parts that finished so a failed upload leaves nothing behind.
  await Promise.allSettled(jobs);
  if(done.length)await api.remove(done).catch(()=>{});
  throw e;
 }
}

// Load a file (every part, in order) into memory for in-page preview. Only for files that are small enough.
export async function fetchBlob(file,type="application/octet-stream"){
 const parts=file.parts||[{acc:file.acc,id:file.id}];
 const chunks=await Promise.all(parts.map(async p=>{
  const r=await fetch(`${DRIVE}${p.id}?alt=media`,{headers:{Authorization:`Bearer ${await token(p.acc)}`}});
  if(!r.ok)throw new Error(`Google Drive returned ${r.status}`);
  return r.blob();
 }));
 return new Blob(chunks,{type});
}
