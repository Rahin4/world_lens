"""Free-tier bootstrap: if WORLDLENS_WAREHOUSE_URL is set and the local
warehouse file is missing (fresh Render free instance), download it from
object storage (Backblaze B2 / R2 public object or presigned URL) into WORLDLENS_DATA_DIR. Idempotent and
best-effort: failures are logged, never fatal -- the API itself will then 503
with a clear message if the file is truly absent.
"""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import urllib.request
from pathlib import Path


def ensure_warehouse() -> None:
    url = os.environ.get("WORLDLENS_WAREHOUSE_URL", "").strip()
    if not url:
        return
    # Use the exact warehouse path the API will look for (settings-aware),
    # so a default local layout and a WORLDLENS_DATA_DIR override both work.
    from app.config import load_settings

    dest = load_settings().warehouse_path
    if dest.is_file() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".duckdb.part")
    try:
        print(f"[bootstrap] downloading warehouse from {url} ...", flush=True)
        req = urllib.request.Request(url, headers={"User-Agent": "worldlens-bootstrap"})  # presigned S3/B2 URLs work as-is
        with urllib.request.urlopen(req, timeout=300) as resp, open(tmp, "wb") as out:
            shutil.copyfileobj(resp, out, length=1024 * 1024)
        tmp.replace(dest)
        print(f"[bootstrap] warehouse ready: {dest} ({dest.stat().st_size // (1024*1024)} MB)", flush=True)
    except Exception as exc:  # noqa: BLE001 - bootstrap must never crash startup
        print(f"[bootstrap] warehouse download failed: {exc}", file=sys.stderr, flush=True)
        tmp.unlink(missing_ok=True)
