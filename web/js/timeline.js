// Timeline, inspektor properti, daftar media, dan operasi penyuntingan dasar.
import { S, get, end, cl, commit, snapshot, pushSnapshot, emit, nid, fmt } from './state.js';
import { seek, ui, sync } from './player.js';

const $ = (selector) => document.querySelector(selector);
let drag = null;
let dragSnap = null;
let scrub = false;

export const PRESETS = {
  grayscale: { br: 1, ct: 1.12, sa: 0, sp: 0 },
  vintage: { br: 1.04, ct: 0.95, sa: 0.72, sp: 0.55 },
  cinematic: { br: 0.96, ct: 1.24, sa: 0.85, sp: 0.08 },
  warm: { br: 1.06, ct: 1.05, sa: 1.2, sp: 0.22 },
  vivid: { br: 1.08, ct: 1.18, sa: 1.45, sp: 0 },
  bright: { br: 1.25, ct: 1.05, sa: 1.05, sp: 0 },
  dark: { br: 0.78, ct: 1.2, sa: 0.9, sp: 0 },
  reset: { br: 1, ct: 1, sa: 1, sp: 0 },
};

export function applyPreset(clip, name) {
  const preset = PRESETS[name];
  if (!clip || clip.kind !== 'v' || !preset) return false;
  Object.assign(clip, preset);
  return true;
}

export function renderTL() {
  const w = Math.max(end() + 10, 30) * S.zoom;
  $('#tl').style.width = w + 'px';
  $('#ruler').innerHTML = Array.from(
    { length: Math.ceil(w / S.zoom) },
    (_, i) => `<span style="left:${i * S.zoom}px">${i}s</span>`
  ).join('');

  $('#tracks').innerHTML =
    '<div class="band" style="top:6px;height:38px"></div><div class="band" style="top:56px;height:64px"></div>' +
    S.clips
      .map((c) => {
        const isVideo = c.kind === 'v';
        const media = isVideo && S.media[c.mid];
        const label = isVideo ? `${media.name} · ${c.dur.toFixed(1)}s` : `T: ${c.text}`;
        return (
          `<div class="clip ${c.kind} ${c.id === S.sel ? 'sel' : ''}" data-id="${c.id}" data-mid="${isVideo ? c.mid : ''}" ` +
          `style="left:${c.start * S.zoom}px;width:${c.dur * S.zoom}px;top:${isVideo ? 58 : 8}px">` +
          `<i class="h" data-m="l"></i>${label}<i class="h r" data-m="r"></i></div>`
        );
      })
      .join('');
  ui();
}

export function renderInsp() {
  const c = get(S.sel);
  const sliders = {
    br: ['Kecerahan', 0, 2],
    ct: ['Kontras', 0, 2],
    sa: ['Saturasi', 0, 2],
    sp: ['Sepia', 0, 1],
    vol: ['Volume', 0, 1],
    fi: ['Fade masuk (dtk)', 0, 5],
    fo: ['Fade keluar (dtk)', 0, 5],
  };

  if (!c) {
    $('#insp').innerHTML =
      '<h4>Detail proyek</h4><br>' +
      `<div class="info"><span>Nama</span><span>${$('#title').textContent}</span>` +
      '<span>Resolusi</span><span>1280x720</span><span>Frame rate</span><span>30 fps</span>' +
      `<span>Durasi</span><span>${fmt(end())}</span><span>Jumlah klip</span><span>${S.clips.length}</span></div>`;
    return;
  }

  if (c.kind === 't') {
    $('#insp').innerHTML =
      '<h4>Properti teks</h4><br>' +
      `<label>Teks<input data-k="text" value="${c.text.replace(/"/g, '&quot;')}"></label>`;
    return;
  }

  $('#insp').innerHTML =
    '<h4>Properti klip</h4><br>' +
    Object.entries(sliders)
      .map(([k, [label, min, max]]) => {
        const val = c[k] ?? 0;
        return `<label>${label}<input type="range" data-k="${k}" min="${min}" max="${max}" step="0.01" value="${val}"></label>`;
      })
      .join('');
}

const thumbStyle = Object.assign(document.createElement('style'), { id: 'thumbcss' });
document.head.appendChild(thumbStyle);

function refreshThumbCSS() {
  thumbStyle.textContent = Object.values(S.media)
    .map((m) =>
      m.thumb
        ? `.clip[data-mid="${m.id}"]{background-image:linear-gradient(#0009,#0000 45%),url(${m.thumb});background-size:auto,auto 100%}`
        : ''
    )
    .join('');
}

function renderBin() {
  refreshThumbCSS();
  const cards = Object.values(S.media)
    .map(
      (m) =>
        `<button type="button" class="card" data-add="${m.id}">` +
        (m.thumb ? `<img src="${m.thumb}" alt="${m.name}">` : '<div class="ph"></div>') +
        `<b>${fmt(m.dur).slice(0, 5)}</b>` +
        (S.clips.some((c) => c.mid === m.id) ? '<i>Ditambahkan</i>' : '') +
        `<small title="${m.name}">${m.name}</small></button>`
    )
    .join('');

  $('#mlist').innerHTML = cards || '<p style="color:var(--mu)">Klik "Impor" untuk menambah video atau audio.</p>';
}

export const renderAll = () => {
  renderTL();
  renderInsp();
  renderBin();
};

export function addClip(mid, opts = {}) {
  if (!opts.skipCommit) commit();
  const m = S.media[mid];
  const clip = {
    id: nid(),
    kind: 'v',
    mid,
    start: end(),
    in: 0,
    dur: m.dur,
    br: 1,
    ct: 1,
    sa: 1,
    sp: 0,
    vol: 1,
    fi: 0,
    fo: 0,
  };
  S.clips.push(clip);
  S.sel = clip.id;
  if (!opts.skipCommit) emit();
  return clip;
}

export function addText(text, start = S.t, dur = 3, opts = {}) {
  if (!text) return null;
  if (!opts.skipCommit) commit();
  const clip = { id: nid(), kind: 't', start: Math.max(0, start), in: 0, dur: Math.max(0.3, dur), text };
  S.clips.push(clip);
  S.sel = clip.id;
  if (!opts.skipCommit) emit();
  return clip;
}

export function split(at = S.t, opts = {}) {
  const c = S.clips.find((k) => k.kind === 'v' && at > k.start + 0.05 && at < k.start + k.dur - 0.05);
  if (!c) return null;
  if (!opts.skipCommit) commit();
  const right = {
    ...c,
    id: nid(),
    start: at,
    in: c.in + at - c.start,
    dur: c.start + c.dur - at,
    fi: 0,
  };
  c.dur = at - c.start;
  c.fo = 0;
  S.clips.push(right);
  S.sel = right.id;
  if (!opts.skipCommit) emit();
  return { left: c, right, oldId: c.id };
}

export function trimClip(id, tStart, tEnd, opts = {}) {
  const c = get(id);
  if (!c || c.kind !== 'v') return null;

  let a = Math.max(c.start, tStart);
  let b = Math.min(c.start + c.dur, tEnd);
  if (b - a <= 0.1) {
    // Jika rentang berada di luar posisi timeline klip, anggap sebagai offset relatif terhadap awal klip.
    if (tStart >= 0 && tEnd <= c.dur && tEnd - tStart > 0.1) {
      a = c.start + tStart;
      b = c.start + tEnd;
    } else {
      return null;
    }
  }

  if (!opts.skipCommit) commit();
  c.in += a - c.start;
  c.start = a;
  c.dur = b - a;
  S.sel = c.id;
  if (!opts.skipCommit) emit();
  return c;
}

export function cutRange(tStart, tEnd, opts = {}) {
  if (tEnd <= tStart) return {};
  const targets = S.clips.filter(
    (c) => c.kind === 'v' && c.start < tEnd - 0.02 && c.start + c.dur > tStart + 0.02
  );
  if (!targets.length) return {};
  if (!opts.skipCommit) commit();

  const replacements = {};
  const nextClips = S.clips.filter((c) => !targets.includes(c));
  const delta = tEnd - tStart;

  for (const c of targets) {
    const a = Math.max(c.start, tStart);
    const b = Math.min(c.start + c.dur, tEnd);
    const created = [];

    if (a - c.start > 0.05) {
      created.push({ ...c, id: nid(), start: c.start, in: c.in, dur: a - c.start, fo: 0 });
    }
    if (c.start + c.dur - b > 0.05) {
      created.push({
        ...c,
        id: nid(),
        start: b - delta,
        in: c.in + (b - c.start),
        dur: c.start + c.dur - b,
        fi: 0,
      });
    }
    nextClips.push(...created);
    replacements[c.id] = created.map((x) => x.id);
  }

  nextClips.forEach((k) => {
    if (!Object.values(replacements).flat().includes(k.id) && k.start >= tEnd - 0.001) {
      k.start = Math.max(0, k.start - delta);
    }
  });

  S.clips = nextClips;
  const allCreated = Object.values(replacements).flat();
  S.sel = allCreated[0] || S.clips[0]?.id || null;
  if (!opts.skipCommit) emit();
  return replacements;
}

export function del(id = S.sel, opts = {}) {
  if (!id || !get(id)) return false;
  if (!opts.skipCommit) commit();
  S.clips = S.clips.filter((c) => c.id !== id);
  if (S.sel === id) S.sel = null;
  if (!opts.skipCommit) emit();
  return true;
}

export function closeGaps(opts = {}) {
  const videos = S.clips.filter((c) => c.kind === 'v').sort((a, b) => a.start - b.start);
  if (!videos.length) return false;
  if (!opts.skipCommit) commit();
  let pos = 0;
  videos.forEach((c) => {
    c.start = pos;
    pos += c.dur;
  });
  if (!opts.skipCommit) emit();
  return true;
}

const pxToSec = (e) => (e.clientX - $('#tl').getBoundingClientRect().left) / S.zoom;

export function initTimeline() {
  $('#tl').onmousedown = (e) => {
    const el = e.target.closest('.clip');
    if (!el) {
      S.sel = null;
      scrub = true;
      seek(pxToSec(e));
      renderAll();
      return;
    }
    S.sel = el.dataset.id;
    dragSnap = snapshot();
    const c = get(S.sel);
    drag = { c, mode: e.target.dataset.m || 'move', x: e.clientX, orig: { ...c } };
    renderAll();
  };

  addEventListener('mousemove', (e) => {
    if (scrub) seek(pxToSec(e));
    if (!drag) return;
    const d = (e.clientX - drag.x) / S.zoom;
    const { c, orig, mode } = drag;
    const maxDur = c.kind === 'v' ? S.media[c.mid].dur : 1e9;

    if (mode === 'move') {
      c.start = Math.max(0, orig.start + d);
    } else if (mode === 'r') {
      c.dur = Math.max(0.2, Math.min(orig.dur + d, maxDur - orig.in));
    } else {
      const dd = cl(d, -orig.in, orig.dur - 0.2);
      c.start = orig.start + dd;
      c.in = orig.in + dd;
      c.dur = orig.dur - dd;
    }
    renderTL();
  });

  addEventListener('mouseup', () => {
    if (drag && dragSnap) pushSnapshot(dragSnap);
    drag = null;
    dragSnap = null;
    scrub = false;
  });

  $('#zm').oninput = (e) => {
    S.zoom = +e.target.value;
    renderTL();
  };

  $('#insp').addEventListener('focusin', () => commit());
  $('#insp').addEventListener('input', (e) => {
    const c = get(S.sel);
    const key = e.target.dataset.k;
    if (c && key) {
      c[key] = key === 'text' ? e.target.value : +e.target.value;
      renderTL();
      sync();
    }
  });

  $('#mlist').addEventListener('click', (e) => {
    const card = e.target.closest('[data-add]');
    if (card) addClip(card.dataset.add);
  });
}
