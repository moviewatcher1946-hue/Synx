// Folder paths: browser reading (paths.js) and server tree creation (services/folders.js).
import "./env.mjs";
import assert from "node:assert";
import {fromDrop,fromPicker} from "../public/js/paths.js";
import {cleanDir,folderPath,forget} from "../server/services/folders.js";

// --- browser: drop with nested folders keeps every path
{
 const dir=(name,children)=>({name,isFile:false,isDirectory:true,createReader(){let done=false;return {readEntries(res){if(done)return res([]);done=true;res(children)}}}});
 const f=(name)=>({name,isFile:true,isDirectory:false,file(res){res({name,size:1})}});
 const tree=dir("Photos",[f("a.jpg"),dir("2024",[f("b.jpg"),dir("Trip",[f("c.jpg")])])]);
 const dt={items:[{kind:"file",webkitGetAsEntry:()=>tree}],files:[]};
 const out=await fromDrop(dt);
 const got=Object.fromEntries(out.map(x=>[x.file.name,x.dir]));
 assert.deepEqual(got,{"a.jpg":"Photos","b.jpg":"Photos/2024","c.jpg":"Photos/2024/Trip"});
 console.log("ok: dropped folder keeps its tree");
}
// --- browser: plain drop of loose files has no folder
{
 const loose=[{name:"x.txt",size:1}];
 const out=await fromDrop({items:[],files:loose});
 assert.deepEqual(out.map(x=>x.dir),[""]);
 console.log("ok: loose files go to the root");
}
// --- browser: folder picker uses webkitRelativePath
{
 const out=fromPicker([{name:"a.jpg",size:1,webkitRelativePath:"Photos/2024/a.jpg"},{name:"top.txt",size:1,webkitRelativePath:""}]);
 assert.deepEqual(out.map(x=>x.dir),["Photos/2024",""]);
 console.log("ok: picked folder keeps its tree");
}
// --- server: names are cleaned
{
 assert.deepEqual(cleanDir("A//B/"),["A","B"]);
 assert.deepEqual(cleanDir(""),[]);
 for (const bad of ["../x","a/../b","a/./b","a\u0001b"]) assert.throws(()=>cleanDir(bad),/can't be used/,bad);
 assert.throws(()=>cleanDir(Array(21).fill("a").join("/")),/can't be used/);
 console.log("ok: unsafe folder names are rejected");
}
// --- server: creates each level once, even when files start together, and reuses on the next upload
{
 const calls=[];let n=0;
 const acc={k:"acc1",refreshToken:"r"};
 const realFetch=globalThis.fetch;
 // Stub Drive through fetch: find returns nothing, create returns a new id.
 globalThis.fetch=async(url,o={})=>{
  if(String(url).startsWith("https://oauth2.googleapis.com")) return new Response(JSON.stringify({access_token:"t",expires_in:3600}),{status:200});
  if(String(url).includes("/files?")&&!o.method){calls.push("find");return new Response(JSON.stringify({files:[]}),{status:200,headers:{"Content-Type":"application/json"}})}
  if(o.method==="POST"){calls.push("create:"+JSON.parse(o.body).name);return new Response(JSON.stringify({id:"id"+(++n)}),{status:200,headers:{"Content-Type":"application/json"}})}
  throw new Error("unexpected "+url);
 };
 try{
  const [a,b]=await Promise.all([folderPath(acc,["Photos","2024"]),folderPath(acc,["Photos","2024"])]);
  assert.equal(a,b,"parallel callers get the same folder");
  assert.equal(calls.filter(c=>c.startsWith("create")).length,2,"two levels created once each");
  const before=calls.length;
  await folderPath(acc,["Photos","2024"]);
  assert.equal(calls.length,before,"second upload reuses cached folders");
  forget("acc1");
  await folderPath(acc,["Photos"]);
  assert.ok(calls.length>before,"after forget, folders are looked up again");
  console.log("ok: folders created once, shared between parallel files, cache can be cleared");
 }finally{globalThis.fetch=realFetch}
}
console.log("all folder tests passed");
