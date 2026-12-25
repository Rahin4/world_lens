"""Export queries: tidy CSV, Parquet, and JSON downloads with attribution columns."""

from __future__ import annotations

import csv
import io
import os
import tempfile
from collections.abc import Iterator
from typing import Any

import duckdb

from app.catalogue import Catalogue

COLUMNS = (
    "indicator_id",
    "indicator_name",
    "unit",
    "iso3",
    "country",
    "year",
    "value",
    "source_id",
    "source_name",
    "license",
    "attribution_text",
)

BASE_SQL = """
    SELECT f.indicator_id, i.name AS indicator_name, i.unit, f.iso3, c.name AS country,
           f.year, f.value, f.source_id, s.name AS source_name, s.license, s.attribution_text
    FROM fact_observation f
    JOIN dim_indicator i ON i.indicator_id = f.indicator_id
    JOIN dim_country c ON c.iso3 = f.iso3 AND NOT c.is_aggregate
    JOIN dim_source s ON s.source_id = f.source_id
"""

MAX_INDICATORS = 50


def build_query(
    catalogue: Catalogue,
    *,
    indicators: list[str],
    countries: list[str],
    start: int | None,
    end: int | None,
    limit: int | None = None,
) -> tuple[str, list[Any]]:
    """Build a parameterised SELECT for the requested slice of facts."""
    if not indicators:
        raise ValueError("at least one indicator is required")
    if len(indicators) > MAX_INDICATORS:
        raise ValueError(f"at most {MAX_INDICATORS} indicators are allowed per download")
    for indicator_id in indicators:
        catalogue.indicator(indicator_id)  # raises CatalogueError -> mapped to 422 by the route
    if len(countries) > 60:
        raise ValueError("at most 60 countries are allowed per download")

    sql = BASE_SQL
    params: list[Any] = []
    clauses: list[str] = []
    clauses.append(f"f.indicator_id IN ({', '.join('?' for _ in indicators)})")
    params.extend(indicators)
    if countries:
        clauses.append(f"f.iso3 IN ({', '.join('?' for _ in countries)})")
        params.extend(countries)
    if start is not None:
        clauses.append("f.year >= ?")
        params.append(start)
    if end is not None:
        clauses.append("f.year <= ?")
        params.append(end)
    if start is not None and end is not None and start > end:
        raise ValueError("start must not be after end")
    sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY f.indicator_id, f.iso3, f.year"
    if limit is not None:
        sql += " LIMIT ?"
        params.append(limit)
    return sql, params


def filename(
    indicators: list[str],
    countries: list[str],
    start: int | None,
    end: int | None,
    ext: str,
) -> str:
    ind_part = indicators[0] if len(indicators) == 1 else f"{len(indicators)}indicators"
    ctry_part = (
        "all"
        if not countries
        else (countries[0].lower() if len(countries) == 1 else f"{len(countries)}countries")
    )
    span_part = f"{start or 'first'}-{end or 'latest'}"
    safe = "".join(ch for ch in f"worldlens_{ind_part}_{ctry_part}_{span_part}" if ch.isalnum() or ch in "_-")
    return f"{safe}.{ext}"


def iter_csv(
    con: duckdb.DuckDBPyConnection, sql: str, params: list[Any], *, batch_size: int = 5000
) -> Iterator[str]:
    """Yield CSV text in batches so large downloads do not sit in memory."""
    cursor = con.execute(sql, params)
    header = io.StringIO()
    writer = csv.writer(header)
    writer.writerow(COLUMNS)
    yield header.getvalue()
    while True:
        rows = cursor.fetchmany(batch_size)
        if not rows:
            break
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        for row in rows:
            writer.writerow(["" if value is None else value for value in row])
        yield buffer.getvalue()


def to_json(con: duckdb.DuckDBPyConnection, sql: str, params: list[Any]) -> list[dict[str, Any]]:
    rows = con.execute(sql, params).fetchall()
    return [dict(zip(COLUMNS, row, strict=True)) for row in rows]


def to_parquet_file(con: duckdb.DuckDBPyConnection, sql: str, params: list[Any]) -> str:
    """Copy the query result to a temporary Parquet file and return its path."""
    fd, path = tempfile.mkstemp(prefix="worldlens_", suffix=".parquet")
    os.close(fd)
    escaped = path.replace("'", "''")
    con.execute(f"COPY ({sql}) TO '{escaped}' (FORMAT PARQUET)", params)
    return path
