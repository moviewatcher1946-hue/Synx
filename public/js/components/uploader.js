import {$,say,fmtRate,fmtEta} from "../utils.js";import {createMeter} from "../gate.js";import {calm} from "../motion.js";import {state,load} from "../state.js";import {upload} from "../drive.js";

// Read every file under a dropped folder (recursive). Falls back to plain files when the browser has no entry API.
async function fromDrop(dt){
 const items=[...(dt.items||[])].filter(i=>i.kind==="file");
 if(!items.length||!items[0].webkitGetAsEntry)return [...dt.files];
 const out=[];
 const walk=async entry=>{
  if(entry.isFile){out.push(await new Promise((res,rej)=>entry.file(res,rej)))}
  else if(entry.isDirectory){
   const reader=entry.createReader();
   for(;;){const batch=await new Promise((res,rej)=>reader.readEntries(res,rej));if(!batch.length)break;for(const e of batch)await walk(e)}
  }
 };
 for(const it of items){const e=it.webkitGetAsEntry();if(e)await walk(e)}
 return out;
}

let barRun=0; // lets a new upload cancel the previous one's pending hide
export function initUploader(){
 const dz=$("drop"),bar=$("bar");
 let busy=false;
 // Several files run at once; the adaptive gate in drive.js decides how many streams actually send.
 async function go(files){
  files=[...files].filter(Boolean);
  if(!files.length)return;
  if(state.demo)return say(`Selected ${files.length} file${files.length>1?"s":""}. Demo mode: nothing was uploaded.`);
  if(busy)return say("Still uploading the previous batch. Wait for it to finish.",true);
  busy=true;let ok=0,failed=[];
  const total=files.reduce((s,f)=>s+f.size,0)||1;
  const frac=files.map(()=>0);
  const meter=createMeter();let lastUi=0;
  const doneBytes=()=>frac.reduce((s,x,i)=>s+x*files[i].size,0);
  const ring=bar.querySelector(".donut"),sp=$("sSpeed"),se=$("sEta"),sf=$("sFiles"),sb=$("sBad"),sbb=$("sBadBox");
  // The arc glides via CSS; the number eases toward its target so it counts instead of jumping.
  let shown=0,want=0,raf=0;const label=ring.querySelector("b");
  const ease=()=>{shown+=(want-shown)*.18;if(Math.abs(want-shown)<.4)shown=want;label.textContent=Math.round(shown)+"%";raf=shown===want?0:requestAnimationFrame(ease)};
  const setBar=(p,snap)=>{p=Math.max(0,Math.min(100,p));ring.style.setProperty("--p",p);ring.setAttribute("aria-valuenow",Math.round(p));ring.classList.toggle("z",p<=0);want=p;
   if(calm||snap){cancelAnimationFrame(raf);raf=0;shown=p;label.textContent=Math.round(p)+"%"}else if(!raf)raf=requestAnimationFrame(ease)};
  const my=++barRun;bar.classList.remove("out");ring.classList.remove("done");setBar(0,true);bar.hidden=false;
  const pump=()=>setBar(doneBytes()/total*100);
  // Live status from a rolling 5 s window (not "average since the start"), refreshed at most 4 times a second.
  const status=(force)=>{
   const t=performance.now();if(!force&&t-lastUi<250)return;lastUi=t;
   const done=doneBytes();meter.push(done);
   const bps=meter.rate,eta=bps>0?Math.ceil((total-done)/bps):null;
   sp.textContent=bps>0?fmtRate(bps):"\u2013";se.textContent=eta!==null?fmtEta(eta):"\u2013";
   sf.textContent=files.length;sb.textContent=failed.length;sbb.hidden=!failed.length;
  };
  let next=0;
  const worker=async()=>{
   for(;;){
    const i=next++;if(i>=files.length)return;
    try{await upload(files[i],p=>{frac[i]=p;pump();status()});frac[i]=1;ok++}
    catch(e){frac[i]=0;failed.push(`${files[i].name} (${e.message})`)}
    pump();status(true);
   }
  };
  status(true);
  try{await Promise.all(Array.from({length:Math.min(6,files.length)},worker))}
  finally{
   busy=false;
   if(ok){setBar(100);ring.classList.add("done")}     // fill to 100% and pulse before leaving
   setTimeout(()=>{if(my!==barRun)return;bar.classList.add("out");setTimeout(()=>{if(my!==barRun)return;bar.hidden=true;bar.classList.remove("out");ring.classList.remove("done");setBar(0,true);sp.textContent=se.textContent="\u2013"},calm?0:300)},ok&&!calm?900:0);
  }
  await load();
  if(failed.length)say(`Uploaded ${ok} of ${files.length}. Failed: ${failed.join(", ")}`,true);
  else say(`Uploaded ${ok} file${ok>1?"s":""}.`); // peak-end: the success message pops
 }

 // Upload popup: hover (mouse) or press-and-hold (touch) opens Files / Folder next to the button.
 const btns=[$("upBtn"),$("browse")];
 const menu=document.createElement("div");
 menu.id="upmenu";menu.className="upmenu glass";
 menu.innerHTML='<button class="btn go" data-act="files">Files</button><button class="btn" data-act="folder">Folder</button>';
 document.body.appendChild(menu);
 let hideT=0;
 const isOpen=()=>menu.classList.contains("open");
 const hide=()=>{menu.classList.remove("open");clearTimeout(hideT)};
 const later=()=>{clearTimeout(hideT);hideT=setTimeout(hide,180)};
 // Origin awareness: the menu grows out of the point the pointer touched, not from the middle.
 const place=(b,e)=>{
  const r=b.getBoundingClientRect();
  menu.style.left=r.left+"px";menu.style.width=Math.max(r.width*.8,130)+"px";
  menu.style.bottom=(innerHeight-r.top+8)+"px";
  const x=e&&e.clientX?e.clientX-r.left:r.width/2;
  menu.style.transformOrigin=`${Math.max(0,Math.min(r.width,x))}px 100%`;
  clearTimeout(hideT);menu.classList.add("open");
 };
 const act=kind=>{hide();(kind==="files"?$("file"):$("dir")).click()};
 for(const b of btns){
  b.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse")place(b,e)});
  b.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse")later()});
  b.addEventListener("pointerdown",e=>{place(b,e);if(e.pointerType!=="mouse")e.preventDefault()});
  b.addEventListener("pointerup",e=>{
   if(!isOpen())return;
   const t=document.elementFromPoint(e.clientX,e.clientY)?.closest?.("[data-act]");
   if(t&&menu.contains(t))act(t.dataset.act); // released over an option while holding
  });
 }
 menu.addEventListener("pointerenter",()=>clearTimeout(hideT));
 menu.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse")later()});
 menu.addEventListener("click",e=>{const t=e.target.closest("[data-act]");if(t)act(t.dataset.act)});
 document.addEventListener("pointerdown",e=>{if(isOpen()&&!menu.contains(e.target)&&!btns.some(b=>b.contains(e.target)))hide()});
 addEventListener("keydown",e=>{if(e.key==="Escape")hide()});

 $("file").onchange=e=>{go(e.target.files);e.target.value=""};
 $("dir").onchange=e=>{go(e.target.files);e.target.value=""};
 dz.ondragover=e=>{e.preventDefault();dz.classList.add("over")};
 dz.ondragleave=()=>dz.classList.remove("over");
 dz.ondrop=async e=>{e.preventDefault();dz.classList.remove("over");go(await fromDrop(e.dataTransfer))};
}
