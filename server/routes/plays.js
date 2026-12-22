// Play history routes. The player sends one "played" message when a song starts, and asks for the latest songs.
import {Router} from "express";
import {requireMusicAccess,playerCors} from "../middleware/keyAuth.js";
import * as plays from "../services/plays.js";

const r=Router();
const ID=/^[A-Za-z0-9_-]{5,200}$/;

r.use(playerCors);

const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(e=>{if(!res.headersSent)res.status(502).json({error:e.message})});

// A song started playing (read access is enough: it only records a play for your own account).
r.post("/music/played",requireMusicAccess("read"),wrap(async(req,res)=>{
 const {id,name}=req.body||{};
 if(typeof id!=="string"||!ID.test(id))return res.status(400).json({error:"Invalid song"});
 await plays.record(req.key.account,id,name);
 res.json({ok:true});
}));

// The latest distinct songs played, newest first.
r.get("/music/recent",requireMusicAccess("read"),wrap(async(req,res)=>{
 const n=Math.min(50,Math.max(1,Number(req.query.limit)||20));
 res.set("Cache-Control","no-store").json({recent:await plays.recent(req.key.account,n)});
}));

export default r;
