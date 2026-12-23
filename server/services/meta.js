// Facts about your songs, saved in one small file in your Drive (synx-meta.json), so a Render restart does not
// make the server read every song again: each song's length, its tags, whether it has an embedded cover,
// and the artist photos you set.
import * as G from "./google.js";

const FILE="synx-meta.json";
const DRIVE="https://www.googleapis.com/drive/v3";
const UPLOAD="https://www.googleapis.com/upload/drive/v3";
const mem=new Map();     // account key -> {id, data, dirty, timer}
const loading=new Map(); // account key -> promise while the file is being read

async function readFile(a){
 const [f]=await G.listQ(a,`trashed=false and name='${FILE}' and 'me' in owners`,"id");
 if(!f)return {id:null,data:{durations:{},art:{},tags:{},artists:{}}};
 const t=(await G.accessToken(a)).token;
 const r=await fetch(`${DRIVE}/files/${f.id}?alt=media`,{headers:{Authorization:"Bearer "+t}});
 const j=r.ok?await r.json().catch(()=>({})):{};
 return {id:f.id,data:{durations:j.durations||{},art:j.art||{},tags:j.tags||{},artists:j.artists||{}}};
}

// The saved facts for this account. Read from Drive once, then kept in memory.
export async function loadMeta(a){
 if(mem.has(a.k))return mem.get(a.k).data;
 if(!loading.has(a.k)){
  loading.set(a.k,readFile(a).then(e=>{
   mem.set(a.k,{...e,dirty:false,timer:null});
   loading.delete(a.k);
   return mem.get(a.k).data;
  },err=>{loading.delete(a.k);throw err}));
 }
 return loading.get(a.k);
}

// Marks the saved facts as changed. They are written to Drive a few seconds later, in one request.
export function markDirty(a){
 const e=mem.get(a.k);
 if(!e)return;
 e.dirty=true;
 if(!e.timer)e.timer=setTimeout(()=>{e.timer=null;saveMeta(a).catch(()=>{})},5000);
}

export async function saveMeta(a){
 const e=mem.get(a.k);
 if(!e||!e.dirty)return;
 e.dirty=false;
 try{
  const t=(await G.accessToken(a)).token;
  const data=JSON.stringify(e.data);
  if(e.id){
   await fetch(`${UPLOAD}/files/${e.id}?uploadType=media`,{method:"PATCH",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:data});
  }else{
   const b="synxmeta"+Date.now();
   const body=`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:FILE,mimeType:"application/json"})}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`;
   const r=await fetch(`${UPLOAD}/files?uploadType=multipart&fields=id`,{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":`multipart/related; boundary=${b}`},body});
   const j=await r.json();
   e.id=j.id;
  }
 }catch(err){
  e.dirty=true; // try again on the next change
  throw err;
 }
}
