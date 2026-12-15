// State terpusat + undo/redo + pub/sub
export const S={media:{},clips:[],sel:null,t:0,zoom:60,uid:1};
const hist=[],fut=[],subs=new Set();
export const on=f=>subs.add(f),emit=()=>subs.forEach(f=>f());
export const end=()=>Math.max(0,...S.clips.map(c=>c.start+c.dur));
export const get=id=>S.clips.find(c=>c.id==id);
export const act=()=>S.clips.find(c=>c.kind=='v'&&S.t>=c.start&&S.t<c.start+c.dur-.001);
export const cl=(x,a,b)=>Math.min(b,Math.max(a,x));
export const nid=()=>'c'+S.uid++;
export const fmt=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+(s%60).toFixed(2).padStart(5,'0');
export const toast=m=>document.getElementById('st').textContent=m;
export function commit(){hist.push(JSON.stringify(S.clips));if(hist.length>100)hist.shift();fut.length=0}
export function undo(){if(!hist.length)return;fut.push(JSON.stringify(S.clips));S.clips=JSON.parse(hist.pop());emit()}
export function redo(){if(!fut.length)return;hist.push(JSON.stringify(S.clips));S.clips=JSON.parse(fut.pop());emit()}
