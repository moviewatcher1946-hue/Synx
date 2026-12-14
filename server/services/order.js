// Saved order of files inside each folder ("" is the root). Kept as JSON next to the accounts data file.
// Writes are queued one after another, so two quick drags cannot overwrite each other.
import fs from "node:fs/promises";import path from "node:path";import {cfg} from "../config.js";
const FILE=path.join(path.dirname(cfg.dataFile),"file-order.json");
let cache=null,queue=Promise.resolve();
async function load(){
 if(cache)return cache;
 try{cache=JSON.parse(await fs.readFile(FILE,"utf8"))}catch{cache={}}
 return cache;
}
export async function getOrder(folder){return (await load())[folder]||[]}
export function setOrder(folder,ids){
 const run=queue.then(async()=>{
  const all=await load();
  all[folder]=ids;
  const tmp=FILE+".tmp";
  await fs.mkdir(path.dirname(FILE),{recursive:true});
  await fs.writeFile(tmp,JSON.stringify(all),{mode:0o600});
  await fs.rename(tmp,FILE);
 });
 queue=run.catch(()=>{});
 return run;
}
