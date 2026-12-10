import {$} from "../utils.js";import {state} from "../state.js";
// Storage bar: one green bar showing how much of all drives is used. It turns red at 80% or more. No categories.
export function renderStorage(){
 const cap=state.accounts.reduce((s,a)=>s+(a.limit||15),0)||1;
 const used=state.accounts.reduce((s,a)=>s+(a.u||0),0);
 const pct=Math.min(100,used/cap*100);
 const color=pct>=80?"#F0708A":"#18B07A";
 $("stTxt").textContent=state.accounts.length?`${used.toFixed(1)} GB of ${Math.round(cap)} GB · ${Math.round(pct)}%`:"No accounts";
 $("seg").innerHTML=`<i style="width:${pct.toFixed(1)}%;--c:${color}"></i>`;
 $("legend").innerHTML="";
}
