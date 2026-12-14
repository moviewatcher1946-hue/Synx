import {Router} from "express";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {toFiles} from "../services/overview.js";
import {getOrder,setOrder} from "../services/order.js";
const r=Router();
const NOT_FOLDER="mimeType!='application/vnd.google-apps.folder'";
const Q={
 trash:`trashed=true and 'me' in owners and ${NOT_FOLDER}`,
 shared:`trashed=false and 'me' in owners and shared=true and ${NOT_FOLDER}`
};
r.get("/view/:name",requireAuth,async(req,res)=>{
 const q=Q[req.params.name];if(!q)return res.status(404).json({error:"Unknown view"});
 try{
  const rows=await Promise.all((await store.list()).map(async a=>({a,fs:await G.listQ(a,q).catch(()=>[])})));
  res.set("Cache-Control","no-store").json({files:toFiles(rows)});
 }catch(e){res.status(502).json({error:e.message})}
});
// Saved file order inside one folder ("" is the root). The page sends the whole order after each drag.
// The server body limit is 20 kb, so one folder keeps at most 400 saved positions.
const folderOf=v=>String(v??"").slice(0,1000);
r.get("/order",requireAuth,async(req,res)=>{
 try{res.set("Cache-Control","no-store").json({ids:await getOrder(folderOf(req.query.folder))})}
 catch(e){res.status(500).json({error:"Could not read the order"})}
});
r.put("/order",requireAuth,async(req,res)=>{
 const ids=req.body?.ids;
 if(!Array.isArray(ids)||ids.length>400||!ids.every(x=>typeof x==="string"&&x.length>0&&x.length<=100))
  return res.status(400).json({error:"Invalid order"});
 try{await setOrder(folderOf(req.body.folder),[...new Set(ids)]);res.json({ok:true})}
 catch(e){res.status(500).json({error:"Could not save the order"})}
});
export default r;
