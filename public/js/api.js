// The only module that talks to YOUR backend. Small JSON only, never file bytes.
async function j(url,opt={}){
 const r=await fetch(url,{credentials:"same-origin",headers:{"Content-Type":"application/json"},...opt});
 if(r.status===401){const e=new Error("Sign in to see your accounts.");e.status=401;throw e}
 const body=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(body.error||`Request failed (${r.status})`);
 return body;
}
const post=(u,b,m="POST")=>j(u,{method:m,body:JSON.stringify(b)});
export const api={
 overview:()=>j("/api/overview"),
 token:k=>post(`/api/accounts/${k}/token`),
 rename:(k,n)=>post(`/api/accounts/${k}`,{name:n},"PATCH"),
 icon:(k,icon)=>post(`/api/accounts/${k}`,{icon},"PATCH"),
 plan:b=>post("/api/upload/plan",b),
 remove:parts=>post("/api/files/delete",{parts}),
 setTrashed:(parts,trashed)=>post("/api/files/trashed",{parts,trashed}),
 view:n=>j(`/api/view/${n}`),
 assistant:message=>post("/api/assistant",{message}),
 logout:()=>post("/api/logout",{}),
};
