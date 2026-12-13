// Synx preferences. Stored in this browser only (localStorage), so each browser keeps its own choices.
// Every setting here changes something that the app really does. Nothing is listed that is not wired up.
const KEY="synx.prefs";
export const DEFAULTS={
 refreshMinutes:5,      // 0 = manual only; otherwise the dashboard reloads your drives this often
 confirmTrash:true      // ask before moving a file to Trash
};
const LIMITS={refreshMinutes:[0,1,5,15,30,60]};
let cache=null;
function read(){
 try{return {...DEFAULTS,...JSON.parse(localStorage.getItem(KEY)||"{}")}}catch{return {...DEFAULTS}}
}
export function prefs(){
 if(!cache)cache=read();
 return cache;
}
export function setPref(name,value){
 if(!(name in DEFAULTS))throw new Error("Unknown setting");
 if(LIMITS[name]&&!LIMITS[name].includes(value))throw new Error("Value not allowed");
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
const listeners=new Set();
export function onPrefs(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
