// Play history: what each account played, newest first. Stored in synx-db when DATABASE_URL is set, otherwise in a file.
import fs from "node:fs/promises";
import path from "node:path";
import {cfg} from "../config.js";

const KEEP=5000; // history kept per deployment, oldest dropped first
const useDb=()=>!!process.env.DATABASE_URL;
let pool=null;
async function db(){
 if(pool)return pool;
 const {default:pg}=await import("pg");
 pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DB_SSL==="true"?{rejectUnauthorized:true}:false,max:3});
 await pool.query(`create table if not exists play_history(
   id bigserial primary key, acc text not null, song text not null, name text,
   played_at timestamptz default now())`);
 return pool;
}

const FILE=path.join(path.dirname(cfg.dataFile),"play-history.json");
let mem=null,chain=Promise.resolve();
async function load(){if(!mem)mem=await fs.readFile(FILE,"utf8").then(JSON.parse,()=>[]);return mem}
const save=()=>(chain=chain.then(async()=>{await fs.mkdir(path.dirname(FILE),{recursive:true});await fs.writeFile(FILE+".tmp",JSON.stringify(mem),{mode:0o600});await fs.rename(FILE+".tmp",FILE)}));

export async function record(acc,song,name){
 if(useDb()){
  const p=await db();
  await p.query("insert into play_history(acc,song,name) values($1,$2,$3)",[acc,song,String(name||"").slice(0,255)]);
  await p.query("delete from play_history where id in (select id from play_history where acc=$1 order by id desc offset $2)",[acc,KEEP]);
  return;
 }
 const m=await load();
 m.unshift({acc,song,name:String(name||"").slice(0,255),at:new Date().toISOString()});
 if(m.length>KEEP)m.length=KEEP;
 await save();
}

// The latest distinct songs for one account, newest first.
export async function recent(acc,limit=20){
 if(useDb()){
  const {rows}=await (await db()).query(
   `select song as id, max(name) as name, max(played_at) as at from play_history
    where acc=$1 group by song order by max(played_at) desc limit $2`,[acc,limit]);
  return rows.map(r=>({id:r.id,name:r.name,at:r.at instanceof Date?r.at.toISOString():r.at}));
 }
 const seen=new Set(),out=[];
 for(const p of await load()){
  if(p.acc!==acc||seen.has(p.song))continue;
  seen.add(p.song);
  out.push({id:p.song,name:p.name,at:p.at});
  if(out.length>=limit)break;
 }
 return out;
}
