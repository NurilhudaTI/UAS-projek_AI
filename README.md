# CUPCAT LITE

Editor video berbasis web dengan mesin AI gratis hibrida (tanpa API key wajib) untuk eksekusi perintah penyuntingan melalui prompt bahasa alami.

## Struktur Proyek

- `web/`: antarmuka HTML, CSS, dan modul JavaScript (`state.js`, `player.js`, `timeline.js`, `nlu.js`, `ai.js`, `export.js`, `main.js`).
- `server/`: backend Python Flask (`server.py`, `ai_engine.py`, `requirements.txt`).

## Cara Menjalankan

```bash
pip install -r server/requirements.txt
python server/server.py
```

Setelah server berjalan, buka `http://127.0.0.1:5000` di browser modern (Chrome/Edge direkomendasikan untuk dukungan WebGPU).

## Mesin AI Gratis yang Didukung

1. **Otomatis (Lokal + Server)**: otomatis memakai LLM gratis di server jika tersedia, atau langsung memakai **NLU Lokal** instan di browser tanpa kuota dan tanpa internet.
2. **NLU Lokal Instan (Offline)**: parser perintah bahasa Indonesia/Inggris yang langsung mengeksekusi prompt multi-aksi di browser (`0 MB` unduhan).
3. **WebLLM Browser (Qwen2.5 WebGPU)**: menjalankan model `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` langsung di GPU browser via WebGPU tanpa backend atau API key (diunduh dan di-cache sekali saat dipilih; otomatis beralih ke NLU Lokal jika WebGPU tidak tersedia).
4. **Server AI (Ollama / API Gratis)**:
   - **Ollama lokal** (`http://127.0.0.1:11434`): otomatis terdeteksi jika Ollama aktif.
   - **Google Gemini Free Tier**: set variabel environment `GEMINI_API_KEY`.
   - **Groq Free Tier**: set variabel environment `GROQ_API_KEY`.
   - Jika belum ada LLM yang aktif, endpoint `/api/ai` tetap berjalan menggunakan parser NLU di server.

## Contoh Perintah Prompt

- `buang bagian hening, beri fade 0.5 detik, ubah warna sinematik, tambah judul "Pembuka" di detik 0 selama 2 detik`
- `potong dari detik 0.2 sampai 1.4, atur volume 70% di semua klip, rapatkan celah`
- `deteksi adegan lalu ubah warna hitam putih`
- `bisukan klip pertama, cerahkan video, tambah teks "Selesai" di akhir`

## Catatan Ekspor Video

- **WebM (lokal)** berjalan langsung di browser tanpa dependensi tambahan.
- **MP4 (via server)** membutuhkan `ffmpeg` terpasang di `PATH` sistem. Jika `ffmpeg` belum tersedia, aplikasi otomatis menyimpan hasil dalam format WebM.
