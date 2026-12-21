import {Router} from "express";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {getOverview,clearOverview} from "../services/overviewCache.js";
import {folderPaths,hideRows} from "../services/overview.js";import * as hidden from "../services/hidden.js";import {renameFile} from "../services/rename.js";
const GB=2**30;
const r=Router();
const ID=/^[A-Za-z0-9_-]{5,200}$/;
const EMAIL=/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
// Fast first paint: drives (usage) and folders only. No file listing, so it returns as soon as Drive answers for each drive.
// Hidden folders are removed here too, so they never show in the quick list.
r.get("/overview/quick",requireAuth,async(req,res)=>{try{
 const accs=await store.list();
 let rows=(await Promise.all(accs.map(async a=>{try{const [q,ds]=await Promise.all([G.quota(a),G.folders(a)]);return {a,q,ds}}catch{return null}}))).filter(Boolean);
 rows=hideRows(rows,await hidden.hiddenSet());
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
// Rename one file. The name includes the extension. Slashes and control characters are refused, since Drive names are plain text.
r.post("/files/rename",requireAuth,async(req,res)=>{
 clearOverview();
 const {acc,id,name}=req.body||{};
 const clean=typeof name==="string"?name.trim():"";
 if(typeof acc!=="string"||typeof id!=="string"||!ID.test(id))return res.status(400).json({error:"Invalid request"});
 if(!clean||clean.length>255||/[\/\\\u0000-\u001f]/.test(clean))return res.status(400).json({error:"Enter a valid name (no slashes or control characters)."});
 try{const a=await store.get(acc);if(!a)return res.status(404).json({error:"Unknown account"});
  const out=await renameFile(a,id,clean);
  res.json({ok:true,name:out.name})}
 catch(e){res.status(502).json({error:e.message})}
});
// Sharing. The file must belong to one of the user's own drives (the account is looked up by its stored key).
r.get("/files/sharing",requireAuth,async(req,res)=>{
 const acc=req.query.acc,id=req.query.id;
 if(typeof acc!=="string"||typeof id!=="string"||!ID.test(id))return res.status(400).json({error:"Invalid request"});
 try{const a=await store.get(acc);if(!a)return res.status(404).json({error:"Unknown account"});
  res.set("Cache-Control","no-store").json({permissions:await G.permissions(a,id)})}
 catch(e){res.status(502).json({error:e.message})}
});
r.post("/files/share",requireAuth,async(req,res)=>{
 const {acc,id,mode,email,role}=req.body||{};
 if(typeof acc!=="string"||typeof id!=="string"||!ID.test(id))return res.status(400).json({error:"Invalid request"});
 if(!["reader","writer"].includes(role))return res.status(400).json({error:"Role must be view or edit"});
 if(mode==="anyone"){}
 else if(mode==="user"){if(typeof email!=="string"||!EMAIL.test(email.trim()))return res.status(400).json({error:"Enter a valid email address"})}
 else return res.status(400).json({error:"Invalid share type"});
 try{const a=await store.get(acc);if(!a)return res.status(404).json({error:"Unknown account"});
  await G.share(a,id,{type:mode,role,email:mode==="user"?email.trim():undefined});
  res.json({ok:true})}
 catch(e){res.status(502).json({error:e.message})}
});
r.post("/files/unshare",requireAuth,async(req,res)=>{
 const {acc,id,permissionId}=req.body||{};
 if(typeof acc!=="string"||typeof id!=="string"||!ID.test(id)||typeof permissionId!=="string"||!permissionId)return res.status(400).json({error:"Invalid request"});
 try{const a=await store.get(acc);if(!a)return res.status(404).json({error:"Unknown account"});
  await G.unshare(a,id,permissionId);res.json({ok:true})}
 catch(e){res.status(502).json({error:e.message})}
});
export default r;
