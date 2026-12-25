"""FastAPI application for WorldLens.

Run locally (from ``backend``):
    .venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import router as api_router
from app.config import REPO_ROOT

FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"

app = FastAPI(
    title="WorldLens API",
    version="0.1.0",
    description=(
        "Read-only access to the WorldLens analytics warehouse: 42 economic, trade, energy, "
        "and climate indicators for about 235 economies. All data from World Bank WDI and "
        "Our World in Data (CC BY 4.0)."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/api/health", include_in_schema=False)
def api_health() -> dict[str, str]:
    return {"status": "ok"}


def _mount_frontend() -> None:
    if not FRONTEND_DIST.is_dir():
        return
    assets = FRONTEND_DIST / "assets"
    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")
    index = FRONTEND_DIST / "index.html"

    @app.get("/", include_in_schema=False)
    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str = "") -> FileResponse:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and FRONTEND_DIST in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(index)


_mount_frontend()
