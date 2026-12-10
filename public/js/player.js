// Built-in player. Browsers play MP4/WebM/MOV (H.264) and common audio. MKV/AVI can't be played in a browser: download those.
// Video streams through the service worker (/media/...), so playback starts without downloading the file first.
import {$,say} from "./utils.js";
const MIME={mp4:"video/mp4",m4v:"video/mp4",mov:"video/quicktime",webm:"video/webm",ogv:"video/ogg",
 mp3:"audio/mpeg",m4a:"audio/mp4",aac:"audio/aac",wav:"audio/wav",ogg:"audio/ogg",opus:"audio/ogg",flac:"audio/flac"};
export const playable=ext=>!!MIME[String(ext||"").toLowerCase()];
const b64u=s=>btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
export function streamUrl(f){
 const parts=(f.parts||[{acc:f.acc,id:f.id,bytes:f.bytes}]).map(p=>({acc:p.acc,id:p.id,bytes:p.bytes}));
 return `/media/${encodeURIComponent(f.id)}?p=${b64u(JSON.stringify(parts))}&m=${encodeURIComponent(MIME[f.ext.toLowerCase()])}`;
}

const ICON={
 play:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
 pause:'<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.5" height="14" rx="1.2"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.2"/></svg>',
 back:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
 fwd:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>',
 fs:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};
const fmt=s=>{if(!isFinite(s)||s<0)s=0;s=Math.floor(s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=String(s%60).padStart(2,"0");return h?`${h}:${String(m).padStart(2,"0")}:${x}`:`${m}:${x}`};

let el,v,stage,seek,spin,big,ctrlTimer=0,fileKey=null,saveT=0,dragging=false;
const POS="synx.pos.";
const savePos=()=>{if(!fileKey||!v.duration)return;try{if(v.currentTime>5&&v.currentTime<v.duration*.95)localStorage.setItem(POS+fileKey,String(Math.floor(v.currentTime)));else localStorage.removeItem(POS+fileKey)}catch{}};
const loadPos=()=>{try{return +localStorage.getItem(POS+fileKey)||0}catch{return 0}};

function showControls(){
 stage.classList.remove("idle");clearTimeout(ctrlTimer);
 if(!v.paused)ctrlTimer=setTimeout(()=>stage.classList.add("idle"),2500);
}
function paint(){
 const playing=!v.paused&&!v.ended;
 stage.classList.toggle("paused",!playing);
 const label=playing?"Pause":"Play";
 $("plPlay").innerHTML=playing?ICON.pause:ICON.play;$("plPlay").setAttribute("aria-label",label);
 big.innerHTML=playing?ICON.pause:ICON.play;big.setAttribute("aria-label",label);
 $("plTime").textContent=`${fmt(v.currentTime)} / ${fmt(v.duration)}`;
 if(!dragging&&v.duration){seek.value=Math.round(v.currentTime/v.duration*1000);}
 seek.style.setProperty("--fill",(v.duration?v.currentTime/v.duration*100:0)+"%");
 const b=v.buffered;let end=0;for(let i=0;i<b.length;i++)if(b.start(i)<=v.currentTime+1)end=Math.max(end,b.end(i));
 seek.parentElement.style.setProperty("--buf",(v.duration?Math.min(100,end/v.duration*100):0)+"%");
}
const toggle=()=>{v.paused||v.ended?v.play().catch(()=>{}):v.pause()};
const jump=d=>{v.currentTime=Math.max(0,Math.min(v.duration||Infinity,v.currentTime+d))};

export function initPlayer(){
 el=$("player");v=$("pv");stage=$("plStage");seek=$("plSeek");spin=$("plSpin");big=$("plBig");
 $("plPlay").innerHTML=ICON.play;$("plBack").innerHTML=ICON.back+"<span>10</span>";$("plFwd").innerHTML=ICON.fwd+"<span>10</span>";
 $("plFs").innerHTML=ICON.fs;
 $("plClose").onclick=()=>el.close();
 el.addEventListener("close",()=>{savePos();v.pause();v.removeAttribute("src");v.load();stage.classList.remove("paused","idle");fileKey=null});
 $("plPlay").onclick=toggle;big.onclick=toggle;v.onclick=toggle;
 $("plBack").onclick=()=>jump(-10);$("plFwd").onclick=()=>jump(10);
 $("plRate").onchange=e=>{v.playbackRate=+e.target.value};
 $("plVol").oninput=e=>{v.volume=+e.target.value;v.muted=v.volume===0};
 $("plFs").onclick=()=>{(document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen()).catch(()=>{})};
 seek.addEventListener("pointerdown",()=>dragging=true);
 addEventListener("pointerup",()=>{if(dragging){dragging=false;if(v.duration)v.currentTime=seek.value/1000*v.duration}});
 seek.addEventListener("input",()=>{if(v.duration){$("plTime").textContent=`${fmt(seek.value/1000*v.duration)} / ${fmt(v.duration)}`;seek.style.setProperty("--fill",seek.value/10+"%")}});
 seek.addEventListener("change",()=>{if(v.duration)v.currentTime=seek.value/1000*v.duration});
 for(const ev of ["play","pause","ended","timeupdate","durationchange","progress","seeked","volumechange"])v.addEventListener(ev,paint);
 v.addEventListener("play",showControls);            // arm the auto-hide when playback really starts
 v.addEventListener("pause",()=>{clearTimeout(ctrlTimer);stage.classList.remove("idle")});
 v.addEventListener("timeupdate",()=>{const t=Date.now();if(t-saveT>5000){saveT=t;savePos()}});
 v.addEventListener("waiting",()=>spin.hidden=false);
 v.addEventListener("playing",()=>spin.hidden=true);
 v.addEventListener("canplay",()=>spin.hidden=true);
 v.addEventListener("error",()=>{
  spin.hidden=true;
  const c=v.error?.code;
  const msg=c===4?"This format can't play in the browser. Download it instead."
   :c===2?"The connection dropped while streaming. Press Play to resume."
   :"This file couldn't be played. Download it instead.";
  $("plInfo").textContent=msg;$("plInfo").classList.add("err");
 });
 for(const ev of ["mousemove","pointermove","keydown","touchstart"])stage.addEventListener(ev,showControls);
 stage.addEventListener("mouseleave",()=>{if(!v.paused)stage.classList.add("idle")});
 el.addEventListener("keydown",e=>{
  if(["BUTTON","SELECT","INPUT"].includes(e.target.tagName)&&!(e.target===seek))return;
  const k=e.key;
  if(k===" "){e.preventDefault();toggle()}
  else if(k==="ArrowLeft"){e.preventDefault();jump(-10)}
  else if(k==="ArrowRight"){e.preventDefault();jump(10)}
  else if(k==="ArrowUp"){e.preventDefault();v.volume=Math.min(1,v.volume+.1)}
  else if(k==="ArrowDown"){e.preventDefault();v.volume=Math.max(0,v.volume-.1)}
  else if(k==="m"||k==="M")v.muted=!v.muted;
  else if(k==="f"||k==="F")$("plFs").click();
 });
}

// The page's service worker has to control the page before /media can be served. On the first visit it may still be
// starting, so wait for it instead of asking the user to reload.
async function swReady(){
 if(navigator.serviceWorker?.controller)return true;
 if(!("serviceWorker" in navigator))return false;
 return new Promise(res=>{
  const t=setTimeout(()=>res(false),4000);
  navigator.serviceWorker.addEventListener("controllerchange",()=>{clearTimeout(t);res(true)},{once:true});
 });
}

export async function openPlayer(f){
 $("plTitle").textContent=`${f.name}.${f.ext}`;
 const n=(f.parts||[]).length;
 $("plInfo").classList.remove("err");
 $("plInfo").textContent=n>1?`Stitched from ${n} parts`:"Single file";
 fileKey=f.id;
 v.playbackRate=+$("plRate").value;v.volume=+$("plVol").value;
 spin.hidden=false;
 if(!el.open)el.showModal();
 // Only set the source once the service worker controls the page; otherwise the first request fails.
 const ok=await swReady();
 if(!ok){spin.hidden=true;$("plInfo").textContent="Playback is still starting. Close and press Play again in a moment.";$("plInfo").classList.add("err");return}
 v.addEventListener("loadedmetadata",function resume(){
  v.removeEventListener("loadedmetadata",resume);
  const at=loadPos();if(at>5&&at<(v.duration||0)*.95){v.currentTime=at;$("plInfo").textContent=`Resumed at ${fmt(at)}`}
 });
 v.src=streamUrl(f);
 v.play().catch(()=>{});
 showControls();paint();
}
