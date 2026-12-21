// Serves the player at /player on this site, so one Synx sign-in works for both.
// The player runs as its own Render web service. This forwards its files; the music data still goes straight to Synx.
import {Readable} from "node:stream";

const UPSTREAM=(process.env.PLAYER_UPSTREAM||"").replace(/\/$/,"");

export default async function playerProxy(req,res){
 if(!UPSTREAM)return res.status(503).type("text").send("The player is not connected yet. Set PLAYER_UPSTREAM in Synx to the player's address.");
 try{
  const path=req.originalUrl.replace(/^\/player/,"")||"/";
  const up=await fetch(UPSTREAM+path,{headers:{accept:req.headers.accept||"*/*"},redirect:"manual"});
  res.status(up.status);
  for(const h of ["content-type","cache-control","etag","last-modified","location"]){const v=up.headers.get(h);if(v)res.set(h,v)}
  if(!up.body)return res.end();
  req.on("close",()=>up.body.cancel().catch(()=>{}));
  Readable.fromWeb(up.body).on("error",()=>res.destroy()).pipe(res);
 }catch(e){
  res.status(502).type("text").send("The player could not be reached.");
 }
}
