// Adaptive concurrency for bulk transfers, plus a small speed meter. No DOM and no network, so it is unit-tested.
//
// Why: a fixed number of parallel streams is wrong for every connection. Too few leaves bandwidth unused, too many
// makes Google throttle (429). The gate measures real throughput every `windowMs` and hill-climbs:
//   probe   add streams while throughput keeps rising; step back when it stops rising
//   hold    stay put; probe +1 now and then, shrink if throughput collapses
//   bad()   Google said "slow down": cut streams and cool off
// Lower `prio` is served first, so earlier files and earlier parts finish first instead of everything crawling together.
export function createGate({start=8,min=2,max=32,windowMs=3000,now=()=>performance.now(),auto=true}={}){
 let limit=start,active=0,bytes=0,t0=now(),prev=0,hold=0,step=2,state="probe",coolUntil=0,timer=null;
 const q=[];
 const cap=()=>Math.floor(limit);
 const pump=()=>{while(q.length&&active<cap()){active++;q.shift().res()}};
 const idle=()=>!active&&!q.length;
 function tick(){
  const t=now(),secs=(t-t0)/1000;if(secs<=0)return;
  const rate=bytes/secs;bytes=0;t0=t;
  if(idle())return;
  if(t<coolUntil){prev=0;return}
  if(!(active>=cap()||q.length))return;               // not enough work to fill the streams: nothing to learn
  if(state==="probe"){
   if(prev===0||rate>prev*(1+.015*step)){prev=rate;step=2;limit=Math.min(max,limit+2)}
   else{limit=Math.max(min,limit-step);state="hold";hold=0;prev=Math.max(prev,rate)}
  }else if(rate<prev*.8){limit=Math.max(min,limit-2);prev=rate}
  else if(++hold>=6){state="probe";step=1;hold=0;limit=Math.min(max,limit+1);prev=rate}
  else prev=prev*.5+rate*.5;
  pump();
 }
 const startTimer=()=>{if(auto&&!timer){t0=now();bytes=0;timer=setInterval(()=>{tick();if(idle()){clearInterval(timer);timer=null}},windowMs);timer.unref?.()}};
 return {
  max,tick,
  get limit(){return cap()},
  get active(){return active},
  acquire(prio=0){
   return new Promise(res=>{
    let i=q.length;while(i>0&&q[i-1].prio>prio)i--;      // stable: equal priorities keep arrival order
    q.splice(i,0,{prio,res});startTimer();pump();
   });
  },
  release(){active--;pump()},
  add(n){bytes+=n},
  bad(){limit=Math.max(min,limit*.6);state="probe";step=2;hold=0;prev=0;bytes=0;t0=now();coolUntil=t0+windowMs*3}, // cool off, then ramp back up quickly
 };
}

// Smoothed speed over the last few seconds (not "since the start", which hides ramp-up and stalls).
export function createMeter(windowMs=5000,now=()=>performance.now()){
 const s=[];
 return {
  push(total){const t=now();s.push([t,total]);while(s.length>2&&t-s[0][0]>windowMs)s.shift()},
  get rate(){if(s.length<2)return 0;const a=s[0],b=s[s.length-1];return b[0]>a[0]?Math.max(0,(b[1]-a[1])/((b[0]-a[0])/1000)):0},
 };
}
