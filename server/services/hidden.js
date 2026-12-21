// Hidden items: files and folders that Synx stops showing. Stored in synx-db when DATABASE_URL is set,
// otherwise in a file next to the account data (development).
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
   acc text not null, id text not null, name text, kind text not null,
   created_at timestamptz default now(), primary key(acc, id))`);
 return pool;
}

const FILE=path.join(path.dirname(cfg.dataFile),"hidden-items.json");
let mem=null,chain=Promise.resolve();
async function load(){if(!mem)mem=await fs.readFile(FILE,"utf8").then(JSON.parse,()=>[]);return mem}
const save=()=>(chain=chain.then(async()=>{await fs.mkdir(path.dirname(FILE),{recursive:true});await fs.writeFile(FILE+".tmp",JSON.stringify(mem),{mode:0o600});await fs.rename(FILE+".tmp",FILE)}));

export async function list(){
 if(useDb())return (await (await db()).query("select acc,id,name,kind from hidden_items order by name")).rows;
 return (await load()).slice();
}

export async function add({acc,id,name,kind}){
 if(useDb()){await (await db()).query("insert into hidden_items(acc,id,name,kind) values($1,$2,$3,$4) on conflict(acc,id) do nothing",[acc,id,name,kind]);return}
 const m=await load();
 if(!m.some(x=>x.acc===acc&&x.id===id)){m.push({acc,id,name,kind});await save()}
}

export async function remove(acc,id){
 if(useDb()){await (await db()).query("delete from hidden_items where acc=$1 and id=$2",[acc,id]);return}
 mem=(await load()).filter(x=>!(x.acc===acc&&x.id===id));
 await save();
}

// Everything hidden, as "account|id", for quick checks.
export async function hiddenSet(){
 return new Set((await list()).map(x=>`${x.acc}|${x.id}`));
}
