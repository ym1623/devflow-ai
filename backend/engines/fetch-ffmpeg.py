"""Download a static ffmpeg build with Python (bypasses proxy corruption) and extract binaries."""
import io
import os
import sys
import urllib.request
import zipfile

# backend/engines/<script>.py -> repository root
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, ".tools", "ffmpeg", "bin")
os.makedirs(OUT, exist_ok=True)

URLS = [
    "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
    "https://github.com/GyanD/codexffmpeg/releases/latest/download/ffmpeg-release-essentials.zip",
]

data = None
for url in URLS:
    try:
        print("downloading", url, flush=True)
        data = urllib.request.urlopen(url, timeout=900).read()
        print("downloaded bytes:", len(data), flush=True)
        break
    except Exception as exc:  # noqa: BLE001
        print("failed:", exc, flush=True)

if not data:
    sys.exit(1)

archive = zipfile.ZipFile(io.BytesIO(data))
wanted = ("bin/ffmpeg.exe", "bin/ffprobe.exe")
for name in archive.namelist():
    for target in wanted:
        if name.endswith(target):
            with archive.open(name) as src, open(os.path.join(OUT, os.path.basename(name)), "wb") as dst:
                dst.write(src.read())
            print("extracted", name, flush=True)

for name in os.listdir(OUT):
    print(name, os.path.getsize(os.path.join(OUT, name)))
