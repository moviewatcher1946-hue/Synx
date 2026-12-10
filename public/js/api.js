// The only module that talks to YOUR backend. Small JSON only, never file bytes.
async function j(url,opt={}){
 const r=await fetch(url,{credentials:"same-origin",headers:{"Content-Type":"application/json"},...opt});
 if(r.status===401){const e=new Error("Sign in to see your accounts.");e.status=401;throw e}
 const body=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(body.error||`Request failed (${r.status})`);
 return body;
}
const post=(u,b,m="POST")=>j(u,{method:m,body:JSON.stringify(b)});
// Streams the upload plan: calls onHeader({id,count}) first, then onPart(i, part) as each Drive session is ready.
async function planStream(b,onHeader,onPart){
 const r=await fetch("/api/upload/plan",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});
 if(r.status===401){const e=new Error("Sign in to see your accounts.");e.status=401;throw e}
 if(!r.ok){const body=await r.json().catch(()=>({}));throw new Error(body.error||`Request failed (${r.status})`)}
 const reader=r.body.getReader(),dec=new TextDecoder();let buf="";
 const line=l=>{if(!l.trim())return;const m=JSON.parse(l);if(m.error)throw new Error(m.error);if(m.count!==undefined)onHeader(m);else onPart(m.i,m.part)};
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  buf+=dec.decode(value,{stream:true});let k;
  while((k=buf.indexOf("\n"))>=0){line(buf.slice(0,k));buf=buf.slice(k+1)}
 }
 line(buf+dec.decode());
}
export const api={
 planStream,
 overview:()=>j("/api/overview"),
 token:k=>post(`/api/accounts/${k}/token`),
 rename:(k,n)=>post(`/api/accounts/${k}`,{name:n},"PATCH"),
 icon:(k,icon)=>post(`/api/accounts/${k}`,{icon},"PATCH"),
 plan:b=>post("/api/upload/plan",b),
 folder:dir=>post("/api/folder",{dir}),
 remove:parts=>post("/api/files/delete",{parts}),
 setTrashed:(parts,trashed)=>post("/api/files/trashed",{parts,trashed}),
 view:n=>j(`/api/view/${n}`),
 assistant:message=>post("/api/assistant",{message}),
 logout:()=>post("/api/logout",{}),
};
