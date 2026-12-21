// Hidden files and folders. Hiding needs you signed in. Seeing or changing hidden items needs the PIN (HIDE_PIN, set in Render).
import {Router} from "express";
import {requireAuth,eq} from "../middleware/auth.js";
import * as hidden from "../services/hidden.js";
import * as store from "../services/store.js";
import {buildOverview} from "../services/overview.js";
import {clearOverview} from "../services/overviewCache.js";

const r=Router();
const ID=/^[A-Za-z0-9_-]{5,200}$/;

// The PIN comes in the X-Hide-Pin header on each request. It is never stored.
const pinOk=req=>{const pin=process.env.HIDE_PIN;return !!pin&&eq(req.get("X-Hide-Pin")||"",pin)};
const needPin=(req,res,next)=>pinOk(req)?next():res.status(403).json({error:"Wrong PIN"});

// Hide a file or folder. Hiding a folder also hides everything inside it.
r.post("/hidden",requireAuth,async(req,res)=>{
 const {acc,id,name,kind}=req.body||{};
 if(typeof acc!=="string"||typeof id!=="string"||!ID.test(id))return res.status(400).json({error:"Invalid request"});
 if(!["file","folder"].includes(kind))return res.status(400).json({error:"Kind must be file or folder"});
 if(!(await store.get(acc)))return res.status(404).json({error:"Unknown account"});
 await hidden.add({acc,id,name:String(name||"").slice(0,255),kind});
 clearOverview();
 res.json({ok:true});
});

// Show a hidden item again (PIN).
r.post("/hidden/remove",requireAuth,needPin,async(req,res)=>{
 const {acc,id}=req.body||{};
 if(typeof acc!=="string"||typeof id!=="string"||!ID.test(id))return res.status(400).json({error:"Invalid request"});
 await hidden.remove(acc,id);
 clearOverview();
 res.json({ok:true});
});

// The list of hidden items (PIN).
r.get("/hidden",requireAuth,needPin,async(req,res)=>{
 res.set("Cache-Control","no-store").json({hidden:await hidden.list()});
});

// The full overview, including hidden items (PIN). Built fresh each time and never cached.
r.get("/overview/revealed",requireAuth,needPin,async(req,res)=>{
 try{res.set("Cache-Control","no-store").json(await buildOverview({includeHidden:true}))}
 catch(e){res.status(502).json({error:e.message})}
});

export default r;
