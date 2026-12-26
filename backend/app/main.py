"""FastAPI application for WorldLens.

Run locally (from ``backend``):
    .venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import gzip
import json
import os
import re
import threading
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.types import Scope

from app.api import routes as api_routes
from app.api.routes import router as api_router
from app.bootstrap import ensure_warehouse
from app.catalogue import load_catalogue
from app.config import REPO_ROOT, load_settings
from app.pipeline import warehouse as wh

# Download the warehouse on first boot of a fresh deploy before serving requests.
ensure_warehouse()

FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"


def _accepts_gzip(scope):
    headers = dict(scope.get("headers") or [])
    raw = headers.get(b"accept-encoding", b"").decode("latin-1").lower()
    return "gzip" in raw or "*" in raw


def _maybe_gzip_file(path, request):
    if path.suffix not in {".js", ".css", ".json", ".svg", ".html"}:
        return None
    if not _accepts_gzip(request.scope):
        return None
    gz_path = path.with_name(path.name + ".gz")
    if not gz_path.is_file():
        return None
    media_types = {
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json",
        ".svg": "image/svg+xml",
    }
    media = media_types.get(path.suffix, "application/octet-stream")
    return FileResponse(gz_path, media_type=media, headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"})


def _precompress_dist() -> None:
    """Write .gz siblings next to large text assets so first visits are fast."""
    if not FRONTEND_DIST.is_dir():
        return
    for path in FRONTEND_DIST.rglob("*"):
        if not path.is_file() or path.suffix not in {".js", ".css", ".json", ".html", ".svg"}:
            continue
        if path.stat().st_size < 1024:
            continue
        gz_path = path.with_name(path.name + ".gz")
        try:
            if gz_path.is_file() and gz_path.stat().st_mtime >= path.stat().st_mtime:
                continue
            gz_path.write_bytes(gzip.compress(path.read_bytes(), compresslevel=6))
        except OSError:
            continue


_precompress_dist()

app = FastAPI(
    title="WorldLens API",
    version="0.1.0",
    description=(
        "Read-only access to the WorldLens analytics warehouse: 105 economic, energy, climate, "
        "health and poverty indicators for about 235 economies. All data from World Bank WDI and "
        "Our World in Data (CC BY 4.0)."
    ),
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
# One place for public URLs: site.config.json at the repo root.
SITE_CONFIG_PATH = REPO_ROOT / "site.config.json"


def _site_config() -> dict[str, str]:
    try:
        data = json.loads(SITE_CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _cors_origins() -> list[str]:
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    config = _site_config()
    # Live Cloudflare Pages project "worldlens" (the clean name is taken by
    # another account, so Cloudflare added the -37m suffix) and the backup
    # Cloudflare Worker site.
    for key in ("site_url", "backup_site_url"):
        value = str(config.get(key, "")).strip().rstrip("/")
        if value and value not in origins:
            origins.append(value)
    extra = os.environ.get("WORLDLENS_CORS_ORIGINS", "")
    origins += [o.strip() for o in extra.split(",") if o.strip()]
    return origins


def _cors_origin_regex() -> str:
    """Allow the site origin and its Cloudflare Pages preview subdomains."""
    site = str(_site_config().get("site_url", "https://worldlens-37m.pages.dev")).strip()
    host = urlsplit(site).netloc or "worldlens-37m.pages.dev"
    return rf"^https://([a-z0-9-]+\.)?{re.escape(host)}$"


# Preview deployments of the Pages project, e.g. https://7c82cf05.worldlens-37m.pages.dev
CORS_ORIGIN_REGEX = _cors_origin_regex()


app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.middleware("http")
async def _security_headers(request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; sandbox")
        response.headers.setdefault("Cross-Origin-Resource-Policy", "cross-origin")
    return response


@app.get("/api/health", include_in_schema=False)
def api_health() -> dict[str, str]:
    return {"status": "ok"}


class _HashedAssets(StaticFiles):
    """Hashed Vite assets: serve .gz siblings when accepted, cache for a year."""

    async def get_response(self, path: str, scope: Scope):
        request = Request(scope)
        candidate = (Path(self.directory) / path).resolve()
        if candidate.is_file():
            gz = _maybe_gzip_file(candidate, request)
            if gz is not None:
                gz.headers["Cache-Control"] = "public, max-age=31536000, immutable"
                return gz
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


def _mount_frontend() -> None:
    if not FRONTEND_DIST.is_dir():
        # API-only deployment (frontend on Cloudflare Pages): serve a friendly root.
        @app.get("/", include_in_schema=False)
        def _api_root() -> dict[str, str]:
            return {"service": "WorldLens API", "status": "ok", "docs": "/docs"}

        return
    assets = FRONTEND_DIST / "assets"
    if assets.is_dir():
        app.mount("/assets", _HashedAssets(directory=assets), name="assets")
    index = FRONTEND_DIST / "index.html"

    @app.get("/", include_in_schema=False)
    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(request: Request, full_path: str = "") -> Response:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and FRONTEND_DIST in candidate.parents:
            gz = _maybe_gzip_file(candidate, request)
            if gz is not None:
                if candidate.suffix == ".json":
                    gz.headers["Cache-Control"] = "public, max-age=86400"
                return gz
            if candidate.suffix == ".json":
                return FileResponse(candidate, media_type="application/json", headers={"Cache-Control": "public, max-age=86400"})
            return FileResponse(candidate)
        gz = _maybe_gzip_file(index, request)
        if gz is not None:
            gz.headers["Cache-Control"] = "no-cache"
            return gz
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


_mount_frontend()


def _warm_catalogue_cache() -> None:
    """Fill the catalogue cache in the background so the first visitor is fast."""

    def run() -> None:
        try:
            settings = load_settings()
            catalogue = load_catalogue(settings.catalogue_path)
            con = wh.connect(settings.warehouse_path, read_only=True)
            try:
                api_routes.catalog_payload(con, catalogue, settings.warehouse_path)
            finally:
                con.close()
        except Exception:
            # Best effort: the route computes the answer itself when the cache is empty.
            pass

    threading.Thread(target=run, name="warm-catalogue-cache", daemon=True).start()


_warm_catalogue_cache()
