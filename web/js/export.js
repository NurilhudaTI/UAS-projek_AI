// Ekspor: rekam canvas dan audio ke WebM lokal, atau konversi ke MP4 via backend FFmpeg.
import { S, end, toast } from './state.js';
import { cv, dest, AC, pause, play, seek, setRec, exportCancelled } from './player.js';

const downloadBlob = (blob, name) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
};

export function exportVideo(fmt) {
  if (!S.clips.length) return toast('Timeline kosong.');
  pause(true);
  seek(0);
  AC.resume();

  const stream = new MediaStream([
    ...cv.captureStream(30).getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);
  const chunks = [];
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
    ? 'video/webm;codecs=vp8,opus'
    : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType });

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };

  recorder.onstop = async () => {
    if (exportCancelled) {
      toast('Ekspor dibatalkan.');
      return;
    }

    const webm = new Blob(chunks, { type: 'video/webm' });
    if (fmt === 'webm') {
      downloadBlob(webm, 'hasil-edit.webm');
      toast('Ekspor WebM selesai.');
      return;
    }

    toast('Mengonversi ke MP4 di server...');
    try {
      const res = await fetch('/api/mp4', { method: 'POST', body: webm });
      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.error) errMsg = errJson.error;
        } catch (parseErr) {
          // Gunakan pesan status HTTP jika respons error server bukan JSON.
        }
        throw new Error(errMsg);
      }
      downloadBlob(await res.blob(), 'hasil-edit.mp4');
      toast('Ekspor MP4 selesai.');
    } catch (err) {
      toast(`MP4 gagal (${err.message}). Menyimpan WebM.`);
      downloadBlob(webm, 'hasil-edit.webm');
    }
  };

  setRec(recorder);
  recorder.start();
  toast(`Mengekspor real-time (~${end().toFixed(0)} dtk), jangan tutup tab...`);
  play();
}
