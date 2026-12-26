// "Download folder": fetches every file under a folder from Google Drive and saves them as one .zip.
import {createZip} from "./zip.js";
import {api} from "./api.js";

const DRIVE="https://www.googleapis.com/drive/v3/files/",MiB=2**20;
const SMALL=8*MiB,AHEAD=6;          // small files are fetched a few at a time so many of them stay quick
const MEMORY_LIMIT=500*MiB;         // browsers without "Save as" streaming build the zip in memory
export const tune={stallMs:45000,backoffMs:1000,tries:8};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const clean=s=>{const n=String(s).replace(/[<>:"\/\\|?*\x00-\x1f]/g,"_").replace(/[. ]+$/,"");return n||"_"};
const cleanPath=p=>p.split("/").map(clean).join("/");

const tokens={};
async function token(k,fresh){
 const c=tokens[k];if(!fresh&&c&&c.exp>Date.now()+6e4)return c.t;
 const r=await api.token(k);tokens[k]={t:r.accessToken,exp:Date.now()+r.expiresIn*1000};return r.accessToken;
}

// One Drive file as a stream. After a dropped connection it carries on from the byte where it stopped.
function partStream(part,onBytes,signal){
 let off=0,tries=0,rd=null,ac=null,timer=0,fresh=false;
 const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>ac.abort(),tune.stallMs)};
 return new ReadableStream({
  async pull(ctl){
   for(;;){
    signal?.throwIfAborted();
    try{
     if(!rd){
      ac=new AbortController();arm();
      const headers={Authorization:`Bearer ${await token(part.acc,fresh)}`};
      if(off)headers.Range=`bytes=${off}-`;
      const r=await fetch(`${DRIVE}${part.id}?alt=media`,{headers,cache:"no-store",signal:ac.signal});
      if(r.status!==(off?206:200)){
       const why=await r.json().then(j=>j?.error?.errors?.[0]?.reason||"").catch(()=>"");
       const e=new Error(`Google Drive returned ${r.status}${why?` (${why})`:""}`);
       e.skip=why==="fileNotDownloadable";   // Google Docs, Sheets, shortcuts: there are no bytes to fetch
       e.auth=r.status===401;
       e.fatal=e.skip||(r.status<500&&!e.auth&&r.status!==408&&r.status!==429&&!/ratelimit/i.test(why));
       throw e;
      }
      fresh=false;rd=r.body.getReader();
     }
     arm();
     const {done,value}=await rd.read();
     clearTimeout(timer);
     if(done){
      if(part.bytes>off)throw new Error("Download ended early");
      return ctl.close();
     }
     off+=value.length;tries=0;onBytes(value.length);
     return ctl.enqueue(value);
    }catch(e){
     clearTimeout(timer);rd=null;
     if(e.fatal||++tries>tune.tries)throw e;
     if(e.auth)fresh=true;else await sleep(Math.min(30000,tune.backoffMs*2**tries));
    }
   }
  },
  cancel(){clearTimeout(timer);ac?.abort()}
 });
}

// Joins the parts of a pooled file back into one stream.
function fileStream(file,onBytes,signal){
 const parts=file.parts||[{acc:file.acc,id:file.id,bytes:file.bytes}];let i=0,rd=null;
 return new ReadableStream({
  async pull(ctl){
   for(;;){
    if(!rd){if(i>=parts.length)return ctl.close();rd=partStream(parts[i++],onBytes,signal).getReader()}
    const {done,value}=await rd.read();
    if(!done)return ctl.enqueue(value);
    rd=null;
   }
  },
  cancel(){return rd?.cancel()}
 });
}

// Reads the first chunk before the zip entry is started, so a file that can't be downloaded is skipped cleanly.
async function open(file,onBytes,signal){
 const stream=fileStream(file,onBytes,signal);
 if(file.bytes<=SMALL){const blob=await new Response(stream).blob();return blob.stream()}
 const rd=stream.getReader();let first=await rd.read();
 return new ReadableStream({
  async pull(ctl){
   const {done,value}=first||await rd.read();first=null;
   done?ctl.close():ctl.enqueue(value);
  },
  cancel(){return rd.cancel()}
 });
}

// Writes `files` (with paths relative to `root`) and empty folders `dirs` into a zip through `write`.
export async function buildZip({root,files,dirs},write,onBytes){
 const zip=createZip(write),used=new Set(),stop=new AbortController(),skipped=[];
 const rel=p=>p===root?"":cleanPath(root?p.slice(root.length+1):p);
 const unique=path=>{
  const dot=path.lastIndexOf("."),slash=path.lastIndexOf("/"),cut=dot>slash+1?dot:path.length;
  let out=path;
  for(let n=2;used.has(out.toLowerCase());n++)out=`${path.slice(0,cut)} (${n})${path.slice(cut)}`;
  used.add(out.toLowerCase());return out;
 };
 const list=files.map(f=>{
  const d=rel(f.path||""),base=clean(f.ext?`${f.name}.${f.ext}`:f.name);
  return {f,path:unique(d?`${d}/${base}`:base)};
 });
 const ready=new Map();
 const start=i=>{
  if(!ready.has(i)){const p=open(list[i].f,onBytes,stop.signal);p.catch(()=>{});ready.set(i,p)}
  return ready.get(i);
 };
 try{
  for(const d of [...new Set(dirs.map(rel))].filter(Boolean).sort())await zip.addDir(d);
  for(let i=0;i<list.length;i++){
   for(let j=i+1;j<Math.min(list.length,i+AHEAD);j++)if(list[j].f.bytes<=SMALL)start(j);
   const {f,path}=list[i];
   try{await zip.addFile(path,f.modified,f.bytes,await start(i))}
   catch(e){
    if(e.skip){skipped.push(path);continue}
    throw new Error(`${path}: ${e.message}`);
   }
   finally{ready.delete(i)}
  }
  await zip.finish();
 }catch(e){stop.abort();throw e}
 return {skipped};
}

// The message box at the bottom of the screen (same look as the dashboard's other messages).
let box=null,hide=0;
function status(text,done){
 clearTimeout(hide);
 if(!box){box=document.createElement("div");box.className="xt";box.setAttribute("role","status");document.body.appendChild(box)}
 box.textContent=text;
 if(done)hide=setTimeout(()=>{box.remove();box=null},6000);
}

let busy=false;
// `dir` is the folder path. `files` and `dirs` are everything inside it.
export async function downloadFolder({dir,files,dirs}){
 if(busy)return status("A folder is already downloading.",true);
 if(!files.length&&!dirs.length)return status("This folder is empty.",true);
 const name=clean(dir.split("/").pop());
 const total=files.reduce((s,f)=>s+f.bytes,0);
 const canStream=!!window.showSaveFilePicker;
 if(!canStream&&total>MEMORY_LIMIT)return status("This folder is over 500 MB. Use Chrome or Edge on a computer.",true);
 busy=true;
 let out=null,got=0,last=0;const chunks=[];let buf=[],size=0;
 try{
  if(canStream){
   const h=await window.showSaveFilePicker({suggestedName:`${name}.zip`,types:[{description:"Zip archive",accept:{"application/zip":[".zip"]}}]});
   out=await h.createWritable();
  }
  const flush=async()=>{if(!size)return;const b=new Blob(buf);buf=[];size=0;out?await out.write(b):chunks.push(b)};
  const write=async b=>{buf.push(b);size+=b.length;if(size>=4*MiB)await flush()};
  status(`Zipping ${name}…`);
  const {skipped}=await buildZip({root:dir,files,dirs},write,n=>{
   got+=n;const t=Date.now();if(t-last<250)return;last=t;
   status(`Zipping ${name}: ${total?Math.min(99,Math.round(got/total*100)):0}%`);
  });
  await flush();
  if(out)await out.close();
  else{
   const url=URL.createObjectURL(new Blob(chunks,{type:"application/zip"})),a=document.createElement("a");
   a.href=url;a.download=`${name}.zip`;document.body.appendChild(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  status(skipped.length?`Saved ${name}.zip. Skipped ${skipped.length} Google Docs/shortcut file${skipped.length>1?"s":""}.`:`Saved ${name}.zip.`,true);
 }catch(e){
  await out?.abort().catch(()=>{});
  status(e.name==="AbortError"?"Download cancelled.":e.message,true);
 }finally{busy=false}
}
