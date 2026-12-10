import {Router} from "express";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {getOverview,clearOverview} from "../services/overviewCache.js";
import {folderPaths} from "../services/overview.js";
const GB=2**30;
const r=Router();
// Fast first paint: drives (usage) and folders only. No file listing, so it returns as soon as Drive answers for each drive.
r.get("/overview/quick",requireAuth,async(req,res)=>{try{
 const accs=await store.list();
 const rows=(await Promise.all(accs.map(async a=>{try{const [q,ds]=await Promise.all([G.quota(a),G.folders(a)]);return {a,q,ds}}catch{return null}}))).filter(Boolean);
 const {folders}=folderPaths(rows.map(x=>({a:x.a,ds:x.ds})));
 const accounts=rows.map(({a,q})=>({k:a.k,n:a.n,c:a.c,icon:a.icon||null,u:q.used/GB,limit:q.limit/GB,cnt:0}));
 res.set("Cache-Control","no-store").json({accounts,folders,files:[],types:[],quick:true});
}catch(e){res.status(502).json({error:e.message})}});
r.get("/overview",requireAuth,async(req,res)=>{try{res.set("Cache-Control","no-store").json(await getOverview())}catch(e){res.status(502).json({error:e.message})}});
r.post("/files/trashed",requireAuth,async(req,res)=>{
 clearOverview();
 const parts=req.body?.parts,trashed=req.body?.trashed;
 if(typeof trashed!=="boolean"||!Array.isArray(parts)||!parts.length||parts.length>50||parts.some(p=>typeof p.acc!=="string"||typeof p.id!=="string"))return res.status(400).json({error:"Invalid request"});
 try{for(const p of parts){const a=await store.get(p.acc);if(!a)return res.status(404).json({error:"Unknown account"});await G.setTrashed(a,p.id,trashed)}res.json({ok:true})}
 catch(e){res.status(502).json({error:e.message})}
});
r.post("/files/delete",requireAuth,async(req,res)=>{
 clearOverview();
 const parts=req.body?.parts;
 if(!Array.isArray(parts)||!parts.length||parts.length>50||parts.some(p=>typeof p.acc!=="string"||typeof p.id!=="string"))return res.status(400).json({error:"Invalid request"});
 try{for(const p of parts){const a=await store.get(p.acc);if(!a)return res.status(404).json({error:"Unknown account"});await G.remove(a,p.id)}res.json({ok:true})}
 catch(e){res.status(502).json({error:e.message})}
});
export default r;
