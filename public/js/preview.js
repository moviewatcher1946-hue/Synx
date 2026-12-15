import {$,esc,say} from "./utils.js";import {fetchBlob} from "./drive.js";import {playable} from "./player.js";
const IMG={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",bmp:"image/bmp",svg:"image/svg+xml",avif:"image/avif",ico:"image/x-icon"};
const TXT=new Set("txt md csv tsv json log xml html htm css js mjs ts jsx tsx py java c cpp h hpp cs go rs rb php sh bat ps1 sql yml yaml ini conf toml env".split(" "));
const MAX_IN_PAGE=80*2**20; // larger files are not pulled into memory
const CBZ_MAX=400*2**20; // comics are read page by page from one in-memory copy, so they get a bigger limit
let url=null;
function close(){const v=$("pvm");v.hidden=true;$("pvBody").innerHTML="";if(url){URL.revokeObjectURL(url);url=null}}
function show(title,html){$("pvTitle").textContent=title;$("pvBody").innerHTML=html;$("pvm").hidden=false}
function driveLink(f){return f.parts?null:`https://drive.google.com/file/d/${encodeURIComponent(f.id)}/preview`}
function fallback(f,why){
 const d=driveLink(f);
 show(f.name+"."+f.ext,`<p class="pvnote">${esc(why)}</p>`+(d?`<iframe class="pvframe" src="${d}" allow="autoplay"></iframe>`:"")+`<p class="pvnote">Download the file to open it in an app on your device.</p>`);
}
export async function openPreview(f){
 const ext=String(f.ext||"").toLowerCase(),title=f.name+"."+f.ext;
 if(playable(ext))return (await import("./player.js")).openPlayer(f); // video and audio use the streaming player
 if(ext==="cbz")return openComic(f,title); // comic archives get the page reader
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

// ---------- CBZ comics ----------
// A CBZ is a ZIP archive of page images. The ZIP is read here directly, and deflated pages are inflated
// with the browser's built-in DecompressionStream, so no outside library is needed.
const IMG_PAGE=/\.(jpe?g|png|gif|webp)$/i;
async function readCbz(blob){
 const buf=new Uint8Array(await blob.arrayBuffer()),dv=new DataView(buf.buffer);
 // The end-of-central-directory record sits in the last 64 KB at most (it can be followed by a comment).
 let e=-1;
 for(let i=buf.length-22;i>=Math.max(0,buf.length-22-65557);i--){if(dv.getUint32(i,true)===0x06054b50){e=i;break}}
 if(e<0)throw new Error("This doesn't look like a valid comic (CBZ) file.");
 const count=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);
 if(p===0xffffffff||count===0xffff)throw new Error("This comic uses ZIP64 and can't be read here yet.");
 const td=new TextDecoder("utf-8"),entries=[];
 for(let n=0;n<count;n++){
  if(dv.getUint32(p,true)!==0x02014b50)throw new Error("This comic archive is damaged.");
  const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),nlen=dv.getUint16(p+28,true),xlen=dv.getUint16(p+30,true),clen=dv.getUint16(p+32,true),loff=dv.getUint32(p+42,true);
  entries.push({name:td.decode(buf.subarray(p+46,p+46+nlen)),method,csize,loff});
  p+=46+nlen+xlen+clen;
 }
 return entries
  .filter(en=>IMG_PAGE.test(en.name)&&!en.name.startsWith("__MACOSX/")&&!en.name.split("/").pop().startsWith("."))
  .sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:"base"}))
  .map(en=>({name:en.name,read:async()=>{
   if(dv.getUint32(en.loff,true)!==0x04034b50)throw new Error("This comic archive is damaged.");
   const start=en.loff+30+dv.getUint16(en.loff+26,true)+dv.getUint16(en.loff+28,true);
   const data=buf.subarray(start,start+en.csize);
   const mime=/png$/i.test(en.name)?"image/png":/gif$/i.test(en.name)?"image/gif":/webp$/i.test(en.name)?"image/webp":"image/jpeg";
   if(en.method===0)return new Blob([data],{type:mime});
   if(en.method===8){
    const out=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Blob([await new Response(out).arrayBuffer()],{type:mime});
   }
   throw new Error("This comic uses a compression method that isn't supported.");
  }}));
}
async function openComic(f,title){
 if(f.bytes>CBZ_MAX)return fallback(f,"This comic is too large to read here.");
 show(title,`<p class="pvnote">Opening comic…</p>`);
 try{
  const pages=await readCbz(await fetchBlob(f,"application/octet-stream"));
  if(!pages.length)return fallback(f,"No pages were found in this comic.");
  let i=0;
  show(title,`<div class="cbz"><div class="cbzbar"><button type="button" id="cbzPrev">‹ Previous</button><span class="dim" id="cbzPos"></span><button type="button" id="cbzNext">Next ›</button></div><div class="cbzpage"><img class="pvimg" id="cbzImg" alt=""></div></div>`);
  const draw=async()=>{
   const b=await pages[i].read();
   if(url)URL.revokeObjectURL(url);
   url=URL.createObjectURL(b);
   const img=$("cbzImg");if(!img)return;
   img.src=url;img.alt=pages[i].name;
   $("cbzPos").textContent=`Page ${i+1} of ${pages.length}`;
   $("cbzPrev").disabled=i===0;$("cbzNext").disabled=i===pages.length-1;
  };
  const go=d=>{const n=i+d;if(n<0||n>=pages.length)return;i=n;draw().catch(x=>say(x.message))};
  $("cbzPrev").onclick=()=>go(-1);
  $("cbzNext").onclick=()=>go(1);
  const key=e=>{
   if($("pvm").hidden){removeEventListener("keydown",key);return}
   if(e.key==="ArrowRight")go(1);else if(e.key==="ArrowLeft")go(-1);
  };
  addEventListener("keydown",key);
  await draw();
 }catch(e){fallback(f,e.message||"Could not open this comic.")}
}

export function initPreview(){
 $("pvClose").onclick=close;
 $("pvm").onclick=e=>{if(e.target.id==="pv")close()};
 addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("pvm").hidden)close()});
}
