import * as store from "./store.js";import * as G from "./google.js";
const GB=2**30,MB=2**20;
export const fmt=b=>b>=GB?`${(b/GB).toFixed(2)} GB`:b>=MB?`${(b/MB).toFixed(1)} MB`:`${Math.max(1,Math.round(b/1024))} KB`;
const EXT_KIND={mp4:"Video",mov:"Video",mkv:"Video",avi:"Video",webm:"Video",m4v:"Video",wmv:"Video",flv:"Video",mpg:"Video",mpeg:"Video","3gp":"Video",jpg:"Photos",jpeg:"Photos",png:"Photos",gif:"Photos",heic:"Photos",heif:"Photos",webp:"Photos",bmp:"Photos",tif:"Photos",tiff:"Photos",raw:"Photos",arw:"Photos",cr2:"Photos",dng:"Photos",pdf:"Docs",doc:"Docs",docx:"Docs",xls:"Docs",xlsx:"Docs",ppt:"Docs",pptx:"Docs",txt:"Docs",md:"Docs",csv:"Docs",rtf:"Docs",odt:"Docs",ods:"Docs",odp:"Docs"};
const kind=(m,name)=>{m=m||"";if(m.startsWith("video/"))return "Video";if(m.startsWith("image/"))return "Photos";
 if(!m||m==="application/octet-stream")return EXT_KIND[(name||"").split(".").pop().toLowerCase()]||"Other";
 return /pdf|document|sheet|text|presentation|word|excel/.test(m)?"Docs":"Other"};
const COLORS={Photos:"#9B87F5",Video:"#FDBA5C",Docs:"#EF6461",Other:"#2EC4A0"};
const split=n=>{const i=n.lastIndexOf(".");return i>0?[n.slice(0,i),n.slice(i+1).toLowerCase()]:[n,""]};

// rows: [{a: account, fs: Drive files}] -> one object per file. Pooled parts are joined back into one file.
export function toFiles(rows){
 const groups=new Map(),files=[];
 for(const {a,fs} of rows)for(const f of fs){
  const p=f.appProperties||{},bytes=+f.size||0,meta={starred:!!f.starred,shared:!!f.shared,modified:f.modifiedTime||""};
  if(p.pool){const g=groups.get(p.pool)||{id:p.pool,orig:p.orig,mime:f.mimeType,parts:[]};g.parts.push({acc:a.k,id:f.id,i:+p.part,bytes,...meta});groups.set(p.pool,g)}
  else{const [name,ext]=split(f.name);files.push({id:f.id,name,ext,acc:a.k,bytes,gb:bytes/GB,size:fmt(bytes),src:"drive",type:kind(f.mimeType,f.name),...meta})}
 }
 for(const g of groups.values()){
  g.parts.sort((x,y)=>x.i-y.i);const bytes=g.parts.reduce((s,p)=>s+p.bytes,0),[name,ext]=split(g.orig||g.id);
  files.push({id:g.id,name,ext,acc:g.parts[0].acc,bytes,gb:bytes/GB,size:fmt(bytes),src:"pool",type:kind(g.mime,g.orig),
   starred:g.parts.some(p=>p.starred),shared:g.parts.some(p=>p.shared),modified:g.parts.map(p=>p.modified).sort().pop()||"",
   parts:g.parts.map(({acc,id,bytes})=>({acc,id,bytes}))});
 }
 return files;
}

export async function buildOverview(){
 const rows=(await Promise.all((await store.list()).map(async a=>{try{const [q,fs]=await Promise.all([G.quota(a),G.files(a)]);return {a,q,fs}}catch{return null}}))).filter(Boolean);
 const files=toFiles(rows);
 const types=Object.entries(COLORS).map(([n,c])=>({n,c,u:files.filter(f=>f.type===n).reduce((s,f)=>s+f.gb,0)}));
 const accounts=rows.map(({a,q,fs})=>({k:a.k,n:a.n,c:a.c,icon:a.icon||null,u:q.used/GB,limit:q.limit/GB,cnt:fs.length}));
 return {accounts,files,types};
}
