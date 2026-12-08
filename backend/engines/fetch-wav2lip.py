"""Download Wav2Lip code/weights with Python (plaintext) and lay them out."""
import io
import os
import shutil
import sys
import time
import urllib.request
import zipfile

# backend/engines/<script>.py -> repository root
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = os.path.join(ROOT, ".tools", "wav2lip")
REPO = os.path.join(BASE, "Wav2Lip-orig", "Wav2Lip-master")
CHECKPOINT = os.path.join(BASE, "checkpoints", "wav2lip_gan.pth")
S3FD = os.path.join(REPO, "face_detection", "detection", "sfd", "s3fd.pth")
CKPT_URL = "https://ghfast.top/https://github.com/justinjohn0306/Wav2Lip/releases/download/models/wav2lip_gan.pth"
S3FD_URL = "https://www.adrianbulat.com/downloads/python-fan/s3fd-619a316812.pth"
REPO_ZIP_URL = "https://codeload.github.com/Rudrabha/Wav2Lip/zip/refs/heads/master"
CKPT_SIZE = 435801865


def extract_repo():
    if os.path.exists(os.path.join(REPO, "inference.py")):
        print("repo already extracted", flush=True)
        return
    zip_path = os.path.join(BASE, "repo.zip")
    if not os.path.exists(zip_path) or os.path.getsize(zip_path) < 100_000:
        download(REPO_ZIP_URL, zip_path, min_size=100_000)
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(os.path.join(BASE, "Wav2Lip-orig"))
    print("repo extracted", flush=True)


def download(url, target, expected=None, min_size=1000):
    os.makedirs(os.path.dirname(target), exist_ok=True)
    existing = os.path.getsize(target) if os.path.exists(target) else 0
    if existing >= min_size and (expected is None or existing == expected):
        print("already downloaded", target, existing, flush=True)
        return
    if os.path.exists(target):
        os.remove(target)
    for attempt in range(1, 31):
        try:
            print(f"downloading {os.path.basename(target)} (attempt {attempt})", flush=True)
            request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=120) as response, open(target, "wb") as handle:
                total = 0
                while True:
                    chunk = response.read(1024 * 256)
                    if not chunk:
                        break
                    handle.write(chunk)
                    total += len(chunk)
                    if total % (10 * 1024 * 1024) < 1024 * 256:
                        print(f"  {total / 1024 / 1024:.1f} MB", flush=True)
            size = os.path.getsize(target)
            if size >= min_size and (expected is None or size == expected):
                print("downloaded", target, size, flush=True)
                return
            print("size mismatch", size, "expected", expected, flush=True)
        except Exception as error:  # noqa: BLE001
            print("download error:", error, flush=True)
        time.sleep(3)
    raise SystemExit("download failed: " + url)


def main():
    extract_repo()
    download(CKPT_URL, CHECKPOINT, expected=CKPT_SIZE, min_size=100 * 1024 * 1024)
    download(S3FD_URL, S3FD, expected=89843225, min_size=80 * 1024 * 1024)
    print("done", flush=True)


if __name__ == "__main__":
    main()
