"""Real-time Wav2Lip streaming server (local CPU).

Loads Wav2Lip once, accepts a photo + audio, and streams MJPEG frames paced at
25 fps so the browser can play the audio and render the talking head live.

Endpoints:
  POST /session  { image: dataURL, audio: dataURL } -> { id, fps, frames, duration }
  GET  /stream?id=...  multipart/x-mixed-replace JPEG stream
  GET  /health
"""
import argparse
import base64
import io
import json
import os
import re
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import numpy as np
import torch

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(ROOT, "wav2lip", "Wav2Lip-orig", "Wav2Lip-master")
CHECKPOINT = os.path.join(ROOT, "wav2lip", "checkpoints", "wav2lip_gan.pth")
FFMPEG = os.path.join(ROOT, "ffmpeg", "bin", "ffmpeg.exe")
sys.path.insert(0, REPO)

import audio  # noqa: E402
import face_detection  # noqa: E402
from models import Wav2Lip  # noqa: E402

FPS = 25
MEL_STEP = 16
PADS = (0, 12, 0, 0)
BATCH = 4

torch.set_num_threads(max(4, (os.cpu_count() or 4)))

state = {"model": None, "detector": None, "sessions": {}, "lock": threading.Lock()}


def load_model():
    checkpoint = torch.load(CHECKPOINT, map_location="cpu", weights_only=False)
    model = Wav2Lip()
    model.load_state_dict(checkpoint["state_dict"])
    model.eval()
    return model


def decode_data_url(data_url, default_mime):
    match = re.match(r"^data:([^;]+);base64,(.*)$", data_url or "", re.S)
    if match:
        return base64.b64decode(match.group(2)), match.group(1)
    return base64.b64decode(data_url or ""), default_mime


def detect_face(image):
    detector = state["detector"]
    results = detector.get_detections_for_batch(np.array([image]))
    rect = results[0]
    if rect is None:
        raise ValueError("没有检测到人脸，请换一张正脸照片")
    x1, y1, x2, y2 = rect
    h, w = image.shape[:2]
    top, bottom, left, right = PADS
    return (
        max(0, int(y1) - top),
        min(h, int(y2) + bottom),
        max(0, int(x1) - left),
        min(w, int(x2) + right),
    )


def build_session(image_bytes, audio_bytes):
    image = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("图片解码失败")
    image = cv2.resize(image, (720, 1280), interpolation=cv2.INTER_AREA)

    work = os.path.join(ROOT, "wav2lip", "realtime-tmp")
    os.makedirs(work, exist_ok=True)
    session_id = uuid.uuid4().hex[:12]
    raw_audio = os.path.join(work, session_id + ".m4a")
    wav_audio = os.path.join(work, session_id + ".wav")
    with open(raw_audio, "wb") as handle:
        handle.write(audio_bytes)
    subprocess.run([FFMPEG, "-y", "-i", raw_audio, "-ar", "16000", "-ac", "1", wav_audio],
                   check=True, capture_output=True)

    wav = audio.load_wav(wav_audio, 16000)
    mel = audio.melspectrogram(wav)
    if np.isnan(mel.reshape(-1)).sum() > 0:
        raise ValueError("音频 mel 包含 NaN")
    mel_chunks = []
    multiplier = 80.0 / FPS
    index = 0
    while True:
        start = int(index * multiplier)
        if start + MEL_STEP > len(mel[0]):
            mel_chunks.append(mel[:, len(mel[0]) - MEL_STEP:])
            break
        mel_chunks.append(mel[:, start:start + MEL_STEP])
        index += 1

    box = detect_face(image)
    session = {
        "id": session_id,
        "image": image,
        "box": box,
        "mel": mel_chunks,
        "duration": len(mel_chunks) / FPS,
        "audio": wav_audio,
        "raw": raw_audio,
    }
    with state["lock"]:
        state["sessions"][session_id] = session
    return session


def frames_for_session(session):
    model = state["model"]
    image = session["image"]
    y1, y2, x1, x2 = session["box"]
    mel_chunks = session["mel"]
    total = len(mel_chunks)
    for start in range(0, total, BATCH):
        chunk_batch = mel_chunks[start:start + BATCH]
        faces = []
        for _ in chunk_batch:
            face = image[y1:y2, x1:x2]
            faces.append(cv2.resize(face, (96, 96)))
        img_batch = np.stack(faces).astype(np.float32)
        img_masked = img_batch.copy()
        img_masked[:, 48:] = 0
        img_batch = np.concatenate((img_masked, img_batch), axis=3) / 255.0
        mel_batch = np.stack(chunk_batch).astype(np.float32)
        mel_batch = mel_batch[..., np.newaxis]
        img_tensor = torch.FloatTensor(np.transpose(img_batch, (0, 3, 1, 2)))
        mel_tensor = torch.FloatTensor(np.transpose(mel_batch, (0, 3, 1, 2)))
        with torch.inference_mode():
            pred = model(mel_tensor, img_tensor)
        pred = pred.cpu().numpy().transpose(0, 2, 3, 1) * 255.0
        for offset, prediction in enumerate(pred):
            frame = image.copy()
            patch = cv2.resize(prediction.astype(np.uint8), (x2 - x1, y2 - y1))
            region = frame[y1:y2, x1:x2]
            mask = np.zeros(region.shape[:2], dtype=np.float32)
            feather = max(2, min(10, region.shape[1] // 20))
            mask[feather:-feather, feather:-feather] = 1.0
            mask = cv2.GaussianBlur(mask, (0, 0), feather / 2)
            blended = region.astype(np.float32) * (1 - mask[..., None]) + patch.astype(np.float32) * mask[..., None]
            frame[y1:y2, x1:x2] = blended.astype(np.uint8)
            ok, buffer = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
            if ok:
                yield start + offset, buffer.tobytes()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/health"):
            body = json.dumps({"ok": True, "model": state["model"] is not None}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.cors()
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith("/stream"):
            query = self.path.split("?", 1)[1] if "?" in self.path else ""
            session_id = dict(part.split("=", 1) for part in query.split("&") if "=" in part).get("id", "")
            session = state["sessions"].get(session_id)
            if not session:
                self.send_error(404, "session not found")
                return
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
            self.send_header("Cache-Control", "no-cache")
            self.cors()
            self.end_headers()
            started = time.monotonic()
            try:
                for index, jpeg in frames_for_session(session):
                    target = started + index / FPS
                    delay = target - time.monotonic()
                    if delay > 0:
                        time.sleep(delay)
                    self.wfile.write(b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + str(len(jpeg)).encode() + b"\r\n\r\n")
                    self.wfile.write(jpeg)
                    self.wfile.write(b"\r\n")
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                with state["lock"]:
                    state["sessions"].pop(session_id, None)
                for key in ("audio", "raw"):
                    try:
                        os.remove(session[key])
                    except OSError:
                        pass
            return
        self.send_error(404)

    def do_POST(self):
        if not self.path.startswith("/session"):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            image_bytes, _ = decode_data_url(payload.get("image"), "image/png")
            audio_bytes, _ = decode_data_url(payload.get("audio"), "audio/mp4")
            session = build_session(image_bytes, audio_bytes)
            body = json.dumps({
                "id": session["id"],
                "fps": FPS,
                "frames": len(session["mel"]),
                "duration": session["duration"],
            }).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.cors()
            self.end_headers()
            self.wfile.write(body)
        except Exception as error:  # noqa: BLE001
            body = json.dumps({"message": str(error)}).encode()
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.cors()
            self.end_headers()
            self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8802)
    args = parser.parse_args()
    print("loading wav2lip model…", flush=True)
    state["model"] = load_model()
    state["detector"] = face_detection.FaceAlignment(
        face_detection.LandmarksType._2D, flip_input=False, device="cpu"
    )
    print("model ready", flush=True)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"realtime server on http://127.0.0.1:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
