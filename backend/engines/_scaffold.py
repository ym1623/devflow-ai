"""Create the devflow-ai skeleton and copy the current implementation into it."""

import os
import shutil
from pathlib import Path

SRC = Path(r"D:\workspace\git\dsharness")
DST = Path(r"D:\workspace\git\devflow-ai")

DIRS = [
    "docs/adr",
    "docs/reports/code-review",
    "docs/reports/test",
    "frontend/public/js/views",
    "backend/src",
    "backend/engines",
    "database/migrations",
    "database/seeds",
    "tests/unit",
    "tests/integration",
    "tests/e2e",
    "deploy/docker",
    "deploy/scripts",
    "scripts",
    ".tools",
    "data",
]

for rel in DIRS:
    (DST / rel).mkdir(parents=True, exist_ok=True)

# backend sources
for path in (SRC / "server" / "src").glob("*.ts"):
    shutil.copy2(path, DST / "backend" / "src" / path.name)

# frontend (no build step: plain ES modules)
for path in (SRC / "web" / "public").rglob("*"):
    if path.is_file():
        target = DST / "frontend" / "public" / path.relative_to(SRC / "web" / "public")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)

# python media engines (source, versioned)
for path in (SRC / "tools").glob("*.py"):
    shutil.copy2(path, DST / "backend" / "engines" / path.name)
shutil.copy2(SRC / "tools" / "mock-driver.mjs", DST / "backend" / "engines" / "mock-driver.mjs")

# design assets that the engines need at runtime (skill pack + docs screenshots)
if (SRC / "skills").exists():
    shutil.copytree(SRC / "skills", DST / "backend" / "skills", dirs_exist_ok=True)

print("copied backend:", len(list((DST / 'backend' / 'src').glob('*.ts'))), "ts files")
print("copied frontend:", len(list((DST / 'frontend' / 'public').rglob('*'))), "entries")
print("copied engines:", len(list((DST / 'backend' / 'engines').glob('*'))), "files")
