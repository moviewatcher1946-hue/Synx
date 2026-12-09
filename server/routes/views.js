import {Router} from "express";import {requireAuth} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";import {toFiles} from "../services/overview.js";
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
export default r;
