import * as keys from "../services/keys.js";

// The player's sites. Only these origins may use a music key. Set PLAYER_ORIGIN to a comma-separated list,
// for example "https://spotimix.ddns.net,https://your-player.onrender.com".
export const PLAYER_ORIGINS=(process.env.PLAYER_ORIGIN||"https://spotimix.ddns.net")
 .split(",").map(s=>s.trim()).filter(Boolean);
const allowed=origin=>!!origin&&PLAYER_ORIGINS.includes(origin);

// Lets the player's browser call the music routes. Other origins get no CORS headers.
export const playerCors=(req,res,next)=>{
 const origin=req.get("Origin");
 if(!allowed(origin))return next();
 res.set({
  "Access-Control-Allow-Origin":origin,
  "Access-Control-Allow-Methods":"GET, PUT, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":"Authorization, Content-Type",
  "Access-Control-Expose-Headers":"Content-Length, Content-Range, Accept-Ranges",
  "Access-Control-Max-Age":"600",
  "Vary":"Origin"
 });
 if(req.method==="OPTIONS")return res.sendStatus(204);
 next();
};

// A music key must come from a player origin, must be valid and not revoked, and must have the permission the route needs.
// The Origin header is set by browsers, so it blocks other websites, not scripts. The key is the real credential.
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
