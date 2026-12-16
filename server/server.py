"""Backend CUPCAT LITE: static server, mesin AI gratis hibrida, dan konversi MP4 via FFmpeg."""
import os
import shutil
import subprocess
import tempfile
from flask import Flask, Response, jsonify, request, send_from_directory
from ai_engine import generate_actions, get_server_status

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")
app = Flask(__name__, static_folder=ROOT, static_url_path="")


@app.get("/")
def index():
    return send_from_directory(ROOT, "index.html")


@app.get("/api/ai/status")
def ai_status():
    return jsonify(get_server_status())


@app.post("/api/ai")
def ai_prompt():
    body = request.get_json(silent=True) or {}
    prompt = str(body.get("prompt", ""))[:4000]
    timeline = body.get("timeline") or []
    playhead = float(body.get("playhead") or 0)
    selected = body.get("selected")
    provider = str(body.get("provider") or "auto")
    try:
        result = generate_actions(prompt, timeline, playhead, selected, provider)
        return jsonify(result)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except Exception as exc:
        return jsonify(error=f"Gagal memproses perintah AI: {exc}"), 500


@app.post("/api/mp4")
def mp4():
    if not shutil.which("ffmpeg"):
        return jsonify(error="FFmpeg belum terpasang di PATH server. Gunakan ekspor WebM atau pasang FFmpeg."), 503

    try:
        with tempfile.TemporaryDirectory() as tmp_dir:
            src = os.path.join(tmp_dir, "in.webm")
            out = os.path.join(tmp_dir, "out.mp4")
            with open(src, "wb") as fh:
                fh.write(request.get_data())
            proc = subprocess.run(
                [
                    "ffmpeg", "-y", "-i", src,
                    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-movflags", "+faststart", out,
                ],
                capture_output=True,
            )
            if proc.returncode:
                err_tail = proc.stderr.decode(errors="ignore")[-300:]
                return jsonify(error=err_tail or "Konversi FFmpeg gagal."), 500
            with open(out, "rb") as fh:
                data = fh.read()
        return Response(data, content_type="video/mp4")
    except (OSError, subprocess.SubprocessError) as exc:
        return jsonify(error=f"Gagal menjalankan FFmpeg: {exc}"), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))
