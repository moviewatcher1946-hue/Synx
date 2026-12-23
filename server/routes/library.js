// Library: songs grouped into albums and artists. Artists and albums come from each song's own tags
// (artist, album). A song with no tags falls back to the folder it sits in: Music/<Artist>/<Album>/<song>.mp3.
import {Router} from "express";
import {requireMusicAccess,playerCors} from "../middleware/keyAuth.js";
import * as store from "../services/store.js";
import * as G from "../services/google.js";
import {artUrl} from "../services/art.js";
import {durationsFor,tagsFor} from "../services/duration.js";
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
const UNKNOWN="Unknown artist";

// "Alice; Bob" or "Alice/Bob" -> ["Alice","Bob"]
const splitArtists=s=>String(s||"").split(/\s*[;\/]\s*/).map(x=>x.trim()).filter(Boolean);

r.use(playerCors);

const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(e=>{if(!res.headersSent)res.status(502).json({error:e.message})});

r.get("/music/library",requireMusicAccess("read"),wrap(async(req,res)=>{
 const a=await store.get(req.key.account);
 if(!a)return res.status(404).json({error:"This drive is no longer connected"});

 const [music]=await G.listQ(a,`${OWN} and mimeType='application/vnd.google-apps.folder' and name='Music' and 'root' in parents`,"id,name");
 if(!music)return res.json({albums:[],artists:[]});

 // Folders under Music, for songs without tags: depth 1 is an album, depth 2 is an artist's album.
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

 // Only songs uploaded from Spotimix are listed.
 const names=AUDIO_EXT.map(e=>`name contains '${e}'`).join(" or ");
 const files=await G.listQ(a,`${OWN} and appProperties has { key='source' and value='spotimix' } and mimeType!='application/vnd.google-apps.folder' and (mimeType contains 'audio/' or ${names})`,"id,name,size,mimeType,parents");
 const meta=await loadMeta(a);
 const {out:dur,added:addedDur}=await durationsFor((id,range)=>rangeOf(a,id,range),files,meta.durations);
 const {out:tags,added:addedTags}=await tagsFor((id,range)=>rangeOf(a,id,range),files,meta.tags);
 if(addedDur||addedTags)markDirty(a);

 // Group songs by album: the tag album if there is one, otherwise the folder they sit in.
 const albums=new Map();
 for(const f of files){
  const folder=(f.parents||[]).find(p=>info.has(p));
  const t=tags[f.id]||{};
  const tagArtists=splitArtists(t.artist);
  const key=t.album?`tag:${t.album}`:(folder?`folder:${folder}`:null);
  if(!key)continue;
  if(!albums.has(key)){
   const fi=folder?info.get(folder):null;
   albums.set(key,{id:key,name:t.album||fi?.name||"Singles",folderArtist:fi?.artist||null,songs:[],artistCount:new Map()});
  }
  const al=albums.get(key);
  for(const x of tagArtists)al.artistCount.set(x,(al.artistCount.get(x)||0)+1);
  al.songs.push({id:f.id,name:f.name,size:Number(f.size)||0,mime:f.mimeType,art:artUrl(f.id,req.key.id),duration:dur[f.id]??null,artists:tagArtists.length?tagArtists:[al.folderArtist||UNKNOWN]});
 }

 // An album's artist: the one most of its songs credit, else the folder's artist.
 const list=[...albums.values()].map(al=>{
  let artist=al.folderArtist;
  let best=0;
  for(const [name,n] of al.artistCount)if(n>best){best=n;artist=name}
  return {id:al.id,name:al.name,artist:artist||null,songs:al.songs.sort((x,y)=>x.name.localeCompare(y.name,undefined,{numeric:true}))};
 }).sort((x,y)=>x.name.localeCompare(y.name));

 // Artists: every name credited on a song, with the albums they appear on and their photo if you set one.
 const artistAlbums=new Map();
 for(const al of list)for(const s of al.songs)for(const name of s.artists){
  if(!artistAlbums.has(name))artistAlbums.set(name,new Set());
  artistAlbums.get(name).add(al.id);
 }
 const artists=[...artistAlbums].map(([name,ids])=>({name,albums:[...ids],image:meta.artists[name]||null}))
  .sort((x,y)=>x.name.localeCompare(y.name));

 res.json({albums:list,artists});
}));

export default r;
