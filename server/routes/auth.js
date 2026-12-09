import {Router} from "express";import {checkPassword,login,logout} from "../middleware/auth.js";
const r=Router(),tries=new Map();
r.post("/login",(req,res)=>{
 const ip=req.ip,t=tries.get(ip)||{n:0,at:Date.now()};
 if(Date.now()-t.at>9e5){t.n=0;t.at=Date.now()}
 if(t.n>=10)return res.status(429).json({error:"Too many attempts. Try again in 15 minutes."});
 if(!req.body?.acceptTerms)return res.status(400).json({error:"Accept the Terms and Privacy Policy to continue."});
 if(!checkPassword(req.body.password)){t.n++;tries.set(ip,t);return res.status(401).json({error:"Wrong password."})}
 tries.delete(ip);login(res);res.json({ok:true});
});
r.post("/logout",(req,res)=>{logout(res);res.json({ok:true})});
export default r;
