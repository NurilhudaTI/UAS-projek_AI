"""Mesin AI hibrida backend untuk CUPCAT LITE: Ollama lokal, Gemini/Groq gratis, dan parser NLU offline."""
import json
import os
import re
import shutil
import requests

SYSTEM_PROMPT = (
    "Kamu adalah asisten editor video CUPCAT LITE. Balas HANYA array JSON valid berisi aksi, tanpa markdown atau teks lain. "
    "Skema aksi yang didukung: "
    '{"a":"split","t":detik}, '
    '{"a":"trim","target":"selected|all|first|last|id","start":detik,"end":detik}, '
    '{"a":"cut_range","start":detik,"end":detik}, '
    '{"a":"delete","target":"selected|all|all_text|first|last|id"}, '
    '{"a":"filter","target":"selected|all|first|last|id","br":0.3-2,"ct":0.3-2,"sa":0-2,"sp":0-1,"vol":0-1,"fi":0-5,"fo":0-5}, '
    '{"a":"preset","target":"selected|all|first|last|id","name":"grayscale|vintage|cinematic|warm|vivid|bright|dark|reset"}, '
    '{"a":"text","text":"...","start":detik,"dur":detik}, '
    '{"a":"gap"}, '
    '{"a":"silence","target":"selected|all|id"}, '
    '{"a":"scenes","target":"selected|id"}, '
    '{"a":"enhance","target":"selected|all|id"}, '
    '{"a":"seek","t":detik}, '
    '{"a":"undo"}, {"a":"redo"}.'
)

ACTION_VERBS_RE = re.compile(
    r"^(?:potong|belah|split|bagi|buang|hapus|hilangkan|ambil|sisakan|trim|pangkas|"
    r"beri|kasih|tambah|buat|tulis|atur|ubah|jadikan|setel|perbaiki|rapatkan|tutup|"
    r"deteksi|bisukan|mute|gelapkan|terangkan|cerahkan|reset|kembalikan|undo|redo|geser|pindah)\b",
    re.IGNORECASE,
)


def _ollama_url():
    return os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")


def get_server_status():
    """Memeriksa ketersediaan Ollama lokal, API gratis, dan FFmpeg di lingkungan server."""
    ollama_models = []
    ollama_ready = False
    try:
        res = requests.get(f"{_ollama_url()}/api/tags", timeout=0.8)
        if res.ok:
            data = res.json()
            ollama_models = [m.get("name") for m in data.get("models", []) if m.get("name")]
            ollama_ready = bool(ollama_models)
    except requests.RequestException:
        pass

    gemini_ready = bool(os.environ.get("GEMINI_API_KEY"))
    groq_ready = bool(os.environ.get("GROQ_API_KEY"))
    ffmpeg_ready = bool(shutil.which("ffmpeg"))

    active_llm = None
    if ollama_ready:
        active_llm = {"provider": "ollama", "model": os.environ.get("OLLAMA_MODEL") or ollama_models[0]}
    elif gemini_ready:
        active_llm = {"provider": "gemini", "model": os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")}
    elif groq_ready:
        active_llm = {"provider": "groq", "model": os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")}

    return {
        "ollama": {"ready": ollama_ready, "models": ollama_models},
        "gemini": {"ready": gemini_ready},
        "groq": {"ready": groq_ready},
        "ffmpeg": {"ready": ffmpeg_ready},
        "local_nlu": {"ready": True},
        "active_llm": active_llm,
    }


def _extract_json_array(raw_text):
    cleaned = re.sub(r"```(?:json)?|```", "", raw_text or "").strip()
    match = re.search(r"\[[\s\S]*\]", cleaned)
    if not match:
        raise ValueError("Respons LLM tidak mengandung array JSON.")
    parsed = json.loads(match.group(0))
    if not isinstance(parsed, list):
        raise ValueError("Output JSON harus berupa array aksi.")
    return parsed


def _call_ollama(user_prompt, model):
    payload = {
        "model": model,
        "stream": False,
        "options": {"temperature": 0.1},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
    }
    res = requests.post(f"{_ollama_url()}/api/chat", json=payload, timeout=45)
    res.raise_for_status()
    content = (res.json().get("message") or {}).get("content", "")
    return _extract_json_array(content)


def _call_gemini(user_prompt, api_key, model):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
    }
    res = requests.post(url, params={"key": api_key}, json=payload, timeout=30)
    res.raise_for_status()
    candidates = res.json().get("candidates") or []
    parts = (candidates[0].get("content") or {}).get("parts", []) if candidates else []
    text = parts[0].get("text", "") if parts else ""
    return _extract_json_array(text)


def _call_groq(user_prompt, api_key, model):
    payload = {
        "model": model,
        "temperature": 0.1,
        "max_tokens": 1000,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
    }
    res = requests.post(
        "https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        json=payload,
        timeout=30,
    )
    res.raise_for_status()
    choices = res.json().get("choices") or []
    content = (choices[0].get("message") or {}).get("content", "") if choices else ""
    return _extract_json_array(content)


def _parse_num(raw):
    return float(str(raw).replace(",", "."))


def _split_clauses(text):
    raw_parts = re.split(r"[,;\n]+|\b(?:lalu|kemudian|setelah itu|habis itu|terus)\b", text, flags=re.IGNORECASE)
    clauses = []
    for part in raw_parts:
        sub_parts = re.split(r"\s+\bdan\b\s+", part, flags=re.IGNORECASE)
        buf = ""
        for idx, sub in enumerate(sub_parts):
            trimmed = sub.strip()
            if not trimmed:
                continue
            if idx == 0:
                buf = trimmed
            elif ACTION_VERBS_RE.match(trimmed):
                if buf:
                    clauses.append(buf)
                buf = trimmed
            else:
                buf = f"{buf} dan {trimmed}"
        if buf:
            clauses.append(buf)
    return clauses


def _parse_target(clause):
    low = clause.lower()
    if re.search(r"\bsemua\s+(?:teks|judul|tulisan)\b", low):
        return "all_text"
    if re.search(r"\b(?:semua\s+klip|semua\s+video|seluruh\s+klip|di\s+semua|semuanya|all\s+clips?)\b", low):
        return "all"
    if re.search(r"\bklip\s+(?:pertama|kesatu|ke-?1|1)\b", low):
        return "first"
    if re.search(r"\bklip\s+(?:kedua|ke-?2|2)\b", low):
        return "index:1"
    if re.search(r"\bklip\s+(?:ketiga|ke-?3|3)\b", low):
        return "index:2"
    if re.search(r"\bklip\s+terakhir\b", low):
        return "last"
    num_match = re.search(r"\bklip\s+ke-?(\d+)\b", low)
    if num_match:
        return f"index:{max(0, int(num_match.group(1)) - 1)}"
    id_match = re.search(r"\b(c\d+)\b", low)
    if id_match:
        return id_match.group(1)
    return "selected"


def _parse_time_expr(clause, duration, playhead):
    low = clause.lower()
    mmss = re.search(r"\b(\d+):(\d{1,2}(?:[.,]\d+)?)\b", low)
    if mmss:
        return int(mmss.group(1)) * 60 + _parse_num(mmss.group(2))
    detik = re.search(
        r"(?:pada|di|ke)?\s*(?:detik(?:\s+ke)?\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*(?:dtk|detik|s)\b)",
        low,
    )
    if detik:
        return _parse_num(detik.group(1) or detik.group(2))
    if re.search(r"\bdi\s+awal\b", low):
        return 0.0
    if re.search(r"\bdi\s+tengah\b", low):
        return round(duration / 2.0, 2)
    if re.search(r"\bdi\s+akhir\b", low):
        return round(duration, 2)
    if re.search(r"\b(?:playhead|sini|posisi\s+sekarang)\b", low):
        return round(playhead, 2)
    return None


def _parse_range(clause):
    low = clause.lower()
    match = re.search(
        r"(?:dari\s+)?(?:detik\s+)?(\d+(?:[.,]\d+)?)\s*(?:s|dtk|detik)?\s*"
        r"(?:sampai|hingga|ke|-|\.\.)\s*(?:detik\s+)?(\d+(?:[.,]\d+)?)\s*(?:s|dtk|detik)?",
        low,
    )
    if not match:
        return None
    start = _parse_num(match.group(1))
    end = _parse_num(match.group(2))
    if end <= start:
        return None
    return (round(start, 3), round(end, 3))


def parse_prompt_locally(prompt, timeline, playhead=0.0, selected=None):
    """Mengubah perintah editing berbahasa Indonesia/Inggris menjadi daftar aksi JSON."""
    quotes = []

    def _stash_quote(match):
        quotes.append(match.group(1))
        return f" __Q{len(quotes) - 1}__ "

    masked = re.sub(r'["“\']([^"”\']+)["”\']', _stash_quote, prompt or "")
    duration = max([c.get("mulai", 0) + c.get("durasi", 0) for c in (timeline or [])] or [0.0])
    actions = []

    for clause in _split_clauses(masked):
        low = clause.lower()
        target = _parse_target(clause)
        time_range = _parse_range(clause)

        if re.search(r"\bundo\b|\bbatalkan\s+aksi\b", low):
            actions.append({"a": "undo"})
            continue
        if re.search(r"\bredo\b|\bulangi\s+aksi\b", low):
            actions.append({"a": "redo"})
            continue
        if re.search(r"\b(?:hening|diam|sunyi|silence)\b", low):
            actions.append({"a": "silence", "target": target})
            continue
        if re.search(r"\b(?:adegan|scene|pergantian)\b", low):
            actions.append({"a": "scenes", "target": target})
            continue
        if re.search(r"\b(?:perbaiki\s+warna|auto\s*color|enhance)\b", low):
            actions.append({"a": "enhance", "target": target})
            continue
        if re.search(r"\b(?:rapat(?:kan)?|celah|gap)\b", low):
            actions.append({"a": "gap"})
            continue

        if re.search(r"\b(?:teks|judul|tulisan|subtitle|caption|text)\b", low) and re.search(
            r"\b(?:tambah|buat|tulis|beri|kasih|sisipkan|pasang|add)\b|__q\d+__", low
        ):
            q_match = re.search(r"__q(\d+)__", low)
            text_val = quotes[int(q_match.group(1))] if q_match else ""
            if not text_val:
                tail = re.sub(
                    r".*?\b(?:teks|judul|tulisan|subtitle|caption|text)\b\s*:?\s*", "", clause, flags=re.IGNORECASE
                )
                tail = re.split(r"\b(?:di\s+detik|pada\s+detik|di\s+awal|di\s+tengah|di\s+akhir|selama|durasi)\b", tail, flags=re.IGNORECASE)[0]
                text_val = tail.strip(" :")
            if text_val:
                start_val = _parse_time_expr(clause, duration, playhead)
                dur_match = re.search(r"(?:selama|durasi)\s+(\d+(?:[.,]\d+)?)\s*(?:dtk|detik|s)?", low)
                dur_val = _parse_num(dur_match.group(1)) if dur_match else 3.0
                actions.append(
                    {
                        "a": "text",
                        "text": text_val,
                        "start": round(playhead if start_val is None else start_val, 2),
                        "dur": round(max(0.3, dur_val), 2),
                    }
                )
                continue

        if time_range:
            t_start, t_end = time_range
            if re.search(r"\b(?:buang|hapus|hilangkan|remove|cut\s+out)\b", low):
                actions.append({"a": "cut_range", "start": t_start, "end": t_end})
            else:
                actions.append({"a": "trim", "target": target, "start": t_start, "end": t_end})
            continue

        if re.search(r"\b(?:potong|belah|split|bagi)\b", low):
            t_val = _parse_time_expr(clause, duration, playhead)
            actions.append({"a": "split", "t": round(playhead if t_val is None else t_val, 2)})
            continue

        if re.search(r"\b(?:hapus|buang|delete)\b", low):
            actions.append({"a": "delete", "target": target})
            continue

        preset_map = [
            (r"\b(?:hitam\s+putih|grayscale|monokrom|black\s+and\s+white)\b", "grayscale"),
            (r"\b(?:vintage|retro|jadul|klasik|sepia\s+penuh)\b", "vintage"),
            (r"\b(?:sinematik|cinematic|film)\b", "cinematic"),
            (r"\b(?:hangat|warm)\b", "warm"),
            (r"\b(?:vivid|tajam|mencolok)\b", "vivid"),
            (r"\b(?:moody|gelap\s+dramatis)\b", "dark"),
            (r"\b(?:reset\s+warna|warna\s+normal|normal\s+lagi|kembalikan\s+warna)\b", "reset"),
        ]
        matched_preset = None
        for pattern, preset_name in preset_map:
            if re.search(pattern, low):
                matched_preset = preset_name
                break
        if matched_preset:
            actions.append({"a": "preset", "target": target, "name": matched_preset})
            continue

        filt = {"a": "filter", "target": target}
        has_filter = False

        fi_match = re.search(r"fade\s*(?:masuk|in)\s*(\d+(?:[.,]\d+)?)", low)
        fo_match = re.search(r"fade\s*(?:keluar|out)\s*(\d+(?:[.,]\d+)?)", low)
        fboth_match = re.search(r"\bfade\s*(?:masuk\s*(?:dan|&)\s*keluar)?\s*(\d+(?:[.,]\d+)?)", low)
        if fi_match:
            filt["fi"] = min(5.0, max(0.0, _parse_num(fi_match.group(1))))
            has_filter = True
        if fo_match:
            filt["fo"] = min(5.0, max(0.0, _parse_num(fo_match.group(1))))
            has_filter = True
        if not fi_match and not fo_match and fboth_match:
            val = min(5.0, max(0.0, _parse_num(fboth_match.group(1))))
            filt["fi"] = val
            filt["fo"] = val
            has_filter = True
        elif not fi_match and not fo_match and re.search(r"\bfade\b", low):
            filt["fi"] = 1.0
            filt["fo"] = 1.0
            has_filter = True

        if re.search(r"\b(?:bisu(?:kan)?|mute|tanpa\s+suara)\b", low):
            filt["vol"] = 0.0
            has_filter = True
        else:
            vol_pct = re.search(r"\b(?:volume|suara|audio)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\s*%", low)
            vol_dec = re.search(r"\b(?:volume|suara|audio)\s*(?:ke|jadi|=)?\s*(0(?:[.,]\d+)?|1(?:[.,]0+)?)\b", low)
            if vol_pct:
                filt["vol"] = round(min(1.0, max(0.0, _parse_num(vol_pct.group(1)) / 100.0)), 2)
                has_filter = True
            elif vol_dec:
                filt["vol"] = round(min(1.0, max(0.0, _parse_num(vol_dec.group(1)))), 2)
                has_filter = True

        br_num = re.search(r"\b(?:kecerahan|brightness)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b", low)
        if br_num:
            filt["br"] = round(min(2.0, max(0.2, _parse_num(br_num.group(1)))), 2)
            has_filter = True
        elif re.search(r"\b(?:cerahkan|lebih\s+terang|terangkan)\b", low):
            filt["br"] = 1.25
            has_filter = True
        elif re.search(r"\b(?:gelapkan|lebih\s+gelap)\b", low):
            filt["br"] = 0.75
            has_filter = True

        ct_num = re.search(r"\b(?:kontras|contrast)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b", low)
        if ct_num:
            filt["ct"] = round(min(2.0, max(0.2, _parse_num(ct_num.group(1)))), 2)
            has_filter = True
        elif re.search(r"\bkontras\s+tinggi\b", low):
            filt["ct"] = 1.3
            has_filter = True

        sa_num = re.search(r"\b(?:saturasi|saturation)\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b", low)
        if sa_num:
            filt["sa"] = round(min(2.0, max(0.0, _parse_num(sa_num.group(1)))), 2)
            has_filter = True

        sp_num = re.search(r"\bsepia\s*(?:ke|jadi|=)?\s*(\d+(?:[.,]\d+)?)\b", low)
        if sp_num:
            filt["sp"] = round(min(1.0, max(0.0, _parse_num(sp_num.group(1)))), 2)
            has_filter = True
        elif re.search(r"\bsepia\b", low):
            filt["sp"] = 0.75
            has_filter = True

        if has_filter:
            actions.append(filt)
            continue

        if re.search(r"\b(?:lompat|pindah|geser|playhead)\b", low):
            t_val = _parse_time_expr(clause, duration, playhead)
            if t_val is not None:
                actions.append({"a": "seek", "t": round(t_val, 2)})

    return actions


def generate_actions(prompt, timeline, playhead=0.0, selected=None, provider="auto"):
    """Memilih mesin AI gratis terbaik di server lalu mengembalikan daftar aksi JSON."""
    if not (prompt or "").strip():
        raise ValueError("Prompt perintah kosong.")

    user_prompt = (
        f"Timeline: {json.dumps(timeline or [], ensure_ascii=False)}\n"
        f"Playhead: {float(playhead):.2f}\n"
        f"Klip terpilih: {selected or 'tidak ada'}\n"
        f"Perintah: {prompt}"
    )
    status = get_server_status()
    errors = []

    if provider in ("auto", "ollama") and status["ollama"]["ready"]:
        model = os.environ.get("OLLAMA_MODEL") or status["ollama"]["models"][0]
        try:
            actions = _call_ollama(user_prompt, model)
            if actions:
                return {"actions": actions, "provider": "ollama", "model": model}
        except (requests.RequestException, ValueError, json.JSONDecodeError) as exc:
            errors.append(f"Ollama: {exc}")

    if provider in ("auto", "gemini") and status["gemini"]["ready"]:
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
        try:
            actions = _call_gemini(user_prompt, os.environ["GEMINI_API_KEY"], model)
            if actions:
                return {"actions": actions, "provider": "gemini", "model": model}
        except (requests.RequestException, ValueError, json.JSONDecodeError) as exc:
            errors.append(f"Gemini: {exc}")

    if provider in ("auto", "groq") and status["groq"]["ready"]:
        model = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")
        try:
            actions = _call_groq(user_prompt, os.environ["GROQ_API_KEY"], model)
            if actions:
                return {"actions": actions, "provider": "groq", "model": model}
        except (requests.RequestException, ValueError, json.JSONDecodeError) as exc:
            errors.append(f"Groq: {exc}")

    local_actions = parse_prompt_locally(prompt, timeline, playhead, selected)
    return {
        "actions": local_actions,
        "provider": "local-nlu",
        "model": "Parser NLU Lokal",
        "note": "; ".join(errors) if errors else None,
    }
