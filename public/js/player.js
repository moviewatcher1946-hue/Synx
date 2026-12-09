// Built-in player. Browsers play MP4/WebM/MOV (H.264) and common audio. MKV/AVI can't be played in a browser: download those.
import {$,say} from "./utils.js";
const MIME={mp4:"video/mp4",m4v:"video/mp4",mov:"video/quicktime",webm:"video/webm",ogv:"video/ogg",
 mp3:"audio/mpeg",m4a:"audio/mp4",aac:"audio/aac",wav:"audio/wav",ogg:"audio/ogg",opus:"audio/ogg",flac:"audio/flac"};
export const playable=ext=>!!MIME[String(ext||"").toLowerCase()];
const b64u=s=>btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
export function streamUrl(f){
 const parts=(f.parts||[{acc:f.acc,id:f.id,bytes:f.bytes}]).map(p=>({acc:p.acc,id:p.id,bytes:p.bytes}));
 return `/media/${encodeURIComponent(f.id)}?p=${b64u(JSON.stringify(parts))}&m=${encodeURIComponent(MIME[f.ext.toLowerCase()])}`;
}
let el,v;
export function initPlayer(){
 el=$("player");v=$("pv");
 $("plClose").onclick=()=>el.close();
 el.addEventListener("close",()=>{v.pause();v.removeAttribute("src");v.load()});
 $("plBack").onclick=()=>{v.currentTime=Math.max(0,v.currentTime-10)};
 $("plFwd").onclick=()=>{v.currentTime=Math.min(v.duration||Infinity,v.currentTime+10)};
 $("plRate").onchange=e=>{v.playbackRate=+e.target.value};
 v.addEventListener("error",()=>say("This file can't play in the browser. Download it instead.",true));
 el.addEventListener("keydown",e=>{
  if(["BUTTON","SELECT","INPUT"].includes(e.target.tagName))return;
  const k=e.key;
  if(k===" "){e.preventDefault();v.paused?v.play():v.pause()}
  else if(k==="ArrowLeft"){e.preventDefault();v.currentTime=Math.max(0,v.currentTime-10)}
  else if(k==="ArrowRight"){e.preventDefault();v.currentTime=Math.min(v.duration||Infinity,v.currentTime+10)}
  else if(k==="ArrowUp"){e.preventDefault();v.volume=Math.min(1,v.volume+.1)}
  else if(k==="ArrowDown"){e.preventDefault();v.volume=Math.max(0,v.volume-.1)}
  else if(k==="m"||k==="M")v.muted=!v.muted;
  else if(k==="f"||k==="F"){(document.fullscreenElement?document.exitFullscreen():v.requestFullscreen()).catch(()=>{})}
 });
}
export function openPlayer(f){
 if(!navigator.serviceWorker?.controller){
  say("Setting up playback. Reload the page once, then press Play again.");return;
 }
 $("plTitle").textContent=`${f.name}.${f.ext}`;
 const n=(f.parts||[]).length;
 $("plInfo").textContent=n>1?`Stitched from ${n} parts`:"Single file";
 v.playbackRate=+$("plRate").value;
 v.src=streamUrl(f);
 el.showModal();
 v.play().catch(()=>{});
}
