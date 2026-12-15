// Fitur AI: lokal (audio/video analysis) + Claude via backend Python
import {S,get,cl,commit,emit,nid,toast} from './state.js';
import {AC,pause,sync} from './player.js';
import {split,del,addText} from './timeline.js';
const selV=()=>{const c=get(S.sel);if(!c||c.kind!='v'){toast('Pilih klip video di timeline dulu.');return null}return c};
const seekTo=(v,x)=>Promise.race([new Promise(r=>{v.onseeked=r;v.currentTime=x}),new Promise(r=>setTimeout(r,800))]);
export async function silence(){const c=selV();if(!c)return;toast('AI menganalisis audio…');
 try{const buf=await AC.decodeAudioData(await S.media[c.mid].file.arrayBuffer()),d=buf.getChannelData(0),sr=buf.sampleRate,W=Math.floor(sr*.05),a=c.in,b=c.in+c.dur;
  let segs=[],s=null;
  for(let i=Math.floor(a*sr/W);i<Math.floor(b*sr/W);i++){let e=0;for(let j=i*W;j<(i+1)*W;j++)e+=d[j]*d[j];
   const loud=Math.sqrt(e/W)>.015,ti=i*W/sr;if(loud&&s==null)s=ti;if(!loud&&s!=null){segs.push([s,ti]);s=null}}
  if(s!=null)segs.push([s,b]);segs=segs.map(([x,y])=>[Math.max(a,x-.12),Math.min(b,y+.12)]);const m=[];
  for(const g of segs){const l=m[m.length-1];if(l&&g[0]-l[1]<.2)l[1]=g[1];else m.push(g)}
  const keep=m.filter(g=>g[1]-g[0]>.25);if(!keep.length)return toast('Tidak ada suara terdeteksi.');
  commit();let pos=c.start;const nc=keep.map(([x,y])=>{const n={...c,id:nid(),start:pos,in:x,dur:y-x};pos+=y-x;return n}),delta=c.dur-(pos-c.start);
  S.clips=S.clips.filter(k=>k!=c);S.clips.forEach(k=>{if(k.start>=c.start+c.dur-.001)k.start-=delta});S.clips.push(...nc);S.sel=nc[0].id;emit();
  toast(`${nc.length} bagian dipertahankan, ${delta.toFixed(1)} dtk hening dibuang.`)}
 catch(e){toast('Gagal membaca audio: klip mungkin tidak punya suara.')}}
export async function scenes(){const c=selV();if(!c)return;pause();const v=S.media[c.mid].el,sm=document.createElement('canvas');sm.width=32;sm.height=18;
 const g=sm.getContext('2d',{willReadFrequently:true}),step=Math.max(.5,c.dur/500);let prev=null,sc=[];
 for(let x=c.in;x<c.in+c.dur;x+=step){toast(`AI memindai adegan… ${Math.round((x-c.in)/c.dur*100)}%`);await seekTo(v,x);g.drawImage(v,0,0,32,18);
  const p=g.getImageData(0,0,32,18).data;if(prev){let d=0;for(let i=0;i<p.length;i+=4)d+=Math.abs(p[i]-prev[i])+Math.abs(p[i+1]-prev[i+1])+Math.abs(p[i+2]-prev[i+2]);sc.push([x,d/(p.length/4)/3])}prev=p}
 v.onseeked=null;const cuts=[];
 sc.filter(q=>q[1]>28).sort((a,b)=>b[1]-a[1]).forEach(q=>{if(cuts.length<60&&cuts.every(y=>Math.abs(y-q[0])>=1.5))cuts.push(q[0])});cuts.sort((a,b)=>a-b);
 if(!cuts.length)return toast('Tidak ada pergantian adegan yang jelas.');
 commit();const pts=[c.in,...cuts,c.in+c.dur],nc=[];
 for(let i=0;i<pts.length-1;i++)nc.push({...c,id:nid(),start:c.start+pts[i]-c.in,in:pts[i],dur:pts[i+1]-pts[i],fi:i?0:c.fi,fo:i==pts.length-2?c.fo:0});
 S.clips=S.clips.filter(k=>k!=c).concat(nc);S.sel=nc[0].id;emit();sync();toast(`${cuts.length} pergantian adegan dipotong (maks. 60 yang terkuat).`)}
export async function enhance(){const c=selV();if(!c)return;pause();const v=S.media[c.mid].el,sm=document.createElement('canvas');sm.width=64;sm.height=36;const g=sm.getContext('2d',{willReadFrequently:true});
 await seekTo(v,c.in+c.dur/2);v.onseeked=null;g.drawImage(v,0,0,64,36);const p=g.getImageData(0,0,64,36).data,L=[];
 for(let i=0;i<p.length;i+=4)L.push(.299*p[i]+.587*p[i+1]+.114*p[i+2]);
 const mean=L.reduce((a,b)=>a+b)/L.length,sd=Math.sqrt(L.reduce((a,b)=>a+(b-mean)**2,0)/L.length);
 commit();c.br=+cl(118/Math.max(mean,20),.7,1.5).toFixed(2);c.ct=sd<45?1.15:1;c.sa=1.1;emit();sync();toast(`Warna disesuaikan (cahaya rata-rata ${Math.round(mean)}/255).`)}
export async function ask(q){if(!q)return;toast('Claude sedang berpikir…');
 const st=S.clips.map(c=>({id:c.id,jenis:c.kind,nama:c.mid?S.media[c.mid].name:c.text,mulai:+c.start.toFixed(2),durasi:+c.dur.toFixed(2)}));
 try{const r=await fetch('/api/claude',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:`Timeline: ${JSON.stringify(st)}\nPlayhead: ${S.t.toFixed(2)}\nPerintah: ${q}`})});
  const j=await r.json();if(j.error)throw new Error(j.error.message||j.error);
  const acts=JSON.parse(j.content[0].text.replace(/```json|```/g,'').trim());
  for(const x of acts){if(x.id)S.sel=x.id;
   if(x.a=='split')split(x.t);else if(x.a=='delete')del(x.id);
   else if(x.a=='filter'){const c=get(x.id);if(c){commit();['br','ct','sa','vol','fi','fo'].forEach(k=>{if(x[k]!=null)c[k]=x[k]});emit()}}
   else if(x.a=='text')addText(x.text,x.start??0,x.dur??3);
   else if(x.a=='silence')await silence();else if(x.a=='scenes')await scenes();else if(x.a=='enhance')await enhance()}
  toast(`Claude menjalankan ${acts.length} aksi.`)}catch(e){toast('Gagal: '+e.message)}}