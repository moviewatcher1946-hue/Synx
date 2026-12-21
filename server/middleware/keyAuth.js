import * as keys from "../services/keys.js";

// The player's site. Only this origin may use a music key.
export const PLAYER_ORIGIN=process.env.PLAYER_ORIGIN||"https://spotimix.ddns.net";

// Lets the player's browser call the music routes. Other origins get no CORS headers.
export const playerCors=(req,res,next)=>{
 if(req.get("Origin")!==PLAYER_ORIGIN)return next();
 res.set({
  "Access-Control-Allow-Origin":PLAYER_ORIGIN,
  "Access-Control-Allow-Methods":"GET, PUT, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":"Authorization, Content-Type",
  "Access-Control-Expose-Headers":"Content-Length, Content-Range, Accept-Ranges",
  "Access-Control-Max-Age":"600",
  "Vary":"Origin"
 });
 if(req.method==="OPTIONS")return res.sendStatus(204);
 next();
};

// A music key must come from the player's origin, must be valid and not revoked, and must have the permission the route needs.
// The Origin header is set by browsers, so it blocks other websites, not scripts. The key is the real credential.
export const requireKey=perm=>async(req,res,next)=>{
 try{
  if(req.get("Origin")!==PLAYER_ORIGIN)return res.status(403).json({error:"This site may not use Synx keys"});
  const m=/^Bearer (sk_[A-Za-z0-9_-]+)$/.exec(req.get("Authorization")||"");
  const key=m&&await keys.findKey(m[1]);
  if(!key||key.revoked)return res.status(401).json({error:"Key not valid"});
  if(perm==="send"&&key.perm!=="send")return res.status(403).json({error:"This key can only read"});
  req.key=key;
  next();
 }catch(e){res.status(502).json({error:e.message})}
};
