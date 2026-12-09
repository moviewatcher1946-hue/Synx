// Connected-account storage (refresh tokens live ONLY here, never in the browser).
// Postgres when DATABASE_URL is set (accounts survive redeploys). Otherwise a local JSON file for development.
import fs from "node:fs/promises";import path from "node:path";import crypto from "node:crypto";import {cfg} from "../config.js";
const COLORS=["#7B68E0","#FDBA5C","#EE5D5D","#2EC4A0","#5CA8FD","#E05CB5"];
// Refresh tokens are encrypted at rest. Key = SHA-256 of TOKEN_ENCRYPTION_KEY (falls back to SESSION_SECRET).
const key=()=>crypto.createHash("sha256").update(cfg.tokenKey||cfg.secret).digest();
export const encrypt=t=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key(),iv),b=Buffer.concat([c.update(t,"utf8"),c.final()]);return "v1."+Buffer.concat([iv,c.getAuthTag(),b]).toString("base64url")};
export const decrypt=s=>{const b=Buffer.from(s.slice(3),"base64url"),d=crypto.createDecipheriv("aes-256-gcm",key(),b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString("utf8")};
const open=a=>{const {rt,...rest}=a;if(rt){try{rest.refreshToken=decrypt(rt)}catch{console.error(`Cannot decrypt the token for ${a.email}. Reconnect that account.`);delete rest.refreshToken}}return rest};
let cache=null,pool=null,poolUrl=null;
// The database URL is read at connect time, not once at startup. Set DATABASE_URL, or DATABASE_URL_FILE
// to a file that holds the URL (a mounted secret). Rotate the password in either place and the next
// connection picks it up without a redeploy.
const dbUrl=()=>{
 if(process.env.DATABASE_URL_FILE){try{return fs.readFileSync(process.env.DATABASE_URL_FILE,"utf8").trim()}catch{}}
 return (process.env.DATABASE_URL||cfg.databaseUrl||"").trim();
};
const useDb=()=>!!(process.env.DATABASE_URL||process.env.DATABASE_URL_FILE||cfg.databaseUrl);
async function connect(){
 const url=dbUrl();
 if(pool&&poolUrl===url)return pool;
 if(pool)await pool.end().catch(()=>{});
 const {default:pg}=await import("pg");
 pool=new pg.Pool({connectionString:url,ssl:process.env.DB_SSL==="true"?{rejectUnauthorized:true}:false,max:5});
 poolUrl=url;
 await pool.query(`create table if not exists accounts(
   k text primary key, n text not null, c text not null,
   email text unique not null, rt text, icon text, created_at timestamptz default now())`);
 await pool.query("alter table accounts add column if not exists icon text");
 return pool;
}
// Auth failures mean the credentials changed: reconnect with the current URL and retry once.
const AUTH_ERRORS=new Set(["28P01","28000"]);
async function q(text,params){
 try{return await (await connect()).query(text,params)}
 catch(e){
  if(!AUTH_ERRORS.has(e.code)&&!/password authentication failed|no pg_hba|does not exist/i.test(e.message||""))throw e;
  pool=null;
  return (await connect()).query(text,params);
 }
}
const fromRow=r=>open({k:r.k,n:r.n,c:r.c,email:r.email,rt:r.rt,icon:r.icon||null});

async function dbList(){const {rows}=await q("select k,n,c,email,rt,icon from accounts order by created_at");return rows.map(fromRow)}
async function dbUpsert(email,refreshToken){
 const ex=await q("select count(*)::int as n from accounts");
 const k="a"+Date.now().toString(36)+crypto.randomBytes(3).toString("hex");
 const c=COLORS[ex.rows[0].n%COLORS.length],name=email.split("@")[0];
 const {rows}=await q(
  `insert into accounts(k,n,c,email,rt) values($1,$2,$3,$4,$5)
   on conflict(email) do update set rt=coalesce(excluded.rt, accounts.rt)
   returning k,n,c,email,rt,icon`,[k,name,c,email,refreshToken?encrypt(refreshToken):null]);
 return fromRow(rows[0]);
}
async function dbRename(k,n){const {rows}=await q("update accounts set n=$2 where k=$1 returning k,n,c,email,rt,icon",[k,n]);return rows[0]?fromRow(rows[0]):null}
export const list=async()=>{
 if(useDb())return dbList();
 if(cache)return cache;
 const raw=await fs.readFile(cfg.dataFile,"utf8").then(JSON.parse,()=>[]);
 cache=raw.map(open);
 if(raw.some(a=>a.refreshToken&&!a.rt))await save(); // upgrade an old plaintext file
 return cache;
};
const save=async()=>{await fs.mkdir(path.dirname(cfg.dataFile),{recursive:true});await fs.writeFile(cfg.dataFile+".tmp",JSON.stringify(cache.map(({refreshToken,...r})=>refreshToken?{...r,rt:encrypt(refreshToken)}:r)),{mode:0o600});await fs.rename(cfg.dataFile+".tmp",cfg.dataFile)};
export const get=async k=>(await list()).find(a=>a.k===k);
export async function upsert(email,refreshToken){
 if(useDb())return dbUpsert(email,refreshToken);
 const L=await list();let a=L.find(x=>x.email===email);
 if(!a){a={k:"a"+Date.now().toString(36),n:email.split("@")[0],c:COLORS[L.length%COLORS.length],email};L.push(a)}
 if(refreshToken)a.refreshToken=refreshToken;await save();return a;
}
export async function setIcon(k,icon){
 if(useDb()){const {rows}=await q("update accounts set icon=$2 where k=$1 returning k",[k,icon]);return rows.length>0}
 const a=await get(k);if(!a)return false;a.icon=icon;await save();return true;
}
export async function rename(k,n){if(useDb())return dbRename(k,n);const a=await get(k);if(!a)return null;a.n=n;await save();return a}
