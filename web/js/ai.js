// Fitur AI hibrida: analisis lokal, WebLLM (WebGPU gratis), NLU lokal, dan endpoint server gratis.
import { S, get, act, cl, end, commit, snapshot, pushSnapshot, undo, redo, emit, nid, toast } from './state.js';
import { AC, pause, seek, sync } from './player.js';
import { split, del, addText, trimClip, cutRange, closeGaps, applyPreset } from './timeline.js';
import { parsePromptLocal } from './nlu.js';

const WEBLLM_MODEL = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';
const WEBLLM_CDN = 'https://esm.run/@mlc-ai/web-llm';
const SYSTEM_PROMPT =
  'Kamu asisten editor video CUPCAT LITE. Balas HANYA array JSON berisi aksi tanpa teks lain. ' +
  'Aksi: {"a":"split","t":detik}, {"a":"trim","target":"selected|all|first|last|id","start":detik,"end":detik}, ' +
  '{"a":"cut_range","start":detik,"end":detik}, {"a":"delete","target":"selected|all|all_text|id"}, ' +
  '{"a":"filter","target":"selected|all|id","br":0.3-2,"ct":0.3-2,"sa":0-2,"sp":0-1,"vol":0-1,"fi":0-5,"fo":0-5}, ' +
  '{"a":"preset","target":"selected|all|id","name":"grayscale|vintage|cinematic|warm|vivid|bright|dark|reset"}, ' +
  '{"a":"text","text":"...","start":detik,"dur":detik}, {"a":"gap"}, {"a":"silence","target":"selected|id"}, ' +
  '{"a":"scenes","target":"selected|id"}, {"a":"enhance","target":"selected|all|id"}, {"a":"seek","t":detik}.';

let webllmEngine = null;
let serverInfo = null;

function setAIInfo(msg) {
  const el = document.getElementById('ai-info');
  if (el) el.textContent = msg;
}

function setPromptBusy(busy) {
  const btn = document.getElementById('ask');
  const sel = document.getElementById('ai-mode');
  if (btn) btn.disabled = busy;
  if (sel) sel.disabled = busy;
}

const pickVideoClip = (explicitClip) => {
  const clip = explicitClip || get(S.sel) || act();
  if (!clip || clip.kind !== 'v') {
    toast('Pilih klip video di timeline dulu.');
    return null;
  }
  return clip;
};

const seekTo = (video, sec) =>
  Promise.race([
    new Promise((resolve) => {
      video.onseeked = resolve;
      video.currentTime = sec;
    }),
    new Promise((resolve) => setTimeout(resolve, 800)),
  ]);

export async function initAIStatus() {
  try {
    const res = await fetch('/api/ai/status');
    if (res.ok) serverInfo = await res.json();
  } catch (err) {
    serverInfo = null;
  }
  updateModeSummary();
}

export function updateModeSummary() {
  const mode = document.getElementById('ai-mode')?.value || 'auto';
  const hasWebGPU = typeof navigator !== 'undefined' && 'gpu' in navigator;

  if (mode === 'local') {
    setAIInfo('Siap (NLU Lokal instan, 100% offline tanpa kuota).');
  } else if (mode === 'webllm') {
    setAIInfo(
      webllmEngine
        ? `WebLLM aktif (${WEBLLM_MODEL} di GPU).`
        : hasWebGPU
          ? `WebLLM siap (${WEBLLM_MODEL}; unduh sekali saat dipakai, fallback ke NLU Lokal jika gagal).`
          : 'WebGPU tidak terdeteksi di browser ini; perintah akan dialihkan ke NLU Lokal.'
    );
  } else if (mode === 'server') {
    if (serverInfo?.active_llm) {
      setAIInfo(`Server AI aktif: ${serverInfo.active_llm.provider} (${serverInfo.active_llm.model}).`);
    } else {
      setAIInfo('Server AI siap (Parser NLU Server; nyalakan Ollama atau set GEMINI_API_KEY/GROQ_API_KEY untuk LLM).');
    }
  } else {
    if (serverInfo?.active_llm) {
      setAIInfo(`Otomatis: ${serverInfo.active_llm.provider} (${serverInfo.active_llm.model}) + NLU Lokal.`);
    } else {
      setAIInfo('Otomatis: NLU Lokal instan aktif (tanpa API key atau kuota).');
    }
  }
}

export async function silence(explicitClip = null, opts = {}) {
  const c = pickVideoClip(explicitClip);
  if (!c) return { createdIds: [], message: 'Tidak ada klip video.' };
  toast('AI menganalisis audio...');

  try {
    const buf = await AC.decodeAudioData(await S.media[c.mid].file.arrayBuffer());
    const data = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const win = Math.floor(sr * 0.05);
    const a = c.in;
    const b = c.in + c.dur;

    let segs = [];
    let segStart = null;
    for (let i = Math.floor((a * sr) / win); i < Math.floor((b * sr) / win); i++) {
      let energy = 0;
      for (let j = i * win; j < (i + 1) * win; j++) energy += data[j] * data[j];
      const loud = Math.sqrt(energy / win) > 0.015;
      const ti = (i * win) / sr;
      if (loud && segStart == null) segStart = ti;
      if (!loud && segStart != null) {
        segs.push([segStart, ti]);
        segStart = null;
      }
    }
    if (segStart != null) segs.push([segStart, b]);

    segs = segs.map(([x, y]) => [Math.max(a, x - 0.12), Math.min(b, y + 0.12)]);
    const merged = [];
    for (const seg of segs) {
      const prev = merged[merged.length - 1];
      if (prev && seg[0] - prev[1] < 0.2) prev[1] = seg[1];
      else merged.push(seg);
    }

    const keep = merged.filter((g) => g[1] - g[0] > 0.25);
    if (!keep.length) {
      toast('Tidak ada suara terdeteksi.');
      return { createdIds: [c.id], message: 'Tidak ada suara terdeteksi.' };
    }

    if (!opts.skipCommit) commit();
    let pos = c.start;
    const nextClips = keep.map(([x, y]) => {
      const piece = { ...c, id: nid(), start: pos, in: x, dur: y - x };
      pos += y - x;
      return piece;
    });
    const delta = c.dur - (pos - c.start);

    S.clips = S.clips.filter((k) => k !== c);
    S.clips.forEach((k) => {
      if (k.start >= c.start + c.dur - 0.001) k.start -= delta;
    });
    S.clips.push(...nextClips);
    S.sel = nextClips[0].id;
    if (!opts.skipCommit) emit();

    const msg = `${nextClips.length} bagian dipertahankan, ${delta.toFixed(1)} dtk hening dibuang.`;
    toast(msg);
    return { createdIds: nextClips.map((k) => k.id), message: msg };
  } catch (err) {
    toast('Gagal membaca audio: klip mungkin tidak punya suara.');
    return { createdIds: [c.id], message: 'Gagal membaca audio.' };
  }
}

export async function scenes(explicitClip = null, opts = {}) {
  const c = pickVideoClip(explicitClip);
  if (!c) return { createdIds: [], message: 'Tidak ada klip video.' };
  pause(false);

  const video = S.media[c.mid].el;
  const probe = document.createElement('canvas');
  probe.width = 32;
  probe.height = 18;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  const step = Math.max(0.5, c.dur / 500);

  let prev = null;
  const diffs = [];
  for (let x = c.in; x < c.in + c.dur; x += step) {
    toast(`AI memindai adegan... ${Math.round(((x - c.in) / c.dur) * 100)}%`);
    await seekTo(video, x);
    ctx.drawImage(video, 0, 0, 32, 18);
    const px = ctx.getImageData(0, 0, 32, 18).data;
    if (prev) {
      let diff = 0;
      for (let i = 0; i < px.length; i += 4) {
        diff += Math.abs(px[i] - prev[i]) + Math.abs(px[i + 1] - prev[i + 1]) + Math.abs(px[i + 2] - prev[i + 2]);
      }
      diffs.push([x, diff / (px.length / 4) / 3]);
    }
    prev = px;
  }
  video.onseeked = null;

  const cuts = [];
  diffs
    .filter((q) => q[1] > 28)
    .sort((a, b) => b[1] - a[1])
    .forEach((q) => {
      if (cuts.length < 60 && cuts.every((y) => Math.abs(y - q[0]) >= 1.5)) cuts.push(q[0]);
    });
  cuts.sort((a, b) => a - b);

  if (!cuts.length) {
    toast('Tidak ada pergantian adegan yang jelas.');
    return { createdIds: [c.id], message: 'Tidak ada pergantian adegan yang jelas.' };
  }

  if (!opts.skipCommit) commit();
  const points = [c.in, ...cuts, c.in + c.dur];
  const nextClips = [];
  for (let i = 0; i < points.length - 1; i++) {
    nextClips.push({
      ...c,
      id: nid(),
      start: c.start + points[i] - c.in,
      in: points[i],
      dur: points[i + 1] - points[i],
      fi: i ? 0 : c.fi,
      fo: i === points.length - 2 ? c.fo : 0,
    });
  }

  S.clips = S.clips.filter((k) => k !== c).concat(nextClips);
  S.sel = nextClips[0].id;
  if (!opts.skipCommit) {
    emit();
    sync();
  }
  const msg = `${cuts.length} pergantian adegan dipotong (maks. 60 yang terkuat).`;
  toast(msg);
  return { createdIds: nextClips.map((k) => k.id), message: msg };
}

export async function enhance(explicitClip = null, opts = {}) {
  const c = pickVideoClip(explicitClip);
  if (!c) return false;
  pause(false);

  const video = S.media[c.mid].el;
  const probe = document.createElement('canvas');
  probe.width = 64;
  probe.height = 36;
  const ctx = probe.getContext('2d', { willReadFrequently: true });

  await seekTo(video, c.in + c.dur / 2);
  video.onseeked = null;
  ctx.drawImage(video, 0, 0, 64, 36);
  const px = ctx.getImageData(0, 0, 64, 36).data;
  const luma = [];
  for (let i = 0; i < px.length; i += 4) {
    luma.push(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
  }

  const mean = luma.reduce((a, b) => a + b) / luma.length;
  const sd = Math.sqrt(luma.reduce((a, b) => a + (b - mean) ** 2, 0) / luma.length);

  if (!opts.skipCommit) commit();
  c.br = +cl(118 / Math.max(mean, 20), 0.7, 1.5).toFixed(2);
  c.ct = sd < 45 ? 1.15 : 1;
  c.sa = 1.1;

  if (!opts.skipCommit) {
    emit();
    sync();
  }
  toast(`Warna disesuaikan (cahaya rata-rata ${Math.round(mean)}/255).`);
  return true;
}

function expandId(id, idMap, seen = new Set()) {
  if (!id || seen.has(id)) return [];
  seen.add(id);
  if (get(id)) return [id];
  const mapped = idMap.get(id);
  if (!mapped) return [];
  return mapped.flatMap((childId) => expandId(childId, idMap, seen));
}

function resolveTargets(spec, activeIds, idMap, kindFilter = 'v') {
  const pool = (kindFilter ? S.clips.filter((c) => c.kind === kindFilter) : [...S.clips]).sort(
    (a, b) => a.start - b.start
  );

  if (spec === 'all') return pool;
  if (spec === 'all_text') return S.clips.filter((c) => c.kind === 't');
  if (spec === 'first') return pool[0] ? [pool[0]] : [];
  if (spec === 'last') return pool.length ? [pool[pool.length - 1]] : [];
  if (typeof spec === 'string' && spec.startsWith('index:')) {
    const idx = parseInt(spec.slice(6), 10);
    return pool[idx] ? [pool[idx]] : [];
  }
  if (spec && spec !== 'selected') {
    const resolved = expandId(spec, idMap).map(get).filter(Boolean);
    return kindFilter ? resolved.filter((c) => c.kind === kindFilter) : resolved;
  }

  // Untuk target default, ikuti ID klip aktif dari aksi sebelumnya agar aksi berantai tetap sinkron.
  const expandedActive = activeIds
    .flatMap((id) => expandId(id, idMap))
    .map(get)
    .filter((c) => c && (!kindFilter || c.kind === kindFilter));
  if (expandedActive.length) return expandedActive;

  if (S.sel) {
    const selectedClip = get(S.sel);
    if (selectedClip && (!kindFilter || selectedClip.kind === kindFilter)) return [selectedClip];
  }

  const underPlayhead = act();
  if (underPlayhead && (!kindFilter || underPlayhead.kind === kindFilter)) return [underPlayhead];
  return pool;
}

function replaceTrackedId(activeIds, idMap, oldId, newIds) {
  idMap.set(oldId, newIds);
  const next = [];
  let replaced = false;
  for (const id of activeIds) {
    if (id === oldId) {
      next.push(...newIds);
      replaced = true;
    } else {
      next.push(id);
    }
  }
  if (!replaced) next.push(...newIds);
  return [...new Set(next)];
}

async function executeActions(actions, engineLabel) {
  if (!Array.isArray(actions) || !actions.length) {
    throw new Error('Tidak ada aksi penyuntingan yang dikenali dari perintah tersebut.');
  }

  const snap = snapshot();
  const idMap = new Map();
  let activeIds = S.sel ? [S.sel] : [];
  let executed = 0;

  for (const x of actions) {
    const targetSpec = x.target || x.id || 'selected';

    if (x.a === 'undo') {
      if (undo()) executed++;
    } else if (x.a === 'redo') {
      if (redo()) executed++;
    } else if (x.a === 'seek' && typeof x.t === 'number') {
      seek(x.t);
      executed++;
    } else if (x.a === 'gap') {
      if (closeGaps({ skipCommit: true })) executed++;
    } else if (x.a === 'text' && x.text) {
      if (addText(x.text, x.start ?? S.t, x.dur ?? 3, { skipCommit: true })) executed++;
    } else if (x.a === 'split') {
      const res = split(x.t ?? S.t, { skipCommit: true });
      if (res) {
        activeIds = replaceTrackedId(activeIds, idMap, res.oldId, [res.left.id, res.right.id]);
        executed++;
      }
    } else if (x.a === 'trim' && typeof x.start === 'number' && typeof x.end === 'number') {
      const targets = resolveTargets(targetSpec, activeIds, idMap, 'v');
      targets.forEach((c) => {
        if (trimClip(c.id, x.start, x.end, { skipCommit: true })) executed++;
      });
    } else if (x.a === 'cut_range' && typeof x.start === 'number' && typeof x.end === 'number') {
      const reps = cutRange(x.start, x.end, { skipCommit: true });
      Object.entries(reps).forEach(([oldId, newIds]) => {
        activeIds = replaceTrackedId(activeIds, idMap, oldId, newIds);
      });
      if (Object.keys(reps).length) executed++;
    } else if (x.a === 'delete') {
      const kind = targetSpec === 'all_text' ? 't' : null;
      const targets = resolveTargets(targetSpec, activeIds, idMap, kind);
      targets.forEach((c) => {
        if (del(c.id, { skipCommit: true })) executed++;
      });
    } else if (x.a === 'preset' && x.name) {
      const targets = resolveTargets(targetSpec, activeIds, idMap, 'v');
      targets.forEach((c) => {
        if (applyPreset(c, x.name)) executed++;
      });
    } else if (x.a === 'filter') {
      const targets = resolveTargets(targetSpec, activeIds, idMap, 'v');
      targets.forEach((c) => {
        ['br', 'ct', 'sa', 'sp', 'vol', 'fi', 'fo'].forEach((k) => {
          if (x[k] != null) c[k] = +x[k];
        });
        executed++;
      });
    } else if (x.a === 'silence') {
      const targets = resolveTargets(targetSpec, activeIds, idMap, 'v');
      for (const c of targets) {
        const res = await silence(c, { skipCommit: true });
        if (res.createdIds.length) {
          activeIds = replaceTrackedId(activeIds, idMap, c.id, res.createdIds);
          executed++;
        }
      }
    } else if (x.a === 'scenes') {
      const targets = resolveTargets(targetSpec, activeIds, idMap, 'v');
      for (const c of targets) {
        const res = await scenes(c, { skipCommit: true });
        if (res.createdIds.length) {
          activeIds = replaceTrackedId(activeIds, idMap, c.id, res.createdIds);
          executed++;
        }
      }
    } else if (x.a === 'enhance') {
      const targets = resolveTargets(targetSpec, activeIds, idMap, 'v');
      for (const c of targets) {
        if (await enhance(c, { skipCommit: true })) executed++;
      }
    }
  }

  pushSnapshot(snap);
  emit();
  sync();

  if (!executed) {
    throw new Error('Perintah dikenali, tetapi tidak ada klip yang cocok untuk diubah.');
  }

  const summary = `${engineLabel} menjalankan ${executed} aksi.`;
  toast(summary);
  setAIInfo(summary);
}

async function runWebLLM(prompt, ctx) {
  if (!navigator.gpu) {
    throw new Error('WebGPU tidak didukung di browser ini.');
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    throw new Error('Adapter WebGPU tidak tersedia.');
  }

  if (!webllmEngine) {
    toast('Memuat model WebLLM gratis di browser...');
    setAIInfo(`Mengunduh/memuat ${WEBLLM_MODEL}...`);
    const webllm = await import(WEBLLM_CDN);
    webllmEngine = await webllm.CreateMLCEngine(WEBLLM_MODEL, {
      initProgressCallback: (report) => {
        if (report?.text) setAIInfo(report.text);
      },
    });
  }

  const userMsg =
    `Timeline: ${JSON.stringify(ctx.timeline)}\n` +
    `Playhead: ${ctx.playhead.toFixed(2)}\n` +
    `Klip terpilih: ${ctx.selected || 'tidak ada'}\n` +
    `Perintah: ${prompt}`;

  const reply = await webllmEngine.chat.completions.create({
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMsg },
    ],
    temperature: 0.1,
    max_tokens: 512,
  });

  const raw = reply?.choices?.[0]?.message?.content || '';
  const cleaned = raw.replace(/```(?:json)?|```/g, '').trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) return [];
  const parsed = JSON.parse(match[0]);
  return Array.isArray(parsed) ? parsed : [];
}

async function runServerAI(prompt, ctx, provider = 'auto') {
  const res = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      timeline: ctx.timeline,
      playhead: ctx.playhead,
      selected: ctx.selected,
      provider,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function ask(prompt) {
  const cleanPrompt = (prompt || '').trim();
  if (!cleanPrompt) return toast('Tulis perintah editing terlebih dahulu.');

  const mode = document.getElementById('ai-mode')?.value || 'auto';
  const ctx = {
    timeline: S.clips.map((c) => ({
      id: c.id,
      jenis: c.kind,
      nama: c.mid ? S.media[c.mid].name : c.text,
      mulai: +c.start.toFixed(2),
      durasi: +c.dur.toFixed(2),
    })),
    playhead: S.t,
    selected: S.sel,
    duration: end(),
  };

  setPromptBusy(true);
  toast('AI sedang memproses perintah...');
  setAIInfo('Memproses perintah...');

  try {
    if (mode === 'local') {
      const actions = parsePromptLocal(cleanPrompt, ctx);
      await executeActions(actions, 'NLU Lokal');
      return;
    }

    if (mode === 'webllm') {
      try {
        const actions = await runWebLLM(cleanPrompt, ctx);
        if (actions.length) {
          await executeActions(actions, `WebLLM (${WEBLLM_MODEL})`);
          return;
        }
      } catch (webErr) {
        const fallback = parsePromptLocal(cleanPrompt, ctx);
        if (fallback.length) {
          await executeActions(fallback, 'NLU Lokal (fallback WebLLM)');
          setAIInfo(`${webErr.message} Dialihkan ke NLU Lokal.`);
          return;
        }
        throw webErr;
      }
      const fallback = parsePromptLocal(cleanPrompt, ctx);
      await executeActions(fallback, 'NLU Lokal');
      return;
    }

    if (mode === 'server') {
      const data = await runServerAI(cleanPrompt, ctx, 'auto');
      await executeActions(data.actions, `Server (${data.model || data.provider})`);
      return;
    }

    // Mode otomatis: gunakan LLM server jika tersedia, WebLLM jika sudah dimuat, atau NLU Lokal instan.
    if (serverInfo?.active_llm) {
      try {
        const data = await runServerAI(cleanPrompt, ctx, 'auto');
        if (data.actions?.length) {
          await executeActions(data.actions, `Server (${data.model || data.provider})`);
          return;
        }
      } catch (srvErr) {
        // Lanjutkan ke NLU lokal jika server LLM gagal sementara.
      }
    }

    if (webllmEngine) {
      try {
        const actions = await runWebLLM(cleanPrompt, ctx);
        if (actions.length) {
          await executeActions(actions, `WebLLM (${WEBLLM_MODEL})`);
          return;
        }
      } catch (err) {
        // Lanjutkan ke NLU lokal jika inferensi WebLLM gagal.
      }
    }

    const actions = parsePromptLocal(cleanPrompt, ctx);
    await executeActions(actions, 'NLU Lokal');
  } catch (err) {
    const msg = `Gagal: ${err.message}`;
    toast(msg);
    setAIInfo(msg);
  } finally {
    setPromptBusy(false);
  }
}
