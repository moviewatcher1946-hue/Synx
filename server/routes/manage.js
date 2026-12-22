// Removing songs from your drive. Only audio files are removed, and only from a drive the request can reach
// with send permission (a music key with send, or your Synx sign-in).
import {Router} from "express";
import {requireMusicAccess,playerCors} from "../middleware/keyAuth.js";
import * as store from "../services/store.js";
import * as G from "../services/google.js";

const r=Router();
const ID=/^[A-Za-z0-9_-]{5,200}$/;
const AUDIO=[".mp3",".flac",".wav",".ogg",".m4a",".aac"];
const MAX=200;

r.use(playerCors);

const isAudioFile=(f)=>(f.mimeType||"").startsWith("audio/")||AUDIO.some(e=>(f.name||"").toLowerCase().endsWith(e));

// Removes the picked songs. Each one is checked first: anything that is not an audio file is skipped.
r.post("/music/delete",requireMusicAccess("send"),async(req,res)=>{
 const ids=req.body?.ids;
 if(!Array.isArray(ids)||!ids.length||ids.length>MAX||ids.some(i=>typeof i!=="string"||!ID.test(i)))
  return res.status(400).json({error:`Pick between 1 and ${MAX} songs.`});
 const a=await store.get(req.key.account);
 if(!a)return res.status(404).json({error:"This drive is no longer connected"});
 const token=(await G.accessToken(a)).token;
 const deleted=[],skipped=[];
 for(const id of ids){
  try{
   const info=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,trashed`,{headers:{Authorization:"Bearer "+token}});
   if(info.status===404){skipped.push({id,reason:"not found"});continue}
   if(!info.ok){skipped.push({id,reason:`Drive ${info.status}`});continue}
   const f=await info.json();
   if(f.trashed){skipped.push({id,reason:"already in the trash"});continue}
   if(!isAudioFile(f)){skipped.push({id,reason:"not a song"});continue}
   await G.remove(a,id);
   deleted.push(id);
  }catch(e){
   skipped.push({id,reason:e.message});
  }
 }
 res.json({deleted:deleted.length,skipped});
});

export default r;
