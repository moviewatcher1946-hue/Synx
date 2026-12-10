// Reads dropped and picked files with their folder paths. Pure: no DOM, so it is unit-tested in Node.
// Read every file under a dropped folder (recursive). Each file keeps its folder path ("Photos/2024") so the server can
// recreate the same tree on Drive. Falls back to plain files when the browser has no entry API.
export async function fromDrop(dt){
 const items=[...(dt.items||[])].filter(i=>i.kind==="file");
 if(!items.length||!items[0].webkitGetAsEntry)return [...dt.files].map(file=>({file,dir:""}));
 const out=[];
 const walk=async(entry,dir)=>{
  if(entry.isFile){out.push({file:await new Promise((res,rej)=>entry.file(res,rej)),dir})}
  else if(entry.isDirectory){
   const sub=dir?`${dir}/${entry.name}`:entry.name;
   const reader=entry.createReader();
   for(;;){const batch=await new Promise((res,rej)=>reader.readEntries(res,rej));if(!batch.length)break;for(const e of batch)await walk(e,sub)}
  }
 };
 for(const it of items){const e=it.webkitGetAsEntry();if(e)await walk(e,"")}
 return out;
}
// Picked with the folder input: the browser reports the path as webkitRelativePath ("Photos/2024/a.jpg").
export const fromPicker=list=>[...list].map(file=>{const p=file.webkitRelativePath||"";return {file,dir:p.includes("/")?p.slice(0,p.lastIndexOf("/")):""}});
