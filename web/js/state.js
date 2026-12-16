// State terpusat, riwayat undo/redo, dan utilitas waktu.
export const S = { media: {}, clips: [], sel: null, t: 0, zoom: 60, uid: 1 };
const hist = [];
const fut = [];
const subs = new Set();

export const on = (fn) => subs.add(fn);
export const emit = () => subs.forEach((fn) => fn());
export const end = () => Math.max(0, ...S.clips.map((c) => c.start + c.dur));
export const get = (id) => S.clips.find((c) => c.id === id);
export const act = () => S.clips.find((c) => c.kind === 'v' && S.t >= c.start && S.t < c.start + c.dur - 0.001);
export const cl = (x, a, b) => Math.min(b, Math.max(a, x));
export const nid = () => 'c' + S.uid++;

export const fmt = (s) =>
  String(Math.floor(s / 60)).padStart(2, '0') + ':' + (s % 60).toFixed(2).padStart(5, '0');

export const toast = (msg) => {
  const el = document.getElementById('st');
  if (el) el.textContent = msg;
};

export function snapshot() {
  return JSON.stringify(S.clips);
}

export function pushSnapshot(snap) {
  if (!snap || snap === JSON.stringify(S.clips)) return;
  hist.push(snap);
  if (hist.length > 100) hist.shift();
  fut.length = 0;
}

export function commit() {
  hist.push(JSON.stringify(S.clips));
  if (hist.length > 100) hist.shift();
  fut.length = 0;
}

export function undo() {
  if (!hist.length) return false;
  fut.push(JSON.stringify(S.clips));
  S.clips = JSON.parse(hist.pop());
  if (S.sel && !get(S.sel)) S.sel = null;
  emit();
  return true;
}

export function redo() {
  if (!fut.length) return false;
  hist.push(JSON.stringify(S.clips));
  S.clips = JSON.parse(fut.pop());
  if (S.sel && !get(S.sel)) S.sel = null;
  emit();
  return true;
}
