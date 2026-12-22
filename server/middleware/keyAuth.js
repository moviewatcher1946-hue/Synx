import * as keys from "../services/keys.js";
import * as store from "../services/store.js";
import {authed} from "./auth.js";
import {cfg} from "../config.js";

// The player's sites that may use a music key from their own domain. Usually empty now that the player is served from Synx.
export const PLAYER_ORIGINS=(process.env.PLAYER_ORIGIN||"").split(",").map(s=>s.trim()).filter(Boolean);
const allowed=origin=>!!origin&&PLAYER_ORIGINS.includes(origin);

// Lets a player on another site call the music routes. Other origins get no CORS headers.
// Credentials are allowed too, because the player's requests can carry them. The origin is always one named exactly, never "*".
export const playerCors=(req,res,next)=>{
 const origin=req.get("Origin");
 if(!allowed(origin))return next();
 res.set({
  "Access-Control-Allow-Origin":origin,
  "Access-Control-Allow-Credentials":"true",
  "Access-Control-Allow-Methods":"GET, PUT, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":"Authorization, Content-Type",
  "Access-Control-Expose-Headers":"Content-Length, Content-Range, Accept-Ranges",
  "Access-Control-Max-Age":"600",
  "Vary":"Origin"
 });
 if(req.method==="OPTIONS")return res.sendStatus(204);
 next();
};

// Music routes accept one of two things:
//  1. A music key from one of the allowed player sites.
//  2. Your Synx sign-in, when the request comes from Synx itself (the /player page on this domain). This is the owner's drive.
export const requireMusicAccess=perm=>async(req,res,next)=>{
 try{
  const origin=req.get("Origin");
  const m=/^Bearer (sk_[A-Za-z0-9_-]+)$/.exec(req.get("Authorization")||"");
  if(m){
   if(!allowed(origin))return res.status(403).json({error:"This site may not use Synx keys"});
   const key=await keys.findKey(m[1]);
   if(!key||key.revoked)return res.status(401).json({error:"Key not valid"});
   if(perm==="send"&&key.perm!=="send")return res.status(403).json({error:"This key can only read"});
   req.key=key;
   return next();
  }
  if(authed(req)&&(!origin||origin===cfg.origin)){
   const all=await store.list();
   const wanted=req.query.account||all[0]?.k;
   const acc=all.find(a=>a.k===wanted);
   if(!acc)return res.status(400).json({error:"Connect a Google account in Synx first."});
   req.key={id:`owner:${acc.k}`,account:acc.k,perm:"send",revoked:false,owner:true};
   return next();
  }
  return res.status(401).json({error:"Sign in to Synx, or send a music key."});
 }catch(e){res.status(e.status||502).json({error:e.message})}
};

// Key-only check, kept for anything that must accept keys and nothing else.
export const requireKey=perm=>async(req,res,next)=>{
 try{
  if(!allowed(req.get("Origin")))return res.status(403).json({error:"This site may not use Synx keys"});
  const m=/^Bearer (sk_[A-Za-z0-9_-]+)$/.exec(req.get("Authorization")||"");
  const key=m&&await keys.findKey(m[1]);
  if(!key||key.revoked)return res.status(401).json({error:"Key not valid"});
  if(perm==="send"&&key.perm!=="send")return res.status(403).json({error:"This key can only read"});
  req.key=key;
  next();
 }catch(e){res.status(502).json({error:e.message})}
};
