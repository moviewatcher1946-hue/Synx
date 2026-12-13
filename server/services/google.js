import {cfg} from "../config.js";import * as store from "./store.js";
const API="https://www.googleapis.com/drive/v3",CB=()=>cfg.origin+"/api/oauth/callback",tokens=new Map();
const tokReq=async b=>{
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:cfg.gid,client_secret:cfg.gsecret,...b})});
 const j=await r.json();if(!r.ok)throw new Error(j.error_description||"Google sign-in failed");return j;
};
export const authUrl=state=>"https://accounts.google.com/o/oauth2/v2/auth?"+new URLSearchParams({client_id:cfg.gid,redirect_uri:CB(),response_type:"code",scope:"https://www.googleapis.com/auth/drive openid email",access_type:"offline",prompt:"consent",state});
export async function connect(code){
 const t=await tokReq({code,grant_type:"authorization_code",redirect_uri:CB()});
 const me=await(await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:"Bearer "+t.access_token}})).json();
 return store.upsert(me.email,t.refresh_token);
}
export async function accessToken(a){
 const c=tokens.get(a.k);if(c&&c.exp>Date.now()+6e4)return {token:c.token,expiresIn:Math.floor((c.exp-Date.now())/1000)};
 const t=await tokReq({grant_type:"refresh_token",refresh_token:a.refreshToken});
 tokens.set(a.k,{token:t.access_token,exp:Date.now()+t.expires_in*1000});
 return {token:t.access_token,expiresIn:t.expires_in};
}
async function call(a,url,o={}){
 const {token}=await accessToken(a);
 const r=await fetch(url,{...o,headers:{Authorization:"Bearer "+token,...o.headers}});
 if(!r.ok)throw new Error(`Drive ${r.status}`);return r;
}
export async function quota(a){const q=(await(await call(a,`${API}/about?fields=storageQuota`)).json()).storageQuota;return {limit:+q.limit||15*2**30,used:+q.usage}}
// parents is needed to rebuild each file's folder path
const LISTED="id,name,size,mimeType,appProperties,ownedByMe,modifiedTime,starred,shared,parents";
export async function listQ(a,q,fields=LISTED){
 const out=[];let pt="";
 do{
  const u=`${API}/files?pageSize=1000&q=${encodeURIComponent(q)}&fields=nextPageToken,files(${fields})${pt?"&pageToken="+pt:""}`;
  const j=await(await call(a,u)).json();out.push(...j.files);pt=j.nextPageToken;
 }while(pt);
 return out;
}
export const files=a=>listQ(a,"trashed=false and 'me' in owners and mimeType!='application/vnd.google-apps.folder'");
// Every folder the account owns (not trashed), with its parent, so the dashboard can show the folder tree.
export const folders=a=>listQ(a,"trashed=false and 'me' in owners and mimeType='application/vnd.google-apps.folder'","id,name,parents");
// Moves a file to Trash (trashed=true) or brings it back (trashed=false). Trashed files stay recoverable until emptied.
export const setTrashed=(a,id,trashed)=>call(a,`${API}/files/${encodeURIComponent(id)}?fields=id`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({trashed})});
export const remove=(a,id)=>call(a,`${API}/files/${encodeURIComponent(id)}`,{method:"DELETE"});

// ---- Sharing ----
// Who can open a file. Lists the people and links that have access (the owner is left out).
export async function permissions(a,id){
 const j=await(await call(a,`${API}/files/${encodeURIComponent(id)}/permissions?fields=permissions(id,type,role,emailAddress,domain,allowFileDiscovery)`)).json();
 return (j.permissions||[]).filter(p=>p.role!=="owner");
}
// Share with one person by email (type "user") or with anyone who has the link (type "anyone").
// role is "reader" (view) or "writer" (edit). Google emails the person when it can.
export async function share(a,id,{type,role,email}){
 const body={type,role,...(type==="user"?{emailAddress:email}:{}),...(type==="anyone"?{allowFileDiscovery:false}:{})};
 const r=await call(a,`${API}/files/${encodeURIComponent(id)}/permissions?sendNotificationEmail=${type==="user"?"true":"false"}&fields=id`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 return r.json();
}
export const unshare=(a,id,permissionId)=>call(a,`${API}/files/${encodeURIComponent(id)}/permissions/${encodeURIComponent(permissionId)}`,{method:"DELETE"});

// Origin must match the site so the BROWSER may PUT bytes to the returned session URL (CORS).
export async function session(a,{name,size,mime,props,parent}){
 const {token}=await accessToken(a);
 const r=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Type":mime,"X-Upload-Content-Length":String(size),Origin:cfg.origin},body:JSON.stringify({name,appProperties:props,...(parent?{parents:[parent]}:{})})});
 if(!r.ok)throw new Error(`Drive ${r.status}`);return r.headers.get("location");
}
// Finds a folder by name inside `parent` (or creates it). Drive allows duplicate names, so finding first avoids clutter.
const q=s=>String(s).replace(/\\/g,"\\\\").replace(/'/g,"\\'");
export async function findOrCreateFolder(a,parent,name){
 const Q=`mimeType='application/vnd.google-apps.folder' and trashed=false and name='${q(name)}' and '${parent}' in parents`;
 const j=await(await call(a,`${API}/files?pageSize=1&fields=files(id)&q=${encodeURIComponent(Q)}`)).json();
 if(j.files?.[0])return j.files[0].id;
 const r=await call(a,`${API}/files?fields=id`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,mimeType:"application/vnd.google-apps.folder",parents:[parent]})});
 return (await r.json()).id;
}
