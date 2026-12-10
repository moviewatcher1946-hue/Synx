// The upload plan route end to end: folder is read from the request, folders are created on Drive, file lands in them.
import "./env.mjs";
import assert from "node:assert";
import fs from "node:fs";
import express from "express";
import {sig} from "../server/middleware/auth.js";
import * as store from "../server/services/store.js";
import uploadRouter from "../server/routes/upload.js";

fs.rmSync("/tmp/synx-test-data.json",{force:true});
await store.upsert("me@example.com","refresh-1");
const app=express();app.use(express.json());app.use("/api",uploadRouter);
const srv=app.listen(0);const base=`http://127.0.0.1:${srv.address().port}`;
const exp=String(Date.now()+3600e3);const auth=`dp=${exp}.${sig(exp)}`;

const created=[];let sessions=[];
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,o={})=>{
 const u=String(url);
 if(u.startsWith("http://127.0.0.1"))return realFetch(url,o);
 if(u.startsWith("https://oauth2.googleapis.com"))return new Response(JSON.stringify({access_token:"tok",expires_in:3600}),{status:200});
 if(u.includes("/upload/drive/v3/files?uploadType=resumable")){
  const body=JSON.parse(o.body);sessions.push(body);
  return new Response("",{status:200,headers:{Location:"https://upload.example/session-"+sessions.length}});
 }
 if(u.includes("/about"))return new Response(JSON.stringify({storageQuota:{limit:String(10*2**30),usage:"0"}}),{status:200,headers:{"Content-Type":"application/json"}});
 if(u.includes("/files?")&&!o.method)return new Response(JSON.stringify({files:[]}),{status:200,headers:{"Content-Type":"application/json"}});
 if(o.method==="POST"&&u.includes("/files?fields=id")){const b=JSON.parse(o.body);created.push(b.name);return new Response(JSON.stringify({id:"folder-"+b.name}),{status:200,headers:{"Content-Type":"application/json"}})}
 throw new Error("unexpected "+o.method+" "+u);
};
try{
 const post=(body)=>fetch(base+"/api/upload/plan",{method:"POST",headers:{"Content-Type":"application/json",Cookie:auth},body:JSON.stringify(body)});
 // 1) a file in nested folders: folders created, session carries the innermost folder id
 let r=await post({name:"c.jpg",size:1234,mime:"image/jpeg",folder:"Photos/2024/Trip"});
 assert.equal(r.status,200,await r.clone().text());
 const plan=(await r.text()).trim().split("\n").map(l=>JSON.parse(l));
 assert.equal(plan[0].count,1);
 assert.equal(plan.length,2);
 assert.deepEqual(created,["Photos","2024","Trip"]);
 assert.equal(sessions.at(-1).parents[0],"folder-Trip","file goes in the innermost folder");
 assert.equal(sessions.at(-1).name,"c.jpg");
 assert.ok(plan[1].part.sessionUrl);
 // 2) a file with no folder goes to My Drive root (no parents set)
 r=await post({name:"top.txt",size:10,mime:"text/plain"});
 assert.equal(r.status,200);
 assert.equal(sessions.at(-1).parents,undefined,"root file has no parent");
 // 3) unsafe folder is refused
 r=await post({name:"x.txt",size:10,folder:"../escape"});
 assert.equal(r.status,400);
 console.log("ok: upload route places files in their folders and refuses unsafe paths");
}finally{globalThis.fetch=realFetch;srv.close()}
console.log("upload route test passed");
process.exit(0);
