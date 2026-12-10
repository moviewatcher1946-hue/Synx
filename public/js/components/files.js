import {playable} from "../player.js";
import {$,esc,say} from "../utils.js";import {EXT} from "../config.js";import {state,emit,nm,load,loadView} from "../state.js";import {api} from "../api.js";import {views} from "./views.js";

const EMPTY={Recent:"No files yet.",Favorites:"No starred files. Star a file in Drive and it shows up here.",Shared:"Nothing you own is shared right now.",Trash:"Trash is empty."};
const allFiles=()=>[...state.files,...state.viewFiles];

// The list shown on the current page.
function visibleList(){
 const v=state.view;let L;
 // Overview shows the files in the open folder of the selected account (the root when no folder is open).
 if(v==="Overview")L=state.files.filter(f=>(f.acc===state.accF||f.parts?.some(p=>p.acc===state.accF))&&(f.path||"")===(state.dir||"")).sort((a,b)=>b.gb-a.gb);
 else if(v==="Recent")L=[...state.files].sort((a,b)=>(b.modified||"").localeCompare(a.modified||"")).slice(0,200);
 else if(v==="Favorites")L=state.files.filter(f=>f.starred);
 else L=state.viewFiles; // Shared, Trash
 return L.filter(f=>(state.src==="all"||f.src===state.src)&&(f.name+"."+f.ext).toLowerCase().includes(state.q));
}

async function refresh(){await load();if(state.view==="Shared"||state.view==="Trash")await loadView(state.view);else emit()}
const chunksOf=parts=>{const out=[];for(let i=0;i<parts.length;i+=50)out.push(parts.slice(i,i+50));return out};

// Trash moves files out of sight but keeps them; Delete forever (in Trash) removes them.
async function setTrashed(list,trashed,msg){
 if(state.demo)return say("Demo mode: nothing was changed.");
 const parts=list.flatMap(f=>f.parts||[{acc:f.acc,id:f.id}]);
 say(trashed?"Moving to Trash…":"Restoring…");
 try{await Promise.all(chunksOf(parts).map(c=>api.setTrashed(c,trashed)));say(`${msg} ${list.length} file${list.length>1?"s":""}.`)}
 catch(e){say(e.message,true)}
 state.selected=new Set([...state.selected].filter(id=>!list.some(f=>f.id===id)));
 await refresh();
}
async function deleteForever(list){
 if(state.demo)return say("Demo mode: nothing was changed.");
 const parts=list.flatMap(f=>f.parts||[{acc:f.acc,id:f.id}]);
 say("Deleting forever…");
 try{await Promise.all(chunksOf(parts).map(c=>api.remove(c)));say(`Deleted ${list.length} file${list.length>1?"s":""} forever.`)}
 catch(e){say(e.message,true)}
 state.selected=new Set([...state.selected].filter(id=>!list.some(f=>f.id===id)));
 await refresh();
}

function renderBulk(L){
 const bulk=$("bulk"),n=state.selected.size,trash=state.view==="Trash";
 bulk.hidden=!L.length;
 let acts="";
 if(n){
  acts=state.pendingBulk==="delete"
   ?`<span class="bq">${trash?"Delete forever":"Move to Trash"} ${n} file${n>1?"s":""}?</span><button class="btn red" data-bulk="yes">Yes</button><button class="btn" data-bulk="cancel">Cancel</button>`
   :(trash?`<button class="btn go" data-bulk="restore">Restore</button>`:"")+`<button class="btn red" data-bulk="ask">${trash?"Delete forever":"Delete"}</button>`;
 }
 bulk.innerHTML=`<button class="btn" data-bulk="all">Select all</button>${n?`<button class="btn" data-bulk="clear">Clear</button><span class="bn">${n} selected</span>`:""}<span class="grow"></span>${acts}`;
}

// Folder navigation for Overview: a breadcrumb trail to go back up, and the subfolders of the current folder.
// Uses its own box (#browseBox). It must not reuse #browse, which is the Upload button.
let styled=false;
function renderBrowse(sel){
 if(!styled){styled=true;const s=document.createElement("style");s.textContent=`
  .browse{margin:0 0 18px;display:flex;flex-direction:column;gap:14px}
  .crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:13px;color:var(--muted)}
  .crumb{background:rgba(255,255,255,.05);border:1px solid var(--line);color:var(--muted);padding:6px 12px;border-radius:999px;font:inherit;font-size:13px;cursor:pointer;transition:background .15s,color .15s}
  .crumb:hover{background:rgba(255,255,255,.1);color:var(--text)}
  .crumb:last-child{color:var(--text);background:var(--glass);box-shadow:var(--hi);font-weight:600}
  .sep{opacity:.4;padding:0 2px}
  .subs{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}
  .sub{display:flex;align-items:center;gap:10px;min-height:52px;padding:12px 14px;border-radius:16px;font:inherit;font-size:14px;font-weight:500;color:var(--text);text-align:left;cursor:pointer;background:var(--glass);border:1px solid var(--line);box-shadow:var(--hi);overflow:hidden;transition:transform .2s cubic-bezier(.34,1.56,.64,1),border-color .2s}
  .sub::before{content:"";flex:none;width:22px;height:18px;border-radius:4px 4px 3px 3px;background:var(--c,var(--green));opacity:.85}
  .sub span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .sub:hover{border-color:var(--c,var(--green));transform:translateY(-2px)}
  .sub:active{transform:scale(.97)}`;document.head.appendChild(s)}
 let box=$("browseBox");
 if(!box){box=document.createElement("div");box.id="browseBox";box.className="browse";$("files").before(box)}
 const dir=state.dir||"",parts=dir?dir.split("/"):[];
 const crumbs=[`<button class="crumb" data-dir="">${esc(nm(sel))}</button>`,...parts.map((p,i)=>`<button class="crumb" data-dir="${esc(parts.slice(0,i+1).join("/"))}">${esc(p)}</button>`)];
 const subs=(state.folders||[]).filter(f=>f.acc===sel&&(f.parent||"")===dir).sort((a,b)=>a.name.localeCompare(b.name));
 box.innerHTML=`<div class="crumbs">${crumbs.join('<span class="sep">/</span>')}</div>`+(subs.length?`<div class="subs">${subs.map(f=>`<button class="sub glass" data-dir="${esc(f.path)}" title="${esc(f.name)}"><span>${esc(f.name)}</span></button>`).join("")}</div>`:"");
 box.hidden=false;
}

function card(f,i){
 const [l,c]=EXT[f.ext]||["F","#666"],on=state.selected.has(f.id),trash=state.view==="Trash";
 const id=esc(f.id);
 const acts=trash
  ?`<button class="del" data-a="restore" data-id="${id}">Restore</button><button class="del" data-a="rm" data-id="${id}">Delete forever</button>`
  :`${playable(f.ext)?`<button class="del" data-a="play" data-id="${id}">Play</button>`:""}<button class="del" data-a="pv" data-id="${id}">Preview</button><button class="del" data-a="dl" data-id="${id}">Download</button><button class="del" data-a="rm" data-id="${id}">Delete</button>`;
 return `<div class="fcard glass${on?" picked":""}" style="--i:${i};--c:${c}"><label class="pick"><input type="checkbox" data-sel="${id}" ${on?"checked":""} aria-label="Select ${esc(f.name)}"></label><div class="fh"><span class="ic" style="background:${c}">${l}</span><div class="fi"><div class="fn">${esc(f.name)}</div><div class="fe">.${esc(f.ext)}</div></div></div><div class="fm"><span class="${f.src==="pool"?"pool":""}">${f.src==="pool"?"Pooled":"In Drive"}</span><span class="num">${esc(f.size)}</span><span>${esc(nm(f.acc))}</span></div><div class="acts">${acts}</div></div>`;
}

export function initFiles({onDelete,onDownload,onPlay,onPreview}){
 views("vP",false,v=>{state.listP=v;emit()});
 $("q").oninput=e=>{state.q=e.target.value.toLowerCase();emit()};
 document.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>{state.src=b.dataset.f;document.querySelectorAll("[data-f]").forEach(x=>x.classList.toggle("on",x===b));emit()});
 // Breadcrumbs and subfolder buttons move into that folder.
 $("filesSec").addEventListener("click",e=>{
  const d=e.target.closest("[data-dir]");if(!d)return;
  state.dir=d.dataset.dir||"";state.selected=new Set();emit();
 });
 $("files").onclick=e=>{
  const cb=e.target.closest("input[data-sel]");
  if(cb){cb.checked?state.selected.add(cb.dataset.sel):state.selected.delete(cb.dataset.sel);emit();return}
  const b=e.target.closest("button[data-id]");if(!b)return;
  const f=allFiles().find(x=>x.id===b.dataset.id);if(!f)return;
  if(b.dataset.a==="restore")return setTrashed([f],false,"Restored");
  (b.dataset.a==="dl"?onDownload:b.dataset.a==="play"?onPlay:b.dataset.a==="pv"?onPreview:onDelete)(f);
 };
 $("bulk").onclick=e=>{
  const b=e.target.closest("button[data-bulk]");if(!b)return;
  const k=b.dataset.bulk,L=visibleList(),chosen=allFiles().filter(f=>state.selected.has(f.id));
  if(k==="all"){state.selected=new Set(L.map(f=>f.id));state.pendingBulk=null;return emit()}
  if(k==="clear"){state.selected=new Set();state.pendingBulk=null;return emit()}
  if(k==="cancel"){state.pendingBulk=null;return emit()}
  if(k==="ask"){state.pendingBulk="delete";return emit()}
  if(k==="restore"){state.pendingBulk=null;return setTrashed(chosen,false,"Restored")}
  if(k==="yes"){state.pendingBulk=null;return state.view==="Trash"?deleteForever(chosen):setTrashed(chosen,true,"Moved to Trash:")}
 };
}

export function renderFiles(){
 const v=state.view,overview=v==="Overview",sel=state.accF;
 const phone=matchMedia("(max-width:900px)").matches,acc=state.accounts.find(a=>a.k===sel);
 document.body.classList.toggle("opened",overview&&!!sel&&phone);
 if(acc)document.body.style.setProperty("--fc",acc.c||"#7B68EE");
 $("foldersSec").hidden=!overview;$("folders").hidden=!overview;
 $("hint").hidden=!overview||!!sel;
 $("hint").textContent=state.accounts.length?"Select a folder to see its files.":"Connect a Google account to get started.";
 $("backF").hidden=!overview;
 const show=!overview||!!sel;
 $("filesSec").hidden=!show;
 if(!show){const b=$("browseBox");if(b)b.hidden=true;return}
 // A different account starts at its root.
 if(state.browseAcc!==sel){state.browseAcc=sel;state.dir=""}
 $("filesTitle").textContent=overview?`Files in ${nm(sel)}`:v;
 if(overview&&sel)renderBrowse(sel);else{const b=$("browseBox");if(b)b.hidden=true}
 const L=visibleList();
 renderBulk(L);
 $("files").className="files"+(state.listP?" list":"");
 const empty=state.viewErr&&!overview?state.viewErr:(EMPTY[v]||(overview?"Nothing in this folder.":"No files match."));
 $("files").innerHTML=L.map(card).join("")||`<div class="empty">${esc(empty)}</div>`;
}
