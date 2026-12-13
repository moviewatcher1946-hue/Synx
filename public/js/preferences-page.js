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

// Drives: one row per connected account. Hidden drives are kept in the preferences list.
async function loadDrives(){
 const box=$("driveList");
 try{
  const r=await fetch("/api/overview/quick",{credentials:"same-origin",cache:"no-store"});
  if(!r.ok)throw new Error("Could not load your drives.");
  const {accounts=[]}=await r.json();
  if(!accounts.length){box.innerHTML='<div class="desc">No drives connected yet. Connect one above.</div>';return}
  box.innerHTML=accounts.map(a=>`<div class="drive-row" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:.8px solid #272727;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(a.n)}</span><button type="button" class="toggle" role="switch" data-drive="${esc(a.k)}" aria-label="Show ${esc(a.n)} on the dashboard"></button></div>`).join("");
  paintDrives();
 }catch(e){box.innerHTML=`<div class="desc" style="color:#F0989E;">${esc(e.message)}</div>`}
}
function paintDrives(){
 const hidden=new Set(prefs().hiddenDrives||[]);
 document.querySelectorAll("[data-drive]").forEach(b=>b.setAttribute("aria-checked",String(!hidden.has(b.dataset.drive))));
}
$("driveList").addEventListener("click",e=>{
 const b=e.target.closest("[data-drive]");if(!b)return;
 const hidden=new Set(prefs().hiddenDrives||[]);
 const k=b.dataset.drive;
 hidden.has(k)?hidden.delete(k):hidden.add(k);
 try{setPref("hiddenDrives",[...hidden]);paintDrives();status("Saved. Reload the dashboard to see the change.","ok")}
 catch(err){status(err.message,"err")}
});

// Reset to defaults.
$("resetPrefs").addEventListener("click",()=>{
 if(!confirm("Reset all Synx settings in this browser to their defaults?"))return;
 resetPrefs();paintAll();paintDrives();status("Settings reset to defaults.","ok");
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
