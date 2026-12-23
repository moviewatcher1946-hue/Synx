// Music routes for the player. Key management needs you signed in to Synx. Song, playlist, and upload routes accept a music key or your Synx sign-in.
import {Router} from "express";
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import {Readable} from "node:stream";
import {cfg} from "../config.js";
import {requireAuth,eq} from "../middleware/auth.js";
import {requireMusicAccess,playerCors} from "../middleware/keyAuth.js";
import * as keys from "../services/keys.js";
import * as store from "../services/store.js";
import * as G from "../services/google.js";
import * as folders from "../services/folders.js";
import {artUrl,extractArt} from "../services/art.js";
import {durationsFor} from "../services/duration.js";
import {loadMeta,markDirty} from "../services/meta.js";

const r=Router();
const DRIVE="https://www.googleapis.com/drive/v3";
const UPLOAD="https://www.googleapis.com/upload/drive/v3";
const AUDIO={".mp3":"audio/mpeg",".flac":"audio/flac",".wav":"audio/wav",".ogg":"audio/ogg",".m4a":"audio/mp4",".aac":"audio/aac"};
const MAX_FILE=Infinity;   // no size limit on one upload
const DAILY_CAP=Infinity;  // no daily upload limit
const PLAYLIST_FILE="synx-playlists.json";
const CACHE_30_DAYS="private, max-age=2592000, immutable";

r.use(playerCors);

const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(e=>{if(!res.headersSent)res.status(e.status||502).json({error:e.message})});
const esc=s=>String(s).replace(/\\/g,"\\\\").replace(/'/g,"\\'");
const boundary=()=>"synx"+crypto.randomBytes(12).toString("hex");
const httpError=(status,message)=>Object.assign(new Error(message),{status});

async function accountFor(key){
 const a=await store.get(key.account);
 if(!a)throw httpError(404,"This drive is no longer connected");
 return a;
}
async function tokenFor(a){return (await G.accessToken(a)).token}
async function driveFile(a,id,fields){
 const res=await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=${fields}`,{headers:{Authorization:"Bearer "+await tokenFor(a)}});
 if(res.status===404)throw httpError(404,"Not found");
 if(!res.ok)throw new Error(`Drive ${res.status}`);
 return res.json();
}
async function rangeOf(a,id,range){
 const up=await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`,{headers:{Authorization:"Bearer "+await tokenFor(a),Range:range}});
 if(!up.ok&&up.status!==206)return Buffer.alloc(0);
 return Buffer.from(await up.arrayBuffer());
}
// Your own photo for an artist. It is shown in place of the default artist picture.
r.put("/music/artists/image",requireMusicAccess("send"),wrap(async(req,res)=>{
 const {name,image}=req.body||{};
 if(typeof name!=="string"||!name.trim()||name.length>200)return res.status(400).json({error:"Name the artist"});
 if(typeof image!=="string"||!/^data:image\/(jpeg|png|webp);base64,/.test(image)||image.length>400000)return res.status(400).json({error:"Pick a JPEG, PNG or WebP photo under about 300 KB"});
 const a=await accountFor(req.key);
 const meta=await loadMeta(a);
 meta.artists[name.trim()]=image;
 markDirty(a);
 res.json({ok:true});
}));

const isAudio=f=>f.mimeType?.startsWith("audio/")||Object.keys(AUDIO).some(e=>f.name?.toLowerCase().endsWith(e));

// Links are stable for a given file and key, so the browser can reuse its cached copy.
// Access still ends when the key is revoked, because the play route checks the key on every request.
const sign=(id,kid)=>crypto.createHmac("sha256",cfg.secret).update(`${id}.${kid}`).digest("base64url");
const playUrl=(id,kid)=>`${cfg.origin}/api/music/play/${encodeURIComponent(id)}?kid=${encodeURIComponent(kid)}&sig=${sign(id,kid)}`;

// ---- Key management (you, signed in to Synx) ----
r.post("/keys",requireAuth,wrap(async(req,res)=>{
 const {label,permission,account}=req.body||{};
 if(typeof label!=="string"||!label.trim()||label.trim().length>60)return res.status(400).json({error:"Name the key (up to 60 characters)."});
 if(!["read","send"].includes(permission))return res.status(400).json({error:"Permission must be read or send."});
 if(typeof account!=="string"||!(await store.get(account)))return res.status(400).json({error:"Pick a connected Google account."});
 const {secret,key}=await keys.createKey({label:label.trim(),perm:permission,account});
 res.status(201).json({secret,key}); // the secret is shown once; only its hash is stored
}));
r.get("/keys",requireAuth,wrap(async(req,res)=>res.json({keys:await keys.listKeys()})));
r.delete("/keys/:id",requireAuth,wrap(async(req,res)=>{
 if(!(await keys.revokeKey(req.params.id)))return res.status(404).json({error:"No such key"});
 res.json({ok:true});
}));

// ---- Songs (read). Only songs uploaded from Spotimix are listed. ----
r.get("/music/songs",requireMusicAccess("read"),wrap(async(req,res)=>{
 const a=await accountFor(req.key);
 const names=Object.keys(AUDIO).map(e=>`name contains '${esc(e)}'`).join(" or ");
 const files=await G.listQ(a,`trashed=false and 'me' in owners and appProperties has { key='source' and value='spotimix' } and mimeType!='application/vnd.google-apps.folder' and (mimeType contains 'audio/' or ${names})`,"id,name,size,mimeType,modifiedTime");
 const meta=await loadMeta(a);
 const {out:dur,added}=await durationsFor((id,range)=>rangeOf(a,id,range),files,meta.durations);
 if(added)markDirty(a);
 res.json({songs:files.map(f=>({id:f.id,name:f.name,size:Number(f.size)||0,mime:f.mimeType,modified:f.modifiedTime,art:artUrl(f.id,req.key.id),duration:dur[f.id]??null}))});
}));

// The link the player plays. Synx first asks Google Drive for the first byte with the server's own access.
// If Drive refuses, the player gets Drive's real status and message, instead of a silent failure.
r.get("/music/songs/:id/link",requireMusicAccess("read"),wrap(async(req,res)=>{
 const a=await accountFor(req.key);
 const f=await driveFile(a,req.params.id,"id,name,mimeType");
 if(!isAudio(f))throw httpError(404,"Not a song");
 const probe=await fetch(`${DRIVE}/files/${encodeURIComponent(f.id)}?alt=media`,{headers:{Authorization:"Bearer "+await tokenFor(a),Range:"bytes=0-0"}});
 if(!probe.ok&&probe.status!==206){
  const why=await probe.text().catch(()=>"");
  probe.body?.cancel().catch(()=>{});
  return res.status(502).json({error:`Google Drive refused this song (${probe.status}). ${why.slice(0,300)}`});
 }
 probe.body?.cancel().catch(()=>{});
 res.set("Cache-Control","no-store");
 res.json({url:playUrl(f.id,req.key.id)});
}));

// Cover art is read from inside the song file (its own tags), not from a separate image.
r.get("/music/songs/:id/cover",requireMusicAccess("read"),wrap(async(req,res)=>{
 res.json({url:artUrl(req.params.id,req.key.id)});
}));

// Art cache: each file's picture is read once, then kept (null = the file has no picture).
const artCache=new Map();
const ART_MAX=120*2**20;
async function embeddedArt(a,id,meta){
 if(artCache.has(id))return artCache.get(id);
 // Covers sit near the start of a file, so read only the first 2 MB. MP4 files can keep theirs at the end.
 const head=await rangeOf(a,id,"bytes=0-2097151");
 let art=extractArt(head);
 if(!art&&head.toString("latin1",4,8)==="ftyp"){
  const up=await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`,{headers:{Authorization:"Bearer "+await tokenFor(a)}});
  if(up.ok&&Number(up.headers.get("content-length")||0)<=ART_MAX)art=extractArt(Buffer.from(await up.arrayBuffer()));
  else up.body?.cancel().catch(()=>{});
 }
 if(artCache.size>=300)artCache.delete(artCache.keys().next().value);
 artCache.set(id,art);
 meta.art[id]=!!art; // remembered, so a song without a cover is never read again
 markDirty(a);
 return art;
}
r.get("/music/art/:id",wrap(async(req,res)=>{
 // The player reads cover colours from this image, so the browser must be allowed to read it from any site.
 // The link itself is the protection: it is only valid with its signature.
 res.set("Access-Control-Allow-Origin","*");
 const id=req.params.id,kid=String(req.query.kid||""),sig=String(req.query.sig||"");
 if(!eq(sig,sign(id,kid)))return res.status(403).json({error:"Link not valid"});
 const key=kid.startsWith("owner:")?{id:kid,account:kid.slice(6),perm:"send",revoked:false}:await keys.getKey(kid);
 if(!key||key.revoked)return res.status(403).json({error:"Link not valid"});
 const a=await accountFor(key);
 const meta=await loadMeta(a);
 if(meta.art[id]===false)return res.status(404).end();
 const art=await embeddedArt(a,id,meta);
 if(!art)return res.status(404).end();
 res.set({"Content-Type":art.mime,"Cache-Control":CACHE_30_DAYS,"ETag":`"art-${id}"`});
 res.end(art.data);
}));

// ---- Playing. The browser caches each file. A repeat request sends a 304 and no audio. ----
r.get("/music/play/:id",wrap(async(req,res)=>{
 const id=req.params.id,kid=String(req.query.kid||""),sig=String(req.query.sig||"");
 if(!eq(sig,sign(id,kid)))return res.status(403).json({error:"Link not valid"});
 // Links made from your Synx sign-in carry "owner:<account>". Other links name a music key.
 const key=kid.startsWith("owner:")?{id:kid,account:kid.slice(6),perm:"send",revoked:false}:await keys.getKey(kid);
 if(!key||key.revoked)return res.status(403).json({error:"Link not valid"});
 // Uploaded files are never changed in place, so one file id always means the same bytes.
 const etag=`"${id}"`;
 res.set({"Cache-Control":CACHE_30_DAYS,"ETag":etag,"Accept-Ranges":"bytes"});
 if(req.get("If-None-Match")===etag)return res.status(304).end();
 const a=await accountFor(key);
 const up=await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`,{headers:{Authorization:"Bearer "+await tokenFor(a),...(req.headers.range?{Range:req.headers.range}:{})}});
 if(!up.ok&&up.status!==206){
  const why=await up.text().catch(()=>"");
  return res.status(up.status===404?404:502).json({error:`Google Drive refused this song (${up.status}). ${why.slice(0,300)}`});
 }
 res.status(up.status);
 for(const h of ["content-type","content-length","content-range"]){const v=up.headers.get(h);if(v)res.set(h,v)}
 req.on("close",()=>up.body?.cancel().catch(()=>{}));
 Readable.fromWeb(up.body).on("error",()=>res.destroy()).pipe(res);
}));

// ---- Playlists (one file in the drive). Reading needs read access; saving needs send. ----
async function playlistFile(a){
 const [f]=await G.listQ(a,`trashed=false and name='${PLAYLIST_FILE}' and 'me' in owners`,"id");
 return f||null;
}
r.get("/music/playlists",requireMusicAccess("read"),wrap(async(req,res)=>{
 const a=await accountFor(req.key);
 const f=await playlistFile(a);
 if(!f)return res.json({playlists:[]});
 const body=await fetch(`${DRIVE}/files/${f.id}?alt=media`,{headers:{Authorization:"Bearer "+await tokenFor(a)}});
 if(!body.ok)throw new Error(`Drive ${body.status}`);
 res.set("Cache-Control","no-store");
 res.json(await body.json());
}));
const playlistsOk=p=>p&&Array.isArray(p.playlists)&&p.playlists.length<=100&&p.playlists.every(x=>x&&typeof x.id==="string"&&x.id.length<=64&&typeof x.name==="string"&&x.name.length<=100&&Array.isArray(x.songs)&&x.songs.length<=5000&&x.songs.every(s=>typeof s==="string"&&s.length<=200));
r.put("/music/playlists",requireMusicAccess("send"),wrap(async(req,res)=>{
 if(!playlistsOk(req.body))return res.status(400).json({error:"Playlist data is not in the right shape"});
 const a=await accountFor(req.key);
 const t=await tokenFor(a);
 const data=JSON.stringify({playlists:req.body.playlists});
 const f=await playlistFile(a);
 let up;
 if(f){
  up=await fetch(`${UPLOAD}/files/${f.id}?uploadType=media`,{method:"PATCH",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:data});
 }else{
  const b=boundary();
  const body=`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:PLAYLIST_FILE,mimeType:"application/json"})}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`;
  up=await fetch(`${UPLOAD}/files?uploadType=multipart`,{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":`multipart/related; boundary=${b}`},body});
 }
 if(!up.ok)throw new Error(`Drive ${up.status}`);
 res.json({ok:true});
}));

// ---- Upload (send). Audio only, checked by file header. Never overwrites or deletes. ----
function looksLikeAudio(b){
 if(b.length<12)return false;
 const s=(o,n)=>b.toString("latin1",o,o+n);
 if(s(0,3)==="ID3")return true;                                    // MP3 with tags
 if(b[0]===0xff&&(b[1]&0xe0)===0xe0)return true;                   // MP3 or AAC frame
 if(s(0,4)==="fLaC"||s(0,4)==="OggS")return true;                  // FLAC, Ogg
 if(s(0,4)==="RIFF"&&s(8,4)==="WAVE")return true;                  // WAV
 if(s(4,4)==="ftyp"&&["M4A ","M4B "].includes(s(8,4)))return true; // M4A
 return false;
}
// Optional sub-folders under Music, e.g. "Artist/Album". At most two levels, no slashes inside a name.
const folderParts=v=>String(v||"").split("/").map(x=>x.replace(/[\x00-\x1f\x7f\\]/g,"").trim().slice(0,100)).filter(Boolean).slice(0,2);
r.post("/music/upload",requireMusicAccess("send"),(req,res,next)=>{
 const len=Number(req.headers["content-length"]);
 if(!len)return res.status(411).json({error:"Send a Content-Length header"});
 next();
},express.raw({type:()=>true,limit:MAX_FILE}),wrap(async(req,res)=>{
 const name=path.basename(String(req.query.name||"")).replace(/[\x00-\x1f\x7f\\/]/g,"").trim().slice(0,200);
 const ext=path.extname(name).toLowerCase();
 if(!name||!AUDIO[ext])return res.status(400).json({error:`Only audio files: ${Object.keys(AUDIO).join(", ")}`});
 const buf=req.body;
 if(!Buffer.isBuffer(buf)||!buf.length)return res.status(400).json({error:"Empty file"});
 if(!looksLikeAudio(buf))return res.status(415).json({error:"This file is not audio"});
 const a=await accountFor(req.key);
 if(Number.isFinite(DAILY_CAP)&&!(await keys.reserveUpload(req.key.id,buf.length,DAILY_CAP)))return res.status(429).json({error:"Daily upload limit reached for this key"});
 try{
  const parent=await folders.folderPath(a,["Music",...folderParts(req.query.folder)]);
  const existing=await G.listQ(a,`trashed=false and name='${esc(name)}' and '${esc(parent)}' in parents`,"id");
  if(existing.length){if(Number.isFinite(DAILY_CAP))await keys.releaseUpload(req.key.id,buf.length);return res.status(409).json({error:"A file with this name already exists"})}
  const t=await tokenFor(a),b=boundary();
  const head=Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name,parents:[parent],appProperties:{source:"spotimix"}})}\r\n--${b}\r\nContent-Type: ${AUDIO[ext]}\r\n\r\n`);
  const tail=Buffer.from(`\r\n--${b}--`);
  const up=await fetch(`${UPLOAD}/files?uploadType=multipart&fields=id,name`,{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":`multipart/related; boundary=${b}`},body:Buffer.concat([head,buf,tail])});
  if(!up.ok)throw new Error(`Drive ${up.status}`);
  const f=await up.json();
  res.status(201).json({id:f.id,name:f.name,size:buf.length});
 }catch(e){if(Number.isFinite(DAILY_CAP))await keys.releaseUpload(req.key.id,buf.length);throw e}
}));

export default r;
