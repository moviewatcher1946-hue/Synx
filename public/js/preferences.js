// Synx preferences. Stored in this browser only (localStorage), so each browser keeps its own choices.
// Every setting here changes something that the app really does. Nothing is listed that is not wired up.
const KEY="synx.prefs";
export const CHOICES={
 refreshMinutes:[0,1,5,15,30,60],
 defaultView:["grid","list"],
 sortFiles:["size","name","modified"],
 doubleClick:["preview","download","none"],
 sortDrives:["name","used","free"],
 warnAt:[70,80,90,95],
 reduceMotion:["system","on","off"],
 speedProfile:["gentle","balanced","fast"],
 uploadStrategy:["spread","priority"],
 pageSize:[100,300,1000]
};
export const DEFAULTS={
 // Dashboard
 refreshMinutes:5,            // 0 = manual only; otherwise the dashboard reloads your drives this often
 // Files
 defaultView:"grid",          // grid or list when a folder opens
 sortFiles:"size",            // biggest first, by name, or newest first
 doubleClick:"preview",       // what double-clicking a file does
 showPooled:true,             // show files split across drives
 pageSize:300,                // how many files the list draws at once
 // Safety
 confirmTrash:true,           // ask before moving a file to Trash
 confirmDownloadMany:true,    // ask before downloading a whole folder or drive
 // Drives
 sortDrives:"name",           // order the drive cards by name, space used, or space free
 warnStorage:true,            // mark a drive when it passes the warning level
 warnAt:90,                   // the warning level, as a percentage of the drive's space
 hiddenDrives:[],             // drive keys hidden from the dashboard (their files stay in your Drive)
 uploadStrategy:"spread",     // "spread" uses the drives with the most room; "priority" tries drives in the order below
 uploadOrder:[],              // drive keys, first is used first when uploadStrategy is "priority"
 // Performance
 reduceMotion:"system",       // "system" follows your computer's setting; "on" or "off" overrides it
 speedProfile:"balanced"      // "gentle" uses less bandwidth, "fast" uses more parallel transfers
};
let cache=null;
const listeners=new Set();
function read(){
 try{return {...DEFAULTS,...JSON.parse(localStorage.getItem(KEY)||"{}")}}catch{return {...DEFAULTS}}
}
export function prefs(){
 if(!cache)cache=read();
 return cache;
}
export function setPref(name,value){
 if(!(name in DEFAULTS))throw new Error("Unknown setting");
 if(CHOICES[name]&&!CHOICES[name].includes(value))throw new Error("Value not allowed");
 if(typeof DEFAULTS[name]==="boolean"&&typeof value!=="boolean")throw new Error("Value must be on or off");
 if((name==="hiddenDrives"||name==="uploadOrder")&&(!Array.isArray(value)||value.some(v=>typeof v!=="string")))throw new Error("Invalid drive list");
 cache={...prefs(),[name]:value};
 try{localStorage.setItem(KEY,JSON.stringify(cache))}catch{}
 listeners.forEach(fn=>fn(cache));
 return cache;
}
export function resetPrefs(){
 cache={...DEFAULTS};
 try{localStorage.removeItem(KEY)}catch{}
 listeners.forEach(fn=>fn(cache));
 return cache;
}
export function onPrefs(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
// Whether motion should be reduced right now, taking the Settings choice and the computer's setting into account.
export function motionReduced(){
 const p=prefs().reduceMotion;
 if(p==="on")return true;
 if(p==="off")return false;
 return matchMedia("(prefers-reduced-motion: reduce)").matches;
}
// Transfer tuning for the chosen speed profile. Read when the page loads, so a change applies after a reload.
export const SPEED={
 gentle:  {streams:{start:4,min:2,max:8},  chunkMiB:32,  writeMiB:2, stallMs:60000},
 balanced:{streams:{start:12,min:3,max:32},chunkMiB:128, writeMiB:4, stallMs:45000},
 fast:    {streams:{start:16,min:4,max:48},chunkMiB:128, writeMiB:8, stallMs:30000}
};
export function speed(){return SPEED[prefs().speedProfile]||SPEED.balanced}
