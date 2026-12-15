import {S,on,undo,redo,cl} from './state.js';
import {addMedia,loop,toggle,seek} from './player.js';
import {initTimeline,renderAll,renderTL,split,del,closeGaps,addText} from './timeline.js';
import {silence,scenes,enhance,ask} from './ai.js';
import {exportVideo} from './export.js';
const $=s=>document.querySelector(s),click=(s,f)=>$(s).addEventListener('click',f);
on(renderAll);initTimeline();renderAll();loop();
click('#imp',()=>$('#file').click());
$('#file').onchange=async e=>{for(const f of e.target.files)await addMedia(f);e.target.value=''};
click('#undo',undo);click('#redo',redo);click('#rew',()=>seek(0));click('#pp',toggle);
click('#split',()=>split());click('#del',()=>del());click('#gap',closeGaps);
click('#txt',()=>addText($('#ttx').value.trim()));
click('#sil',silence);click('#scn',scenes);click('#enh',enhance);
click('#ask',()=>ask($('#q').value.trim()));click('#exp',()=>exportVideo($('#fmt').value));
document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('#tabs button,.tab').forEach(x=>x.classList.remove('on'));b.classList.add('on');$('#t-'+b.dataset.tab).classList.add('on')});
// Geser ukuran panel (kiri/kanan/atas/bawah)
function gut(id,prop,axis,min,max,inv){const g=$(id);g.onpointerdown=e=>{g.setPointerCapture(e.pointerId);g.classList.add('on');const s=e[axis],v0=parseFloat(getComputedStyle(document.body).getPropertyValue(prop));
 g.onpointermove=ev=>document.body.style.setProperty(prop,cl(v0+(ev[axis]-s)*(inv?-1:1),min,max)+'px');g.onpointerup=()=>{g.onpointermove=null;g.classList.remove('on')}}}
gut('#g1','--lw','clientX',200,600);gut('#g2','--rw','clientX',200,600,true);gut('#g3','--th','clientY',150,Math.max(300,innerHeight-250),true);
$('#sc').addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();S.zoom=cl(S.zoom*(e.deltaY<0?1.15:.87),20,200);$('#zm').value=S.zoom;renderTL()}},{passive:false});
addEventListener('keydown',e=>{if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.target.isContentEditable)return;
 if(e.code=='Space'){e.preventDefault();toggle()}else if(e.key=='s')split();else if(e.key=='Delete')del();
 else if(e.ctrlKey&&e.key=='z'){e.preventDefault();undo()}else if(e.ctrlKey&&e.key=='y'){e.preventDefault();redo()}});
