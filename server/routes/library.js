// Library: songs grouped into albums and artists by folder. Layout in your drive:
//   Music/<Artist>/<Album>/<song>.mp3   (artist is optional: Music/<Album>/<song>.mp3 works too)
import {Router} from "express";
import {requireMusicAccess,playerCors} from "../middleware/keyAuth.js";
import * as store from "../services/store.js";
import * as G from "../services/google.js";
import {artUrl} from "../services/art.js";
import {durationsFor} from "../services/duration.js";
import {loadMeta,markDirty} from "../services/meta.js";

const DRIVE="https://www.googleapis.com/drive/v3";
async function rangeOf(a,id,range){
 const t=(await G.accessToken(a)).token;
 const up=await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`,{headers:{Authorization:"Bearer "+t,Range:range}});
 if(!up.ok&&up.status!==206)return Buffer.alloc(0);
 return Buffer.from(await up.arrayBuffer());
}

const r=Router();
const AUDIO_EXT=[".mp3",".flac",".wav",".ogg",".m4a",".aac"];
const OWN="trashed=false and 'me' in owners";

r.use(playerCors);

const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(e=>{if(!res.headersSent)res.status(502).json({error:e.message})});

r.get("/music/library",requireMusicAccess("read"),wrap(async(req,res)=>{
 const a=await store.get(req.key.account);
 if(!a)return res.status(404).json({error:"This drive is no longer connected"});

 const [music]=await G.listQ(a,`${OWN} and mimeType='application/vnd.google-apps.folder' and name='Music' and 'root' in parents`,"id,name");
 if(!music)return res.json({albums:[],artists:[]});

 // Map every folder under Music. A folder's depth tells us whether it is an album (depth 1 or 2) and which artist it belongs to.
 const folders=await G.listQ(a,`${OWN} and mimeType='application/vnd.google-apps.folder'`,"id,name,parents");
 const kids=new Map();
 for(const f of folders)for(const p of f.parents||[]){if(!kids.has(p))kids.set(p,[]);kids.get(p).push(f)}
 const info=new Map(); // folder id -> {name, artist}
 const walk=(id,depth,top)=>{
  for(const f of kids.get(id)||[]){
   info.set(f.id,{name:f.name,artist:depth>=2?top:null});
   walk(f.id,depth+1,depth===1?f.name:top);
  }
 };
 walk(music.id,1,null);
 // Songs uploaded to a playlist with no album sit directly in Music. They are grouped as "Singles" so they still show here.
 info.set(music.id,{name:"Singles",artist:null});

 // Songs go into the album of the folder they sit in. Only songs uploaded from Spotimix are listed.
 const names=AUDIO_EXT.map(e=>`name contains '${e}'`).join(" or ");
 const files=await G.listQ(a,`${OWN} and appProperties has { key='source' and value='spotimix' } and mimeType!='application/vnd.google-apps.folder' and (mimeType contains 'audio/' or ${names})`,"id,name,size,mimeType,parents");
 const meta=await loadMeta(a);
 const {out:dur,added}=await durationsFor((id,range)=>rangeOf(a,id,range),files,meta.durations);
 if(added)markDirty(a);
 const albums=new Map();
 for(const f of files){
  const folder=(f.parents||[]).find(p=>info.has(p));
  if(!folder)continue;
  if(!albums.has(folder)){const i=info.get(folder);albums.set(folder,{id:folder,name:i.name,artist:i.artist,songs:[]})}
  albums.get(folder).songs.push({id:f.id,name:f.name,size:Number(f.size)||0,mime:f.mimeType,art:artUrl(f.id,req.key.id),duration:dur[f.id]??null});
 }

 const list=[...albums.values()]
  .map(al=>({...al,songs:al.songs.sort((x,y)=>x.name.localeCompare(y.name,undefined,{numeric:true}))}))
  .sort((x,y)=>x.name.localeCompare(y.name));

 const artists=new Map();
 for(const al of list){
  const key=al.artist||"Unknown artist";
  if(!artists.has(key))artists.set(key,[]);
  artists.get(key).push(al.id);
 }
 res.json({
  albums:list,
  artists:[...artists].map(([name,albumIds])=>({name,albums:albumIds}))
 });
}));

export default r;
