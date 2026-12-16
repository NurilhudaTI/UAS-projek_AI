// Parser NLU lokal offline (0 MB) untuk perintah penyuntingan bahasa Indonesia/Inggris.
const ACTION_VERBS_RE =
  /^(?:potong|belah|split|bagi|buang|hapus|hilangkan|ambil|sisakan|trim|pangkas|beri|kasih|tambah|buat|tulis|atur|ubah|jadikan|setel|perbaiki|rapatkan|tutup|deteksi|bisukan|mute|gelapkan|terangkan|cerahkan|reset|kembalikan|undo|redo|geser|pindah)\b/i;

const toNum = (raw) => parseFloat(String(raw).replace(',', '.'));

function splitClauses(text) {
  const rawParts = text.split(/[,;\n]+|\b(?:lalu|kemudian|setelah itu|habis itu|terus)\b/i);
  const clauses = [];

  for (const part of rawParts) {
    const subParts = part.split(/\s+\bdan\b\s+/i);
    let buf = '';
    subParts.forEach((sub, idx) => {
      const trimmed = sub.trim();
      if (!trimmed) return;
      if (idx === 0) {
        buf = trimmed;
      } else if (ACTION_VERBS_RE.test(trimmed)) {
        if (buf) clauses.push(buf);
        buf = trimmed;
      } else {
        buf = `${buf} dan ${trimmed}`;
      }
    });
    if (buf) clauses.push(buf);
  }
  return clauses;
}

function parseTarget(clause) {
  const low = clause.toLowerCase();
  if (/\bsemua\s+(?:teks|judul|tulisan)\b/.test(low)) return 'all_text';
  if (/\b(?:semua\s+klip|semua\s+video|seluruh\s+klip|di\s+semua|semuanya|all\s+clips?)\b/.test(low)) return 'all';
  if (/\bklip\s+(?:pertama|kesatu|ke-?1|1)\b/.test(low)) return 'first';
  if (/\bklip\s+(?:kedua|ke-?2|2)\b/.test(low)) return 'index:1';
  if (/\bklip\s+(?:ketiga|ke-?3|3)\b/.test(low)) return 'index:2';
  if (/\bklip\s+terakhir\b/.test(low)) return 'last';
  const numMatch = low.match(/\bklip\s+ke-?(\d+)\b/);
  if (numMatch) return `index:${Math.max(0, parseInt(numMatch[1], 10) - 1)}`;
  const idMatch = low.match(/\b(c\d+)\b/);
  if (idMatch) return idMatch[1];
  return 'selected';
}

function parseTimeExpr(clause, duration, playhead) {
  const low = clause.toLowerCase();
  const mmss = low.match(/\b(\d+):(\d{1,2}(?:[.,]\d+)?)\b/);
  if (mmss) return parseInt(mmss[1], 10) * 60 + toNum(mmss[2]);

  const detik = low.match(
    /(?:pada|di|ke)?\s*(?:detik(?:\s+ke)?\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*(?:dtk|detik|s)\b)/
  );
  if (detik) return toNum(detik[1] || detik[2]);
  if (/\bdi\s+awal\b/.test(low)) return 0;
  if (/\bdi\s+tengah\b/.test(low)) return +(duration / 2).toFixed(2);
  if (/\bdi\s+akhir\b/.test(low)) return +duration.toFixed(2);
  if (/\b(?:playhead|sini|posisi\s+sekarang)\b/.test(low)) return +playhead.toFixed(2);
  return null;
}

function parseRange(clause) {
  const match = clause
    .toLowerCase()
    .match(
      /(?:dari\s+)?(?:detik\s+)?(\d+(?:[.,]\d+)?)\s*(?:s|dtk|detik)?\s*(?:sampai|hingga|ke|-|\.\.)\s*(?:detik\s+)?(\d+(?:[.,]\d+)?)\s*(?:s|dtk|detik)?/
    );
  if (!match) return null;
  const start = toNum(match[1]);
  const end = toNum(match[2]);
  return end > start ? [+start.toFixed(3), +end.toFixed(3)] : null;
}

export function parsePromptLocal(prompt, ctx = {}) {
  const quotes = [];
  const masked = (prompt || '').replace(/["“']([^"”']+)["”']/g, (_, val) => {
    quotes.push(val);
    return ` __Q${quotes.length - 1}__ `;
  });

  const playhead = ctx.playhead ?? 0;
  const duration = ctx.duration ?? 0;
  const actions = [];

  for (const clause of splitClauses(masked)) {
    const low = clause.toLowerCase();
    const target = parseTarget(clause);
    const range = parseRange(clause);

    if (/\bundo\b|\bbatalkan\s+aksi\b/.test(low)) {
      actions.push({ a: 'undo' });
      continue;
    }
    if (/\bredo\b|\bulangi\s+aksi\b/.test(low)) {
      actions.push({ a: 'redo' });
      continue;
    }
    if (/\b(?:hening|diam|sunyi|silence)\b/.test(low)) {
      actions.push({ a: 'silence', target });
      continue;
    }
    if (/\b(?:adegan|scene|pergantian)\b/.test(low)) {
      actions.push({ a: 'scenes', target });
      continue;
    }
    if (/\b(?:perbaiki\s+warna|auto\s*color|enhance)\b/.test(low)) {
      actions.push({ a: 'enhance', target });
      continue;
    }
    if (/\b(?:rapat(?:kan)?|celah|gap)\b/.test(low)) {
      actions.push({ a: 'gap' });
      continue;
    }

    if (
      /\b(?:teks|judul|tulisan|subtitle|caption|text)\b/.test(low) &&
      (/\b(?:tambah|buat|tulis|beri|kasih|sisipkan|pasang|add)\b/.test(low) || /__q\d+__/.test(low))
    ) {
      const qMatch = low.match(/__q(\d+)__/);
      let textVal = qMatch ? quotes[parseInt(qMatch[1], 10)] : '';
      if (!textVal) {
        const tail = clause
          .replace(/.*?\b(?:teks|judul|tulisan|subtitle|caption|text)\b\s*:?\s*/i, '')
          .split(/\b(?:di\s+detik|pada\s+detik|di\s+awal|di\s+tengah|di\s+akhir|selama|durasi)\b/i)[0];
        textVal = tail.trim().replace(/^:|:$/g, '');
      }
      if (textVal) {
        const startVal = parseTimeExpr(clause, duration, playhead);
        const durMatch = low.match(/(?:selama|durasi)\s+(\d+(?:[.,]\d+)?)\s*(?:dtk|detik|s)?/);
        const durVal = durMatch ? toNum(durMatch[1]) : 3;
        actions.push({
          a: 'text',
          text: textVal,
          start: +(startVal == null ? playhead : startVal).toFixed(2),
          dur: +Math.max(0.3, durVal).toFixed(2),
        });
        continue;
      }
    }

    if (range) {
      const [tStart, tEnd] = range;
      if (/\b(?:buang|hapus|hilangkan|remove|cut\s+out)\b/.test(low)) {
        actions.push({ a: 'cut_range', start: tStart, end: tEnd });
      } else {
        actions.push({ a: 'trim', target, start: tStart, end: tEnd });
      }
      continue;
    }

    if (/\b(?:potong|belah|split|bagi)\b/.test(low)) {
      const tVal = parseTimeExpr(clause, duration, playhead);
      actions.push({ a: 'split', t: +(tVal == null ? playhead : tVal).toFixed(2) });
      continue;
    }

    if (/\b(?:hapus|buang|delete)\b/.test(low)) {
      actions.push({ a: 'delete', target });
      continue;
    }

    const presetRules = [
      [/\b(?:hitam\s+putih|grayscale|monokrom|black\s+and\s+white)\b/, 'grayscale'],
      [/\b(?:vintage|retro|jadul|klasik|sepia\s+penuh)\b/, 'vintage'],
      [/\b(?:sinematik|cinematic|film)\b/, 'cinematic'],
      [/\b(?:hangat|warm)\b/, 'warm'],
      [/\b(?:vivid|tajam|mencolok)\b/, 'vivid'],
      [/\b(?:moody|gelap\s+dramatis)\b/, 'dark'],
      [/\b(?:reset\s+warna|warna\s+normal|normal\s+lagi|kembalikan\s+warna)\b/, 'reset'],
    ];
    const presetHit = presetRules.find(([re]) => re.test(low));
    if (presetHit) {
      actions.push({ a: 'preset', target, name: presetHit[1] });
      continue;
    }

    const filt = { a: 'filter', target };
    let hasFilter = false;

    const fiMatch = low.match(/fade\s*(?:masuk|in)\s*(\d+(?:[.,]\d+)?)/);
    const foMatch = low.match(/fade\s*(?:keluar|out)\s*(\d+(?:[.,]\d+)?)/);
    const fbothMatch = low.match(/\bfade\s*(?:masuk\s*(?:dan|&)\s*keluar)?\s*(\d+(?:[.,]\d+)?)/);

    if (fiMatch) {
      filt.fi = Math.min(5, Math.max(0, toNum(fiMatch[1])));
      hasFilter = true;
    }
    if (foMatch) {
      filt.fo = Math.min(5, Math.max(0, toNum(foMatch[1])));
      hasFilter = true;
    }
    if (!fiMatch && !foMatch && fbothMatch) {
      const val = Math.min(5, Math.max(0, toNum(fbothMatch[1])));
      filt.fi = val;
      filt.fo = val;
      hasFilter = true;
    } else if (!fiMatch && !foMatch && /\bfade\b/.test(low)) {
      filt.fi = 1;
      filt.fo = 1;
      hasFilter = true;
    }

    if (/\b(?:bisu(?:kan)?|mute|tanpa\s+suara)\b/.test(low)) {
      filt.vol = 0;
      hasFilter = true;
    } else {
      const volPct = low.match(/\b(?:volume|suara|audio)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\s*%/);
      const volDec = low.match(/\b(?:volume|suara|audio)\s*(?:ke|jadi|=)?\s*(0(?:[.,]\d+)?|1(?:[.,]0+)?)\b/);
      if (volPct) {
        filt.vol = +Math.min(1, Math.max(0, toNum(volPct[1]) / 100)).toFixed(2);
        hasFilter = true;
      } else if (volDec) {
        filt.vol = +Math.min(1, Math.max(0, toNum(volDec[1]))).toFixed(2);
        hasFilter = true;
      }
    }

    const brMatch = low.match(/\b(?:kecerahan|brightness)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b/);
    if (brMatch) {
      filt.br = +Math.min(2, Math.max(0.2, toNum(brMatch[1]))).toFixed(2);
      hasFilter = true;
    } else if (/\b(?:cerahkan|lebih\s+terang|terangkan)\b/.test(low)) {
      filt.br = 1.25;
      hasFilter = true;
    } else if (/\b(?:gelapkan|lebih\s+gelap)\b/.test(low)) {
      filt.br = 0.75;
      hasFilter = true;
    }

    const ctMatch = low.match(/\b(?:kontras|contrast)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b/);
    if (ctMatch) {
      filt.ct = +Math.min(2, Math.max(0.2, toNum(ctMatch[1]))).toFixed(2);
      hasFilter = true;
    } else if (/\bkontras\s+tinggi\b/.test(low)) {
      filt.ct = 1.3;
      hasFilter = true;
    }

    const saMatch = low.match(/\b(?:saturasi|saturation)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b/);
    if (saMatch) {
      filt.sa = +Math.min(2, Math.max(0, toNum(saMatch[1]))).toFixed(2);
      hasFilter = true;
    }

    const spMatch = low.match(/\bsepia\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b/);
    if (spMatch) {
      filt.sp = +Math.min(1, Math.max(0, toNum(spMatch[1]))).toFixed(2);
      hasFilter = true;
    } else if (/\bsepia\b/.test(low)) {
      filt.sp = 0.75;
      hasFilter = true;
    }

    if (hasFilter) {
      actions.push(filt);
      continue;
    }

    if (/\b(?:lompat|pindah|geser|playhead)\b/.test(low)) {
      const tVal = parseTimeExpr(clause, duration, playhead);
      if (tVal != null) actions.push({ a: 'seek', t: +tVal.toFixed(2) });
    }
  }

  return actions;
}
