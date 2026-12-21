// Hidden items: folders and files you hide from Synx, the library, and the player. They show again only after your PIN unlocks them.
// Stored in Postgres when DATABASE_URL is set (kept across redeploys). Otherwise in a local file.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {cfg} from "../config.js";

const useDb=()=>!!process.env.DATABASE_URL;
let pool=null;
async function db(){
 if(pool)return pool;
 const {default:pg}=await import("pg");
 pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DB_SSL==="true"?{rejectUnauthorized:true}:false,max:3});
 await pool.query(`create table if not exists hidden_items(
   account text not null, item_id text not null, kind text not null, name text,
   primary key(account, item_id))`);
 await pool.query(`create table if not exists hidden_settings(k text primary key, v text not null)`);
 return pool;
}

const FILE=path.join(path.dirname(cfg.dataFile),"hidden.json");
let mem=null,chain=Promise.resolve();
async function load(){if(!mem)mem=await fs.readFile(FILE,"utf8").then(JSON.parse,()=>({items:[],settings:{}}));return mem}
const save=()=>{chain=chain.then(async()=>{await fs.mkdir(path.dirname(FILE),{recursive:true});await fs.writeFile(FILE+".tmp",JSON.stringify(mem),{mode:0o600});await fs.rename(FILE+".tmp",FILE)});return chain};

// ---- PIN ----
const hashPin=(pin,salt)=>crypto.scryptSync(pin,salt,32).toString("hex");

async function getSetting(k){
 if(useDb()){const {rows}=await (await db()).query("select v from hidden_settings where k=$1",[k]);return rows[0]?.v||null}
 return (await load()).settings[k]||null;
}
async function setSetting(k,v){
 if(useDb()){await (await db()).query("insert into hidden_settings(k,v) values($1,$2) on conflict(k) do update set v=excluded.v",[k,v]);return}
 (await load()).settings[k]=v;await save();
}
export async function hasPin(){return !!(await getSetting("pin"))}
export async function setPin(pin){
 const salt=crypto.randomBytes(16).toString("hex");
 await setSetting("pin",`${salt}:${hashPin(pin,salt)}`);
}
export async function checkPin(pin){
 const v=await getSetting("pin");
 if(!v)return false;
 const [salt,h]=v.split(":");
 const a=Buffer.from(hashPin(pin,salt),"hex"),b=Buffer.from(h,"hex");
 return a.length===b.length&&crypto.timingSafeEqual(a,b);
}

// ---- Unlock (15 minutes, kept in a signed cookie) ----
const UNLOCK_MS=15*60*1000;
const sigOf=exp=>crypto.createHmac("sha256",cfg.secret).update("unlock."+exp).digest("base64url");
export function isUnlocked(req){
 const c=(req.headers.cookie||"").split(";").map(s=>s.trim()).find(s=>s.startsWith("synx_unlock="));
 if(!c)return false;
 const [exp,sig]=decodeURIComponent(c.slice(12)).split(".");
 if(!exp||!sig||Number(exp)<Date.now())return false;
 const good=sigOf(exp);
 return sig.length===good.length&&crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(good));
}
export function setUnlockCookie(res){
 const exp=Date.now()+UNLOCK_MS;
 const secure=cfg.origin.startsWith("https")?"; Secure":"";
 res.append("Set-Cookie",`synx_unlock=${encodeURIComponent(`${exp}.${sigOf(exp)}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${UNLOCK_MS/1000}${secure}`);
}
export function clearUnlockCookie(res){
 res.append("Set-Cookie","synx_unlock=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
}
export const requireUnlock=(req,res,next)=>isUnlocked(req)?next():res.status(423).json({error:"Hidden items are locked. Enter your PIN."});

// ---- Hidden list (per drive) ----
export async function listHidden(account){
 if(useDb()){const {rows}=await (await db()).query("select item_id as id, kind, name from hidden_items where account=$1 order by name",[account]);return rows}
 return (await load()).items.filter(i=>i.account===account).map(i=>({id:i.item_id,kind:i.kind,name:i.name}));
}
export async function hide(account,itemId,kind,name){
 if(useDb()){await (await db()).query("insert into hidden_items(account,item_id,kind,name) values($1,$2,$3,$4) on conflict(account,item_id) do nothing",[account,itemId,kind,name]);return}
 const m=await load();
 if(!m.items.some(i=>i.account===account&&i.item_id===itemId))m.items.push({account,item_id:itemId,kind,name});
 await save();
}
export async function unhide(account,itemId){
 if(useDb()){await (await db()).query("delete from hidden_items where account=$1 and item_id=$2",[account,itemId]);return}
 const m=await load();
 m.items=m.items.filter(i=>!(i.account===account&&i.item_id===itemId));
 await save();
}

// Tells whether a file or folder is hidden, either itself or inside a hidden folder.
// Folder layout comes from Drive and is kept for one minute, so most requests cost no Drive call.
const layoutCache=new Map(); // account -> {at, parents: Map(id -> parent ids)}
export async function hiddenResolver(account,a,G){
 const ids=new Set((await listHidden(account)).map(i=>i.id));
 if(!ids.size)return ()=>false;
 let c=layoutCache.get(account);
 if(!c||Date.now()-c.at>60000){
  const folders=await G.listQ(a,"trashed=false and mimeType='application/vnd.google-apps.folder' and 'me' in owners","id,parents");
  c={at:Date.now(),parents:new Map(folders.map(f=>[f.id,f.parents||[]]))};
  layoutCache.set(account,c);
 }
 return (id,parents=[])=>{
  if(ids.has(id))return true;
  const seen=new Set(),stack=[...parents];
  while(stack.length){
   const p=stack.pop();
   if(seen.has(p))continue;
   seen.add(p);
   if(ids.has(p))return true;
   for(const q of c.parents.get(p)||[])stack.push(q);
  }
  return false;
 };
}
