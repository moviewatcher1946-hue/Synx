import {Router} from "express";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {getOverview,clearOverview} from "../services/overviewCache.js";
const r=Router();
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
