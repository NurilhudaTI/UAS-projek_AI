"""Backend Studio Potong: static server + proxy Claude (key aman di server) + konversi MP4 (ffmpeg)."""
import os, subprocess, tempfile
import requests
from flask import Flask, Response, jsonify, request, send_from_directory

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")
app = Flask(__name__, static_folder=ROOT, static_url_path="")
SYSTEM = ('Kamu asisten editor video. Balas HANYA array JSON berisi aksi, tanpa teks lain. Aksi: '
 '{"a":"split","t":detik}, {"a":"delete","id":"..."}, {"a":"filter","id":"...","br":0.3-2,"ct":0.3-2,"sa":0-2,"vol":0-1,"fi":0-2,"fo":0-2}, '
 '{"a":"text","text":"...","start":detik,"dur":detik}, {"a":"silence","id":"..."}, {"a":"scenes","id":"..."}, {"a":"enhance","id":"..."}.')

@app.get("/")
def index():
    return send_from_directory(ROOT, "index.html")

@app.post("/api/claude")
def claude():
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        return jsonify(error="ANTHROPIC_API_KEY belum diatur di server."), 400
    prompt = (request.get_json(silent=True) or {}).get("prompt", "")[:8000]
    r = requests.post("https://api.anthropic.com/v1/messages", timeout=60,
        headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
        json={"model": os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5"), "max_tokens": 1000,
              "system": SYSTEM, "messages": [{"role": "user", "content": prompt}]})
    return Response(r.text, r.status_code, content_type="application/json")

@app.post("/api/mp4")
def mp4():
    with tempfile.TemporaryDirectory() as d:
        src, out = os.path.join(d, "in.webm"), os.path.join(d, "out.mp4")
        with open(src, "wb") as f:
            f.write(request.get_data())
        p = subprocess.run(["ffmpeg", "-y", "-i", src, "-c:v", "libx264", "-preset", "veryfast",
                            "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", out], capture_output=True)
        if p.returncode:
            return jsonify(error=p.stderr.decode(errors="ignore")[-300:]), 500
        with open(out, "rb") as f:
            data = f.read()
    return Response(data, content_type="video/mp4")

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))
