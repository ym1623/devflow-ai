"""Wav2Lip wrapper: photoreal lip-sync for an uploaded portrait photo.

Runs inside .tools/wav2lip/env; calls the Wav2Lip inference script on a single
photo plus a voice track and writes a talking-head MP4.
"""
import argparse
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(ROOT, "wav2lip", "Wav2Lip-orig", "Wav2Lip-master")
CHECKPOINT = os.path.join(ROOT, "wav2lip", "checkpoints", "wav2lip_gan.pth")
FFMPEG = os.path.join(ROOT, "ffmpeg", "bin", "ffmpeg.exe")
FFMPEG_DIR = os.path.dirname(FFMPEG)


def run(command, cwd=None):
    print("+", " ".join(command), flush=True)
    env = os.environ.copy()
    env["PATH"] = FFMPEG_DIR + os.pathsep + env.get("PATH", "")
    subprocess.run(command, check=True, cwd=cwd, env=env)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--audio", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--work", required=True)
    parser.add_argument("--width", type=int, default=720)
    parser.add_argument("--height", type=int, default=1280)
    args = parser.parse_args()
    args.image = os.path.abspath(args.image)
    args.audio = os.path.abspath(args.audio)
    args.out = os.path.abspath(args.out)
    args.work = os.path.abspath(args.work)

    os.makedirs(args.work, exist_ok=True)
    photo = os.path.join(args.work, "face.png")
    run([
        FFMPEG, "-y", "-i", args.image,
        "-vf", f"scale={args.width}:{args.height}:force_original_aspect_ratio=increase,crop={args.width}:{args.height}",
        "-frames:v", "1", photo,
    ])

    outfile = os.path.join(args.work, "lipsync.mp4")
    run([
        sys.executable,
        os.path.join(REPO, "inference.py"),
        "--checkpoint_path", CHECKPOINT,
        "--face", photo,
        "--audio", args.audio,
        "--outfile", outfile,
        "--pads", "0", "12", "0", "0",
        "--face_det_batch_size", "4",
        "--wav2lip_batch_size", "16",
        "--fps", "25",
        "--nosmooth",
    ], cwd=REPO)

    if not os.path.exists(outfile):
        raise SystemExit("Wav2Lip produced no output")
    shutil.copyfile(outfile, args.out)
    print("wrote", args.out, flush=True)


if __name__ == "__main__":
    main()
