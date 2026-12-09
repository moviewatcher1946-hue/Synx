import {$,svg} from "../utils.js";import {IC} from "../config.js";import {state,emit,loadView} from "../state.js";
export function initNav(openAssistant){
 $("nav").innerHTML=Object.keys(IC).map(k=>`<button class="${k===state.view?"on":""}" data-k="${k}">${svg(IC[k])}${k}</button>`).join("");
 $("nav").onclick=async e=>{
  const b=e.target.closest("button");if(!b)return;
  const k=b.dataset.k;
  if(k==="Assistant")return openAssistant(true);
  state.view=k;state.selected=new Set();state.pendingBulk=null;
  [...$("nav").children].forEach(x=>x.classList.toggle("on",x===b));
  emit();
  if(k==="Shared"||k==="Trash")await loadView(k);
 };
}
