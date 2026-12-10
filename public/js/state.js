import {api} from "./api.js";
export const state={accounts:[],files:[],types:[],src:"all",accF:null,renaming:null,listF:false,listP:false,q:"",demo:false,loaded:false,view:"Overview",selected:new Set(),viewFiles:[],viewErr:"",pendingBulk:null};
const subs=[];export const onChange=f=>subs.push(f);export const emit=()=>subs.forEach(f=>f());
export const nm=k=>state.accounts.find(a=>a.k===k)?.n??"Unknown";

// Loads the dashboard in two steps: drives and folders first (fast), then the full file listing.
export async function load(){
 let quick=false;
 try{
  const r=await fetch("/api/overview/quick",{credentials:"same-origin",headers:{Accept:"application/json"}});
  if(r.ok){
   const q=await r.json();
   Object.assign(state,{accounts:q.accounts||[],folders:q.folders||[],demo:false});
   state.loaded=true;quick=true;emit();
  }
 }catch{}
 try{Object.assign(state,await api.overview(),{demo:false})}
 catch(e){
  if(!quick){const m=(await import("./mock.js")).default;Object.assign(state,structuredClone(m),{demo:true,locked:e.status===401})}
 }
 state.loaded=true;emit();
}
export async function setIcon(k,icon){
 if(!state.demo)await api.icon(k,icon);
 const a=state.accounts.find(x=>x.k===k);if(a)a.icon=icon;
 state.renaming=null;emit();
}
export async function rename(k,name){
 if(!state.demo)await api.rename(k,name);
 state.accounts.find(a=>a.k===k).n=name;emit();
}
export async function removeFile(f){
 if(!state.demo){await api.remove(f.parts||[{acc:f.acc,id:f.id}]);return load()}
 state.files=state.files.filter(x=>x.id!==f.id);
 const t=state.types.find(x=>x.n===f.type),a=state.accounts.find(x=>x.k===f.acc);
 if(t)t.u=Math.max(0,t.u-f.gb);
 if(a){a.u=Math.max(0,a.u-f.gb);a.cnt=Math.max(0,a.cnt-1)}
 emit();
}

// Shared and Trash come from Drive on demand (they are not part of the dashboard overview).
export async function loadView(n){
 if(state.demo){state.viewFiles=[];state.viewErr="Demo mode: sample data has nothing here.";emit();return}
 try{state.viewFiles=(await api.view(n.toLowerCase())).files;state.viewErr=""}
 catch(e){state.viewFiles=[];state.viewErr=e.message}
 emit();
}
