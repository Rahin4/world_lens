"""Free-tier bootstrap: if the local warehouse file is missing (fresh Render
free instance), download it from object storage into WORLDLENS_DATA_DIR.
Idempotent and best-effort: failures are logged, never fatal -- the API itself
will then 503 with a clear message if the file is truly absent.

Download sources, in order:
1. ``warehouse_url`` in site.config.json (the gzip-compressed warehouse on the
   GitHub release: ~12 MB, no Backblaze B2 egress, so the B2 free download cap
   cannot stop the backend from starting).
2. ``WORLDLENS_WAREHOUSE_URL`` (B2 / R2 presigned or public URL) as a backup.

The download may be raw DuckDB or gzip-compressed; the gzip header is detected
and the file is unpacked automatically.
"""
from __future__ import annotations

import gzip
import json
import os
import shutil
import sys
import urllib.request
from pathlib import Path

from app.config import REPO_ROOT

SITE_CONFIG_PATH = REPO_ROOT / "site.config.json"
GZIP_MAGIC = b"\x1f\x8b"


def warehouse_urls() -> list[str]:
    """Candidate download URLs: site.config.json first, then the env URL."""
    urls: list[str] = []
    try:
        config = json.loads(SITE_CONFIG_PATH.read_text(encoding="utf-8"))
        primary = str(config.get("warehouse_url", "")).strip() if isinstance(config, dict) else ""
        if primary:
            urls.append(primary)
    except (OSError, ValueError):
        pass
    backup = os.environ.get("WORLDLENS_WAREHOUSE_URL", "").strip()
    if backup and backup not in urls:
        urls.append(backup)
    return urls


def extract_warehouse(downloaded: Path, dest: Path) -> bool:
    """Move a downloaded file into place. Return True when it was gzip data."""
    with open(downloaded, "rb") as fh:
        magic = fh.read(2)
    if magic == GZIP_MAGIC:
        unpacked = dest.with_name(dest.name + ".unpack")
        try:
            with gzip.open(downloaded, "rb") as src, open(unpacked, "wb") as out:
                shutil.copyfileobj(src, out, length=1024 * 1024)
            unpacked.replace(dest)
        finally:
            unpacked.unlink(missing_ok=True)
            downloaded.unlink(missing_ok=True)
        return True
    downloaded.replace(dest)
    return False


def _download(url: str, tmp: Path) -> int:
    req = urllib.request.Request(url, headers={"User-Agent": "worldlens-bootstrap"})
    with urllib.request.urlopen(req, timeout=300) as resp, open(tmp, "wb") as out:
        shutil.copyfileobj(resp, out, length=1024 * 1024)
    return tmp.stat().st_size


def ensure_warehouse() -> None:
    # Use the exact warehouse path the API will look for (settings-aware),
    # so a default local layout and a WORLDLENS_DATA_DIR override both work.
    from app.config import load_settings

    dest = load_settings().warehouse_path
    if dest.is_file() and dest.stat().st_size > 0:
        return
    urls = warehouse_urls()
    if not urls:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".duckdb.part")
    for url in urls:
        try:
            print(f"[bootstrap] downloading warehouse from {url} ...", flush=True)
            packed = _download(url, tmp)
            was_gzip = extract_warehouse(tmp, dest)
            note = f", {packed // (1024*1024)} MB gzip on the wire" if was_gzip else ""
            print(f"[bootstrap] warehouse ready: {dest} ({dest.stat().st_size // (1024*1024)} MB{note})", flush=True)
            return
        except Exception as exc:  # noqa: BLE001 - bootstrap must never crash startup
            print(f"[bootstrap] download failed from {url}: {exc}", file=sys.stderr, flush=True)
            tmp.unlink(missing_ok=True)
    print("[bootstrap] all warehouse sources failed; API will answer 503", file=sys.stderr, flush=True)
