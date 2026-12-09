import {$,esc} from "../utils.js";import {state,nm,removeFile} from "../state.js";import {api} from "../api.js";
export function initAssistant(){
 const log=$("log");
 const open=o=>{$("assist").classList.toggle("open",o);document.body.classList.toggle("chat-open",o)};
 $("fab").onclick=()=>{open(true);$("p").focus()};
 addEventListener("keydown",e=>{if(e.key==="Escape")open(false)});

 // Only ONE answer is on screen at a time. Your own messages are never shown, and each new reply replaces the last.
 const show=(...nodes)=>log.replaceChildren(...nodes);
 const msg=(h,c="msg ai")=>{const d=document.createElement("div");d.className=c;d.innerHTML=h;return d};
 let seq=0; // newest request wins, so an older slow reply cannot overwrite a newer one

 function ask(f){
  const c=document.createElement("div");c.className="confirm";
  c.innerHTML=`<div>Delete <b>${esc(f.name)}.${esc(f.ext)}</b> (${esc(f.size)}) from ${esc(nm(f.acc))}?</div><div class="bt"><button class="btn red">Delete</button><button class="btn ghost">Cancel</button></div>`;
  const [y,n]=c.querySelectorAll("button");
  y.onclick=async()=>{y.disabled=n.disabled=true;try{await removeFile(f);show(msg(`Deleted ${esc(f.name)}.${esc(f.ext)}.`))}catch(e){show(msg(esc(e.message)))}};
  n.onclick=()=>show(msg("Cancelled. Nothing was deleted."));
  return c;
 }
 function demoReply(t){
  const hit=state.files.find(f=>t.toLowerCase().split(/\s+/).some(w=>w.length>2&&f.name.toLowerCase().includes(w)));
  if(hit)show(msg(`Found ${esc(hit.name)}.${esc(hit.ext)} in ${esc(nm(hit.acc))}, ${esc(hit.size)}. Want me to delete it?`),ask(hit));
  else show(msg("Your largest files are the wedding video, the laptop backup, and the camera roll export."));
 }

 $("close").onclick=()=>open(false);
 $("chat").onsubmit=async e=>{
  e.preventDefault();const t=$("p").value.trim();if(!t)return;$("p").value="";
  const my=++seq;
  show(msg("Thinking…"));
  if(state.demo)return setTimeout(()=>{if(my===seq)demoReply(t)},350);
  try{
   const r=await api.assistant(t);if(my!==seq)return;
   const nodes=[msg(esc(r.reply))];
   const f=r.deleteId&&state.files.find(x=>x.id===r.deleteId);if(f)nodes.push(ask(f)); // always confirmed by you
   show(...nodes);
  }catch(err){if(my===seq)show(msg(esc(err.message)))}
 };
 return {open,ask};
}
