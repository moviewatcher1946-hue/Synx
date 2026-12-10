// Assistant model fallback: when the configured Groq model is gone, the route finds a live Qwen model and uses it.
import "./env.mjs";
import assert from "node:assert";
import express from "express";
import {sig} from "../server/middleware/auth.js";
import assistantRouter from "../server/routes/assistant.js";
import * as store from "../server/services/store.js";

await store.upsert("me@example.com","refresh-1");
const app=express();app.use(express.json());app.use("/api",assistantRouter);
const srv=app.listen(0);const base=`http://127.0.0.1:${srv.address().port}`;
const exp=String(Date.now()+3600e3);const auth=`dp=${exp}.${sig(exp)}`;

const used=[];const realFetch=globalThis.fetch;
globalThis.fetch=async(url,o={})=>{
 const u=String(url);
 if(u.startsWith("http://127.0.0.1"))return realFetch(url,o);
 if(u.startsWith("https://oauth2.googleapis.com"))return new Response(JSON.stringify({access_token:"tok",expires_in:3600}),{status:200});
 if(u.includes("/about"))return new Response(JSON.stringify({storageQuota:{limit:String(10*2**30),usage:"0"}}),{status:200,headers:{"Content-Type":"application/json"}});
 if(u.includes("/files?"))return new Response(JSON.stringify({files:[]}),{status:200,headers:{"Content-Type":"application/json"}});
 if(u==="https://api.groq.com/openai/v1/models")return new Response(JSON.stringify({data:[{id:"whisper-large-v3"},{id:"qwen/qwen3.8-27b"},{id:"llama-3.3-70b"}]}),{status:200,headers:{"Content-Type":"application/json"}});
 if(u.startsWith("https://api.groq.com/openai/v1/chat")){
  const model=JSON.parse(o.body).model;used.push(model);
  if(model==="qwen/qwen3-32b")return new Response(JSON.stringify({error:{message:"model_decommissioned"}}),{status:404});
  return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({reply:"hi",deleteId:null})}}]}),{status:200,headers:{"Content-Type":"application/json"}});
 }
 throw new Error("unexpected "+u);
};
try{
 const r=await realFetch(base+"/api/assistant",{method:"POST",headers:{"Content-Type":"application/json",Cookie:auth},body:JSON.stringify({message:"hello"})});
 const j=await r.json();
 assert.equal(r.status,200,JSON.stringify(j));
 assert.equal(j.reply,"hi");
 assert.deepEqual(used,["qwen/qwen3-32b","qwen/qwen3.8-27b"],"falls back to the live Qwen model");
 console.log("ok: assistant falls back to a live Qwen model");
}finally{globalThis.fetch=realFetch;srv.close()}
console.log("assistant test passed");
process.exit(0);
