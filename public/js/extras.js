// Extras for Synx: "Recently opened" and "Recently added" strips, an offline Cache that never holds more than 100 MB,
// and a bottom tab bar for phones. Styles live in /css/extras.css (no <style> tags from JS: the CSP blocks them).
import {$,esc,svg,say} from "./utils.js";
import {EXT,IC} from "./config.js";
import {state,onChange,nm} from "./state.js";
import {fetchBlob} from "./drive.js";
import {prefs} from "./preferences.js";

const MB=1024*1024,CAP=100*MB; // hard limit for everything in the offline cache
const CACHE_NAME="synx-offline-v1",IDX_KEY="synx.cache.index",OPEN_KEY="synx.recent.opened";
const ICON_DL="M12 3v10.2l3.6-3.6 1.4 1.4-6 6-6-6 1.4-1.4 3.6 3.6V3zM5 19h14v2H5z";
const ICON_OK="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z";
const MIME={pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp",svg:"image/svg+xml",txt:"text/plain",md:"text/plain",json:"application/json",csv:"text/csv",mp4:"video/mp4",mov:"video/quicktime",mp3:"audio/mpeg",zip:"application/zip",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"};

const read=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v??d}catch{return d}};
const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
const fmt=b=>b<=0?"0 MB":b>=MB?`${(b/MB).toFixed(b>=10*MB?0:1)} MB`:`${Math.max(1,Math.round(b/1024))} KB`;
const urlOf=id=>`/__synx_cache__/${encodeURIComponent(id)}`;
const allFiles=()=>[...state.files,...state.viewFiles];
const findFile=id=>allFiles().find(x=>String(x.id)===String(id));
// Total size in bytes. A file split across drives adds up its parts. NaN when the size is not known.
const sizeOf=f=>{
 if(f.bytes!=null&&Number.isFinite(+f.bytes))return +f.bytes;
 if(f.parts?.length&&f.parts.every(p=>p.bytes!=null&&Number.isFinite(+p.bytes)))return f.parts.reduce((s,p)=>s+(+p.bytes),0);
 return NaN;
};
function ago(t){
 const s=Math.max(0,(Date.now()-t)/1000);
 if(s<60)return "just now";
 const m=s/60;if(m<60)return `${Math.floor(m)}m ago`;
 const h=m/60;if(h<24)return `${Math.floor(h)}h ago`;
 const d=h/24;if(d<30)return `${Math.floor(d)}d ago`;
 return new Date(t).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});
}

// ---------- Top loader (thin lavender bar, like Render) ----------
let loads=0,topl=null;
function loader(d){loads=Math.max(0,loads+d);if(topl)topl.hidden=loads===0}

// ---------- Offline cache ----------
// Copies are kept in the browser's Cache Storage. The list (name, size, time) is in localStorage.
// The total can never go over CAP: a file that does not fit is refused before it is downloaded.
let index=read(IDX_KEY,{});
const used=()=>Object.values(index).reduce((s,e)=>s+(+e.b||0),0);
const isCached=id=>!!index[String(id)];
const busy=new Set();
let panel=null,openFn=()=>{};

function persist(){return write(IDX_KEY,index)}
function refreshUI(){updateMeter();paint();renderPanel();renderRecent()}
function updateMeter(){
 const u=used(),el=$("cacheUse"),b=$("cacheBtn");
 if(el)el.textContent=`${fmt(u)} / 100 MB`;
 if(b)b.style.setProperty("--p",Math.min(100,u/CAP*100)+"%");
}

async function uncache(id){
 try{const c=await caches.open(CACHE_NAME);await c.delete(urlOf(id))}catch{}
 delete index[id];persist();refreshUI();
}
async function clearAll(){
 try{await caches.delete(CACHE_NAME)}catch{}
 index={};persist();refreshUI();
}

async function toggleCache(f){
 const id=String(f.id);
 if(busy.has(id))return;
 if(isCached(id)){const n=index[id].n;await uncache(id);say(`Removed ${n} from the offline cache.`);return}
 if(state.demo)return say("Demo mode: caching uses your own files.");
 if(!("caches" in window))return say("This browser can't keep an offline cache.",true);
 const size=sizeOf(f),left=CAP-used();
 if(!Number.isFinite(size))return say("This file's size is not known yet. Refresh and try again.",true);
 if(size>left)return say(`Not enough cache space: ${fmt(size)} needed, ${fmt(Math.max(0,left))} free of 100 MB. Remove something from Cache first.`,true);
 busy.add(id);paint();loader(1);
 try{
  say(`Caching ${f.name}.${f.ext}…`,false,true);
  const type=MIME[f.ext]||"application/octet-stream";
  const blob=await fetchBlob(f,type);
  if(blob.size>CAP-used())throw new Error("That file no longer fits in the 100 MB cache.");
  const c=await caches.open(CACHE_NAME);
  await c.put(urlOf(id),new Response(blob,{headers:{"Content-Type":type,"Content-Length":String(blob.size)}}));
  index[id]={n:`${f.name}.${f.ext}`,b:blob.size,t:Date.now(),x:f.ext,a:f.acc};
  if(!persist()){delete index[id];await c.delete(urlOf(id));throw new Error("Could not save the cache list on this device.")}
  say(`Cached ${f.name}.${f.ext} (${fmt(blob.size)}).`);
 }catch(e){
  say(e?.message||"Could not cache that file.",true);
 }finally{
  busy.delete(id);loader(-1);refreshUI();
 }
}

// Saves a copy of a cached file to the device's downloads.
async function saveCopy(id){
 const e=index[id];if(!e)return;
 try{
  const c=await caches.open(CACHE_NAME),r=await c.match(urlOf(id));
  if(!r){delete index[id];persist();refreshUI();return say("That cached copy is gone.",true)}
  const url=URL.createObjectURL(await r.blob());
  const a=document.createElement("a");a.href=url;a.download=e.n;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch(err){say(err?.message||"Could not open the cached copy.",true)}
}

// Makes the list match what is really stored, and drops anything that is not on the list, so the 100 MB cap always holds.
async function prune(){
 if(!("caches" in window))return;
 try{
  const c=await caches.open(CACHE_NAME),keys=await c.keys();
  const want=new Set(Object.keys(index).map(urlOf)),have=new Set();
  for(const r of keys){const p=new URL(r.url).pathname;if(want.has(p))have.add(p);else await c.delete(r)}
  let changed=false;
  for(const id of Object.keys(index))if(!have.has(urlOf(id))){delete index[id];changed=true}
  if(changed)persist();
  refreshUI();
 }catch{}
}

// ---------- Cache button on every file ----------
function btnHtml(id){
 const on=isCached(id),b=busy.has(id);
 return `<button type="button" class="cbtn${on?" on":""}${b?" busy":""}" data-cache="${esc(id)}" data-sig="${on}${b}" aria-pressed="${on}" aria-label="${on?"Remove from offline cache":"Cache for offline"}" title="${on?"Cached. Tap to remove":"Cache offline (100 MB total)"}">${b?'<i class="cspin"></i>':svg(on?ICON_OK:ICON_DL)}<span>${on?"Cached":"Cache"}</span></button>`;
}
let paintQ=0;
function schedulePaint(){if(paintQ)return;paintQ=requestAnimationFrame(()=>{paintQ=0;paint()})}
function paint(){
 document.querySelectorAll("#files [data-id]").forEach(el=>{
  const id=el.dataset.id,on=isCached(id),b=busy.has(id),sig=`${on}${b}`;
  const cur=el.querySelector(".cbtn");
  if(cur){if(cur.dataset.sig!==sig)cur.outerHTML=btnHtml(id);return}
  const host=el.matches("tr")?el.querySelector(".tc-name"):el;
  if(host)host.insertAdjacentHTML("beforeend",btnHtml(id));
 });
}

// ---------- Cache panel ----------
function renderPanel(){
 if(!panel)return;
 const u=used(),pct=Math.min(100,u/CAP*100),ids=Object.keys(index).sort((a,b)=>index[b].t-index[a].t);
 const bar=panel.querySelector(".cxbar");bar.style.setProperty("--p",pct+"%");bar.classList.toggle("hot",pct>=85);
 panel.querySelector(".cxtxt").innerHTML=`<span>${esc(fmt(u))} used</span><span>${esc(fmt(Math.max(0,CAP-u)))} free of 100 MB</span>`;
 panel.querySelector(".cxlist").innerHTML=ids.length
  ?ids.map(id=>{
    const e=index[id],ic=EXT[e.x]||["F","#666"];
    return `<div class="cxi"><span class="rc-ic" style="background:${ic[1]}">${ic[0]}</span><div class="cxn"><b title="${esc(e.n)}">${esc(e.n)}</b><em>${esc(fmt(e.b))} · ${esc(ago(e.t))}${e.a?` · ${esc(nm(e.a))}`:""}</em></div><button class="btn" type="button" data-save="${esc(id)}">Save</button><button class="btn red" type="button" data-rm="${esc(id)}">Remove</button></div>`;
   }).join("")
  :`<div class="cxe">Nothing cached yet. Tap Cache on a file to keep a copy on this device.</div>`;
 panel.querySelector("[data-clear]").hidden=!ids.length;
}
function closePanel(){panel?.remove();panel=null}
function openPanel(){
 if(panel)return;
 panel=document.createElement("div");
 panel.className="cxp";panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-label","Offline cache");
 panel.innerHTML=`<div class="cxbox"><div class="cxh"><h3>Offline cache</h3><button class="del" type="button" data-x>Close</button></div><div class="cxmeter"><div class="cxbar"><i></i></div><div class="cxtxt"></div></div><div class="cxlist"></div><div class="cxf"><span>Copies stay in this browser, on this device.</span><button class="btn red" type="button" data-clear>Clear all</button></div></div>`;
 panel.addEventListener("click",async e=>{
  if(e.target===panel||e.target.closest("[data-x]"))return closePanel();
  const s=e.target.closest("[data-save]"),r=e.target.closest("[data-rm]");
  if(s)return saveCopy(s.dataset.save);
  if(r)return uncache(r.dataset.rm);
  if(e.target.closest("[data-clear]")){await clearAll();say("Offline cache cleared.")}
 });
 document.body.appendChild(panel);
 renderPanel();
 panel.querySelector("[data-x]").focus();
}
addEventListener("keydown",e=>{if(e.key==="Escape"&&panel)closePanel()});

// ---------- Recently opened / Recently added ----------
// Opened: files you previewed, played or downloaded here (kept on this device, newest first, 20 at most).
// Added: the files changed most recently across your drives (Drive reports the modified time).
export function track(f){
 if(!f||f.id==null)return;
 const id=String(f.id);
 const L=read(OPEN_KEY,[]).filter(x=>x.id!==id);
 L.unshift({id,t:Date.now()});
 write(OPEN_KEY,L.slice(0,20));
 renderRecent();
}
function rcard(f,i,when){
 const ic=EXT[f.ext]||["F","#666"],cached=isCached(f.id);
 return `<button type="button" class="rc" data-open="${esc(f.id)}" style="--i:${i};--c:${ic[1]}"><span class="rc-ic" style="background:${ic[1]}">${ic[0]}</span><span class="rc-t"><b title="${esc(f.name)}.${esc(f.ext)}">${esc(f.name)}<em>.${esc(f.ext)}</em></b><span>${esc(f.size)}</span></span><span class="rc-m"><span>${esc(when)}</span>${cached?'<i class="rc-ok">Cached</i>':""}</span></button>`;
}
const skeleton=()=>Array.from({length:4},(_,i)=>`<div class="rc sk" style="--i:${i}"></div>`).join("");
let lastSig="";
function renderRecent(){
 const sec=$("recentSec");if(!sec)return;
 const show=state.view==="Overview"&&!state.accF&&!state.q;
 if(!show){sec.hidden=true;return}
 if(!state.loaded){
  if(lastSig!=="skeleton"){lastSig="skeleton";sec.innerHTML=`<div class="rs-row"><div class="rs-h"><h2>Recently added</h2></div><div class="rs-strip">${skeleton()}</div></div>`}
  sec.hidden=false;return;
 }
 const byId=new Map(state.files.map(f=>[String(f.id),f]));
 const opened=read(OPEN_KEY,[]).map(x=>({f:byId.get(x.id),t:x.t})).filter(x=>x.f).slice(0,10);
 const added=state.files
  .filter(f=>f.modified&&(prefs().showPooled||f.src!=="pool"))
  .sort((a,b)=>String(b.modified).localeCompare(String(a.modified))).slice(0,12);
 const sig=[opened.map(x=>x.f.id+":"+isCached(x.f.id)).join(),added.map(f=>f.id+":"+isCached(f.id)).join()].join("|");
 if(sig===lastSig){sec.hidden=!opened.length&&!added.length;return}
 lastSig=sig;
 let html="";
 if(opened.length)html+=`<div class="rs-row" data-k="opened"><div class="rs-h"><h2>Recently opened</h2><span>${opened.length}</span></div><div class="rs-strip">${opened.map((x,i)=>rcard(x.f,i,ago(x.t))).join("")}</div></div>`;
 if(added.length)html+=`<div class="rs-row" data-k="added"><div class="rs-h"><h2>Recently added</h2><span>${added.length}</span></div><div class="rs-strip">${added.map((f,i)=>rcard(f,i,ago(Date.parse(f.modified)||Date.now()))).join("")}</div></div>`;
 sec.innerHTML=html;
 sec.hidden=!html;
}

// ---------- Phone tab bar ----------
const TABS=[["Overview","Drives"],["Recent","Recent"],["Favorites","Starred"],["Shared","Shared"],["Trash","Trash"]];
let tabbar=null;
function syncTabs(){tabbar?.querySelectorAll("button").forEach(b=>b.classList.toggle("on",b.dataset.t===state.view))}

let bootLoad=false;
export function initExtras({open}){
 openFn=open||openFn;
 // Stylesheet: linked from here so index.html stays as it is. It loads after the others, so it wins.
 if(!document.querySelector('link[href="/css/extras.css"]')){
  const l=document.createElement("link");l.rel="stylesheet";l.href="/css/extras.css";document.head.appendChild(l);
 }
 topl=document.createElement("div");topl.className="toploader";topl.hidden=true;topl.setAttribute("aria-hidden","true");
 document.body.appendChild(topl);
 if(!state.loaded){bootLoad=true;loader(1)}

 // Recently opened / added section, above the drives.
 const sec=document.createElement("section");sec.id="recentSec";sec.className="rs";sec.hidden=true;sec.setAttribute("aria-label","Recent files");
 $("foldersSec").before(sec);
 sec.addEventListener("click",e=>{
  const b=e.target.closest("[data-open]");if(!b)return;
  const f=findFile(b.dataset.open);if(f)openFn(f);
 });

 // Cache button in the sidebar (on phones it sits under Upload and Connect).
 const actions=document.querySelector(".actions");
 if(actions){
  actions.insertAdjacentHTML("beforeend",`<button class="btn" id="cacheBtn" type="button">${svg(ICON_DL)}<span>Cache</span><em id="cacheUse">0 MB / 100 MB</em></button>`);
  $("cacheBtn").addEventListener("click",openPanel);
 }

 // Cache button on each file. The list is redrawn often, so the buttons are put back whenever it changes.
 const files=$("files");
 files.addEventListener("click",e=>{
  const b=e.target.closest("[data-cache]");if(!b)return;
  const f=findFile(b.dataset.cache);if(f)toggleCache(f);
 });
 // A quick double tap on the Cache button must not also open the file.
 files.addEventListener("dblclick",e=>{if(e.target.closest("[data-cache]")){e.stopPropagation();e.preventDefault()}},true);
 new MutationObserver(schedulePaint).observe(files,{childList:true,subtree:true});

 // Bottom tab bar: shown on phones only (CSS). It presses the real sidebar buttons, so views behave the same.
 tabbar=document.createElement("nav");tabbar.id="tabbar";tabbar.className="tabbar";tabbar.setAttribute("aria-label","Sections");
 tabbar.innerHTML=TABS.map(([k,l])=>`<button type="button" data-t="${k}" class="${k===state.view?"on":""}">${svg(IC[k])}<span>${l}</span></button>`).join("");
 document.body.appendChild(tabbar);
 tabbar.addEventListener("click",e=>{
  const b=e.target.closest("button[data-t]");if(!b)return;
  document.querySelector(`#nav button[data-k="${b.dataset.t}"]`)?.click();
  try{navigator.vibrate?.(8)}catch{}
 });

 onChange(()=>{
  if(bootLoad&&state.loaded){bootLoad=false;loader(-1)}
  syncTabs();renderRecent();schedulePaint();
 });
 renderRecent();updateMeter();prune();
}
