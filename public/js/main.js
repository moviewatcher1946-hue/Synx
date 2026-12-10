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
onChange(()=>{renderStorage();renderFolders();renderFiles();$("demoBar").hidden=!state.demo;$("demoBar").innerHTML=state.locked?'Preview only. <a href="/login.html">Sign in</a> to connect and manage your Drive accounts.':"Demo mode: no backend found, so this shows sample data."});
{const q=new URLSearchParams(location.search).get("connect");
 if(q==="ok")say("Google account connected.");else if(q)say(q,true);
 if(q)history.replaceState(null,"",location.pathname);}
load();
if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(e=>console.warn("Playback unavailable:",e));
