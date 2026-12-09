// Replays the card entrance only when the list itself changes (new view, search, upload), not on every selection click.
import {$} from "./utils.js";
export const calm=matchMedia("(prefers-reduced-motion: reduce)").matches;
export function initMotion(){
 if(calm)return;
 ripples();
 const el=$("files");let sig="",t=0;
 new MutationObserver(()=>{
  const s=el.textContent;if(s===sig)return;sig=s;
  [...el.children].slice(0,16).forEach((c,i)=>c.style.setProperty("--i",i));
  el.classList.add("enter");clearTimeout(t);t=setTimeout(()=>el.classList.remove("enter"),900);
 }).observe(el,{childList:true});
}

// Click ripple that starts exactly where the pointer touched (same "origin awareness" as the upload menu).
function ripples(){
 document.addEventListener("pointerdown",e=>{
  const t=e.target.closest?.(".btn,.tab");if(!t||t.disabled)return;
  const r=t.getBoundingClientRect(),s=document.createElement("span");
  s.className="ripple";s.style.left=(e.clientX-r.left)+"px";s.style.top=(e.clientY-r.top)+"px";
  s.style.setProperty("--s",Math.max(r.width,r.height)*2.2/10);
  t.appendChild(s);s.addEventListener("animationend",()=>s.remove());
 });
}
