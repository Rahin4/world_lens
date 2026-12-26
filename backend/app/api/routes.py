"""WorldLens REST API routes (/api/v1)."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import duckdb
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import FileResponse, StreamingResponse
from starlette.background import BackgroundTask

from app.api.deps import get_app_settings, get_catalogue, get_con, get_warehouse_path
from app.catalogue import Catalogue, CatalogueError
from app.config import Settings
from app.services import downloads, queries

router = APIRouter(prefix="/api/v1")

# Read-only answers can be cached for a short time: only the offline pipeline
# changes the warehouse. Cloudflare and the browser may reuse an answer this long.
DATA_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400"


def _handle[T](fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    try:
        return fn(*args, **kwargs)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Unknown indicator: {exc.args[0]}") from exc
    except CatalogueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _split(raw: str | None) -> list[str]:
    if not raw:
        return []
    result: list[str] = []
    for part in raw.split(","):
        item = part.strip()
        if item and item not in result:
            result.append(item)
    return result


# The catalogue answer scans the whole observation table (~1.5 s on the free
# Render instance). The warehouse is read-only between data refreshes, so the
# JSON-ready answer is kept per warehouse file version. A refreshed warehouse
# has a new modification time, so the cache is rebuilt on the next request.
_catalog_cache: dict[tuple[str, int, str | None], dict[str, Any]] = {}


def catalog_payload(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    warehouse: Path,
    *,
    topic: str | None = None,
) -> dict[str, Any]:
    """Catalogue JSON for one topic (None = all), cached per warehouse file version."""
    key = (str(warehouse), warehouse.stat().st_mtime_ns, topic)
    cached = _catalog_cache.get(key)
    if cached is None:
        cached = queries.list_indicators(con, catalogue, topic=topic)
        for old in [k for k in _catalog_cache if k[0] == key[0] and k != key]:
            _catalog_cache.pop(old, None)
        _catalog_cache[key] = cached
    return cached


# --------------------------------------------------------------------------- #
# Catalog
# --------------------------------------------------------------------------- #


@router.get("/catalog/indicators")
def catalog_indicators(
    response: Response,
    topic: str | None = Query(None),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
    warehouse: Path = Depends(get_warehouse_path),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return catalog_payload(con, catalogue, warehouse, topic=topic)


@router.get("/catalog/countries")
def catalog_countries(
    response: Response,
    con: duckdb.DuckDBPyConnection = Depends(get_con),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return queries.list_countries(con)


@router.get("/catalog/sources")
def catalog_sources(
    response: Response,
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return queries.list_sources(catalogue)


# --------------------------------------------------------------------------- #
# Map / series / rankings
# --------------------------------------------------------------------------- #


@router.get("/map/{indicator_id}")
def map_indicator(
    response: Response,
    indicator_id: str,
    year: int | None = Query(None, ge=1700, le=2100),
    scale: str = Query("linear", pattern="^(linear|log)$"),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    payload = _handle(queries.map_data, con, catalogue, indicator_id, year=year)
    payload["scale"] = scale
    return payload


@router.get("/series/{indicator_id}/median")
def series_median(
    response: Response,
    indicator_id: str,
    start: int | None = Query(None, ge=1700, le=2100),
    end: int | None = Query(None, ge=1700, le=2100),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return _handle(queries.median_series, con, catalogue, indicator_id, start=start, end=end)


@router.get("/series/{indicator_id}")
def series_indicator(
    response: Response,
    indicator_id: str,
    countries: str | None = Query(None, description="Comma-separated ISO3 codes"),
    start: int | None = Query(None, ge=1700, le=2100),
    end: int | None = Query(None, ge=1700, le=2100),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    codes = [code.upper() for code in _split(countries)]
    return _handle(
        queries.series_data, con, catalogue, indicator_id, countries=codes, start=start, end=end
    )


@router.get("/rankings/{indicator_id}")
def rankings(
    response: Response,
    indicator_id: str,
    year: int | None = Query(None, ge=1700, le=2100),
    order: str = Query("desc", pattern="^(asc|desc)$"),
    limit: int = Query(10, ge=1, le=300),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return _handle(
        queries.rankings_data, con, catalogue, indicator_id, year=year, order=order, limit=limit
    )


# --------------------------------------------------------------------------- #
# Countries / compare / search
# --------------------------------------------------------------------------- #


@router.get("/countries/{iso3}")
def country_profile(
    response: Response,
    iso3: str,
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    payload = queries.country_profile(con, catalogue, iso3)
    if payload is None:
        raise HTTPException(status_code=404, detail=f"Unknown economy: {iso3}")
    return payload


@router.get("/compare")
def compare(
    response: Response,
    countries: str = Query(..., description="Comma-separated ISO3 codes (max 5)"),
    indicators: str = Query(..., description="Comma-separated indicator ids"),
    year: int | None = Query(None, ge=1700, le=2100),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return _handle(
        queries.compare_data,
        con,
        catalogue,
        countries=[code.upper() for code in _split(countries)],
        indicators=_split(indicators),
        year=year,
    )


@router.get("/compare/groups")
def compare_groups(
    response: Response,
    indicator: str = Query(..., description="Indicator id"),
    group_by: str = Query("region", pattern="^(region|income)$"),
    year: int | None = Query(None, ge=1700, le=2100),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return _handle(
        queries.group_compare, con, catalogue, indicator, group_by=group_by, year=year
    )


@router.get("/search")
def search(
    response: Response,
    q: str = Query("", max_length=80),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = DATA_CACHE_CONTROL
    return queries.search(con, catalogue, q)


# --------------------------------------------------------------------------- #
# Download
# --------------------------------------------------------------------------- #


@router.get("/download")
def download(
    indicators: str = Query(..., description="Comma-separated indicator ids"),
    countries: str | None = Query(None, description="Comma-separated ISO3 codes"),
    start: int | None = Query(None, ge=1700, le=2100),
    end: int | None = Query(None, ge=1700, le=2100),
    limit: int | None = Query(None, ge=1, le=1000, description="Cap the number of rows (used for previews)"),
    format: str = Query("csv", alias="format", pattern="^(csv|parquet|json)$"),
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
) -> Response:
    indicator_ids = _split(indicators)
    country_codes = [code.upper() for code in _split(countries)]
    sql, params = _handle(
        downloads.build_query,
        catalogue,
        indicators=indicator_ids,
        countries=country_codes,
        start=start,
        end=end,
        limit=limit,
    )
    name = downloads.filename(indicator_ids, country_codes, start, end, format)
    headers = {"Content-Disposition": f'attachment; filename="{name}"', "X-Data-License": "CC BY 4.0"}

    if format == "csv":
        return StreamingResponse(
            downloads.iter_csv(con, sql, params),
            media_type="text/csv; charset=utf-8",
            headers=headers,
        )
    if format == "json":
        payload = downloads.to_json(con, sql, params)
        return Response(
            content=json.dumps(payload, ensure_ascii=False),
            media_type="application/json",
            headers=headers,
        )
    path = _handle(downloads.to_parquet_file, con, sql, params)
    return FileResponse(
        path,
        media_type="application/octet-stream",
        headers=headers,
        background=BackgroundTask(Path(path).unlink, missing_ok=True),
    )


# --------------------------------------------------------------------------- #
# Health
# --------------------------------------------------------------------------- #


@router.get("/health")
def health(
    con: duckdb.DuckDBPyConnection = Depends(get_con),
    catalogue: Catalogue = Depends(get_catalogue),
    warehouse_path: Path = Depends(get_warehouse_path),
    settings: Settings = Depends(get_app_settings),
) -> dict[str, Any]:
    report = None
    report_path = settings.reports_dir / "validation_latest.json"
    if report_path.is_file():
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            report = None
    payload = queries.health(con, catalogue, warehouse_path=warehouse_path, report=report)
    payload["warehouse"] = {
        "path": str(warehouse_path),
        "size_mb": round(warehouse_path.stat().st_size / (1024 * 1024), 2),
        "updated_at": warehouse_path.stat().st_mtime,
    }
    return payload
