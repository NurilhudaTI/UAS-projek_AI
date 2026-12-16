// Mesin pemutar: sinkronisasi video, render canvas, audio, dan efek fade.
import { S, act, end, cl, emit, fmt } from './state.js';

export const AC = new (window.AudioContext || window.webkitAudioContext)();
export const dest = AC.createMediaStreamDestination();
export const cv = document.getElementById('cv');
export const cx = cv.getContext('2d');

export let playing = false;
export let rec = null;
export let exportCancelled = false;

let tb = 0;
let t0 = 0;

export const setRec = (recorder) => {
  rec = recorder;
  exportCancelled = false;
};

export function cancelExport() {
  if (!rec) return;
  exportCancelled = true;
  rec.stop();
  rec = null;
}

export async function addMedia(file) {
  const id = 'm' + S.uid++;
  const el = document.createElement('video');
  el.src = URL.createObjectURL(file);
  el.preload = 'auto';
  el.playsInline = true;

  await new Promise((resolve) => {
    el.onloadedmetadata = resolve;
    el.onerror = resolve;
  });

  const gain = AC.createMediaElementSource(el);
  gain.connect(AC.destination);
  gain.connect(dest);

  let thumb = '';
  try {
    await new Promise((resolve) => {
      el.onseeked = resolve;
      el.currentTime = Math.min(0.3, (el.duration || 1) / 2);
      setTimeout(resolve, 1500);
    });
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 160;
    thumbCanvas.height = 90;
    thumbCanvas.getContext('2d').drawImage(el, 0, 0, 160, 90);
    thumb = thumbCanvas.toDataURL('image/jpeg', 0.6);
  } catch (err) {
    // Abaikan thumbnail jika sumber audio tidak memiliki frame video.
  }
  el.onseeked = null;

  S.media[id] = { id, name: file.name, el, dur: el.duration || 5, file, thumb };
  emit();
}

const alpha = (c) =>
  Math.min(1, c.fi ? (S.t - c.start) / c.fi : 1, c.fo ? (c.start + c.dur - S.t) / c.fo : 1);

export function sync() {
  const current = act();
  for (const media of Object.values(S.media)) {
    if (!current || media.id !== current.mid) media.el.pause();
  }
  if (!current) return;

  const video = S.media[current.mid].el;
  const targetTime = current.in + S.t - current.start;
  video.volume = cl((current.vol ?? 1) * alpha(current), 0, 1);

  if (playing) {
    if (video.paused) {
      video.currentTime = targetTime;
      // Tangani promise play() agar jeda cepat tidak memicu AbortError di konsol.
      const p = video.play();
      if (p && p.catch) p.catch(() => {});
    } else if (Math.abs(video.currentTime - targetTime) > 0.3) {
      video.currentTime = targetTime;
    }
  } else {
    video.pause();
    if (Math.abs(video.currentTime - targetTime) > 0.03) {
      video.currentTime = targetTime;
    }
  }
}

function draw() {
  cx.fillStyle = '#000';
  cx.fillRect(0, 0, 1280, 720);

  const current = act();
  if (current) {
    const video = S.media[current.mid].el;
    if (video.videoWidth) {
      const ratio = Math.min(1280 / video.videoWidth, 720 / video.videoHeight);
      const w = video.videoWidth * ratio;
      const h = video.videoHeight * ratio;
      cx.globalAlpha = cl(alpha(current), 0, 1);
      cx.filter = `brightness(${current.br}) contrast(${current.ct}) saturate(${current.sa}) sepia(${current.sp || 0})`;
      cx.drawImage(video, (1280 - w) / 2, (720 - h) / 2, w, h);
      cx.filter = 'none';
      cx.globalAlpha = 1;
    }
  }

  S.clips
    .filter((k) => k.kind === 't' && S.t >= k.start && S.t < k.start + k.dur)
    .forEach((k) => {
      cx.font = 'bold 54px sans-serif';
      cx.textAlign = 'center';
      cx.lineWidth = 8;
      cx.strokeStyle = '#000';
      cx.strokeText(k.text, 640, 640);
      cx.fillStyle = '#fff';
      cx.fillText(k.text, 640, 640);
    });
}

export function ui() {
  document.getElementById('tm').textContent = fmt(S.t);
  document.getElementById('tt').textContent = fmt(end());
  document.getElementById('ph').style.left = S.t * S.zoom + 'px';
  const pp = document.getElementById('pp');
  pp.textContent = playing ? '⏸' : '▶';
  pp.setAttribute('aria-label', playing ? 'Jeda' : 'Putar');
}

export function play() {
  if (!S.clips.length) return;
  AC.resume();
  if (S.t >= end() - 0.05) S.t = 0;
  tb = S.t;
  t0 = performance.now();
  playing = true;
  sync();
  ui();
}

export function pause(fromEnd = false) {
  playing = false;
  sync();
  ui();
  if (rec) {
    exportCancelled = !fromEnd;
    rec.stop();
    rec = null;
  }
}

export const toggle = () => (playing ? pause(false) : play());

export function seek(x) {
  S.t = Math.max(0, x);
  tb = S.t;
  t0 = performance.now();
  sync();
  ui();
}

export function loop() {
  if (playing) {
    S.t = tb + (performance.now() - t0) / 1000;
    if (S.t >= end()) {
      S.t = end();
      pause(true);
    } else {
      sync();
    }
    ui();
  }
  draw();
  requestAnimationFrame(loop);
}
