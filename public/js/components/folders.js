import {$,esc,say,tween} from "../utils.js";import {state,emit,rename,setIcon} from "../state.js";import {views} from "./views.js";

// Shrink a picked image to a 96px square JPEG so it stays small enough to save.
async function toIcon(file){
 const url=URL.createObjectURL(file);
 try{
  const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=url});
  const S=96,c=document.createElement("canvas");c.width=c.height=S;const x=c.getContext("2d");
  const s=Math.max(S/img.width,S/img.height),w=img.width*s,h=img.height*s;
  x.drawImage(img,(S-w)/2,(S-h)/2,w,h);
  return c.toDataURL("image/jpeg",0.85);
 }finally{URL.revokeObjectURL(url)}
}

const shown=new Map(); // last numbers per account: rolling numbers start from here
const seen=new Map();  // last signature per account: changed folders get a highlight

// Drive health badge: Healthy under 70% full, Filling up under 90%, Nearly full above that.
const TONE={
 ok:"background:rgba(24,176,122,.22);color:#5fe3ac;border:1px solid rgba(24,176,122,.45)",
 warn:"background:rgba(253,186,92,.2);color:#FDBA5C;border:1px solid rgba(253,186,92,.45)",
 bad:"background:rgba(240,112,138,.22);color:#F0708A;border:1px solid rgba(240,112,138,.5)"
};
function health(pct){
 if(pct>=90)return {label:"Nearly full",tone:"bad"};
 if(pct>=70)return {label:"Filling up",tone:"warn"};
 return {label:"Healthy",tone:"ok"};
}
const badge=(h,pos)=>`<span style="${TONE[h.tone]};${pos};display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;z-index:5"><i style="width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor"></i>${h.label}</span>`;


// The ring: folders sit at equal angles around a circle. The front folder faces you.
let suppressClick=false;
const readRy=st=>parseFloat(st.style.getPropertyValue("--ry"))||0;
function setRing(st,n,ry,animate){
 const step=360/n;
 st.classList.toggle("drag",!animate);
 st.querySelectorAll(".folder").forEach((el,i)=>{
  // p = how far this folder is from the centre (0 = selected). Turning the picker changes p smoothly.
  const p=i+ry/step;const ap=Math.abs(p);
  let y;
  if(p>=0)y=p<1?p*190:190+(p-1)*TAB;      // below: the selected folder's body, then the tabs of the rest
  else y=p>-1?p*190:-190+(p+1)*TAB;       // above: same, mirrored
  const sc=1-Math.min(ap,3)*.04;
  el.style.transform=`translate3d(0,${y.toFixed(1)}px,${(-Math.min(ap,2)*12).toFixed(1)}px) scale(${sc.toFixed(3)})`;
  el.style.opacity=String(Math.max(0,1-Math.max(0,ap-2.2)*.6));
  el.style.zIndex=String(ap<1?100-Math.round(ap*10):Math.round(90-ap*3));
 });
}
const TAB=36; // how much of each stacked folder shows (its tab) in the drawer
// Put the selected folder at the front (no selection = first folder).
function layoutWheel(animate){
 const st=$("folders").querySelector(".stage");if(!st)return;
 // The drawer positions only apply on phones. On desktop, clear them so the cards sit in the normal grid.
 if(!matchMedia("(max-width:900px)").matches){st.querySelectorAll(".folder").forEach(el=>{el.style.transform="";el.style.opacity="";el.style.zIndex="";el.style.transitionDelay=""});return}
 const n=+st.dataset.n||1;if(n<2)return;
 const idx=Math.max(0,state.accounts.findIndex(a=>a.k===state.accF));
 setRing(st,n,-idx*(360/n),animate);
}

export function initFolders(){
 $("backF").onclick=()=>{state.accF=null;emit()};
 views("vF",false,v=>{state.listF=v;emit()});
 // Drag the ring to turn it; letting go snaps the nearest folder to the front and selects it.
 const host=$("folders");let drag=null;
 host.addEventListener("pointerdown",e=>{
  const st=host.querySelector(".stage");if(!st||+st.dataset.n<2||!matchMedia("(max-width:900px)").matches)return;
  drag={y:e.clientY,ry:readRy(st),moved:0,st,n:+st.dataset.n};st.classList.add("drag");
 });
 host.addEventListener("pointermove",e=>{
  if(!drag)return;const dy=e.clientY-drag.y;drag.moved=Math.max(drag.moved,Math.abs(dy));
  setRing(drag.st,drag.n,drag.ry+dy*0.35,false);
 });
 const release=()=>{
  if(!drag)return;const d=drag;drag=null;
  const step=360/d.n,snap=Math.round(readRy(d.st)/step),front=((-snap%d.n)+d.n)%d.n;
  setRing(d.st,d.n,snap*step,true);
  if(d.moved>6){
   suppressClick=true;const k=state.accounts[front]?.k;
   if(k&&state.accF!==k){state.accF=k;emit()}
  }
 };
 host.addEventListener("pointerup",release);
 host.addEventListener("pointercancel",release);
 $("folders").onclick=e=>{
  if(suppressClick){suppressClick=false;return}
 const ic=e.target.closest("[data-ic]");if(ic){$("folders").querySelector(`[data-file="${ic.dataset.ic}"]`)?.click();return}
  const ni=e.target.closest("[data-noic]");if(ni){setIcon(ni.dataset.noic,null).catch(err=>say(err.message,true));return}
  if(e.target.closest(".fedit"))return;
  const m=e.target.closest(".more");if(m){e.stopPropagation();state.renaming=state.renaming===m.dataset.r?null:m.dataset.r;return renderFolders()}
  const f=e.target.closest(".folder");if(!f||f.classList.contains("skel"))return;
  const next=state.accF===f.dataset.k?null:f.dataset.k;
  // Shared element: the opened folder morphs into the file list when the browser supports view transitions.
  const go=()=>{state.accF=next;emit()};
  if(document.startViewTransition)document.startViewTransition(go);else go();
  if(next&&!matchMedia("(max-width:900px)").matches)requestAnimationFrame(()=>$("filesSec").scrollIntoView({behavior:"smooth",block:"start"}));
 };
 $("folders").onchange=async e=>{
  const inp=e.target;if(!inp.dataset.file)return;
  const f=inp.files[0];inp.value="";if(!f)return;
  try{await setIcon(inp.dataset.file,await toIcon(f));say("Icon saved.")}
  catch(err){say(err.message||"Could not use that image.",true)}
 };
}

export function renderFolders(){
 const el=$("folders");el.className="folders"+(state.listF?" list":"");
 // Skeleton screens: show the folder shapes straight away, fill them in when the data arrives.
 if(!state.loaded){el.innerHTML=[0,1,2,3].map(i=>`<div class="folder glass skel" style="--i:${i}"></div>`).join("");return}

 const phone=matchMedia("(max-width:900px)").matches;
 if(!phone){
 const R=0; // drawer stack: positions are set in setRing
 el.innerHTML=`<div class="stage" data-n="${state.accounts.length}" data-r="${R}">`+state.accounts.map((a,i)=>{
  const lim=Math.round(a.limit||15),ed=state.renaming===a.k;
  const sig=`${a.u.toFixed(2)}|${a.cnt}|${a.icon?1:0}`;
  const changed=seen.has(a.k)&&seen.get(a.k)!==sig;seen.set(a.k,sig);
  const pct=Math.min(100,a.u/lim*100),h=health(pct);
  const info=ed
   ?`<div class="fedit"><input class="rn" value="${esc(a.n)}" maxlength="20" aria-label="Account name"><div class="frow"><button class="btn" data-ic="${esc(a.k)}">Choose icon</button>${a.icon?`<button class="btn" data-noic="${esc(a.k)}">Remove icon</button>`:""}<button class="btn go" data-done="1">Done</button></div><input type="file" accept="image/*" hidden data-file="${esc(a.k)}"></div>`
   :"";
  const sel=state.accF===a.k;
  return `<div class="folder glass ${sel?"sel":""} ${changed?"changed":""}" style="--c:${a.c};--i:${i};--n:${state.accounts.length};--R:${R}px;${sel?"view-transition-name:sel-folder":""}" data-k="${esc(a.k)}">`
   +(a.icon?`<img class="ficon" src="${esc(a.icon)}" alt="">`:"")
   +(a.cnt>0?`<span class="paper" aria-hidden="true"></span>`:"")
   +`<button class="more" data-r="${esc(a.k)}" aria-label="Edit ${esc(a.n)}">•••</button>`
   +badge(h,"position:absolute;top:8px;right:14px")
   +`<div class="use num"><b data-k="${esc(a.k)}" data-n="${a.u}" data-f="1"></b> of ${lim} GB<div class="ubar"><i style="--pw:${pct.toFixed(1)}%"></i></div></div>`
   +`<div class="fb"><span class="fnm">${esc(a.n)}</span><span class="cnt num"><b data-k="${esc(a.k)}" data-n="${a.cnt}" data-f="0"></b> ${a.cnt===1?"file":"files"}</span></div>`
   +info+`</div>`;
 }).join("")+"</div>";
 }else{
 const sr=state.accounts.map((a,i)=>{
  const lim=Math.round(a.limit||15),ed=state.renaming===a.k;
  const sig=`${a.u.toFixed(2)}|${a.cnt}|${a.icon?1:0}`;
  const changed=seen.has(a.k)&&seen.get(a.k)!==sig;seen.set(a.k,sig);
  const pct=Math.min(100,a.u/lim*100),h=health(pct);
  const info=ed
   ?`<div class="fedit"><input class="rn" value="${esc(a.n)}" maxlength="20" aria-label="Account name"><div class="frow"><button class="btn" data-ic="${esc(a.k)}">Choose icon</button>${a.icon?`<button class="btn" data-noic="${esc(a.k)}">Remove icon</button>`:""}<button class="btn go" data-done="1">Done</button></div><input type="file" accept="image/*" hidden data-file="${esc(a.k)}"></div>`
   :"";
  const sel=state.accF===a.k;
  const ico=a.icon?`<img class="dico img" src="${esc(a.icon)}" alt="">`:`<span class="dico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg></span>`;
  return `<div class="folder dcard ${sel?"sel":""} ${changed?"changed":""}" style="--c:${a.c};--i:${i};--pw:${pct.toFixed(1)}%;${sel?"view-transition-name:sel-folder":""}" data-k="${esc(a.k)}">`
   +`<div class="dhead">${ico}<button class="more" data-r="${esc(a.k)}" aria-label="Edit ${esc(a.n)}">•••</button></div>`
   +`<div class="dname">${esc(a.n)}</div>`
   +`<div class="dbar"><i></i></div>`
   +`<div class="dmeta num"><span><b data-k="${esc(a.k)}" data-n="${a.u}" data-f="1"></b> of ${lim} GB</span><span><b data-k="${esc(a.k)}" data-n="${a.cnt}" data-f="0"></b> ${a.cnt===1?"file":"files"}</span></div>`
   +`<div>${badge(h,"position:static")}</div>`
   +info+`</div>`;
 }).join("");
 el.innerHTML=sr;
 }
 // Rolling numbers: each figure rolls from its last value to the new one.
 el.querySelectorAll("b[data-n]").forEach(b=>{
  const to=+b.dataset.n,key=b.dataset.k+(b.dataset.f==="1"?":u":":c");
  const from=shown.has(key)?shown.get(key):0;shown.set(key,to);
  tween(b,to,from,b.dataset.f==="1"?v=>v.toFixed(1):v=>Math.round(v).toLocaleString());
 });
 layoutWheel(false);
 const r=el.querySelector(".rn");if(!r)return;
 r.focus();r.select();let done=false;
 const end=async ok=>{if(done)return;done=true;const k=state.renaming,v=r.value.trim();state.renaming=null;try{if(ok&&v)await rename(k,v)}catch(err){say(err.message,true)}finally{emit()}};
 r.onkeydown=e=>{if(e.key==="Enter")end(true);if(e.key==="Escape")end(false)};
 el.querySelector("[data-done]")?.addEventListener("click",()=>end(true));
}
