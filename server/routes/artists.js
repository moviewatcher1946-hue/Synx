// Artist photos. Each artist can have one picture, saved as a small file in your drive (synx-artist-images.json),
// so it survives redeploys and shows on every device.
import {Router} from "express";
import {requireMusicAccess,playerCors} from "../middleware/keyAuth.js";
import * as store from "../services/store.js";
import * as G from "../services/google.js";

const r=Router();
const FILE="synx-artist-images.json";
const DRIVE="https://www.googleapis.com/drive/v3";
const UPLOAD="https://www.googleapis.com/upload/drive/v3";
const MAX_IMAGE=400*1024; // one photo, as a data address: about 400 KB

r.use(playerCors);

const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(e=>{if(!res.headersSent)res.status(e.status||502).json({error:e.message})});

async function fileFor(a,token){
 const [f]=await G.listQ(a,`trashed=false and name='${FILE}' and 'me' in owners`,"id");
 return f||null;
}

async function readImages(a){
 const token=(await G.accessToken(a)).token;
 const f=await fileFor(a,token);
 if(!f)return {};
 const res=await fetch(`${DRIVE}/files/${f.id}?alt=media`,{headers:{Authorization:"Bearer "+token}});
 if(!res.ok)throw new Error(`Drive ${res.status}`);
 return (await res.json()).images||{};
}

// All artist photos for your drive: { "<artist name>": "data:image/...;base64,..." }
r.get("/music/artist-images",requireMusicAccess("read"),wrap(async(req,res)=>{
 const a=await store.get(req.key.account);
 if(!a)return res.status(404).json({error:"This drive is no longer connected"});
 res.set("Cache-Control","no-store").json({images:await readImages(a)});
}));

// Set or remove one artist's photo. Body: { name, image } where image is a data address, or empty to remove it.
r.put("/music/artist-images",requireMusicAccess("send"),wrap(async(req,res)=>{
 const {name,image}=req.body||{};
 if(typeof name!=="string"||!name.trim()||name.length>200)return res.status(400).json({error:"Name the artist."});
 if(image!==""&&image!==undefined&&(typeof image!=="string"||!/^data:image\/(jpeg|png|webp);base64,/.test(image)||image.length>MAX_IMAGE))
  return res.status(400).json({error:"Pick a JPG, PNG or WebP photo under 300 KB."});
 const a=await store.get(req.key.account);
 if(!a)return res.status(404).json({error:"This drive is no longer connected"});
 const token=(await G.accessToken(a)).token;
 const images=await readImages(a);
 if(image)images[name.trim()]=image;
 else delete images[name.trim()];
 const data=JSON.stringify({images});
 const f=await fileFor(a,token);
 let up;
 if(f){
  up=await fetch(`${UPLOAD}/files/${f.id}?uploadType=media`,{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:data});
 }else{
  const b="synx"+Math.random().toString(16).slice(2);
  const body=`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:FILE,mimeType:"application/json"})}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`;
  up=await fetch(`${UPLOAD}/files?uploadType=multipart`,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":`multipart/related; boundary=${b}`},body});
 }
 if(!up.ok)throw new Error(`Drive ${up.status}`);
 res.json({ok:true});
}));

export default r;
