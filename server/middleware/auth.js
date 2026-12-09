import crypto from "node:crypto";import {cfg} from "../config.js";
export const sig=v=>crypto.createHmac("sha256",cfg.secret).update(v).digest("base64url");
export const eq=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const cookies=req=>Object.fromEntries((req.headers.cookie||"").split(/;\s*/).filter(Boolean).map(c=>{const i=c.indexOf("=");return [c.slice(0,i),c.slice(i+1)]}));
const DAYS=365; // sign-in stays valid for a year and is renewed on each visit
export const checkPassword=p=>eq(sig(String(p)),sig(cfg.password));
export const login=res=>{const exp=String(Date.now()+DAYS*864e5);res.cookie("dp",`${exp}.${sig(exp)}`,{httpOnly:true,sameSite:"lax",secure:cfg.prod,maxAge:DAYS*864e5})};
export const logout=res=>res.clearCookie("dp");
export const authed=req=>{const [exp,s]=(cookies(req).dp||"").split(".");return !!s&&eq(s,sig(exp))&&+exp>Date.now()};
export const requireAuth=(req,res,next)=>authed(req)?next():res.status(401).json({error:"Sign in required"});
