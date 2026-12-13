import {accessToken} from "./google.js";
// Renames one file on Google Drive. The name is the full name with its extension, as shown in the list.
export async function renameFile(a,id,name){
 const {token}=await accessToken(a);
 const r=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name`,{
  method:"PATCH",
  headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify({name})
 });
 if(!r.ok)throw new Error(`Drive ${r.status}`);
 return r.json();
}
