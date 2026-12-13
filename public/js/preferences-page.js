// Settings page controls. Every control is wired through data attributes:
//   <button data-seg="name" data-val="x">      one choice from a group (segmented control)
//   <button data-toggle="name" role="switch">  an on/off switch
// Each change saves straight away and shows a status line. Nothing here calls Google directly.
import {prefs,setPref,resetPrefs} from "./preferences.js";

const $=id=>document.getElementById(id);
const status=(msg,kind)=>{const s=$("status");s.textContent=msg;s.className="status"+(kind?" "+kind:"")};

function paintAll(){
 const p=prefs();
 document.querySelectorAll("[data-seg]").forEach(b=>b.setAttribute("aria-checked",String(String(p[b.dataset.seg])===b.dataset.val)));
 document.querySelectorAll("[data-toggle]").forEach(b=>b.setAttribute("aria-checked",String(!!p[b.dataset.toggle])));
 const refreshLabel={"0":"Manual only","1":"Every minute","5":"Every 5 minutes","15":"Every 15 minutes","30":"Every 30 minutes","60":"Every hour"};
 $("refreshVal").textContent=refreshLabel[String(p.refreshMinutes)]||"";
}

document.querySelectorAll("[data-seg]").forEach(b=>b.addEventListener("click",()=>{
 const name=b.dataset.seg;
 const value=name==="refreshMinutes"?+b.dataset.val:b.dataset.val;
 try{setPref(name,value);paintAll();status("Saved.","ok")}
 catch(e){status(e.message,"err")}
}));
document.querySelectorAll("[data-toggle]").forEach(b=>b.addEventListener("click",()=>{
 const name=b.dataset.toggle;
 try{setPref(name,!prefs()[name]);paintAll();status("Saved.","ok")}
 catch(e){status(e.message,"err")}
}));

// Reset to defaults.
$("resetPrefs").addEventListener("click",()=>{
 if(!confirm("Reset all Synx settings in this browser to their defaults?"))return;
 resetPrefs();paintAll();status("Settings reset to defaults.","ok");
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
