import {Router} from "express";import {authed,requireAuth,sig,eq} from "../middleware/auth.js";
import * as G from "../services/google.js";import * as store from "../services/store.js";
const r=Router();
const mkState=()=>{const n=String(Date.now());return `${n}.${sig("oauth"+n)}`};
const okState=s=>{const [n,g]=String(s).split(".");return !!g&&eq(g,sig("oauth"+n))&&Date.now()-+n<6e5};
r.get("/accounts/connect",(req,res)=>authed(req)?res.redirect(G.authUrl(mkState())):res.redirect("/login.html"));
r.get("/oauth/callback",async(req,res)=>{
 const fail=why=>res.redirect("/?connect="+encodeURIComponent(why));
 if(req.query.error)return fail("Google said: "+req.query.error);
 if(!authed(req))return fail("Your DrivePool session expired. Sign in again, then connect.");
 if(!okState(req.query.state))return fail("Sign-in link expired. Click Connect account again.");
 if(!req.query.code)return fail("Google did not return a code.");
 try{await G.connect(String(req.query.code));res.redirect("/?connect=ok")}
 catch(e){console.error("connect failed:",e.message);fail(e.message)}
});
r.post("/accounts/:k/token",requireAuth,async(req,res)=>{
 const a=await store.get(req.params.k);if(!a)return res.status(404).json({error:"Unknown account"});
 try{const t=await G.accessToken(a);res.set("Cache-Control","no-store").json({accessToken:t.token,expiresIn:t.expiresIn})}
 catch(e){res.status(502).json({error:e.message})}
});
r.patch("/accounts/:k",requireAuth,async(req,res)=>{
 const {name,icon}=req.body||{};
 if(name===undefined&&icon===undefined)return res.status(400).json({error:"Nothing to update"});
 if(name!==undefined){
  const n=String(name).trim().slice(0,20);if(!n)return res.status(400).json({error:"Name required"});
  if(!(await store.rename(req.params.k,n)))return res.status(404).json({error:"Unknown account"});
 }
 if(icon!==undefined){
  if(icon!==null&&(typeof icon!=="string"||icon.length>18000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(icon)))
   return res.status(400).json({error:"Icon must be a PNG, JPEG or WebP image under 18 KB"});
  if(!(await store.setIcon(req.params.k,icon)))return res.status(404).json({error:"Unknown account"});
 }
 res.json({ok:true});
});
export default r;
