// Small streaming ZIP writer (deflate, UTF-8 names, ZIP64). Nothing is held in memory except the file list.
const U32=0xFFFFFFFF;
const TABLE=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0});

// Little-endian record builder: fields are [size in bytes, value].
function rec(fields,tail=[]){
 const head=fields.reduce((s,f)=>s+f[0],0),out=new Uint8Array(head+tail.reduce((s,t)=>s+t.length,0)),v=new DataView(out.buffer);
 let o=0;
 for(const [n,x] of fields){
  if(n===2)v.setUint16(o,x,true);else if(n===4)v.setUint32(o,x,true);else v.setBigUint64(o,BigInt(x),true);
  o+=n;
 }
 for(const t of tail){out.set(t,o);o+=t.length}
 return out;
}
const dos=d=>{
 const t=new Date(d||Date.now()),y=Math.max(1980,t.getFullYear()||1980);
 return [(t.getHours()<<11)|(t.getMinutes()<<5)|(t.getSeconds()>>1),((y-1980)<<9)|((t.getMonth()+1)<<5)|t.getDate()];
};

export function createZip(write){
 const entries=[],enc=new TextEncoder();let at=0;
 const put=async b=>{await write(b);at+=b.length};

 async function local(e){
  const extra=e.big?rec([[2,1],[2,16],[8,0],[8,0]]):new Uint8Array(0),s=e.big?U32:0;
  await put(rec([[4,0x04034b50],[2,45],[2,e.flags],[2,e.method],[2,e.time],[2,e.date],[4,0],[4,s],[4,s],[2,e.name.length],[2,extra.length]],[e.name,extra]));
 }
 return {
  async addDir(path,modified){
   const [time,date]=dos(modified),e={name:enc.encode(path+"/"),flags:0x800,method:0,time,date,crc:0,size:0,csize:0,at,dir:true};
   await local(e);entries.push(e);
  },
  // `stream` yields the file's bytes. `size` is the expected size and decides whether ZIP64 fields are needed.
  async addFile(path,modified,size,stream){
   const [time,date]=dos(modified),e={name:enc.encode(path),flags:0x808,method:8,time,date,at,big:size>0xF0000000,size:0,csize:0};
   await local(e);
   let c=U32;
   const count=new TransformStream({transform(chunk,ctl){
    for(let i=0;i<chunk.length;i++)c=TABLE[(c^chunk[i])&255]^(c>>>8);
    e.size+=chunk.length;ctl.enqueue(chunk);
   }});
   const rd=stream.pipeThrough(count).pipeThrough(new CompressionStream("deflate-raw")).getReader();
   for(;;){const {done,value}=await rd.read();if(done)break;e.csize+=value.length;await put(value)}
   e.crc=(c^U32)>>>0;
   const n=e.big?8:4;
   await put(rec([[4,0x08074b50],[4,e.crc],[n,e.csize],[n,e.size]]));
   entries.push(e);
  },
  async finish(){
   const start=at;
   for(const e of entries){
    const big=e.big||e.at>=U32,extra=big?rec([[2,1],[2,24],[8,e.size],[8,e.csize],[8,e.at]]):new Uint8Array(0);
    await put(rec([[4,0x02014b50],[2,45],[2,45],[2,e.flags],[2,e.method],[2,e.time],[2,e.date],[4,e.crc],
     [4,big?U32:e.csize],[4,big?U32:e.size],[2,e.name.length],[2,extra.length],[2,0],[2,0],[2,0],[4,e.dir?0x10:0],[4,big?U32:e.at]],[e.name,extra]));
   }
   const len=at-start,n=entries.length;
   if(n>=0xFFFF||start>=U32||len>=U32){
    const z=at;
    await put(rec([[4,0x06064b50],[8,44],[2,45],[2,45],[4,0],[4,0],[8,n],[8,n],[8,len],[8,start]]));
    await put(rec([[4,0x07064b50],[4,0],[8,z],[4,1]]));
   }
   await put(rec([[4,0x06054b50],[2,0],[2,0],[2,Math.min(n,0xFFFF)],[2,Math.min(n,0xFFFF)],[4,Math.min(len,U32)],[4,Math.min(start,U32)],[2,0]]));
  }
 };
}
