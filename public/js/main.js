import {$,say,fmtRate,fmtEta} from "./utils.js";
import {state,load,onChange,removeFile} from "./state.js";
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
initFiles({
 onDelete:f=>{bot.open(true);bot.ask(f)},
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
