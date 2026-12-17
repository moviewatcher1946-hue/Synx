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
import {prefs,onPrefs,motionReduced} from "./preferences.js";
import {initExtras,track} from "./extras.js";

const bot=initAssistant();
initNav(bot.open);initFolders();initUploader();initPlayer();initPreview();initMotion();

// Reduce motion: the Settings choice ("on", "off", or follow the computer) decides whether the page's animations run.
// The class lives on <html>, and the stylesheet turns animations off while it is there.
function applyMotion(){document.documentElement.classList.toggle("reduce-motion",motionReduced())}
applyMotion();
onPrefs(applyMotion);
matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change",applyMotion);

// Delete on one file: move it to Trash, or delete it forever when it is already in Trash.
// Same API calls as the bulk Delete in files.js. It does not open the assistant.
async function deleteOne(f){
 if(state.demo)return say("Demo mode: nothing was changed.");
 const trash=state.view==="Trash";
 if(trash&&!confirm(`Delete "${f.name}.${f.ext}" forever? This cannot be undone.`))return;
 if(!trash&&prefs().confirmTrash&&!confirm(`Move "${f.name}.${f.ext}" to Trash?`))return;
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

// Opening a file (preview, play or download) is remembered for "Recently opened" on the dashboard.
const previewFile=f=>{if(state.demo)return say("Demo mode: previews use your own files.");track(f);openPreview(f)};
initExtras({open:previewFile});

initFiles({
 onDelete:deleteOne,
 onPreview:previewFile,
 onPlay:f=>{if(state.demo)return say("Demo mode: playback is disabled.");track(f);openPlayer(f)},
 onDownload:async f=>{
  if(state.demo)return say("Demo mode: downloads are disabled.");
  track(f);
  try{say(`Downloading ${f.name}`);
   await download(f,(p,i)=>say(`Downloading ${f.name}: ${Math.round(p*100)}%${i?.bps?`\u2003${fmtRate(i.bps)}${i.eta!=null?`\u2003${fmtEta(i.eta)} left`:""}`:""}`,false,true));
   say(`Saved ${f.name}.`)}
  catch(e){if(e.name==="AbortError")say("Download cancelled.");else say(e.message,true)}
 }
});

// Phones: double-tap a file to preview it. Desktop browsers send a "dblclick" for that, but phones do not,
// so the taps are counted here. Two taps on the same file within about a third of a second, close together, open it.
{
 let last=null;
 $("files").addEventListener("pointerup",e=>{
  if(e.pointerType!=="touch")return;
  if(e.target.closest("input,label,button,[data-more]"))return;
  const el=e.target.closest("[data-id]");if(!el)return;
  const id=String(el.dataset.id),now=performance.now(),x=e.clientX,y=e.clientY;
  if(last&&last.id===id&&now-last.t<350&&Math.hypot(x-last.x,y-last.y)<40){
   last=null;
   const f=[...state.files,...state.viewFiles].find(v=>String(v.id)===id);
   if(f)previewFile(f);
  }else last={id,t:now,x,y};
 });
}

$("logout").onclick=async()=>{try{await api.logout()}catch{}location.href="/login.html"};
onChange(()=>{
 renderStorage();renderFolders();renderFiles();
 $("demoBar").hidden=!state.demo;$("demoBar").innerHTML=state.locked?'Preview only. <a href="/login.html">Sign in</a> to connect and manage your Drive accounts.':"Demo mode: no backend found, so this shows sample data.";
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

// Continuous updates: refresh the dashboard while the tab is open and visible, at the interval chosen in Settings.
// Each refresh re-downloads the full file list for every drive, so the default is every 5 minutes.
// 0 means manual only. Skipped while you are renaming a drive, so the rename box is not wiped out.
let timer=null,refreshing=false;
async function refreshLive(){
 if(refreshing||document.visibilityState!=="visible"||state.demo||state.renaming)return;
 refreshing=true;
 try{await load()}finally{refreshing=false}
}
function scheduleRefresh(){
 if(timer)clearInterval(timer);
 const mins=prefs().refreshMinutes;
 timer=mins>0?setInterval(refreshLive,mins*60000):null;
}
scheduleRefresh();
onPrefs(scheduleRefresh);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refreshLive()});

// Starting up: load the drives. load() falls back to sample data when the server can't be reached,
// so this checks state.demo, not state.loaded. Only problems are shown; there is no startup banner.
Promise.resolve(load())
 .then(()=>{
  if(state.demo){
   if(state.locked)say("Sign in to see your drives.",true);
   else say("Couldn't reach your drives. Refresh the page to try again.",true);
  }
 })
 .catch(()=>say("Couldn't reach your drives. Refresh the page to try again.",true));

if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(e=>console.warn("Playback unavailable:",e));
