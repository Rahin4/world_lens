"""DuckDB warehouse: schema bootstrap, dimension sync, fact upserts, derived metrics."""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

import duckdb

from app.catalogue import Catalogue, IndicatorDef
from app.pipeline.sources.world_bank import CountryRow

SCHEMA_PATH = Path(__file__).with_name("schema.sql")
UPSERT_BATCH_SIZE = 500


def utcnow() -> datetime:
    """Naive UTC timestamp (DuckDB TIMESTAMP has no timezone)."""
    return datetime.now(UTC).replace(tzinfo=None)


def connect(path: Path | str, *, read_only: bool = False) -> duckdb.DuckDBPyConnection:
    if str(path) == ":memory:":
        return duckdb.connect(":memory:")
    db_path = Path(path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    return duckdb.connect(str(db_path), read_only=read_only)


@contextmanager
def transaction(con: duckdb.DuckDBPyConnection) -> Iterator[duckdb.DuckDBPyConnection]:
    con.execute("BEGIN TRANSACTION")
    try:
        yield con
    except Exception:
        con.execute("ROLLBACK")
        raise
    else:
        con.execute("COMMIT")


def init_schema(con: duckdb.DuckDBPyConnection) -> None:
    con.execute(SCHEMA_PATH.read_text(encoding="utf-8"))


def sync_catalogue(con: duckdb.DuckDBPyConnection, catalogue: Catalogue) -> None:
    """Upsert sources, indicators and mappings; prune indicators removed from the catalogue."""
    with transaction(con):
        con.execute("DELETE FROM indicator_source")

        for source in catalogue.sources:
            con.execute(
                """
                INSERT INTO dim_source (source_id, name, driver, homepage, license, terms_url, attribution_text, data_url)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (source_id) DO UPDATE SET
                  name = EXCLUDED.name, driver = EXCLUDED.driver, homepage = EXCLUDED.homepage,
                  license = EXCLUDED.license, terms_url = EXCLUDED.terms_url,
                  attribution_text = EXCLUDED.attribution_text, data_url = EXCLUDED.data_url
                """,
                [
                    source.id,
                    source.name,
                    source.driver,
                    source.homepage,
                    source.license,
                    source.terms_url,
                    source.attribution_text,
                    source.data_url,
                ],
            )

        for order, indicator in enumerate(catalogue.indicators, start=1):
            con.execute(
                """
                INSERT INTO dim_indicator (
                  indicator_id, name, short_name, topic, unit, value_type, decimals, description, frequency,
                  coverage_note, higher_is_better, min_value, max_value, min_countries, max_lag_years,
                  derived, derived_formula, derived_from, display_order
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (indicator_id) DO UPDATE SET
                  name = EXCLUDED.name, short_name = EXCLUDED.short_name, topic = EXCLUDED.topic,
                  unit = EXCLUDED.unit, value_type = EXCLUDED.value_type, decimals = EXCLUDED.decimals,
                  description = EXCLUDED.description, frequency = EXCLUDED.frequency,
                  coverage_note = EXCLUDED.coverage_note, higher_is_better = EXCLUDED.higher_is_better,
                  min_value = EXCLUDED.min_value, max_value = EXCLUDED.max_value,
                  min_countries = EXCLUDED.min_countries, max_lag_years = EXCLUDED.max_lag_years,
                  derived = EXCLUDED.derived, derived_formula = EXCLUDED.derived_formula,
                  derived_from = EXCLUDED.derived_from, display_order = EXCLUDED.display_order
                """,
                [
                    indicator.id,
                    indicator.name,
                    indicator.short_name,
                    indicator.topic,
                    indicator.unit,
                    indicator.value_type,
                    indicator.decimals,
                    indicator.description,
                    indicator.frequency,
                    indicator.coverage_note,
                    indicator.higher_is_better,
                    indicator.min_value,
                    indicator.max_value,
                    indicator.min_countries,
                    indicator.max_lag_years,
                    indicator.derived,
                    indicator.derived_formula,
                    indicator.derived_from or None,
                    order,
                ],
            )
            for ref in indicator.sources:
                con.execute(
                    """
                    INSERT INTO indicator_source (indicator_id, source_id, source_code, source_indicator, priority)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    [indicator.id, ref.source_id, ref.code, ref.name, ref.priority],
                )

        valid_indicators = {ind.id for ind in catalogue.indicators}
        for (indicator_id,) in con.execute("SELECT indicator_id FROM dim_indicator").fetchall():
            if indicator_id not in valid_indicators:
                con.execute("DELETE FROM fact_observation WHERE indicator_id = ?", [indicator_id])
                con.execute("DELETE FROM dim_indicator WHERE indicator_id = ?", [indicator_id])

        valid_sources = {src.id for src in catalogue.sources}
        for (source_id,) in con.execute("SELECT source_id FROM dim_source").fetchall():
            if source_id not in valid_sources:
                con.execute("DELETE FROM dim_source WHERE source_id = ?", [source_id])


def upsert_countries(con: duckdb.DuckDBPyConnection, countries: Iterable[CountryRow]) -> int:
    rows = [
        (
            c.iso3,
            c.iso2,
            c.name,
            c.region,
            c.income_level,
            c.is_aggregate,
            c.capital,
            c.lat,
            c.lon,
        )
        for c in countries
    ]
    if not rows:
        return 0
    with transaction(con):
        con.executemany(
            """
            INSERT INTO dim_country (iso3, iso2, name, region, income_level, is_aggregate, capital, lat, lon, metadata_source)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'world_bank')
            ON CONFLICT (iso3) DO UPDATE SET
              iso2 = EXCLUDED.iso2, name = EXCLUDED.name, region = EXCLUDED.region,
              income_level = EXCLUDED.income_level, is_aggregate = EXCLUDED.is_aggregate,
              capital = EXCLUDED.capital, lat = EXCLUDED.lat, lon = EXCLUDED.lon,
              metadata_source = 'world_bank'
            """,
            rows,
        )
    return len(rows)


def insert_discovered_countries(con: duckdb.DuckDBPyConnection, names: dict[str, str]) -> int:
    """Add ISO3 entities found only in OWID (e.g. Taiwan, small territories).

    Existing rows (World Bank metadata, aggregates) are never overwritten.
    """
    existing = {row[0] for row in con.execute("SELECT iso3 FROM dim_country").fetchall()}
    rows = [(iso3, name) for iso3, name in sorted(names.items()) if iso3 not in existing]
    if not rows:
        return 0
    with transaction(con):
        con.executemany(
            """
            INSERT INTO dim_country (iso3, name, is_aggregate, metadata_source)
            VALUES (?, ?, FALSE, 'owid')
            ON CONFLICT (iso3) DO NOTHING
            """,
            rows,
        )
    return len(rows)


def non_aggregate_iso3(con: duckdb.DuckDBPyConnection) -> set[str]:
    return {row[0] for row in con.execute("SELECT iso3 FROM dim_country WHERE NOT is_aggregate").fetchall()}


def upsert_observations(
    con: duckdb.DuckDBPyConnection,
    indicator_id: str,
    source_id: str,
    observations: Iterable[tuple[str, int, float]],
) -> int:
    clean: dict[tuple[str, int], float] = {}
    for iso3, year, value in observations:
        clean[(iso3, int(year))] = float(value)
    if not clean:
        return 0
    rows = [(indicator_id, iso3, year, value, source_id) for (iso3, year), value in clean.items()]
    with transaction(con):
        # DuckDB executes one prepared statement per row in executemany; multi-row
        # VALUES batches are much faster for the ~10k rows of a long indicator series.
        for start in range(0, len(rows), UPSERT_BATCH_SIZE):
            chunk = rows[start : start + UPSERT_BATCH_SIZE]
            placeholders = ", ".join(["(?, ?, ?, ?, ?)"] * len(chunk))
            params = [field for row in chunk for field in row]
            con.execute(
                f"""
                INSERT INTO fact_observation (indicator_id, iso3, year, value, source_id)
                VALUES {placeholders}
                ON CONFLICT (indicator_id, iso3, year, source_id) DO UPDATE SET
                  value = EXCLUDED.value, ingested_at = now()
                """,
                params,
            )
    return len(rows)


def compute_derived(con: duckdb.DuckDBPyConnection, catalogue: Catalogue) -> dict[str, int]:
    """Recompute derived indicators (currently only ``difference``) from their inputs."""
    results: dict[str, int] = {}
    for indicator in catalogue.derived_indicators():
        results[indicator.id] = _compute_difference(con, indicator)
    return results


def _compute_difference(con: duckdb.DuckDBPyConnection, indicator: IndicatorDef) -> int:
    if indicator.derived_formula != "difference" or len(indicator.derived_from) != 2:
        raise ValueError(f"unsupported derived definition for '{indicator.id}'")
    minuend, subtrahend = indicator.derived_from
    source_id = indicator.primary_ref.source_id
    with transaction(con):
        con.execute(
            "DELETE FROM fact_observation WHERE indicator_id = ? AND source_id = ?",
            [indicator.id, source_id],
        )
        con.execute(
            """
            INSERT INTO fact_observation (indicator_id, iso3, year, value, source_id)
            SELECT ?, a.iso3, a.year, a.value - b.value, ?
            FROM fact_observation a
            JOIN fact_observation b
              ON b.iso3 = a.iso3 AND b.year = a.year AND b.source_id = a.source_id
            WHERE a.indicator_id = ? AND a.source_id = ?
              AND b.indicator_id = ? AND b.source_id = ?
            """,
            [indicator.id, source_id, minuend, source_id, subtrahend, source_id],
        )
        row = con.execute(
            "SELECT COUNT(*) FROM fact_observation WHERE indicator_id = ? AND source_id = ?",
            [indicator.id, source_id],
        ).fetchone()
    return int(row[0]) if row else 0


def record_ingest_run(
    con: duckdb.DuckDBPyConnection,
    *,
    run_id: int,
    source_id: str,
    indicator_id: str | None,
    started_at: datetime,
    finished_at: datetime | None,
    status: str,
    rows_received: int | None = None,
    rows_upserted: int | None = None,
    error: str | None = None,
) -> None:
    with transaction(con):
        con.execute(
            """
            INSERT INTO ingest_run (run_id, source_id, indicator_id, started_at, finished_at, status,
                                    rows_received, rows_upserted, error)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                run_id,
                source_id,
                indicator_id,
                started_at,
                finished_at,
                status,
                rows_received,
                rows_upserted,
                error[:2000] if error else None,
            ],
        )
