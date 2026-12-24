// Music keys: create, check and revoke the keys the player uses. Keys are stored as SHA-256 hashes;
// the full key is shown once, when it is created.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {cfg} from "../config.js";

const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const today=()=>new Date().toISOString().slice(0,10);
const toIso=v=>v instanceof Date?v.toISOString():v;
const norm=r=>({id:r.id,label:r.label,perm:r.perm,account:r.account,created:toIso(r.created),revoked:!!r.revoked});
const pub=k=>({id:k.id,label:k.label,permission:k.perm,account:k.account,created:toIso(k.created),revoked:!!k.revoked});

// Postgres when DATABASE_URL is set. Otherwise a JSON file next to the account data (development).
const useDb=()=>!!process.env.DATABASE_URL;
let pool=null;
async function db(){
 if(pool)return pool;
 const {default:pg}=await import("pg");
 pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DB_SSL==="true"?{rejectUnauthorized:true}:false,max:3});
 await pool.query(`create table if not exists music_keys(
   id text primary key, label text not null, perm text not null, account text not null,
   hash text unique not null, created_at timestamptz default now(), revoked boolean default false)`);
 await pool.query(`create table if not exists music_usage(
   key_id text not null, day text not null, bytes bigint not null default 0, files int not null default 0,
   primary key(key_id, day))`);
 return pool;
}

const FILE=path.join(path.dirname(cfg.dataFile),"music-keys.json");
let mem=null,chain=Promise.resolve();
async function load(){if(!mem)mem=await fs.readFile(FILE,"utf8").then(JSON.parse,()=>({keys:[],usage:{}}));return mem}
const save=()=>(chain=chain.then(async()=>{await fs.mkdir(path.dirname(FILE),{recursive:true});await fs.writeFile(FILE+".tmp",JSON.stringify(mem),{mode:0o600});await fs.rename(FILE+".tmp",FILE)}));

// A guest is anyone on the player site with no key. Guest access is read-only: it can list and play one drive.
// Its id is "guest:<account>", so the play and art links can name it like any other key.
export const GUEST_PREFIX="guest:";
export const guestKey=account=>({id:GUEST_PREFIX+account,label:"Guest",perm:"read",account,revoked:false,guest:true});

export async function createKey({label,perm,account}){
 const secret="sk_"+crypto.randomBytes(32).toString("base64url");
 const row={id:crypto.randomUUID(),label,perm,account,hash:hash(secret),created:new Date().toISOString(),revoked:false};
 if(useDb())await (await db()).query("insert into music_keys(id,label,perm,account,hash) values($1,$2,$3,$4,$5)",[row.id,label,perm,account,row.hash]);
 else{(await load()).keys.push(row);await save()}
 return {secret,key:pub(row)};
}

export async function listKeys(){
 if(useDb()){const {rows}=await (await db()).query("select id,label,perm,account,created_at as created,revoked from music_keys order by created_at");return rows.map(r=>pub(norm(r)))}
 return (await load()).keys.map(pub);
}

export async function findKey(secret){
 const h=hash(secret);
 if(useDb()){const {rows}=await (await db()).query("select id,label,perm,account,created_at as created,revoked from music_keys where hash=$1",[h]);return rows[0]?norm(rows[0]):null}
 return (await load()).keys.find(k=>k.hash===h)||null;
}

export async function getKey(id){
 if(String(id||"").startsWith(GUEST_PREFIX))return guestKey(String(id).slice(GUEST_PREFIX.length));
 if(useDb()){const {rows}=await (await db()).query("select id,label,perm,account,created_at as created,revoked from music_keys where id=$1",[id]);return rows[0]?norm(rows[0]):null}
 return (await load()).keys.find(k=>k.id===id)||null;
}

export async function revokeKey(id){
 if(useDb()){const {rowCount}=await (await db()).query("update music_keys set revoked=true where id=$1",[id]);return rowCount>0}
 const k=(await load()).keys.find(x=>x.id===id);
 if(!k)return false;
 k.revoked=true;await save();return true;
}

// Reserves bytes against the key's daily cap before an upload. Returns false if it would go over.
export async function reserveUpload(keyId,bytes,cap){
 if(bytes>cap)return false;
 if(useDb()){
  const {rows}=await (await db()).query(`insert into music_usage(key_id,day,bytes,files) values($1,$2,$3,1)
   on conflict(key_id,day) do update set bytes=music_usage.bytes+excluded.bytes, files=music_usage.files+1
   where music_usage.bytes+excluded.bytes<=$4 returning bytes`,[keyId,today(),bytes,cap]);
  return rows.length>0;
 }
 const m=await load(),k=`${keyId}|${today()}`,u=m.usage[k]||{bytes:0,files:0};
 if(u.bytes+bytes>cap)return false;
 m.usage[k]={bytes:u.bytes+bytes,files:u.files+1};await save();return true;
}

// Gives back a reservation when an upload fails or is refused.
export async function releaseUpload(keyId,bytes){
 if(useDb()){await (await db()).query("update music_usage set bytes=greatest(bytes-$3,0), files=greatest(files-1,0) where key_id=$1 and day=$2",[keyId,today(),bytes]);return}
 const m=await load(),k=`${keyId}|${today()}`,u=m.usage[k];
 if(!u)return;
 m.usage[k]={bytes:Math.max(0,u.bytes-bytes),files:Math.max(0,u.files-1)};await save();
}
