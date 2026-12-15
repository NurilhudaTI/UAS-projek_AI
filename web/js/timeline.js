// Timeline, inspektor, dan operasi edit dasar
import {S,get,end,cl,commit,emit,nid} from './state.js';
import {seek,ui,sync} from './player.js';
const $=s=>document.querySelector(s);let drag=null,scrub=false;
export function renderTL(){const w=Math.max(end()+10,30)*S.zoom;$('#tl').style.width=w+'px';
 $('#ruler').innerHTML=Array.from({length:Math.ceil(w/S.zoom)},(_,i)=>`<span style="left:${i*S.zoom}px">${i}s</span>`).join('');
 $('#tracks').innerHTML=S.clips.map(c=>`<div class="clip ${c.kind} ${c.id==S.sel?'sel':''}" data-id="${c.id}" style="left:${c.start*S.zoom}px;width:${c.dur*S.zoom}px;top:${c.kind=='v'?6:56}px"><i class="h" data-m="l"></i>${c.kind=='v'?S.media[c.mid].name:'T: '+c.text}<i class="h r" data-m="r"></i></div>`).join('');ui()}
export function renderInsp(){const c=get(S.sel),L={br:['Kecerahan',0,2],ct:['Kontras',0,2],sa:['Saturasi',0,2],vol:['Volume',0,1],fi:['Fade masuk (dtk)',0,2],fo:['Fade keluar (dtk)',0,2]};
 $('#insp').innerHTML='<h4>PROPERTI KLIP</h4>'+(!c?'<p>Pilih klip di timeline.</p>':c.kind=='t'?`<label>Teks<input data-k="text" value="${c.text.replace(/"/g,'&quot;')}"></label>`:
 Object.entries(L).map(([k,[n,a,b]])=>`<label>${n}<input type="range" data-k="${k}" min="${a}" max="${b}" step=".01" value="${c[k]}"></label>`).join(''))}
export const renderAll=()=>{renderTL();renderInsp();renderBin()};
function renderBin(){$('#mlist').innerHTML=Object.values(S.media).map(m=>`<div class="mi"><span title="${m.name}">${m.name}</span><button data-add="${m.id}">+</button></div>`).join('')}
export function addClip(mid){commit();const m=S.media[mid],c={id:nid(),kind:'v',mid,start:end(),in:0,dur:m.dur,br:1,ct:1,sa:1,vol:1,fi:0,fo:0};S.clips.push(c);S.sel=c.id;emit()}
export function addText(x,start=S.t,dur=3){if(!x)return;commit();const c={id:nid(),kind:'t',start,in:0,dur,text:x};S.clips.push(c);S.sel=c.id;emit()}
export function split(at=S.t){const c=S.clips.find(k=>k.kind=='v'&&at>k.start+.05&&at<k.start+k.dur-.05);if(!c)return;commit();
 const n={...c,id:nid(),start:at,in:c.in+at-c.start,dur:c.start+c.dur-at,fi:0};c.dur=at-c.start;c.fo=0;S.clips.push(n);S.sel=n.id;emit()}
export function del(id=S.sel){commit();S.clips=S.clips.filter(c=>c.id!=id);S.sel=null;emit()}
export function closeGaps(){commit();let p=0;S.clips.filter(c=>c.kind=='v').sort((a,b)=>a.start-b.start).forEach(c=>{c.start=p;p+=c.dur});emit()}
const px=e=>(e.clientX-$('#tl').getBoundingClientRect().left)/S.zoom;
export function initTimeline(){
 $('#tl').onmousedown=e=>{const el=e.target.closest('.clip');if(!el){S.sel=null;scrub=true;seek(px(e));renderAll();return}
  S.sel=el.dataset.id;commit();const c=get(S.sel);drag={c,m:e.target.dataset.m||'move',x:e.clientX,o:{...c}};renderAll()};
 addEventListener('mousemove',e=>{if(scrub)seek(px(e));if(!drag)return;const d=(e.clientX-drag.x)/S.zoom,{c,o,m}=drag,mx=c.kind=='v'?S.media[c.mid].dur:1e9;
  if(m=='move')c.start=Math.max(0,o.start+d);else if(m=='r')c.dur=Math.max(.2,Math.min(o.dur+d,mx-o.in));
  else{const dd=cl(d,-o.in,o.dur-.2);c.start=o.start+dd;c.in=o.in+dd;c.dur=o.dur-dd}renderTL()});
 addEventListener('mouseup',()=>{drag=null;scrub=false});
 $('#zm').oninput=e=>{S.zoom=+e.target.value;renderTL()};
 $('#insp').addEventListener('focusin',()=>commit());
 $('#insp').addEventListener('input',e=>{const c=get(S.sel),k=e.target.dataset.k;if(c&&k){c[k]=k=='text'?e.target.value:+e.target.value;renderTL();sync()}});
 $('#mlist').addEventListener('click',e=>{if(e.target.dataset.add)addClip(e.target.dataset.add)})}
