import {$,esc,say} from "./utils.js";import {fetchBlob} from "./drive.js";import {playable} from "./player.js";
const IMG={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",bmp:"image/bmp",svg:"image/svg+xml",avif:"image/avif",ico:"image/x-icon"};
const TXT=new Set("txt md csv tsv json log xml html htm css js mjs ts jsx tsx py java c cpp h hpp cs go rs rb php sh bat ps1 sql yml yaml ini conf toml env".split(" "));
const MAX_IN_PAGE=80*2**20; // larger files are not pulled into memory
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
export function initPreview(){
 $("pvClose").onclick=close;
 $("pvm").onclick=e=>{if(e.target.id==="pv")close()};
 addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("pvm").hidden)close()});
}
