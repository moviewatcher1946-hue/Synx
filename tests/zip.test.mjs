import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

const {buildZip,tune}=await import("../public/js/folderzip.js");
const {api}=await import("../public/js/api.js");
tune.backoffMs=1;

test("folder becomes a valid zip: pooled parts, resume, skips, duplicate names",async()=>{
 const big=Buffer.alloc(9*2**20,"synx "),data={a:Buffer.from("hello"),b1:big.subarray(0,5e6),b2:big.subarray(5e6),c:Buffer.from("again")};
 api.token=async()=>({accessToken:"t",expiresIn:3600});
 let dropped=false;
 globalThis.fetch=async(url,{headers})=>{
  const id=url.split("/").pop().split("?")[0];
  if(id==="doc")return new Response(JSON.stringify({error:{errors:[{reason:"fileNotDownloadable"}]}}),{status:403});
  const from=+(/bytes=(\d+)-/.exec(headers.Range||"")?.[1]||0);
  if(id==="b2"&&!dropped){ // connection lost after the first 1000 bytes
   dropped=true;let sent=false;
   return new Response(new ReadableStream({pull(c){if(sent)return c.error(new Error("network"));sent=true;c.enqueue(new Uint8Array(data.b2.subarray(0,1000)))}}));
  }
  return new Response(new Uint8Array(data[id].subarray(from)),{status:from?206:200});
 };
 const f=(id,name,path,parts)=>({id,name,ext:"txt",acc:"1",path,bytes:data[id]?.length??big.length,parts});
 const files=[f("a","a","top"),f("c","a","top"),{...f("a","big","top/sub",[{acc:"1",id:"b1",bytes:5e6},{acc:"2",id:"b2",bytes:big.length-5e6}]),bytes:big.length},{...f("doc","notes","top"),bytes:0}];
 const out=[];
 const {skipped}=await buildZip({root:"top",files,dirs:["top","top/sub","top/empty"]},async b=>{out.push(Buffer.from(b))},()=>{});
 assert.deepEqual(skipped,["notes.txt"]);
 assert.ok(dropped);
 const zip=join(mkdtempSync(join(tmpdir(),"z-")),"t.zip");writeFileSync(zip,Buffer.concat(out));
 const py=`import zipfile,sys,hashlib,json
z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None
print(json.dumps({i.filename:hashlib.md5(z.read(i)).hexdigest() for i in z.infolist()}))`;
 const got=JSON.parse(execFileSync("python3",["-c",py,zip]));
 const {createHash}=await import("node:crypto");const md5=b=>createHash("md5").update(b).digest("hex");
 assert.deepEqual(got,{"empty/":md5(""),"sub/":md5(""),"a.txt":md5(data.a),"a (2).txt":md5(data.c),"sub/big.txt":md5(big)});
});
