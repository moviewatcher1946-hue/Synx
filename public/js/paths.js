// Reads dropped and picked files with their folder paths. Pure: no DOM, so it is unit-tested in Node.
// Each file keeps its folder path ("Photos/2024") so the server can recreate the same tree on Drive.
// Folders that hold nothing (directly or below) come back as {file:null, dir, empty:true} so they are created too.
export async function fromDrop(dt){
 const items=[...(dt.items||[])].filter(i=>i.kind==="file");
 if(!items.length||!items[0].webkitGetAsEntry)return [...dt.files].map(file=>({file,dir:""}));
 const out=[],dirs=new Set();
 const walk=async(entry,dir)=>{
  if(entry.isFile){out.push({file:await new Promise((res,rej)=>entry.file(res,rej)),dir})}
  else if(entry.isDirectory){
   const sub=dir?`${dir}/${entry.name}`:entry.name;
   dirs.add(sub);
   const reader=entry.createReader();
   for(;;){const batch=await new Promise((res,rej)=>reader.readEntries(res,rej));if(!batch.length)break;for(const e of batch)await walk(e,sub)}
  }
 };
 for(const it of items){const e=it.webkitGetAsEntry();if(e)await walk(e,"")}
 // A folder is empty when no file sits in it or in anything below it.
 const fileDirs=out.map(x=>x.dir).filter(Boolean);
 for(const d of dirs){
  if(!fileDirs.some(f=>f===d||f.startsWith(d+"/")))out.push({file:null,dir:d,empty:true});
 }
 return out;
}
// Picked with the folder input: the browser reports the path as webkitRelativePath ("Photos/2024/a.jpg").
// The picker cannot see empty folders, so only folders that hold files come through here.
export const fromPicker=list=>[...list].map(file=>{const p=file.webkitRelativePath||"";return {file,dir:p.includes("/")?p.slice(0,p.lastIndexOf("/")):""}});
