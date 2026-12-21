import * as store from "./store.js";import * as G from "./google.js";import * as hidden from "./hidden.js";
const GB=2**30,MB=2**20;
export const fmt=b=>b>=GB?`${(b/GB).toFixed(2)} GB`:b>=MB?`${(b/MB).toFixed(1)} MB`:`${Math.max(1,Math.round(b/1024))} KB`;
const EXT_KIND={mp4:"Video",mov:"Video",mkv:"Video",avi:"Video",webm:"Video",m4v:"Video",wmv:"Video",flv:"Video",mpg:"Video",mpeg:"Video","3gp":"Video",jpg:"Photos",jpeg:"Photos",png:"Photos",gif:"Photos",heic:"Photos",heif:"Photos",webp:"Photos",bmp:"Photos",tif:"Photos",tiff:"Photos",raw:"Photos",arw:"Photos",cr2:"Photos",dng:"Photos",pdf:"Docs",doc:"Docs",docx:"Docs",xls:"Docs",xlsx:"Docs",ppt:"Docs",pptx:"Docs",txt:"Docs",md:"Docs",csv:"Docs",rtf:"Docs",odt:"Docs",ods:"Docs",odp:"Docs",cbz:"Docs"};
// CBZ comics are ZIP files, and Drive often reports them as a generic zip type, so the name decides first.
const kind=(m,name)=>{m=m||"";if(/\.cbz$/i.test(name||""))return "Docs";if(m.startsWith("video/"))return "Video";if(m.startsWith("image/"))return "Photos";
 if(!m||m==="application/octet-stream")return EXT_KIND[(name||"").split(".").pop().toLowerCase()]||"Other";
 return /pdf|document|sheet|text|presentation|word|excel/.test(m)?"Docs":"Other"};
const COLORS={Photos:"#9B87F5",Video:"#FDBA5C",Docs:"#EF6461",Other:"#2EC4A0"};
const split=n=>{const i=n.lastIndexOf(".");return i>0?[n.slice(0,i),n.slice(i+1).toLowerCase()]:[n,""]};

// Hidden files and folders are removed here, along with everything inside a hidden folder. Hidden items never reach the
// overview, the quick list, or the cache, unless the caller asks for them with the PIN.
export function hideRows(rows,h){
 for(const r of rows){
  const byId=new Map((r.ds||[]).map(d=>[d.id,d]));
  const blocked=start=>{let cur=start;const seen=new Set();while(cur&&!seen.has(cur)){if(h.has(`${r.a.k}|${cur}`))return true;seen.add(cur);cur=byId.get(cur)?.parents?.[0]}return false};
  if(r.ds)r.ds=r.ds.filter(d=>!blocked(d.id));
  if(r.fs)r.fs=r.fs.filter(f=>!blocked(f.id)&&!blocked(f.parents?.[0]));
 }
 return rows;
}

// Folder paths: a folder's path is its parent's path plus its name. Each account has its own folder tree,
// so paths are worked out per account. Parts of a split file sit in same-named folders on each account, so they agree.
export function folderPaths(rows){
 const byAcc=new Map(),folders=[];
 for(const {a,ds} of rows){
  const m=new Map(ds.map(d=>[d.id,d]));byAcc.set(a.k,m);
  for(const d of ds){
   const parent=d.parents?.[0]&&m.has(d.parents[0])?d.parents[0]:null;
   d.parentId=parent;
  }
 }
 const pathOf=(k,id,seen=new Set())=>{
  const m=byAcc.get(k);const d=m?.get(id);if(!d||seen.has(id))return "";
  seen.add(id);const up=d.parentId?pathOf(k,d.parentId,seen):"";
  return (up?up+"/":"")+d.name;
 };
 for(const {a,ds} of rows)for(const d of ds){
  const p=pathOf(a.k,d.id);
  folders.push({acc:a.k,id:d.id,name:d.name,path:p,parent:p.includes("/")?p.slice(0,p.lastIndexOf("/")):""});
 }
 return {folders,pathOf:(k,id)=>pathOf(k,id)};
}

// rows: [{a: account, fs: Drive files, ds: Drive folders}] -> one object per file. Pooled parts are joined back into one file.
export function toFiles(rows,pathOf=()=>""){
 const groups=new Map(),files=[];
 for(const {a,fs} of rows)for(const f of fs){
  const p=f.appProperties||{},bytes=+f.size||0,meta={starred:!!f.starred,shared:!!f.shared,modified:f.modifiedTime||"",path:pathOf(a.k,f.parents?.[0])};
  if(p.pool){const g=groups.get(p.pool)||{id:p.pool,orig:p.orig,mime:f.mimeType,parts:[]};g.parts.push({acc:a.k,id:f.id,i:+p.part,bytes,...meta});groups.set(p.pool,g)}
  else{const [name,ext]=split(f.name);files.push({id:f.id,name,ext,acc:a.k,bytes,gb:bytes/GB,size:fmt(bytes),src:"drive",type:kind(f.mimeType,f.name),...meta})}
 }
 for(const g of groups.values()){
  g.parts.sort((x,y)=>x.i-y.i);const bytes=g.parts.reduce((s,p)=>s+p.bytes,0),[name,ext]=split(g.orig||g.id);
  files.push({id:g.id,name,ext,acc:g.parts[0].acc,bytes,gb:bytes/GB,size:fmt(bytes),src:"pool",type:kind(g.mime,g.orig),
   starred:g.parts.some(p=>p.starred),shared:g.parts.some(p=>p.shared),modified:g.parts.map(p=>p.modified).sort().pop()||"",
   path:g.parts[0].path,
   parts:g.parts.map(({acc,id,bytes})=>({acc,id,bytes}))});
 }
 return files;
}

// includeHidden: true only for the PIN-unlocked view. The cached overview never asks for it.
export async function buildOverview({includeHidden=false}={}){
 // An account whose Drive calls fail is left out of the dashboard, but the error is logged and returned, not hidden.
 const errors=[];
 let rows=(await Promise.all((await store.list()).map(async a=>{
  try{const [q,fs,ds]=await Promise.all([G.quota(a),G.files(a),G.folders(a)]);return {a,q,fs,ds}}
  catch(e){console.error("overview: account",a.k,"failed:",e.message);errors.push({acc:a.k,error:e.message});return null}
 }))).filter(Boolean);
 if(!includeHidden)rows=hideRows(rows,await hidden.hiddenSet());
 const {folders,pathOf}=folderPaths(rows.map(r=>({a:r.a,ds:r.ds})));
 const files=toFiles(rows,pathOf);
 const types=Object.entries(COLORS).map(([n,c])=>({n,c,u:files.filter(f=>f.type===n).reduce((s,f)=>s+f.gb,0)}));
 const accounts=rows.map(({a,q,fs})=>({k:a.k,n:a.n,c:a.c,icon:a.icon||null,u:q.used/GB,limit:q.limit/GB,cnt:fs.length}));
 return {accounts,files,types,folders,errors};
}
