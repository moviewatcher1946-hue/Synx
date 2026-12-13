// Settings page controls. Each control saves at once; the status line confirms it. Nothing here calls Google directly.
import {prefs,setPref,resetPrefs,DEFAULTS} from "./preferences.js";

const $=id=>document.getElementById(id);
const status=(msg,kind)=>{const s=$("status");s.textContent=msg;s.className="status"+(kind?" "+kind:"")};
const label={0:"Manual only",1:"Every minute",5:"Every 5 minutes",15:"Every 15 minutes",30:"Every 30 minutes",60:"Every hour"};

// Refresh interval: segmented choice.
function paintRefresh(){
 const cur=prefs().refreshMinutes;
 document.querySelectorAll("[data-refresh]").forEach(b=>b.setAttribute("aria-checked",String(+b.dataset.refresh===cur)));
 $("refreshVal").textContent=label[cur]||"";
}
document.querySelectorAll("[data-refresh]").forEach(b=>b.addEventListener("click",()=>{
 try{setPref("refreshMinutes",+b.dataset.refresh);paintRefresh();status("Refresh schedule saved.","ok")}
 catch(e){status(e.message,"err")}
}));

// Confirm before Trash: switch.
function paintConfirm(){$("confirmTrash").setAttribute("aria-checked",String(prefs().confirmTrash))}
$("confirmTrash").addEventListener("click",()=>{
 setPref("confirmTrash",!prefs().confirmTrash);paintConfirm();status("Saved.","ok");
});

// Reset to defaults.
$("resetPrefs").addEventListener("click",()=>{
 if(!confirm("Reset all Synx settings in this browser to their defaults?"))return;
 resetPrefs();paintRefresh();paintConfirm();status("Settings reset to defaults.","ok");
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

paintRefresh();paintConfirm();
