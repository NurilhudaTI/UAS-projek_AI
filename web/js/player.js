// Mesin pemutar: sinkronisasi video, render canvas, audio, fade
import {S,act,end,cl,emit,fmt} from './state.js';
export const AC=new(window.AudioContext||window.webkitAudioContext)(),dest=AC.createMediaStreamDestination();
export const cv=document.getElementById('cv'),cx=cv.getContext('2d');
export let playing=false,rec=null;let tb=0,t0=0;
export const setRec=r=>rec=r;
export async function addMedia(f){const id='m'+S.uid++,el=document.createElement('video');
 el.src=URL.createObjectURL(f);el.preload='auto';el.playsInline=true;
 await new Promise(r=>{el.onloadedmetadata=r;el.onerror=r});
 const g=AC.createMediaElementSource(el);g.connect(AC.destination);g.connect(dest);
 let thumb='';try{await new Promise(r=>{el.onseeked=r;el.currentTime=Math.min(.3,(el.duration||1)/2);setTimeout(r,1500)});const k=document.createElement('canvas');k.width=160;k.height=90;k.getContext('2d').drawImage(el,0,0,160,90);thumb=k.toDataURL('image/jpeg',.6)}catch(e){}el.onseeked=null;
 S.media[id]={id,name:f.name,el,dur:el.duration||5,file:f,thumb};emit()}
const alpha=c=>Math.min(1,c.fi?(S.t-c.start)/c.fi:1,c.fo?(c.start+c.dur-S.t)/c.fo:1);
export function sync(){const c=act();for(const m of Object.values(S.media))if(!c||m.id!=c.mid)m.el.pause();if(!c)return;
 const v=S.media[c.mid].el,w=c.in+S.t-c.start;v.volume=cl(c.vol*alpha(c),0,1);
 if(playing){if(v.paused){v.currentTime=w;v.play()}else if(Math.abs(v.currentTime-w)>.3)v.currentTime=w}
 else{v.pause();if(Math.abs(v.currentTime-w)>.03)v.currentTime=w}}
function draw(){cx.fillStyle='#000';cx.fillRect(0,0,1280,720);const c=act();
 if(c){const v=S.media[c.mid].el;if(v.videoWidth){const r=Math.min(1280/v.videoWidth,720/v.videoHeight),w=v.videoWidth*r,h=v.videoHeight*r;
  cx.globalAlpha=cl(alpha(c),0,1);cx.filter=`brightness(${c.br}) contrast(${c.ct}) saturate(${c.sa})`;cx.drawImage(v,(1280-w)/2,(720-h)/2,w,h);cx.filter='none';cx.globalAlpha=1}}
 S.clips.filter(k=>k.kind=='t'&&S.t>=k.start&&S.t<k.start+k.dur).forEach(k=>{cx.font='bold 54px sans-serif';cx.textAlign='center';cx.lineWidth=8;cx.strokeStyle='#000';cx.strokeText(k.text,640,640);cx.fillStyle='#fff';cx.fillText(k.text,640,640)})}
export function ui(){document.getElementById('tm').textContent=fmt(S.t);document.getElementById('tt').textContent=fmt(end());document.getElementById('ph').style.left=S.t*S.zoom+'px';document.getElementById('pp').textContent=playing?'⏸':'▶'}
export function play(){if(!S.clips.length)return;AC.resume();if(S.t>=end()-.05)S.t=0;tb=S.t;t0=performance.now();playing=true;sync();ui()}
export function pause(){playing=false;sync();ui();if(rec){rec.stop();rec=null}}
export const toggle=()=>playing?pause():play();
export function seek(x){S.t=Math.max(0,x);tb=S.t;t0=performance.now();sync();ui()}
export function loop(){if(playing){S.t=tb+(performance.now()-t0)/1000;if(S.t>=end()){S.t=end();pause()}else sync();ui()}draw();requestAnimationFrame(loop)}
