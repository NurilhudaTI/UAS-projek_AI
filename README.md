# Studio Potong
Struktur: web/ (HTML, CSS, JS modul: state, player, timeline, ai, export, main) + server/ (Python Flask).
Jalankan:
  pip install -r server/requirements.txt
  export ANTHROPIC_API_KEY=sk-ant-...   # opsional, untuk asisten Claude (Windows: set ANTHROPIC_API_KEY=...)
  python server/server.py               # lalu buka http://127.0.0.1:5000
Ekspor MP4 butuh ffmpeg terpasang di PATH. Tanpa server, WebM lokal tetap bisa jika web/ disajikan lewat server statis apa pun.
