"""Dependencies for the FastAPI routes: settings, catalogue, and a DuckDB cursor."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import duckdb
from fastapi import Depends, HTTPException

from app.catalogue import Catalogue, load_catalogue
from app.config import Settings, load_settings
from app.pipeline import warehouse as wh

_catalogue_cache: dict[tuple[str, int], Catalogue] = {}
_connection_cache: dict[tuple[str, int], duckdb.DuckDBPyConnection] = {}


def get_app_settings() -> Settings:
    return load_settings()


def get_catalogue(settings: Settings = Depends(get_app_settings)) -> Catalogue:
    path = settings.catalogue_path
    try:
        stamp = path.stat().st_mtime_ns
    except OSError as exc:
        raise HTTPException(status_code=503, detail=f"Catalogue not found: {path}") from exc
    key = (str(path), stamp)
    cached = _catalogue_cache.get(key)
    if cached is None:
        cached = load_catalogue(path)
        _catalogue_cache.clear()
        _catalogue_cache[key] = cached
    return cached


def get_warehouse_path(settings: Settings = Depends(get_app_settings)) -> Path:
    path = settings.warehouse_path
    if not path.is_file():
        raise HTTPException(
            status_code=503,
            detail="Warehouse not found. Run `python -m app.pipeline sync` first.",
        )
    return path


def get_con(path: Path = Depends(get_warehouse_path)) -> Iterator[duckdb.DuckDBPyConnection]:
    """A cursor on one cached read-only connection, reopened when the file changes."""
    try:
        stamp = path.stat().st_mtime_ns
    except OSError as exc:
        raise HTTPException(status_code=503, detail=f"Warehouse not found: {path}") from exc
    key = (str(path), stamp)
    con = _connection_cache.get(key)
    if con is None:
        for old_key in [k for k in _connection_cache if k[0] == str(path)]:
            _connection_cache.pop(old_key).close()
        con = wh.connect(path, read_only=True)
        _connection_cache[key] = con
    cursor = con.cursor()
    try:
        yield cursor
    finally:
        cursor.close()
