import {$,say,fmtRate,fmtEta} from "./utils.js";
import {state,load,loadView,onChange,removeFile} from "./state.js";
import {api} from "./api.js";
import {download} from "./drive.js";
import {renderStorage} from "./components/storage.js";
import {initNav} from "./components/nav.js";
import {initFolders,renderFolders} from "./components/folders.js";
import {initFiles,renderFiles} from "./components/files.js";
import {initUploader} from "./components/uploader.js";
import {initAssistant} from "./components/assistant.js";
import {initPlayer,openPlayer} from "./player.js";
import {openPreview,initPreview} from "./preview.js";
import {initMotion} from "./motion.js";

const bot=initAssistant();
initNav(bot.open);initFolders();initUploader();initPlayer();initPreview();initMotion();

// Status banner: startup diagnostics. Shows each step (checking drives, counting drives, scanning files) with a live bar.
let banner=null,booting=false;
function ensureBanner(){
 if(banner)return banner;
 banner=document.createElement("div");
 banner.id="statusBanner";
 banner.setAttribute("role","status");
 banner.style.cssText="position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:70;display:flex;flex-direction:column;gap:8px;min-width:280px;padding:12px 16px 14px;border-radius:16px;font-size:14px;background:rgba(14,14,20,.94);border:1px solid rgba(123,104,238,.45);box-shadow:0 14px 40px rgba(0,0,0,.5),0 0 30px rgba(123,104,238,.18);color:#e8e8ee;max-width:calc(100% - 32px)";
 banner.innerHTML='<div style="display:flex;align-items:center;gap:10px"><span class="sb-dot" style="width:9px;height:9px;border-radius:50%;background:#18B07A;box-shadow:0 0 10px #18B07A;flex:none"></span><span class="sb-text" style="font-weight:600"></span></div><div style="height:6px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden"><i class="sb-bar" style="display:block;height:100%;width:35%;border-radius:inherit;background:linear-gradient(90deg,#1FD08A,#7B68EE,#FDBA5C);animation:sbslide 1.2s ease-in-out infinite"></i></div>';
 const st=document.createElement("style");
 st.textContent="@keyframes sbslide{0%{transform:translateX(-100%)}100%{transform:translateX(320%)}}";
 document.head.appendChild(st);
 document.body.appendChild(banner);
 return banner;
}
function showBanner(text,isErr){
 const b=ensureBanner();
 b.querySelector(".sb-text").textContent=text;
 b.querySelector(".sb-dot").style.background=isErr?"#F0708A":"#18B07A";
 b.querySelector(".sb-dot").style.boxShadow=`0 0 10px ${isErr?"#F0708A":"#18B07A"}`;
 b.querySelector(".sb-bar").hidden=!!isErr;
 b.hidden=false;
}
function hideBanner(){if(banner)banner.hidden=true}

// Delete on one file: move it to Trash, or delete it forever when it is already in Trash.
// Same API calls as the bulk Delete in files.js. It does not open the assistant.
async function deleteOne(f){
 if(state.demo)return say("Demo mode: nothing was changed.");
 const trash=state.view==="Trash";
 if(trash&&!confirm(`Delete "${f.name}.${f.ext}" forever? This cannot be undone.`))return;
 const parts=(f.parts||[{acc:f.acc,id:f.id}]).map(p=>({acc:p.acc,id:p.id}));
 say(trash?"Deleting forever…":"Moving to Trash…");
 try{
  if(trash)await api.remove(parts);
  else await api.setTrashed(parts,true);
  say(trash?`Deleted ${f.name} forever.`:`Moved to Trash: ${f.name}.`);
 }catch(e){say(e.message,true)}
 state.selected=new Set([...state.selected].filter(id=>id!==f.id));
 await load();
 if(state.view==="Shared"||state.view==="Trash")await loadView(state.view);
}

initFiles({
 onDelete:deleteOne,
 onPreview:f=>{if(state.demo)return say("Demo mode: previews use your own files.");openPreview(f)},
 onPlay:f=>{if(state.demo)return say("Demo mode: playback is disabled.");openPlayer(f)},
 onDownload:async f=>{
  if(state.demo)return say("Demo mode: downloads are disabled.");
  try{say(`Downloading ${f.name}`);
   await download(f,(p,i)=>say(`Downloading ${f.name}: ${Math.round(p*100)}%${i?.bps?`\u2003${fmtRate(i.bps)}${i.eta!=null?`\u2003${fmtEta(i.eta)} left`:""}`:""}`,false,true));
   say(`Saved ${f.name}.`)}
  catch(e){if(e.name==="AbortError")say("Download cancelled.");else say(e.message,true)}
 }
});
$("logout").onclick=async()=>{try{await api.logout()}catch{}location.href="/login.html"};
onChange(()=>{
 renderStorage();renderFolders();renderFiles();
 $("demoBar").hidden=!state.demo;$("demoBar").innerHTML=state.locked?'Preview only. <a href="/login.html">Sign in</a> to connect and manage your Drive accounts.':"Demo mode: no backend found, so this shows sample data.";
 // Startup diagnostics: report progress while the banner is up.
 if(booting&&!state.demo){
  const n=state.accounts.length;
  if(n&&!state.files.length)showBanner(`Found ${n} drive${n===1?"":"s"}. Scanning files…`);
  else if(n)showBanner(`Checked ${n} drive${n===1?"":"s"} · ${state.files.length.toLocaleString()} files indexed`);
 }
});
{const q=new URLSearchParams(location.search).get("connect");
 if(q==="ok")say("Google account connected.");else if(q)say(q,true);
 if(q)history.replaceState(null,"",location.pathname);}

// Keyboard shortcuts: "/" jumps to search (not while typing), Esc closes the top layer and clears the selection.
addEventListener("keydown",e=>{
 const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||"")||document.activeElement?.isContentEditable;
 if(e.key==="/"&&!typing&&!e.ctrlKey&&!e.metaKey){e.preventDefault();$("q")?.focus();return}
 if(e.key==="Escape"){
  const pv=$("pvm");if(pv&&!pv.hidden){pv.querySelector("#pvClose")?.click();return}
  if(state.selected.size){state.selected=new Set();state.pendingBulk=null;renderFiles();return}
 }
});

// Continuous updates: refresh the dashboard every 30 seconds while the tab is open and visible.
// Skipped while you are renaming a drive, so the rename box is not wiped out.
const REFRESH_MS=30000;
let refreshing=false;
async function refreshLive(){
 if(refreshing||document.visibilityState!=="visible"||state.demo||state.renaming)return;
 refreshing=true;
 try{await load()}finally{refreshing=false}
}
setInterval(refreshLive,REFRESH_MS);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refreshLive()});

// Starting up: check the drives. load() falls back to sample data when the server can't be reached,
// so the banner checks state.demo, not state.loaded.
booting=true;
showBanner("Starting Synx… checking your drives");
Promise.resolve(load())
 .then(()=>{
  booting=false;
  if(!state.demo){
   const n=state.accounts.length;
   showBanner(`All set · ${n} drive${n===1?"":"s"} · ${state.files.length.toLocaleString()} files indexed`);
   setTimeout(hideBanner,2500);
  }
  else if(state.locked)showBanner("Sign in to see your drives.",true);
  else showBanner("Couldn't reach your drives. Refresh the page to try again.",true);
 })
 .catch(()=>{booting=false;showBanner("Couldn't reach your drives. Refresh the page to try again.",true)});

if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(e=>console.warn("Playback unavailable:",e));
