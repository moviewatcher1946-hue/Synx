// Synx preferences. Stored in this browser only (localStorage), so each browser keeps its own choices.
// Every setting here changes something that the app really does. Nothing is listed that is not wired up.
const KEY="synx.prefs";
export const CHOICES={
 refreshMinutes:[0,1,5,15,30,60],
 defaultView:["grid","list"],
 sortFiles:["size","name","modified"],
 doubleClick:["preview","download","none"],
 sortDrives:["name","used","free"]
};
export const DEFAULTS={
 // Dashboard
 refreshMinutes:5,            // 0 = manual only; otherwise the dashboard reloads your drives this often
 // Files
 defaultView:"grid",          // grid or list when a folder opens
 sortFiles:"size",            // biggest first, by name, or newest first
 doubleClick:"preview",       // what double-clicking a file does
 showPooled:true,             // show files split across drives
 // Safety
 confirmTrash:true,           // ask before moving a file to Trash
 confirmDownloadMany:true,    // ask before downloading a whole folder or drive
 // Drives
 sortDrives:"name",           // order the drive cards by name, space used, or space free
 warnStorage:true             // show a warning when a drive is nearly full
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
