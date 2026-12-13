// Settings page controls. Every control is wired through data attributes:
//   <button data-seg="name" data-val="x">      one choice from a group (segmented control)
//   <button data-toggle="name" role="switch">  an on/off switch
// Each change saves straight away and shows a status line. Nothing here calls Google directly.
import {prefs,setPref,resetPrefs,CHOICES} from "./preferences.js";

const $=id=>document.getElementById(id);
const status=(msg,kind)=>{const s=$("status");s.textContent=msg;s.className="status"+(kind?" "+kind:"")};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function paintAll(){
 const p=prefs();
 document.querySelectorAll("[data-seg]").forEach(b=>b.setAttribute("aria-checked",String(String(p[b.dataset.seg])===b.dataset.val)));
 document.querySelectorAll("[data-toggle]").forEach(b=>b.setAttribute("aria-checked",String(!!p[b.dataset.toggle])));
 const refreshLabel={"0":"Manual only","1":"Every minute","5":"Every 5 minutes","15":"Every 15 minutes","30":"Every 30 minutes","60":"Every hour"};
 $("refreshVal").textContent=refreshLabel[String(p.refreshMinutes)]||"";
}

// A choice is a number when the setting's allowed values are numbers, otherwise text.
document.querySelectorAll("[data-seg]").forEach(b=>b.addEventListener("click",()=>{
 const name=b.dataset.seg;
 const allowed=CHOICES[name]||[];
 const value=typeof allowed[0]==="number"?+b.dataset.val:b.dataset.val;
 try{setPref(name,value);paintAll();status("Saved.","ok")}
 catch(e){status(e.message,"err")}
}));
document.querySelectorAll("[data-toggle]").forEach(b=>b.addEventListener("click",()=>{
 const name=b.dataset.toggle;
 try{setPref(name,!prefs()[name]);paintAll();status("Saved.","ok")}
 catch(e){status(e.message,"err")}
}));

// Drives: one list for showing or hiding, and one for the upload priority order.
let drives=[];
async function loadDrives(){
 try{
  const r=await fetch("/api/overview/quick",{credentials:"same-origin",cache:"no-store"});
  if(!r.ok)throw new Error("Could not load your drives.");
  const {accounts=[]}=await r.json();
  drives=accounts;
  renderShow();renderPriority();
 }catch(e){
  $("driveList").innerHTML=`<div class="desc" style="color:#F0989E;">${esc(e.message)}</div>`;
  $("priorityList").innerHTML=`<div class="desc" style="color:#F0989E;">${esc(e.message)}</div>`;
 }
}
function renderShow(){
 const box=$("driveList");
 if(!drives.length){box.innerHTML='<div class="desc">No drives connected yet. Connect one below.</div>';return}
 box.innerHTML=drives.map(a=>`<div class="drive-row" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:.8px solid #272727;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(a.n)}</span><button type="button" class="toggle" role="switch" data-drive="${esc(a.k)}" aria-label="Show ${esc(a.n)} on the dashboard"></button></div>`).join("");
 paintShow();
}
function paintShow(){
 const hidden=new Set(prefs().hiddenDrives||[]);
 document.querySelectorAll("[data-drive]").forEach(b=>b.setAttribute("aria-checked",String(!hidden.has(b.dataset.drive))));
}
$("driveList").addEventListener("click",e=>{
 const b=e.target.closest("[data-drive]");if(!b)return;
 const hidden=new Set(prefs().hiddenDrives||[]);
 const k=b.dataset.drive;
 hidden.has(k)?hidden.delete(k):hidden.add(k);
 try{setPref("hiddenDrives",[...hidden]);paintShow();status("Saved. Reload the dashboard to see the change.","ok")}
 catch(err){status(err.message,"err")}
});

// Priority order: the saved order first, then any drives not yet in it, in name order.
function orderedDrives(){
 const saved=prefs().uploadOrder||[];
 const rank=new Map(saved.map((k,i)=>[k,i]));
 return [...drives].sort((a,b)=>(rank.has(a.k)?rank.get(a.k):1e9)-(rank.has(b.k)?rank.get(b.k):1e9)||a.n.localeCompare(b.n));
}
function renderPriority(){
 const box=$("priorityList");
 if(!drives.length){box.innerHTML='<div class="desc">No drives connected yet.</div>';return}
 const L=orderedDrives();
 box.innerHTML=L.map((a,i)=>`<div class="drive-row" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:.8px solid #272727;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span style="color:#B3B3B3;margin-right:10px;">${i+1}.</span>${esc(a.n)}</span><span style="display:flex;gap:6px;flex:none;"><button type="button" class="btn" data-up="${esc(a.k)}" aria-label="Move ${esc(a.n)} up" ${i===0?"disabled":""}>↑</button><button type="button" class="btn" data-down="${esc(a.k)}" aria-label="Move ${esc(a.n)} down" ${i===L.length-1?"disabled":""}>↓</button></span></div>`).join("");
}
function saveOrder(keys){
 try{setPref("uploadOrder",keys);renderPriority();status("Priority order saved.","ok")}
 catch(err){status(err.message,"err")}
}
$("priorityList").addEventListener("click",e=>{
 const up=e.target.closest("[data-up]"),down=e.target.closest("[data-down]");
 if(!up&&!down)return;
 const keys=orderedDrives().map(a=>a.k);
 const k=(up||down).dataset[up?"up":"down"];
 const i=keys.indexOf(k),j=up?i-1:i+1;
 if(j<0||j>=keys.length)return;
 [keys[i],keys[j]]=[keys[j],keys[i]];
 saveOrder(keys);
});

// Reset to defaults.
$("resetPrefs").addEventListener("click",()=>{
 if(!confirm("Reset all Synx settings in this browser to their defaults?"))return;
 resetPrefs();paintAll();paintShow();renderPriority();status("Settings reset to defaults.","ok");
});

// Sign out (ends this browser's session; drives stay connected).
$("signOut").addEventListener("click",async()=>{
 $("signOut").disabled=true;status("Signing out…");
 try{await fetch("/api/logout",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:"{}"})}catch{}
 location.href="/login.html";
});

// Side navigation: jump to a section.
document.querySelectorAll("[data-jump]").forEach(b=>b.addEventListener("click",()=>{
 document.getElementById(b.dataset.jump)?.scrollIntoView({behavior:"smooth",block:"start"});
 document.querySelectorAll("[data-jump]").forEach(x=>x.classList.toggle("on",x===b));
}));

paintAll();
loadDrives();
