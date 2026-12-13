import {$,esc,say} from "../utils.js";import {EXT} from "../config.js";import {state,emit,nm,load,loadView} from "../state.js";import {api} from "../api.js";import {views} from "./views.js";
import {prefs} from "../preferences.js";

const EMPTY={Recent:"No files yet.",Favorites:"No starred files. Star a file in Drive and it shows up here.",Shared:"Nothing you own is shared right now.",Trash:"Trash is empty."};
const allFiles=()=>[...state.files,...state.viewFiles];
// Find a file by the id stored in the page. Ids are compared as text, because the page stores them as text
// (dataset values are always strings), and a numeric id would never match with ===.
const findFile=id=>allFiles().find(x=>String(x.id)===String(id));
// How many files each page draws. Chosen in Settings > Files > Files per page. Nothing is hidden: "Load more" adds the next page.
const pageSize=()=>prefs().pageSize||300;
// How many pages are open for the current view. Resets when the folder, search or filter changes.
let pages=1,pageKey="";
const viewKey=()=>[state.view,state.accF,state.dir||"",state.q,state.src].join("|");

// Sort order chosen in Settings. "size" is the default (biggest first).
function sortBy(L){
 const how=prefs().sortFiles;
 if(how==="name")return L.sort((a,b)=>(a.name+"."+a.ext).localeCompare(b.name+"."+b.ext));
 if(how==="modified")return L.sort((a,b)=>(b.modified||"").localeCompare(a.modified||""));
 return L.sort((a,b)=>b.gb-a.gb);
}

// The list shown on the current page (every file that matches, before paging).
function visibleList(){
 const v=state.view;let L;
 // Overview: with something typed in the search box, search every drive and folder.
 // Otherwise show the files in the open folder of the selected account (the root when no folder is open).
 if(v==="Overview")L=state.q
  ?sortBy([...state.files])
  :sortBy(state.files.filter(f=>(f.acc===state.accF||f.parts?.some(p=>p.acc===state.accF))&&(f.path||"")===(state.dir||"")));
 else if(v==="Recent")L=[...state.files].sort((a,b)=>(b.modified||"").localeCompare(a.modified||"")).slice(0,200);
 else if(v==="Favorites")L=state.files.filter(f=>f.starred);
 else L=state.viewFiles; // Shared, Trash
 if(!prefs().showPooled)L=L.filter(f=>f.src!=="pool");
 return L.filter(f=>(state.src==="all"||f.src===state.src)&&(f.name+"."+f.ext).toLowerCase().includes(state.q));
}
// The files drawn so far: every page opened up to now.
const shownList=()=>visibleList().slice(0,pages*pageSize());

async function refresh(){await load();if(state.view==="Shared"||state.view==="Trash")await loadView(state.view);else emit()}
const chunksOf=parts=>{const out=[];for(let i=0;i<parts.length;i+=50)out.push(parts.slice(i,i+50));return out};

// Trash moves files out of sight but keeps them; Delete forever (in Trash) removes them.
async function setTrashed(list,trashed,msg){
 if(state.demo)return say("Demo mode: nothing was changed.");
 const parts=list.flatMap(f=>f.parts||[{acc:f.acc,id:f.id}]);
 say(trashed?"Moving to Trash…":"Restoring…");
 try{await Promise.all(chunksOf(parts).map(c=>api.setTrashed(c,trashed)));say(`${msg} ${list.length} file${list.length>1?"s":""}.`)}
 catch(e){say(e.message,true)}
 state.selected=new Set([...state.selected].filter(id=>!list.some(f=>String(f.id)===String(id))));
 await refresh();
}
async function deleteForever(list){
 if(state.demo)return say("Demo mode: nothing was changed.");
 const parts=list.flatMap(f=>f.parts||[{acc:f.acc,id:f.id}]);
 say("Deleting forever…");
 try{await Promise.all(chunksOf(parts).map(c=>api.remove(c)));say(`Deleted ${list.length} file${list.length>1?"s":""} forever.`)}
 catch(e){say(e.message,true)}
 state.selected=new Set([...state.selected].filter(id=>!list.some(f=>String(f.id)===String(id))));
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

// Google Drive style folder area. Subfolders of the open folder appear as folder tiles under a "Folders" heading.
// Inside a subfolder, a back arrow goes up one level, and the current folder name is shown as the heading.
// Uses its own box (#browseBox). It must not reuse #browse, which is the Upload button.
const FOLDER_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
function renderBrowse(sel){
 let box=$("browseBox");
 if(!box){box=document.createElement("div");box.id="browseBox";box.className="browse";$("files").before(box)}
 const dir=state.dir||"";
 const name=dir?dir.split("/").pop():nm(sel);
 const parent=dir.includes("/")?dir.slice(0,dir.lastIndexOf("/")):"";
 const head=`<div class="dhead2">${dir?`<button class="back" data-dir="${esc(parent)}" aria-label="Back" title="Back">←</button>`:""}<b>${esc(name)}</b></div>`;
 const subs=(state.folders||[]).filter(f=>f.acc===sel&&(f.parent||"")===dir).sort((a,b)=>a.name.localeCompare(b.name));
 const tiles=subs.length?`<div class="flabel">Folders</div><div class="fgrid">${subs.map(f=>`<button class="ftile" data-dir="${esc(f.path)}" title="${esc(f.name)}">${FOLDER_SVG}<span>${esc(f.name)}</span></button>`).join("")}</div>`:"";
 box.innerHTML=head+tiles;
 box.hidden=false;
}

// Files are selected with the checkbox, opened by double-click, and acted on from the right-click menu.
function card(f,i){
 const [l,c]=EXT[f.ext]||["F","#666"],on=state.selected.has(String(f.id));
 const id=esc(f.id);
 return `<div class="fcard glass${on?" picked":""}" style="--i:${i};--c:${c}" data-id="${id}"><label class="pick"><input type="checkbox" data-sel="${id}" ${on?"checked":""} aria-label="Select ${esc(f.name)}"></label><div class="fh"><span class="ic" style="background:${c}">${l}</span><div class="fi"><div class="fn">${esc(f.name)}</div><div class="fe">.${esc(f.ext)}</div></div></div><div class="fm"><span class="${f.src==="pool"?"pool":""}">${f.src==="pool"?"Pooled":"In Drive"}</span><span class="num">${esc(f.size)}</span><span>${esc(nm(f.acc))}</span></div></div>`;
}

// Drive-style list: one row per file with Name, Owner (drive), Modified and Size columns.
function row(f){
 const [l,c]=EXT[f.ext]||["F","#666"],on=state.selected.has(String(f.id));
 const id=esc(f.id);
 const date=f.modified?new Date(f.modified).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}):"";
 return `<tr class="${on?"picked":""}" data-id="${id}"><td class="tc-name"><label class="tc-pick"><input type="checkbox" data-sel="${id}" ${on?"checked":""} aria-label="Select ${esc(f.name)}"></label><span class="ic" style="background:${c}">${l}</span><span class="tc-fn" title="${esc(f.name)}.${esc(f.ext)}">${esc(f.name)}<em>.${esc(f.ext)}</em></span></td><td title="${esc(nm(f.acc))}">${esc(nm(f.acc))}</td><td>${esc(date)}</td><td class="num">${esc(f.size)}</td></tr>`;
}
function table(L){
 return `<div class="ftab-wrap"><table class="ftab"><thead><tr><th>Name</th><th>Owner</th><th>Modified</th><th>Size</th></tr></thead><tbody>${L.map(row).join("")}</tbody></table></div>`;
}

// ---------- Right-click menu ----------
// Its own element (class ctx-menu) with every style set inline, so no other stylesheet rule can hide or restyle it.
let menu=null;
function closeMenu(){if(menu){menu.remove();menu=null}}
function openMenu(x,y,items){
 closeMenu();
 menu=document.createElement("div");
 menu.className="ctx-menu";
 menu.setAttribute("role","menu");
 menu.style.cssText="position:fixed;z-index:2147483000;display:flex;flex-direction:column;min-width:200px;padding:8px 0;background:#0d0d0d;border:.8px solid #4d4d4d;box-shadow:0 4px 12px rgba(0,0,0,.5);font:14px/20px Inter,system-ui,sans-serif;color:#e3e3e3;";
 menu.innerHTML=items.map((it,i)=>`<button type="button" role="menuitem" data-i="${i}" style="display:block;width:100%;height:36px;padding:8px 14px;text-align:left;background:none;border:0;cursor:pointer;font:inherit;color:${it.danger?"#f0989e":"#e3e3e3"};">${esc(it.label)}</button>`).join("");
 document.body.appendChild(menu);
 const w=menu.offsetWidth,h=menu.offsetHeight;
 menu.style.left=Math.max(8,Math.min(x,innerWidth-w-8))+"px";
 menu.style.top=Math.max(8,Math.min(y,innerHeight-h-8))+"px";
 menu.addEventListener("click",e=>{const b=e.target.closest("button[data-i]");if(!b)return;const it=items[+b.dataset.i];closeMenu();it.run()});
}
// Click or right-click anywhere else closes the menu. Scrolling and resizing close it too.
document.addEventListener("pointerdown",e=>{if(menu&&!menu.contains(e.target))closeMenu()},true);
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeMenu()});
window.addEventListener("scroll",closeMenu,true);
window.addEventListener("resize",closeMenu);

// ---------- Panels (Properties, Share, Rename) ----------
// A centred panel with a title, a close button and a body. Closes with Close, a click outside, or Escape.
function openPanel(title,bodyHtml,onReady){
 document.querySelector(".synx-panel")?.remove();
 const panel=document.createElement("div");
 panel.className="synx-panel";
 panel.setAttribute("role","dialog");
 panel.setAttribute("aria-label",title);
 panel.style.cssText="position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);padding:16px;";
 panel.innerHTML=`<div style="width:min(540px,100%);max-height:85vh;overflow:auto;background:#0d0d0d;border:.8px solid #4d4d4d;padding:20px 22px;font:14px/20px Inter,system-ui,sans-serif;color:#e3e3e3;"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;"><span style="font-size:16px;font-weight:600;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;">${esc(title)}</span><button type="button" data-close style="background:none;border:0;color:#e3e3e3;cursor:pointer;padding:6px 10px;">Close</button></div><div data-body>${bodyHtml}</div></div>`;
 const close=()=>{panel.remove();document.removeEventListener("keydown",onKey)};
 const onKey=e=>{if(e.key==="Escape")close()};
 panel.addEventListener("click",e=>{if(e.target===panel||e.target.closest("[data-close]"))close()});
 document.addEventListener("keydown",onKey);
 document.body.appendChild(panel);
 if(onReady)onReady(panel.querySelector("[data-body]"),close);
 return panel;
}
const fmtDate=d=>d?new Date(d).toLocaleString(undefined,{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}):"Unknown";
const rowsHtml=rows=>`<table style="width:100%;border-collapse:collapse;">${rows.map(([k,v])=>`<tr><th style="text-align:left;padding:8px 12px 8px 0;font-weight:500;color:#b3b3b3;white-space:nowrap;vertical-align:top;">${esc(k)}</th><td style="padding:8px 0;color:#f0f0f0;word-break:break-word;">${esc(v)}</td></tr>`).join("")}</table>`;
function showProperties(title,rows){openPanel(title,rowsHtml(rows))}
function fileProps(f){
 const rows=[
  ["Name",`${f.name}.${f.ext}`],
  ["Type",`.${f.ext}`],
  ["Size",f.size],
  ["Modified",fmtDate(f.modified)],
  ["Location",f.path?`${nm(f.acc)} / ${f.path}`:`${nm(f.acc)} / My Drive`],
  ["Storage",f.src==="pool"?"Pooled across drives":"In Drive"],
  ["Starred",f.starred?"Yes":"No"]
 ];
 if(f.parts)rows.push(["Split across",`${f.parts.length} drives`]);
 return rows;
}

// Rename: a panel with the current name filled in. The name keeps its extension unless you change it.
// A file split across drives can't be renamed in one step, so it is refused with a message.
const RENAME_IN="height:36px;flex:1;min-width:0;padding:6px 10px;background:#272727;border:.8px solid #4d4d4d;color:#f0f0f0;font:14px/20px Inter,system-ui,sans-serif;";
const RENAME_GO="display:inline-flex;align-items:center;height:36px;padding:6px 14px;background:#fff;border:0;color:#000;cursor:pointer;font:14px/20px Inter,system-ui,sans-serif;";
function openRename(f){
 if(f.parts)return say("This file is split across drives, so it can't be renamed here.",true);
 const full=`${f.name}.${f.ext}`;
 const body=`<div data-status style="min-height:20px;margin-bottom:10px;color:#b3b3b3;"></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;">
   <input type="text" data-name value="${esc(full)}" maxlength="255" aria-label="New name" style="${RENAME_IN}">
   <button type="button" data-save style="${RENAME_GO}">Rename</button>
  </div>`;
 openPanel("Rename",body,(root,close)=>{
  const input=root.querySelector("[data-name]"),status=root.querySelector("[data-status]");
  const say2=(msg,bad)=>{status.textContent=msg;status.style.color=bad?"#f0989e":"#b3b3b3"};
  input.focus();input.select();
  const save=async()=>{
   const name=input.value.trim();
   if(!name)return say2("Enter a name.",true);
   if(name===full)return close();
   if(state.demo)return say2("Demo mode: nothing was changed.",true);
   say2("Renaming…");
   try{
    const r=await fetch("/api/files/rename",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({acc:f.acc,id:f.id,name})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(j.error||"Could not rename. Try again.");
    close();
    say(`Renamed to ${j.name||name}.`);
    await refresh();
   }catch(e){say2(e.message,true)}
  };
  root.querySelector("[data-save]").addEventListener("click",save);
  input.addEventListener("keydown",e=>{if(e.key==="Enter")save()});
 });
}

// Share: see who has access, add people by email (view or edit), turn link access on or off, and remove access.
// Calls the server, which uses the owner's Google connection. Only works for files in one of your own drives.
const SHARE_BTN="display:inline-flex;align-items:center;height:32px;padding:6px 10px;background:none;border:.8px solid rgba(255,255,255,.4);color:#e3e3e3;cursor:pointer;font:13px/20px Inter,system-ui,sans-serif;";
const SHARE_GO="display:inline-flex;align-items:center;height:32px;padding:6px 10px;background:#fff;border:0;color:#000;cursor:pointer;font:13px/20px Inter,system-ui,sans-serif;";
const SHARE_IN="height:32px;flex:1;min-width:0;padding:6px 10px;background:#272727;border:.8px solid #4d4d4d;color:#f0f0f0;font:14px/20px Inter,system-ui,sans-serif;";
async function api2(path,opts){
 const r=await fetch(path,{credentials:"same-origin",...opts,headers:{"Content-Type":"application/json",...(opts&&opts.headers)}});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(j.error||"Something went wrong. Try again.");
 return j;
}
function openShare(f){
 if(f.parts)return say("This file is split across drives, so it has no single Drive file to share.",true);
 const acc=f.acc,id=f.id;
 const body=`<div data-status style="min-height:20px;margin-bottom:10px;color:#b3b3b3;"></div>
  <div style="margin-bottom:18px;">
   <div style="font-size:12px;color:#b3b3b3;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">General access</div>
   <div data-link></div>
  </div>
  <div style="margin-bottom:18px;">
   <div style="font-size:12px;color:#b3b3b3;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">Add people</div>
   <div style="display:flex;gap:8px;flex-wrap:wrap;">
    <input type="email" data-email placeholder="name@example.com" aria-label="Email address" style="${SHARE_IN}">
    <select data-role aria-label="Access" style="height:32px;padding:6px;background:#272727;border:.8px solid #4d4d4d;color:#f0f0f0;font:14px/20px Inter,system-ui,sans-serif;"><option value="reader">Viewer</option><option value="writer">Editor</option></select>
    <button type="button" data-add style="${SHARE_GO}">Share</button>
   </div>
  </div>
  <div>
   <div style="font-size:12px;color:#b3b3b3;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">Who has access</div>
   <div data-list></div>
  </div>`;
 openPanel(`Share ${f.name}.${f.ext}`,body,(root)=>{
  const status=root.querySelector("[data-status]"),linkBox=root.querySelector("[data-link]"),listBox=root.querySelector("[data-list]");
  const say2=(msg,bad)=>{status.textContent=msg;status.style.color=bad?"#f0989e":"#b3b3b3"};
  async function refreshList(){
   try{
    const {permissions}=await api2(`/api/files/sharing?acc=${encodeURIComponent(acc)}&id=${encodeURIComponent(id)}`);
    const anyone=permissions.find(p=>p.type==="anyone");
    linkBox.innerHTML=anyone
     ?`<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;"><span>Anyone with the link can ${anyone.role==="writer"?"edit":"view"}</span><button type="button" data-link-off style="${SHARE_BTN}">Turn off</button></div>`
     :`<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;"><span style="color:#b3b3b3;">Restricted: only people you add below</span><button type="button" data-link-on style="${SHARE_BTN}">Anyone with link can view</button></div>`;
    const people=permissions.filter(p=>p.type!=="anyone");
    listBox.innerHTML=people.length
     ?people.map(p=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:.8px solid #272727;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p.emailAddress||p.domain||"Someone")}</span><span style="display:flex;align-items:center;gap:10px;flex:none;"><span style="color:#b3b3b3;">${p.role==="writer"?"Editor":"Viewer"}</span><button type="button" data-remove="${esc(p.id)}" style="${SHARE_BTN}">Remove</button></span></div>`).join("")
     :`<div style="color:#b3b3b3;">Only you have access.</div>`;
   }catch(e){say2(e.message,true)}
  }
  root.addEventListener("click",async e=>{
   const b=e.target.closest("button");if(!b)return;
   try{
    if(b.hasAttribute("data-link-on")){say2("Turning on link access…");await api2("/api/files/share",{method:"POST",body:JSON.stringify({acc,id,mode:"anyone",role:"reader"})});say2("Anyone with the link can view.")}
    else if(b.hasAttribute("data-link-off")){const {permissions}=await api2(`/api/files/sharing?acc=${encodeURIComponent(acc)}&id=${encodeURIComponent(id)}`);const a=permissions.find(p=>p.type==="anyone");if(a)await api2("/api/files/unshare",{method:"POST",body:JSON.stringify({acc,id,permissionId:a.id})});say2("Link access is off.")}
    else if(b.hasAttribute("data-add")){
     const email=root.querySelector("[data-email]").value.trim();
     const role=root.querySelector("[data-role]").value;
     if(!email)return say2("Enter an email address.",true);
     say2("Sharing…");
     await api2("/api/files/share",{method:"POST",body:JSON.stringify({acc,id,mode:"user",email,role})});
     root.querySelector("[data-email]").value="";
     say2(`Shared with ${email}. They have been emailed.`);
    }
    else if(b.hasAttribute("data-remove")){
     say2("Removing access…");
     await api2("/api/files/unshare",{method:"POST",body:JSON.stringify({acc,id,permissionId:b.dataset.remove})});
     say2("Access removed.");
    }
    else return;
    await refreshList();
   }catch(err){say2(err.message,true)}
  });
  refreshList();
 });
}

export function initFiles({onDelete,onDownload,onPlay,onPreview}){
 views("vP",false,v=>{state.listP=v;emit()});
 // Speed: wait 150 ms after the last keystroke before searching, so typing stays smooth on big drives.
 let searchTimer;
 $("q").oninput=e=>{const v=e.target.value.toLowerCase();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.q=v;emit()},150)};
 document.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>{state.src=b.dataset.f;document.querySelectorAll("[data-f]").forEach(x=>x.classList.toggle("on",x===b));emit()});
 // Folder tiles and the back arrow move into that folder.
 $("filesSec").addEventListener("click",e=>{
  const d=e.target.closest("[data-dir]");if(!d)return;
  state.dir=d.dataset.dir||"";state.selected=new Set();emit();
 });
 $("files").onclick=e=>{
  if(e.target.closest("[data-more]")){pages++;return emit()}
  const cb=e.target.closest("input[data-sel]");
  if(cb){cb.checked?state.selected.add(String(cb.dataset.sel)):state.selected.delete(String(cb.dataset.sel));emit();return}
 };
 // Double-click a file: preview it, download it, or do nothing, as chosen in Settings.
 $("files").addEventListener("dblclick",e=>{
  if(e.target.closest("input[data-sel]"))return;
  const el=e.target.closest("[data-id]");if(!el)return;
  const f=findFile(el.dataset.id);if(!f)return;
  const how=prefs().doubleClick;
  if(how==="preview")onPreview(f);
  else if(how==="download")onDownload(f);
 });
 $("bulk").onclick=e=>{
  const b=e.target.closest("button[data-bulk]");if(!b)return;
  const k=b.dataset.bulk,chosen=allFiles().filter(f=>state.selected.has(String(f.id)));
  // Select all picks every file drawn so far. "Load more" adds the next page first.
  if(k==="all"){state.selected=new Set(shownList().map(f=>String(f.id)));state.pendingBulk=null;return emit()}
  if(k==="clear"){state.selected=new Set();state.pendingBulk=null;return emit()}
  if(k==="cancel"){state.pendingBulk=null;return emit()}
  if(k==="ask"){state.pendingBulk="delete";return emit()}
  if(k==="restore"){state.pendingBulk=null;return setTrashed(chosen,false,"Restored")}
  if(k==="yes"){state.pendingBulk=null;return state.view==="Trash"?deleteForever(chosen):setTrashed(chosen,true,"Moved to Trash:")}
 };

 // Download many files one after another. Each file goes straight from Google Drive to this browser.
 async function downloadList(list,label){
  if(state.demo)return say("Demo mode: downloads are disabled.");
  if(!list.length)return say(`Nothing to download in ${label}.`,true);
  const gb=list.reduce((s,f)=>s+(+f.gb||0),0);
  if(prefs().confirmDownloadMany&&!confirm(`Download ${list.length} file${list.length>1?"s":""} from ${label} (${gb.toFixed(2)} GB)? They download one at a time.`))return;
  let done=0;
  for(const f of list){await onDownload(f);done++}
  say(`Downloaded ${done} of ${list.length} from ${label}.`);
 }

 // Right-click: files, drive cards and folder tiles get their own menu. Anywhere else keeps the browser menu.
 // Capture phase: this runs before any other handler on the way down, so nothing in between can stop it.
 document.addEventListener("contextmenu",e=>{
  const t=e.target instanceof Element?e.target:e.target.parentElement;
  if(!t)return;
  const fileEl=t.closest("#files tr, #files .fcard");
  const cb=fileEl?.querySelector("input[data-sel]");
  const tile=t.closest("#browseBox .ftile[data-dir]");
  const drive=t.closest("#folders .folder");
  if(!cb&&!tile&&!drive)return;
  e.preventDefault();
  if(cb){
   const f=findFile(cb.dataset.sel);if(!f)return say("Could not find that file. Refresh the page and try again.",true);
   const trash=state.view==="Trash";
   const items=trash
    ?[{label:"Restore",run:()=>setTrashed([f],false,"Restored")},
      {label:"Properties",run:()=>showProperties("Properties",fileProps(f))},
      {label:"Delete forever",danger:true,run:()=>deleteForever([f])}]
    :[{label:"Download",run:()=>onDownload(f)},
      {label:"Rename",run:()=>openRename(f)},
      {label:"Share",run:()=>openShare(f)},
      {label:"Properties",run:()=>showProperties("Properties",fileProps(f))},
      {label:"Delete",danger:true,run:()=>setTrashed([f],true,"Moved to Trash:")}];
   return openMenu(e.clientX,e.clientY,items);
  }
  if(drive){
   const k=drive.dataset.k;
   if(!k)return;
   const list=state.files.filter(f=>f.acc===k);
   const acc=state.accounts.find(a=>a.k===k);
   const used=list.reduce((s,f)=>s+(+f.gb||0),0);
   return openMenu(e.clientX,e.clientY,[
    {label:`Download entire drive (${list.length})`,run:()=>downloadList(list,`drive ${nm(k)}`)},
    {label:"Properties",run:()=>showProperties(nm(k),[
      ["Name",nm(k)],
      ["Files",String(list.length)],
      ["Used",`${used.toFixed(2)} GB of ${Math.round(acc?.limit||15)} GB`],
      ["Storage","Google Drive account"]
    ])}
   ]);
  }
  if(tile){
   const k=state.accF,dir=tile.dataset.dir||"";
   const inDir=f=>f.acc===k&&((f.path||"")===dir||(f.path||"").startsWith(dir+"/"));
   const list=state.files.filter(inDir);
   const used=list.reduce((s,f)=>s+(+f.gb||0),0);
   return openMenu(e.clientX,e.clientY,[
    {label:`Download folder ${dir.split("/").pop()} (${list.length})`,run:()=>downloadList(list,`folder ${dir.split("/").pop()}`)},
    {label:"Properties",run:()=>showProperties(dir.split("/").pop(),[
      ["Name",dir.split("/").pop()],
      ["Location",`${nm(k)} / ${dir}`],
      ["Files",String(list.length)],
      ["Size",`${used.toFixed(2)} GB`]
    ])}
   ]);
  }
 },true);
}

// The grid/list choice comes from Settings when a folder is opened. Changing it with the toggle still works after that.
let lastFolderKey=null;
export function renderFiles(){
 const v=state.view,overview=v==="Overview",sel=state.accF;
 const searching=overview&&!!state.q;
 const phone=matchMedia("(max-width:900px)").matches,acc=state.accounts.find(a=>a.k===sel);
 document.body.classList.toggle("opened",overview&&!!sel&&phone);
 if(acc)document.body.style.setProperty("--fc",acc.c||"#7B68EE");
 $("foldersSec").hidden=!overview;$("folders").hidden=!overview;
 $("hint").hidden=!overview||!!sel||searching;
 $("hint").textContent=state.accounts.length?"Select a folder to see its files.":"Connect a Google account to get started.";
 $("backF").hidden=!overview;
 const show=!overview||!!sel||searching;
 $("filesSec").hidden=!show;
 if(!show){const b=$("browseBox");if(b)b.hidden=true;return}
 // A different account, or a different folder, starts at its root and uses the default view from Settings.
 if(state.browseAcc!==sel){state.browseAcc=sel;state.dir=""}
 const folderKey=sel+"|"+(state.dir||"");
 if(folderKey!==lastFolderKey){lastFolderKey=folderKey;state.listP=prefs().defaultView==="list"}
 // Each new folder, search or filter starts again from the first page.
 if(viewKey()!==pageKey){pageKey=viewKey();pages=1}
 $("filesTitle").textContent=searching?"Search results (all drives)":(overview?`Files in ${nm(sel)}`:v);
 if(overview&&sel&&!searching)renderBrowse(sel);else{const b=$("browseBox");if(b)b.hidden=true}
 const all=visibleList(),n=pages*pageSize(),L=all.slice(0,n);
 renderBulk(L);
 const empty=state.viewErr&&!overview?state.viewErr:(EMPTY[v]||(overview?(searching?"No files match your search.":"Nothing in this folder."):"No files match."));
 if(!L.length){$("files").className="files";$("files").innerHTML=`<div class="empty">${esc(empty)}</div>`;return}
 const left=all.length-L.length;
 const more=left>0?`<div class="empty" style="grid-column:1/-1"><div style="margin-bottom:10px;">Showing ${L.length.toLocaleString()} of ${all.length.toLocaleString()} files.</div><button type="button" class="btn" data-more>Load ${Math.min(left,pageSize()).toLocaleString()} more</button></div>`:"";
 if(state.listP){$("files").className="files list";$("files").innerHTML=table(L)+more;return}
 $("files").className="files";
 $("files").innerHTML=L.map(card).join("")+more;
}
