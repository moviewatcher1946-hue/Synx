// Song length in seconds, read from the file's own header. Only the start of the file is needed
// (plus the end for an M4A whose header sits at the end). Returns null when it cannot tell.
const MP3_BR1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
const MP3_BR2=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
const MP3_SR={3:[44100,48000,32000],2:[22050,24000,16000],0:[11025,12000,8000]};
const syncsafe=(b,o)=>((b[o]&0x7f)<<21)|((b[o+1]&0x7f)<<14)|((b[o+2]&0x7f)<<7)|(b[o+3]&0x7f);

function flac(b){
 if(b.toString("latin1",0,4)!=="fLaC")return null;
 const sr=(b[18]<<12)|(b[19]<<4)|(b[20]>>4);
 const total=(b[21]&0x0f)*2**32+b.readUInt32BE(22);
 return sr&&total?total/sr:null;
}

function wav(b){
 if(b.toString("latin1",0,4)!=="RIFF"||b.toString("latin1",8,12)!=="WAVE")return null;
 let p=12,byteRate=0,dataSize=0;
 while(p+8<=b.length){
  const id=b.toString("latin1",p,p+4),sz=b.readUInt32LE(p+4);
  if(id==="fmt ")byteRate=b.readUInt32LE(p+16);
  if(id==="data"){dataSize=sz;break}
  p+=8+sz+(sz&1);
 }
 return byteRate&&dataSize?dataSize/byteRate:null;
}

function mp4(b){
 const i=b.indexOf("mvhd",0,"latin1");
 if(i<4)return null;
 const v=b[i+4];
 const ts=v===1?b.readUInt32BE(i+24):b.readUInt32BE(i+16);
 const dur=v===1?Number(b.readBigUInt64BE(i+28)):b.readUInt32BE(i+20);
 return ts&&dur?dur/ts:null;
}

function mp3(b,size){
 let start=0;
 if(b.toString("latin1",0,3)==="ID3")start=10+syncsafe(b,6);
 for(let i=start;i+4<b.length;i++){
  if(b[i]!==0xff||(b[i+1]&0xe0)!==0xe0)continue;
  const ver=(b[i+1]>>3)&3,layer=(b[i+1]>>1)&3;
  if(layer!==1||ver===1)continue; // MP3 (Layer III) only
  const bi=b[i+2]>>4,si=(b[i+2]>>2)&3;
  if(bi===0||bi===15||si===3)continue;
  const sr=MP3_SR[ver][si];
  const mpeg1=ver===3;
  const br=(mpeg1?MP3_BR1:MP3_BR2)[bi]*1000;
  const spf=mpeg1?1152:576;
  // Variable-bitrate files carry a Xing or Info header with the exact frame count.
  const near=b.subarray(i,Math.min(b.length,i+200));
  let t=near.indexOf("Xing");
  if(t<0)t=near.indexOf("Info");
  if(t>=0&&t+12<=near.length){const flags=near.readUInt32BE(t+4);if(flags&1)return near.readUInt32BE(t+8)*spf/sr}
  // Constant bitrate: the audio size divided by the bitrate.
  const audioBytes=(size||0)-start;
  return audioBytes>0?audioBytes*8/br:null;
 }
 return null;
}

// buf: the start of the file (and, for M4A, possibly the end). size: the whole file's size in bytes.
export function durationOf(buf,size){
 try{
  let s=null;
  if(buf.toString("latin1",0,4)==="fLaC")s=flac(buf);
  else if(buf.toString("latin1",0,4)==="RIFF")s=wav(buf);
  else if(buf.toString("latin1",4,8)==="ftyp"||buf.indexOf("mvhd",0,"latin1")>=0)s=mp4(buf);
  else s=mp3(buf,size);
  return s&&isFinite(s)&&s>0?Math.round(s*1000)/1000:null;
 }catch{return null}
}

// Reads in progress, by file id. Two requests for the same song (the song list and the library load together)
// share one read instead of each reading the file.
const inflight=new Map();
const readOne=async(rangeFn,f)=>{
 const size=Number(f.size)||0;
 const head=await rangeFn(f.id,"bytes=0-262143");
 let d=durationOf(head,size);
 if(d==null&&size>262144&&head.toString("latin1",4,8)==="ftyp")d=durationOf(await rangeFn(f.id,`bytes=${Math.max(0,size-524288)}-`),size);
 return d;
};

// Lengths for many songs at once. rangeFn(id, range) returns the bytes of that range of a file.
// known: lengths already saved, by file id. Only songs not in it are read, and the new lengths are added to it.
// Returns the length of every song, and how many were newly read.
export async function durationsFor(rangeFn,files,known){
 const out={};
 let added=0;
 const todo=files.filter(f=>!(f.id in known));
 let i=0;
 const worker=async()=>{
  while(i<todo.length){
   const f=todo[i++];
   try{
    let p=inflight.get(f.id);
    if(!p){p=readOne(rangeFn,f).finally(()=>inflight.delete(f.id));inflight.set(f.id,p)}
    known[f.id]=await p;
    added++;
   }catch{} // not saved, so the next load tries again
  }
 };
 await Promise.all(Array.from({length:6},worker));
 for(const f of files)if(f.id in known)out[f.id]=known[f.id];
 return {out,added};
}

// Artist and album names from a song's own tags: ID3 (MP3) and iTunes tags (M4A). Returns {artist, album} or null.
function decodeText(b){
 if(!b.length)return "";
 const enc=b[0];
 let t;
 if(enc===1||enc===2){
  let body=b.subarray(1),be=enc===2;
  if(enc===1&&body[0]===0xfe&&body[1]===0xff){be=true;body=body.subarray(2)}
  else if(enc===1&&body[0]===0xff&&body[1]===0xfe){body=body.subarray(2)}
  const u=Buffer.from(body.subarray(0,body.length-(body.length%2)));
  if(be)u.swap16();
  t=u.toString("utf16le");
 }else if(enc===3)t=b.subarray(1).toString("utf8");
 else t=b.subarray(1).toString("latin1");
 return t.replace(/\0[\s\S]*$/,"").trim();
}
function id3Text(buf){
 const ver=buf[3];
 const size=syncsafe(buf,6);
 const end=Math.min(buf.length,10+size);
 const out={};
 let p=10;
 while(p+10<=end){
  const id=buf.toString("latin1",p,p+4);
  if(id[0]==="\0")break;
  const fsize=ver===4?syncsafe(buf,p+4):buf.readUInt32BE(p+4);
  const bs=p+10,be=Math.min(end,bs+fsize);
  if(id==="TPE1"||id==="TPE2"||id==="TALB")out[id]=decodeText(buf.subarray(bs,be));
  p=be;
 }
 return out;
}
function mp4Tags(b){
 const read=sig=>{
  const i=b.indexOf(Buffer.from(sig,"latin1"));
  if(i<4)return null;
  const d=b.indexOf("data",i,"latin1");
  if(d<0||d-i>200)return null;
  const size=b.readUInt32BE(d-4);
  const text=b.subarray(d+12,Math.min(b.length,d-4+size)).toString("utf8").trim();
  return text||null;
 };
 return {artist:read("\xa9ART")||read("aART"),album:read("\xa9alb")};
}
export function tagsOf(buf){
 try{
  if(buf.toString("latin1",0,3)==="ID3"){
   const t=id3Text(buf);
   return {artist:t.TPE1||t.TPE2||null,album:t.TALB||null};
  }
  if(buf.toString("latin1",4,8)==="ftyp"||buf.indexOf("moov",0,"latin1")>=0)return mp4Tags(buf);
  return null;
 }catch{return null}
}

// Tags for many songs at once, saved in known like the lengths are. Same reading rules as durationsFor.
export async function tagsFor(rangeFn,files,known){
 const out={};
 let added=0;
 const todo=files.filter(f=>!(f.id in known));
 let i=0;
 const worker=async()=>{
  while(i<todo.length){
   const f=todo[i++];
   try{
    const size=Number(f.size)||0;
    const head=await rangeFn(f.id,"bytes=0-262143");
    let t=tagsOf(head);
    if(!(t&&t.artist)&&size>262144&&head.toString("latin1",4,8)==="ftyp")t=tagsOf(await rangeFn(f.id,`bytes=${Math.max(0,size-524288)}-`))||t;
    known[f.id]=t;
    added++;
   }catch{}
  }
 };
 await Promise.all(Array.from({length:6},worker));
 for(const f of files)if(f.id in known)out[f.id]=known[f.id];
 return {out,added};
}
