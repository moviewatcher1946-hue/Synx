// Cover art taken from inside an audio file's own tags.
//  - MP3, and WAV files that carry an ID3 chunk: the APIC frame.
//  - M4A / AAC (MP4 files): the covr atom.
// Returns {mime, data} with the picture bytes, or null when the file has no embedded picture.
import crypto from "node:crypto";
import {cfg} from "../config.js";

const isJpeg=b=>b.length>3&&b[0]===0xff&&b[1]===0xd8;
const isPng=b=>b.length>4&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47;
const pick=b=>{
 if(!b||!b.length)return null;
 if(isJpeg(b))return{mime:"image/jpeg",data:b};
 if(isPng(b))return{mime:"image/png",data:b};
 return null;
};
const syncsafe=(b,o)=>((b[o]&0x7f)<<21)|((b[o+1]&0x7f)<<14)|((b[o+2]&0x7f)<<7)|(b[o+3]&0x7f);

// APIC body: text encoding, MIME type, picture type, description, then the picture bytes.
function apic(b){
 const enc=b[0];
 const mimeEnd=b.indexOf(0,1);
 if(mimeEnd<0)return null;
 let i=mimeEnd+1+1; // skip the picture type byte
 if(enc===1||enc===2){
  // UTF-16 description ends with two zero bytes
  for(;i+1<b.length;i+=2)if(b[i]===0&&b[i+1]===0){i+=2;break}
 }else{
  const d=b.indexOf(0,i);
  if(d<0)return null;
  i=d+1;
 }
 return pick(b.subarray(i));
}

function fromId3(buf,start){
 if(buf.toString("latin1",start,start+3)!=="ID3")return null;
 const ver=buf[start+3];
 const size=syncsafe(buf,start+6);
 const end=Math.min(buf.length,start+10+size);
 let p=start+10;
 while(p+10<=end){
  const id=buf.toString("latin1",p,p+4);
  if(id[0]==="\0")break; // padding
  const fsize=ver===4?syncsafe(buf,p+4):buf.readUInt32BE(p+4);
  const bodyStart=p+10;
  const bodyEnd=Math.min(end,bodyStart+fsize);
  if(id==="APIC"){const pic=apic(buf.subarray(bodyStart,bodyEnd));if(pic)return pic}
  p=bodyEnd;
 }
 return null;
}

function fromCovr(buf){
 const c=buf.indexOf("covr",0,"latin1");
 if(c<4)return null;
 const end=Math.min(buf.length,c-4+buf.readUInt32BE(c-4));
 const d=buf.indexOf("data",c,"latin1");
 if(d<0||d>end)return null;
 // data atom: size, "data", version and flags (4), reserved (4), then the picture
 return pick(buf.subarray(d+12,end));
}

export function extractArt(buf){
 const at=buf.indexOf("ID3",0,"latin1");
 const fromTag=at>=0?fromId3(buf,at):null;
 return fromTag||fromCovr(buf)||null;
}

// Signed links for one song and one key. The same link works from any domain.
export const sign=(id,kid)=>crypto.createHmac("sha256",cfg.secret).update(`${id}.${kid}`).digest("base64url");
export const artUrl=(id,kid)=>`${cfg.origin}/api/music/art/${encodeURIComponent(id)}?kid=${encodeURIComponent(kid)}&sig=${sign(id,kid)}`;
