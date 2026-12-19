import {$,esc,say} from "./utils.js";import {fetchBlob} from "./drive.js";import {playable} from "./player.js";import {api} from "./api.js";
const IMG={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",bmp:"image/bmp",svg:"image/svg+xml",avif:"image/avif",ico:"image/x-icon"};
const TXT=new Set("txt md csv tsv json log xml html htm css js mjs ts jsx tsx py java c cpp h hpp cs go rs rb php sh bat ps1 sql yml yaml ini conf toml env".split(" "));
const MAX_IN_PAGE=80*2**20; // larger files are not pulled into memory
const CBZ_MAX=2**30; // comics are read by byte range, so only the pages on screen are downloaded
let url=null;
let openGen=0; // each comic that is opened gets a new number; background work for an older comic stops
function close(){openGen++;const v=$("pvm");v.hidden=true;$("pvBody").innerHTML="";if(url){URL.revokeObjectURL(url);url=null}}
function show(title,html){$("pvTitle").textContent=title;$("pvBody").innerHTML=html;$("pvm").hidden=false}
function driveLink(f){return f.parts?null:`https://drive.google.com/file/d/${encodeURIComponent(f.id)}/preview`}
function fallback(f,why){
 const d=driveLink(f);
 show(f.name+"."+f.ext,`<p class="pvnote">${esc(why)}</p>`+(d?`<iframe class="pvframe" src="${d}" allow="autoplay"></iframe>`:"")+`<p class="pvnote">Download the file to open it in an app on your device.</p>`);
}
export async function openPreview(f){
 const ext=String(f.ext||"").toLowerCase(),title=f.name+"."+f.ext;
 if(playable(ext))return (await import("./player.js")).openPlayer(f); // video and audio use the streaming player
 if(ext==="cbz")return openComic(await withLocal(f),title); // comic archives get the page reader, from the saved copy when there is one
 if(!f.parts&&["doc","docx","xls","xlsx","ppt","pptx","odt","ods","odp","rtf","pages","numbers","key"].includes(ext)||(!IMG[ext]&&ext!=="pdf"&&!TXT.has(ext)&&!f.parts)){
  const d=driveLink(f);return show(title,`<iframe class="pvframe" src="${d}" allow="autoplay"></iframe>`); // Google's own viewer
 }
 if(f.bytes>MAX_IN_PAGE)return fallback(f,"This file is too large to preview here.");
 show(title,`<p class="pvnote">Loading preview…</p>`);
 try{
  if(IMG[ext]){const b=await fetchBlob(f,IMG[ext]);url=URL.createObjectURL(b);return show(title,`<img class="pvimg" src="${url}" alt="${esc(title)}">`)}
  if(ext==="pdf"){const b=await fetchBlob(f,"application/pdf");url=URL.createObjectURL(b);return show(title,`<iframe class="pvframe" src="${url}"></iframe>`)}
  if(TXT.has(ext)){const b=await fetchBlob(f,"text/plain");const t=await b.slice(0,512*1024).text();return show(title,`<pre class="pvtxt">${esc(t)}</pre>`+(b.size>512*1024?`<p class="pvnote">Showing the first 512 KB.</p>`:""))}
  return fallback(f,"There's no built-in preview for this file type.");
 }catch(e){fallback(f,e.message||"Could not load the preview.")}
}

// A comic with an offline copy on this device is read from that copy: it works with no connection, and needs no
// Google Drive requests. Returns the file unchanged when there is no copy.
async function withLocal(f){
 try{
  const idx=JSON.parse(localStorage.getItem("synx.cache.index")||"{}");
  if(!idx[String(f.id)])return f;
  const c=await caches.open("synx-offline-v1");
  const r=await c.match(`/__synx_cache__/${encodeURIComponent(String(f.id))}`);
  if(!r)return f;
  const blob=await r.blob();
  return {...f,bytes:blob.size,__local:blob};
 }catch{return f}
}

// ---------- byte ranges from Google Drive ----------
// A file can be split across several accounts ("parts"). A byte range is read from whichever parts it covers.
const DRIVE="https://www.googleapis.com/drive/v3/files/";
const tok={};
async function accessToken(acc){
 const c=tok[acc];if(c&&c.exp>Date.now()+6e4)return c.t;
 const r=await api.token(acc);tok[acc]={t:r.accessToken,exp:Date.now()+r.expiresIn*1000};return r.accessToken;
}
const partsOf=file=>file.parts||[{acc:file.acc,id:file.id,bytes:file.bytes}];
const sizeOf=file=>file.__local?file.__local.size:partsOf(file).reduce((s,p)=>s+(p.bytes??file.bytes),0);
async function onePart(p,a,b){
 const r=await fetch(`${DRIVE}${encodeURIComponent(p.id)}?alt=media`,{headers:{Authorization:`Bearer ${await accessToken(p.acc)}`,Range:`bytes=${a}-${b}`}});
 if(r.status===206)return new Uint8Array(await r.arrayBuffer());
 if(r.status===200)return new Uint8Array(await r.arrayBuffer()).subarray(a,b+1); // Drive ignored the range and sent the whole part
 throw new Error(`Google Drive returned ${r.status}`);
}
// Bytes from..to (inclusive) of the whole file. Parts are read at the same time.
async function rangeOf(file,from,to){
 if(file.__local)return new Uint8Array(await file.__local.slice(from,to+1).arrayBuffer()); // from the saved copy
 let base=0;const jobs=[];
 for(const p of partsOf(file)){
  const size=p.bytes??file.bytes;
  const s=Math.max(from,base),e=Math.min(to,base+size-1);
  if(s<=e)jobs.push({at:s-from,promise:onePart(p,s-base,e-base)});
  base+=size;
 }
 const pieces=await Promise.all(jobs.map(j=>j.promise));
 if(pieces.length===1)return pieces[0];
 const out=new Uint8Array(to-from+1);
 jobs.forEach((j,i)=>out.set(pieces[i],j.at));
 return out;
}

// ---------- CBZ comics ----------
// A CBZ is a ZIP archive of page images. Only the archive's index is read at first. Pages are then read as
// needed, and the reader fills in the rest in the background without blocking the screen.
const IMG_PAGE=/\.(jpe?g|png|gif|webp)$/i;
const damaged=()=>new Error("This comic archive is damaged.");
async function openCbz(file){
 const size=sizeOf(file);
 // The end-of-central-directory record is in the last 64 KB at most (it can be followed by a comment).
 const tailLen=Math.min(size,65557);
 const tail=await rangeOf(file,size-tailLen,size-1);
 const tv=new DataView(tail.buffer,tail.byteOffset,tail.byteLength);
 let e=-1;
 for(let i=tail.length-22;i>=0;i--){if(tv.getUint32(i,true)===0x06054b50){e=i;break}}
 if(e<0)throw new Error("This doesn't look like a valid comic (CBZ) file.");
 const count=tv.getUint16(e+10,true),cdSize=tv.getUint32(e+12,true),cdOff=tv.getUint32(e+16,true);
 if(cdOff===0xffffffff||count===0xffff)throw new Error("This comic uses ZIP64 and can't be read here yet.");
 // The central directory lists every file in the archive (names, sizes, positions).
 const cd=await rangeOf(file,cdOff,cdOff+cdSize-1);
 const dv=new DataView(cd.buffer,cd.byteOffset,cd.byteLength);
 const td=new TextDecoder("utf-8"),entries=[];
 let p=0;
 for(let n=0;n<count;n++){
  if(dv.getUint32(p,true)!==0x02014b50)throw damaged();
  const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),nlen=dv.getUint16(p+28,true),xlen=dv.getUint16(p+30,true),clen=dv.getUint16(p+32,true),loff=dv.getUint32(p+42,true);
  entries.push({name:td.decode(cd.subarray(p+46,p+46+nlen)),method,csize,loff,nlen,xlen});
  p+=46+nlen+xlen+clen;
 }
 return entries
  .filter(en=>IMG_PAGE.test(en.name)&&!en.name.startsWith("__MACOSX/")&&!en.name.split("/").pop().startsWith("."))
  .sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:"base"}))
  .map(en=>({name:en.name,read:()=>readEntry(file,en)}));
}
// One request per page: the local header and the picture bytes come back together, since the header lengths are
// already known from the central directory. Only if the local header disagrees does it take a second request.
async function readEntry(file,en){
 const guess=en.loff+30+en.nlen+en.xlen;
 const first=await rangeOf(file,en.loff,guess+en.csize-1);
 const fv=new DataView(first.buffer,first.byteOffset,first.byteLength);
 if(fv.getUint32(0,true)!==0x04034b50)throw damaged();
 const dataStart=en.loff+30+fv.getUint16(26,true)+fv.getUint16(28,true);
 let data;
 if(dataStart===guess)data=first.subarray(30+en.nlen+en.xlen);
 else data=en.csize?await rangeOf(file,dataStart,dataStart+en.csize-1):new Uint8Array(0);
 const mime=/png$/i.test(en.name)?"image/png":/gif$/i.test(en.name)?"image/gif":/webp$/i.test(en.name)?"image/webp":"image/jpeg";
 if(en.method===0)return new Blob([data],{type:mime});
 if(en.method===8){
  const out=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Blob([await new Response(out).arrayBuffer()],{type:mime});
 }
 throw new Error("This comic uses a compression method that isn't supported.");
}

// The first page of a comic, for its thumbnail in the file list. Returns a Blob, or null.
export async function comicCover(f){
 const pages=await openCbz(f);
 return pages.length?pages[0].read():null;
}

// How many pages ahead of the one on screen are loaded first, and how many run at the same time.
const AHEAD=30, BEHIND=2, WORKERS=4;

async function openComic(f,title){
 if(f.bytes>CBZ_MAX)return fallback(f,"This comic is too large to read here.");
 const gen=++openGen;
 show(title,`<p class="pvnote">Opening comic…</p>`);
 try{
  const pages=await openCbz(f);
  if(!pages.length)return fallback(f,"No pages were found in this comic.");
  if(gen!==openGen)return;
  let i=0,seq=0;
  show(title,`<div class="cbz"><div class="cbzbar"><button type="button" id="cbzPrev">‹ Previous</button><span id="cbzPos"></span><span id="cbzLoaded" class="cbzload"></span><button type="button" id="cbzPages">Pages</button><button type="button" id="cbzFs">Full screen</button><button type="button" id="cbzNext">Next ›</button></div><div class="cbzjump"><label>Go to page <input type="number" id="cbzJump" min="1" max="${pages.length}" inputmode="numeric"></label></div><div class="cbzgrid" id="cbzGrid" hidden></div><div class="cbzpage" id="cbzPage"><img class="pvimg" id="cbzImg" alt=""></div></div>`);
  // Every page that has been read (or is being read) is kept, so turning to it again is instant.
  const cache=new Map(),failed=new Set(),ok=new Set();
  const updateCount=()=>{const el=$("cbzLoaded");if(el&&gen===openGen)el.textContent=`${ok.size} / ${pages.length} loaded`};
  const get=n=>{
   if(n<0||n>=pages.length)return null;
   if(!cache.has(n)){
    cache.set(n,pages[n].read().then(b=>{ok.add(n);updateCount();return b},err=>{cache.delete(n);failed.add(n);throw err}));
   }
   return cache.get(n);
  };
  // Which page to read next: the pages just ahead of the one on screen come first, then the two before it,
  // then the rest of the comic in order. Turning a page re-aims this, so the next pages are already waiting.
  const pickNext=()=>{
   const want=[];
   for(let d=0;d<=AHEAD;d++)want.push(i+d);
   for(let d=1;d<=BEHIND;d++)want.push(i-d);
   for(const n of want)if(n>=0&&n<pages.length&&!cache.has(n)&&!failed.has(n))return n;
   for(let n=0;n<pages.length;n++)if(!cache.has(n)&&!failed.has(n))return n;
   return -1;
  };
  let active=0;
  // Keeps up to WORKERS page reads running at once. Called on open and after each page turn.
  const kick=()=>{
   if(gen!==openGen)return;
   while(active<WORKERS){
    const n=pickNext();
    if(n<0)break;
    active++;
    get(n).catch(()=>{}).finally(()=>{
     active--;
     if(gen===openGen)kick();
    });
   }
  };
  kick();
  const grid=$("cbzGrid"),jump=$("cbzJump");
  // The page picker: a thumbnail for every page. A thumbnail's picture is only read once it scrolls into view.
  let built=false;
  const thumbWatch=new IntersectionObserver(es=>{
   for(const e of es){
    if(!e.isIntersecting)continue;
    const img=e.target;thumbWatch.unobserve(img);
    const b=get(+img.dataset.n);
    if(b)b.then(blob=>{if(gen===openGen&&blob)img.src=URL.createObjectURL(blob)}).catch(()=>{});
   }
  },{root:grid,rootMargin:"200px"});
  const buildGrid=()=>{
   if(built)return;built=true;
   const frag=document.createDocumentFragment();
   pages.forEach((p,n)=>{
    const btn=document.createElement("button");
    btn.type="button";btn.className="cbzthumb";btn.dataset.n=n;
    btn.innerHTML=`<span class="cbzthumbimg"><img alt="" data-n="${n}"></span><span>${n+1}</span>`;
    btn.onclick=()=>{i=n;grid.hidden=true;draw().catch(x=>say(x.message))};
    frag.appendChild(btn);
   });
   grid.appendChild(frag);
   grid.querySelectorAll("img").forEach(img=>thumbWatch.observe(img));
  };
  $("cbzPages").onclick=()=>{buildGrid();grid.hidden=!grid.hidden;if(!grid.hidden)grid.scrollTop=Math.max(0,i*0)};
  jump.onchange=()=>{
   const n=parseInt(jump.value,10)-1;
   if(!(n>=0&&n<pages.length)){jump.value=i+1;return}
   i=n;grid.hidden=true;draw().catch(x=>say(x.message));
  };
  updateCount();
  const draw=async()=>{
   const my=++seq,img=$("cbzImg");
   kick();
   const blob=await get(i);
   if(my!==seq||!img.isConnected||!blob)return;   // a newer page was asked for meanwhile
   const nextUrl=URL.createObjectURL(blob);
   img.src=nextUrl;img.alt=pages[i].name;
   // Wait until the browser has decoded the picture, so the page appears whole and does not flicker.
   try{await img.decode()}catch{}
   if(my!==seq){URL.revokeObjectURL(nextUrl);return}
   if(url)URL.revokeObjectURL(url);
   url=nextUrl;
   $("cbzPos").textContent=`${i+1} / ${pages.length}`;
   jump.value=i+1;
   $("cbzPrev").disabled=i===0;$("cbzNext").disabled=i===pages.length-1;
  };
  const go=d=>{const n=i+d;if(n<0||n>=pages.length)return;i=n;draw().catch(x=>say(x.message))};
  $("cbzPrev").onclick=()=>go(-1);
  $("cbzNext").onclick=()=>go(1);
  // Full screen uses the browser's full-screen mode. Phones already show the reader full screen.
  const fsBtn=$("cbzFs");
  if(!document.fullscreenEnabled)fsBtn.hidden=true;
  fsBtn.onclick=()=>{
   if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
   else $("pvm").requestFullscreen?.().catch(()=>{});
  };
  // Swipe left or right to change pages. The pointer is locked to the page while it moves, so a finger that
  // drifts off the picture still counts. A mostly vertical move is a scroll, so it is left alone.
  const pg=$("cbzPage");let sx=0,sy=0,sid=null;
  pg.onpointerdown=e=>{
   if(e.button!==0&&e.pointerType==="mouse")return;
   sx=e.clientX;sy=e.clientY;sid=e.pointerId;
   try{pg.setPointerCapture(e.pointerId)}catch{}
  };
  const endSwipe=e=>{
   if(e.pointerId!==sid)return;sid=null;
   const dx=e.clientX-sx,dy=e.clientY-sy;
   if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.2)go(dx<0?1:-1);
  };
  pg.onpointerup=endSwipe;
  pg.onpointercancel=e=>{if(e.pointerId===sid)sid=null};
  const key=e=>{
   if($("pvm").hidden||gen!==openGen){removeEventListener("keydown",key);return}
   if(e.key==="ArrowRight")go(1);else if(e.key==="ArrowLeft")go(-1);
  };
  addEventListener("keydown",key);
  await draw();
 }catch(e){fallback(f,e.message||"Could not open this comic.")}
}

export function initPreview(){
 $("pvClose").onclick=close;
 $("pvm").onclick=e=>{if(e.target.id==="pv")close()};
 addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("pvm").hidden&&!document.fullscreenElement)close()});
}
