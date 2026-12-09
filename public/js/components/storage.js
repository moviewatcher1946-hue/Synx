import {$} from "../utils.js";import {state} from "../state.js";
export function renderStorage(){
 const cap=state.accounts.reduce((s,a)=>s+(a.limit||15),0)||1;
 const used=state.accounts.reduce((s,a)=>s+(a.u||0),0);      // what Drive reports as used, per drive
 const types=state.types.map(x=>({...x}));
 const other=Math.max(0,used-types.reduce((s,x)=>s+x.u,0));  // usage Drive counts that is not in a file type
 const o=types.find(x=>x.n==="Other");
 if(o)o.u+=other;else types.push({n:"Other",c:"#2EC4A0",u:other});
 $("stTxt").textContent=state.accounts.length?`${used.toFixed(1)} GB of ${Math.round(cap)} GB`:"No accounts";
 $("seg").innerHTML=types.map(x=>`<i style="width:${x.u/cap*100}%;--c:${x.c}"></i>`).join("");
 $("legend").innerHTML=types.map(x=>`<span><b style="--c:${x.c}"></b>${x.n}<em>${used?Math.round(x.u/used*100):0}%</em></span>`).join("");
}
