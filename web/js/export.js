// Ekspor: rekam canvas+audio -> WebM lokal, atau konversi MP4 lewat server (ffmpeg)
import {S,end,toast} from './state.js';
import {cv,dest,AC,pause,play,seek,setRec} from './player.js';
const save=(blob,name)=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()};
export function exportVideo(fmt){if(!S.clips.length)return toast('Timeline kosong.');pause();seek(0);AC.resume();
 const s=new MediaStream([...cv.captureStream(30).getVideoTracks(),...dest.stream.getAudioTracks()]),ch=[],
 rec=new MediaRecorder(s,{mimeType:MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')?'video/webm;codecs=vp8,opus':'video/webm'});
 rec.ondataavailable=e=>ch.push(e.data);
 rec.onstop=async()=>{const webm=new Blob(ch,{type:'video/webm'});
  if(fmt=='webm'){save(webm,'hasil-edit.webm');return toast('Ekspor WebM selesai.')}
  toast('Mengonversi ke MP4 di server…');
  try{const r=await fetch('/api/mp4',{method:'POST',body:webm});if(!r.ok)throw new Error((await r.json()).error);save(await r.blob(),'hasil-edit.mp4');toast('Ekspor MP4 selesai.')}
  catch(e){toast('MP4 gagal ('+e.message+'). Menyimpan WebM.');save(webm,'hasil-edit.webm')}};
 setRec(rec);rec.start();toast(`Mengekspor real-time (~${end().toFixed(0)} dtk), jangan tutup tab…`);play()}
