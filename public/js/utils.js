export const $=id=>document.getElementById(id);
export const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const svg=d=>`<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
// quiet=true updates the text without replaying the "pop" animation (used for live progress).
export const say=(t,err=false,quiet=false)=>{const n=$("note");n.textContent=t;n.classList.toggle("err",err);if(quiet&&!err)return;n.classList.remove("ok");if(!err){void n.offsetWidth;n.classList.add("ok")}};
export const fmtRate=b=>b>=2**30?`${(b/2**30).toFixed(2)} GB/s`:`${(b/2**20).toFixed(b>=10*2**20?0:1)} MB/s`;
export const fmtEta=s=>s==null?"":s>=3600?`${Math.floor(s/3600)}h ${Math.round(s%3600/60)}m`:s>=60?`${Math.floor(s/60)}m ${s%60}s`:`${s}s`;
// Rolling number: counts from `from` to `to` (labour-illusion + rolling numbers).
export function tween(el,to,from=0,fmt=v=>Math.round(v).toLocaleString(),ms=700){
 if(from===to){el.textContent=fmt(to);return}
 const t0=performance.now();
 const step=n=>{const p=Math.min(1,(n-t0)/ms),e=1-(1-p)**3;el.textContent=fmt(from+(to-from)*e);if(p<1)requestAnimationFrame(step)};
 requestAnimationFrame(step);
}
