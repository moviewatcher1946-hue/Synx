import {Router} from "express";import crypto from "node:crypto";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {planParts,MARGIN} from "../services/plan.js";import {createFreeSpace} from "../services/quota.js";import * as folders from "../services/folders.js";import {clearOverview} from "../services/overviewCache.js";
const r=Router();
const space=createFreeSpace({load:G.quota,margin:MARGIN});
const MAX_PROP=120; // Drive limits appProperties values to 124 bytes
// Drive order chosen by the user. Listed drives come first in that order; unlisted drives follow in their stored order.
function ordered(accs,order){
 if(!Array.isArray(order)||!order.length)return accs;
 const rank=new Map(order.filter(k=>typeof k==="string").map((k,i)=>[k,i]));
 return [...accs].sort((a,b)=>(rank.has(a.k)?rank.get(a.k):1e9)-(rank.has(b.k)?rank.get(b.k):1e9));
}
// Plan which account gets which byte range, open a resumable session per part, return the URLs. No file bytes touch this server.
r.post("/upload/plan",requireAuth,async(req,res)=>{
 clearOverview();
 const {name,size,mime}=req.body||{};
 let segs;
 try{segs=folders.cleanDir(req.body?.folder)}catch(e){return res.status(e.status||400).json({error:e.message})}
 if(typeof name!=="string"||!name||name.length>255||!Number.isInteger(size)||size<=0)return res.status(400).json({error:"Invalid file"});
 // "target" puts the whole file on one drive (used by Move). "priority" tries drives in the order the user set; "spread" (the default) uses the drives with the most room.
 const target=typeof req.body?.target==="string"?req.body.target:null;
 const priority=req.body?.strategy==="priority";
 try{
  let accs=await store.list();
  if(target){
   accs=accs.filter(a=>a.k===target);
   if(!accs.length)return res.status(404).json({error:"Unknown drive"});
  }else if(priority){
   accs=ordered(accs,req.body?.order);
  }
  const plan=await space.plan(accs,size,planParts);
  if(!plan)return res.status(413).json({error:target?"That drive doesn't have enough free space for this file.":"Not enough free space across your accounts."});
  const pooled=plan.length>1;
  if(pooled&&Buffer.byteLength(name)>MAX_PROP)return res.status(400).json({error:"This file would be split, and its name is too long to store. Shorten the name."});
  const id=crypto.randomUUID();let off=0;
  // Stream the plan as newline-delimited JSON: a header, then each part the moment its Drive session is ready.
  // The browser starts sending a part as soon as it arrives, instead of waiting for every session.
  res.status(200).type("application/x-ndjson");
  res.write(JSON.stringify({id,count:plan.length})+"\n");
  // Open the Drive sessions a few at a time: a 24-part file would otherwise fire 24 requests at once.
  const parts=new Array(plan.length);let nextPart=0;
  const offsets=plan.map(p=>{const o=off;off+=p.size;return o});
  const lane=async()=>{for(;;){const i=nextPart++;if(i>=plan.length)return;const p=plan[i],offset=offsets[i];
   const opts={name:pooled?`${name}.part${i+1}`:name,size:p.size,mime:pooled?"application/octet-stream":(mime||"application/octet-stream"),props:pooled?{pool:id,part:String(i),parts:String(plan.length),orig:name}:undefined};
   // Put the file in its folder on this account. If Drive says the folder is gone, rebuild the path once and retry.
   const open=async()=>G.session(p.a,{...opts,parent:segs.length?await folders.folderPath(p.a,segs):undefined});
   let sessionUrl;
   try{sessionUrl=await open()}catch(e){if(!segs.length)throw e;folders.forget(p.a.k);sessionUrl=await open()}
   parts[i]={acc:p.a.k,offset,size:p.size,sessionUrl};res.write(JSON.stringify({i,part:parts[i]})+"\n");}};
  await Promise.all(Array.from({length:Math.min(8,plan.length)},lane));
  res.end();
 }catch(e){
  if(res.headersSent){res.write(JSON.stringify({error:e.message})+"\n");return res.end()}
  res.status(502).json({error:e.message});
 }
});

// Creates an empty folder on Drive (a folder with nothing in it yet). It goes on the account with the most free space.
r.post("/folder",requireAuth,async(req,res)=>{
 clearOverview();
 let segs;
 try{segs=folders.cleanDir(req.body?.dir)}catch(e){return res.status(e.status||400).json({error:e.message})}
 if(!segs.length)return res.status(400).json({error:"Folder name missing"});
 try{
  const accs=await store.list();
  if(!accs.length)return res.status(400).json({error:"Connect a Google account first."});
  const ranked=await Promise.all(accs.map(async a=>{const q=await G.quota(a);return {a,free:q.limit-q.used}}));
  ranked.sort((x,y)=>y.free-x.free);
  await folders.folderPath(ranked[0].a,segs);
  res.json({ok:true});
 }catch(e){res.status(502).json({error:e.message})}
});
export default r;
