import {Router} from "express";import crypto from "node:crypto";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {planParts,MARGIN} from "../services/plan.js";import {createFreeSpace} from "../services/quota.js";
const r=Router();
const space=createFreeSpace({load:G.quota,margin:MARGIN});
const MAX_PROP=120; // Drive limits appProperties values to 124 bytes
// Plan which account gets which byte range, open a resumable session per part, return the URLs. No file bytes touch this server.
r.post("/upload/plan",requireAuth,async(req,res)=>{
 const {name,size,mime}=req.body||{};
 if(typeof name!=="string"||!name||name.length>255||!Number.isInteger(size)||size<=0)return res.status(400).json({error:"Invalid file"});
 try{
  const plan=await space.plan(await store.list(),size,planParts);
  if(!plan)return res.status(413).json({error:"Not enough free space across your accounts."});
  const pooled=plan.length>1;
  if(pooled&&Buffer.byteLength(name)>MAX_PROP)return res.status(400).json({error:"This file would be split, and its name is too long to store. Shorten the name."});
  const id=crypto.randomUUID();let off=0;
  // Open the Drive sessions a few at a time: a 24-part file would otherwise fire 24 requests at once.
  const parts=new Array(plan.length);let nextPart=0;
  const offsets=plan.map(p=>{const o=off;off+=p.size;return o});
  const lane=async()=>{for(;;){const i=nextPart++;if(i>=plan.length)return;const p=plan[i],offset=offsets[i];
   const sessionUrl=await G.session(p.a,{name:pooled?`${name}.part${i+1}`:name,size:p.size,mime:pooled?"application/octet-stream":(mime||"application/octet-stream"),props:pooled?{pool:id,part:String(i),parts:String(plan.length),orig:name}:undefined});
   parts[i]={acc:p.a.k,offset,size:p.size,sessionUrl};}};
  await Promise.all(Array.from({length:Math.min(8,plan.length)},lane));
  res.json({id,parts});
 }catch(e){res.status(502).json({error:e.message})}
});
export default r;
