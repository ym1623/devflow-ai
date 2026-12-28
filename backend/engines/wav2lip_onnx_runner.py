#!/usr/bin/env python3
"""Headless Wav2Lip ONNX runner (CPU, self-owned, no upstream code)."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_MODEL_DIR = os.path.join(ROOT, "data", "models", "wav2lip-onnx-hq")
REQUIRED_MODELS = ("wav2lip.onnx", "recognition.onnx", "scrfd_2.5g_bnkps.onnx")
FACE_EXIT_REASONS = {
    "no_face",
    "multiple_faces",
    "low_face_score",
    "tilted_or_side_face",
    "face_too_small",
}


class RunnerFailure(Exception):
    def __init__(self, exit_code: int, error: str, detail: str = "", payload: dict | None = None):
        super().__init__(detail or error)
        self.exit_code = exit_code
        self.error = error
        self.detail = detail
        self.payload = payload or {}


def emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def fail(exit_code: int, error: str, detail: str = "", reason: str | None = None, payload: dict | None = None) -> int:
    body = {"ok": False, "error": error, "detail": detail}
    if payload:
        body.update(payload)
    emit(body)
    if reason:
        print(f"REASON={reason}", file=sys.stderr, flush=True)
    if detail:
        print(detail, file=sys.stderr, flush=True)
    return exit_code


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Headless Wav2Lip ONNX CPU runner (face precheck + mel chunks + H.264 video stream)",
    )
    parser.add_argument("--check-deps", action="store_true", help="import dependencies, print versions JSON and exit")
    parser.add_argument("--probe", action="store_true", help="run the face precheck only and print probe JSON")
    parser.add_argument("--image", default="", help="input portrait photo path")
    parser.add_argument("--audio", default="", help="input audio track path (full voice track, no BGM)")
    parser.add_argument("--out", default="", help="output MP4 path (H.264/yuv420p, no audio stream)")
    parser.add_argument("--work", default="", help="working directory for unique run-<uuid> temp dirs")
    parser.add_argument("--models-dir", default=os.environ.get("DEVFLOW_LIP_SYNC_MODEL_DIR", "") or DEFAULT_MODEL_DIR,
                        help="directory containing wav2lip.onnx, recognition.onnx, scrfd_2.5g_bnkps.onnx")
    parser.add_argument("--fps", type=float, default=25.0, help="output frame rate (default 25)")
    parser.add_argument("--pads", type=int, default=4, help="lip crop vertical padding -15..15 (default 4)")
    parser.add_argument("--face-mode", type=int, default=0, choices=[0, 1], help="0 portrait crop, 1 square crop")
    parser.add_argument("--max-side", type=int, default=1280, help="resize input photo so its long side <= max-side")
    parser.add_argument("--enhance", type=int, default=1, choices=[0, 1],
                        help="1 = mouth-focused composite with source detail transfer + temporal smoothing (default); 0 = legacy full-face paste")
    return parser


def check_models(models_dir: str) -> list[str]:
    missing = []
    for name in REQUIRED_MODELS:
        path = os.path.join(models_dir, name)
        if not os.path.isfile(path) or os.path.getsize(path) <= 0:
            missing.append(name)
    return missing


def find_ffmpeg() -> str:
    configured = os.environ.get("FFMPEG_PATH")
    if configured:
        return configured
    for candidate in (
        os.path.join(ROOT, ".tools", "ffmpeg", "bin", "ffmpeg.exe"),
        os.path.join(ROOT, ".tools", "ffmpeg", "bin", "ffmpeg"),
    ):
        if os.path.isfile(candidate):
            return candidate
    return "ffmpeg"


def format_progress(stage: str, current: int | None = None, total: int | None = None) -> str:
    if current is None or total is None:
        return f"progress {stage}"
    return f"progress {stage} {int(current)}/{int(total)}"


def target_dimensions(width: int, height: int, max_side: int) -> tuple[int, int]:
    width = max(1, int(width))
    height = max(1, int(height))
    longest = max(width, height)
    scale = 1.0
    if max_side and max_side > 0 and longest > max_side:
        scale = float(max_side) / float(longest)
    new_w = max(2, int(round(width * scale)))
    new_h = max(2, int(round(height * scale)))
    # H.264/yuv420p requires even dimensions; round down by at most 1px.
    if new_w % 2:
        new_w -= 1
    if new_h % 2:
        new_h -= 1
    return max(2, new_w), max(2, new_h)


def resize_max_side(image, max_side: int):
    import cv2

    height, width = image.shape[:2]
    new_w, new_h = target_dimensions(width, height, max_side)
    if new_w == width and new_h == height:
        return image
    return cv2.resize(image, (new_w, new_h), interpolation=cv2.INTER_AREA)


def read_wav_16k(path: str):
    import numpy as np

    with wave.open(path, "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        frames = handle.readframes(handle.getnframes())
    if width != 2:
        raise RunnerFailure(5, "invalid_audio", f"expected 16-bit PCM wav, got sample width {width}")
    data = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    if rate != 16000:
        raise RunnerFailure(5, "invalid_audio", f"expected 16k wav, got {rate}")
    return data.astype(np.float32)


def extract_audio_16k(source: str, target: str) -> None:
    ffmpeg = find_ffmpeg()
    cmd = [
        ffmpeg,
        "-y",
        "-v",
        "error",
        "-i",
        source,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        target,
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    except FileNotFoundError as exc:
        raise RunnerFailure(5, "ffmpeg_missing", str(exc)) from exc
    except subprocess.TimeoutExpired as exc:
        raise RunnerFailure(5, "audio_extract_timeout", str(exc)) from exc
    if result.returncode != 0 or not os.path.isfile(target):
        raise RunnerFailure(5, "audio_extract_failed", (result.stderr or "")[-500:])


def check_deps_command() -> int:
    try:
        import platform

        import cv2
        import librosa
        import numpy as np
        import onnxruntime
        import PIL

        versions = {
            "python": platform.python_version(),
            "pillow": str(getattr(PIL, "__version__", "")),
            "numpy": str(getattr(np, "__version__", "")),
            "cv2": str(getattr(cv2, "__version__", "")),
            "librosa": str(getattr(librosa, "__version__", "")),
            "onnxruntime": str(getattr(onnxruntime, "__version__", "")),
        }
        providers = list(onnxruntime.get_available_providers())
        emit({"ok": True, "versions": versions, "providers": providers})
        return 0
    except Exception as exc:  # noqa: BLE001 - report dependency failure as JSON
        emit({"ok": False, "error": f"{type(exc).__name__}: {exc}"})
        print(f"REASON=dependency_missing\n{type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
        return 2


def run_probe_command(args) -> int:
    missing = check_models(args.models_dir)
    if missing:
        return fail(
            3,
            "model_missing",
            f"missing model files: {', '.join(missing)}",
            reason="model_missing",
            payload={"missing": missing, "models_dir": args.models_dir},
        )
    if not args.image:
        return fail(2, "config_error", "--probe requires --image")
    try:
        import cv2
        import numpy as np

        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import wav2lip_core as core
    except Exception as exc:  # noqa: BLE001
        return fail(2, "dependency_missing", f"{type(exc).__name__}: {exc}", reason="dependency_missing")

    image = cv2.imread(args.image)
    if image is None:
        return fail(2, "invalid_image", "could not decode input image")
    image = resize_max_side(image, int(args.max_side))
    scrfd_path = os.path.join(args.models_dir, "scrfd_2.5g_bnkps.onnx")
    try:
        detector = core.ScrfdDetector.from_model(scrfd_path)
    except Exception as exc:  # noqa: BLE001
        return fail(3, "model_load_failed", f"{type(exc).__name__}: {exc}", reason="model_load_failed")
    detections, keypoints = detector.detect(image, det_thresh=0.3)
    report = core.precheck_face(image, detections, keypoints)
    report = _json_safe_report(report)
    if report["ok"]:
        report["ok"] = True
        emit(report)
        return 0
    reason = report.get("reason") or "no_face"
    payload = dict(report)
    payload["error"] = reason
    emit(payload)
    print(f"REASON={reason}", file=sys.stderr, flush=True)
    detail = report.get("detail")
    if detail:
        print(str(detail), file=sys.stderr, flush=True)
    return 4


def _json_safe_report(report: dict) -> dict:
    safe = {}
    for key, value in report.items():
        if value is None:
            safe[key] = None
        elif key == "bbox" and isinstance(value, (list, tuple)):
            safe[key] = [float(item) for item in value]
        elif isinstance(value, (int, str, bool)):
            safe[key] = value
        elif isinstance(value, float):
            safe[key] = float(value)
        else:
            try:
                safe[key] = float(value)
            except Exception:  # noqa: BLE001
                safe[key] = str(value)
    return safe


def _encode_frames(core, base_frame, aligned_face, predictions, matrix, args, target: str, run_dir: str) -> None:
    import cv2

    height, width = base_frame.shape[:2]
    ffmpeg = find_ffmpeg()
    log_path = os.path.join(run_dir, "ffmpeg-encode.log")
    cmd = [
        ffmpeg,
        "-y",
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{width}x{height}",
        "-r",
        f"{args.fps:g}",
        "-i",
        "-",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        target,
    ]
    with open(log_path, "wb") as log_file:
        try:
            process = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log_file)
        except FileNotFoundError as exc:
            raise RunnerFailure(5, "ffmpeg_missing", str(exc)) from exc
        try:
            for frame in core.blend_frames(
                base_frame,
                aligned_face,
                predictions,
                matrix,
                face_mode=int(args.face_mode),
                pads=int(args.pads),
                enhance=bool(int(getattr(args, "enhance", 1))),
            ):
                process.stdin.write(frame.tobytes())
            process.stdin.close()
            code = process.wait()
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
    if code != 0:
        detail = ""
        try:
            with open(log_path, "r", encoding="utf-8", errors="replace") as handle:
                detail = handle.read()[-800:]
        except OSError:
            pass
        raise RunnerFailure(5, "encode_failed", detail)
    if not os.path.isfile(target) or os.path.getsize(target) <= 0:
        raise RunnerFailure(5, "encode_failed", "ffmpeg produced no output file")


def run_full_command(args) -> int:
    if not args.image or not args.audio or not args.out or not args.work:
        return fail(2, "config_error", "full mode requires --image, --audio, --out and --work")
    missing = check_models(args.models_dir)
    if missing:
        return fail(
            3,
            "model_missing",
            f"missing model files: {', '.join(missing)}",
            reason="model_missing",
            payload={"missing": missing, "models_dir": args.models_dir},
        )
    try:
        import cv2
        import numpy as np

        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import wav2lip_core as core
    except Exception as exc:  # noqa: BLE001
        return fail(2, "dependency_missing", f"{type(exc).__name__}: {exc}", reason="dependency_missing")

    started = time.time()
    image = cv2.imread(args.image)
    if image is None:
        return fail(2, "invalid_image", "could not decode input image")
    image = resize_max_side(image, int(args.max_side))

    os.makedirs(args.work, exist_ok=True)
    run_dir = tempfile.mkdtemp(prefix="run-", dir=args.work)
    try:
        scrfd_path = os.path.join(args.models_dir, "scrfd_2.5g_bnkps.onnx")
        try:
            detector = core.ScrfdDetector.from_model(scrfd_path)
        except Exception as exc:  # noqa: BLE001
            raise RunnerFailure(3, "model_load_failed", f"{type(exc).__name__}: {exc}") from exc
        print(format_progress("人脸预检"), file=sys.stderr, flush=True)
        detections, keypoints = detector.detect(image, det_thresh=0.3)
        report = _json_safe_report(core.precheck_face(image, detections, keypoints))
        if not report.get("ok"):
            reason = report.get("reason") or "no_face"
            payload = dict(report)
            payload["error"] = reason
            emit(payload)
            print(f"REASON={reason}", file=sys.stderr, flush=True)
            if report.get("detail"):
                print(str(report["detail"]), file=sys.stderr, flush=True)
            return 4

        wav_path = os.path.join(run_dir, "input.wav")
        extract_audio_16k(args.audio, wav_path)
        wav = read_wav_16k(wav_path)
        print(format_progress("音频分块"), file=sys.stderr, flush=True)
        mels = core.compute_mel_chunks(wav, fps=float(args.fps))
        frames_expected = int(mels.shape[0])
        if frames_expected <= 0:
            raise RunnerFailure(5, "invalid_audio", "no mel chunks produced")

        wav2lip_path = os.path.join(args.models_dir, "wav2lip.onnx")
        try:
            session = core.create_inference_session(wav2lip_path)
        except Exception as exc:  # noqa: BLE001
            raise RunnerFailure(3, "model_load_failed", f"{type(exc).__name__}: {exc}") from exc

        aligned_face, matrix = core.align_face(image, keypoints[0], size=256, scale=1.4)
        sub_face = core.sub_face_for(aligned_face, face_mode=int(args.face_mode), pads=int(args.pads), img_size=96)
        print(format_progress("口型推理", 0, frames_expected), file=sys.stderr, flush=True)
        progress_step = max(1, frames_expected // 20)

        def _on_infer_progress(done: int, total: int) -> None:
            if done == 1 or done == total or done % progress_step == 0:
                print(format_progress("口型推理", done, total), file=sys.stderr, flush=True)

        predictions = core.run_wav2lip(
            session,
            sub_face,
            mels,
            img_size=96,
            on_progress=_on_infer_progress,
        )
        print(format_progress("融合编码"), file=sys.stderr, flush=True)
        temp_out = os.path.join(run_dir, "result.mp4")
        _encode_frames(core, image, aligned_face, predictions, matrix, args, temp_out, run_dir)
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        shutil.move(temp_out, args.out)
        height, width = image.shape[:2]
        frames = len(predictions)
        payload = {
            "ok": True,
            "frames": frames,
            "fps": float(args.fps),
            "width": int(width),
            "height": int(height),
            "durationSec": round(float(frames) / float(args.fps), 4),
            "face": report,
            "enhance": bool(int(getattr(args, "enhance", 1))),
            "elapsedSec": round(time.time() - started, 3),
            "workDir": os.path.basename(run_dir),
        }
        emit(payload)
        return 0
    except RunnerFailure as failure:
        return fail(
            failure.exit_code,
            failure.error,
            failure.detail,
            reason=failure.error,
            payload=failure.payload,
        )
    except KeyboardInterrupt:
        return fail(130, "canceled", "interrupted", reason="canceled")
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        import traceback

        traceback.print_exc(file=sys.stderr)
        return fail(5, "runner_failed", f"{type(exc).__name__}: {exc}", reason="runner_failed")
    finally:
        shutil.rmtree(run_dir, ignore_errors=True)


def _handle_term(signum, frame):  # noqa: ARG001
    raise SystemExit(143)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    signal.signal(signal.SIGTERM, _handle_term)
    if args.check_deps:
        return check_deps_command()
    if args.probe:
        try:
            return run_probe_command(args)
        except Exception as exc:  # noqa: BLE001
            return fail(2, "runner_failed", f"{type(exc).__name__}: {exc}", reason="runner_failed")
    return run_full_command(args)


if __name__ == "__main__":
    sys.exit(main())
