"""Read-only warehouse queries behind the WorldLens API.

All functions take an open DuckDB connection and return plain JSON-ready dicts.
No function takes raw SQL from the caller; user input is bound as parameters.
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from typing import Any

import duckdb

from app.catalogue import Catalogue, CatalogueError, IndicatorDef, SourceDef

# The default map year is the newest year where at least this share of an
# indicator's economies has a value (same rule the validation warning uses).
DEFAULT_YEAR_RATIO = 0.6


def _placeholders(items: list[Any]) -> str:
    return ", ".join("?" for _ in items)


def source_dict(source: SourceDef) -> dict[str, Any]:
    return {
        "id": source.id,
        "name": source.name,
        "homepage": source.homepage,
        "license": source.license,
        "terms_url": source.terms_url,
        "attribution_text": source.attribution_text,
        "data_url": source.data_url,
    }


def _source_ref(catalogue: Catalogue, indicator: IndicatorDef) -> dict[str, Any]:
    source = catalogue.source(indicator.primary_ref.source_id)
    return {**source_dict(source), "code": indicator.primary_ref.code}


def _indicator_summary(catalogue: Catalogue, indicator: IndicatorDef) -> dict[str, Any]:
    return {
        "id": indicator.id,
        "name": indicator.name,
        "short_name": indicator.short_name,
        "topic": indicator.topic,
        "unit": indicator.unit,
        "value_type": indicator.value_type,
        "decimals": indicator.decimals,
        "description": indicator.description,
        "coverage_note": indicator.coverage_note,
        "higher_is_better": indicator.higher_is_better,
        "derived": indicator.derived,
    }


def _coverage_map(con: duckdb.DuckDBPyConnection) -> dict[str, dict[str, Any]]:
    rows = con.execute(
        """
        SELECT indicator_id, observations, countries, first_year, latest_year, latest_year_countries
        FROM v_indicator_coverage
        """
    ).fetchall()
    return {
        row[0]: {
            "observations": int(row[1] or 0),
            "countries": int(row[2] or 0),
            "first_year": row[3],
            "latest_year": row[4],
            "latest_year_countries": row[5],
        }
        for row in rows
    }


def _year_counts(
    con: duckdb.DuckDBPyConnection, indicator_id: str | None = None
) -> dict[str, list[tuple[int, int]]]:
    """Per indicator: sorted (year, number of economies with a value)."""
    if indicator_id is None:
        rows = con.execute(
            """
            SELECT indicator_id, year, COUNT(DISTINCT iso3)
            FROM fact_observation GROUP BY indicator_id, year ORDER BY indicator_id, year
            """
        ).fetchall()
    else:
        rows = con.execute(
            """
            SELECT indicator_id, year, COUNT(DISTINCT iso3)
            FROM fact_observation WHERE indicator_id = ? GROUP BY indicator_id, year ORDER BY year
            """,
            [indicator_id],
        ).fetchall()
    by_indicator: dict[str, list[tuple[int, int]]] = defaultdict(list)
    for iid, year, n in rows:
        by_indicator[iid].append((int(year), int(n)))
    return by_indicator


def default_year_for(year_counts: list[tuple[int, int]], total_countries: int) -> int | None:
    if not year_counts:
        return None
    if total_countries <= 0:
        return max(year for year, _ in year_counts)
    threshold = DEFAULT_YEAR_RATIO * total_countries
    good = [year for year, n in year_counts if n >= threshold]
    if good:
        return max(good)
    # No year reaches the threshold: fall back to the best-covered year (latest on ties).
    return max(year_counts, key=lambda item: (item[1], item[0]))[0]


def list_indicators(
    con: duckdb.DuckDBPyConnection, catalogue: Catalogue, *, topic: str | None = None
) -> dict[str, Any]:
    coverage = _coverage_map(con)
    year_counts = _year_counts(con)
    indicators: list[dict[str, Any]] = []
    topic_counts: dict[str, int] = defaultdict(int)
    for indicator in catalogue.indicators:
        topic_counts[indicator.topic] += 1
        if topic and indicator.topic != topic:
            continue
        stats = coverage.get(indicator.id, {})
        counts = year_counts.get(indicator.id, [])
        total_countries = int(stats.get("countries") or 0)
        indicators.append(
            {
                **_indicator_summary(catalogue, indicator),
                "source": _source_ref(catalogue, indicator),
                "observations": int(stats.get("observations") or 0),
                "countries": total_countries,
                "first_year": stats.get("first_year"),
                "latest_year": stats.get("latest_year"),
                "latest_year_countries": stats.get("latest_year_countries"),
                "default_year": default_year_for(counts, total_countries),
                "years": [year for year, _ in counts],
            }
        )
    topic_names = {
        "gdp": "GDP",
        "inflation": "Inflation",
        "trade": "Trade",
        "energy": "Energy",
        "context": "Context",
        "health": "Health & life",
        "poverty": "Poverty & inequality",
        "jobs_education": "Jobs, education & digital",
    }
    topics = [
        {"id": topic_id, "name": topic_names[topic_id], "count": topic_counts.get(topic_id, 0)}
        for topic_id in ("gdp", "inflation", "trade", "energy", "context", "health", "poverty", "jobs_education")
    ]
    return {"indicators": indicators, "topics": topics}


def list_countries(con: duckdb.DuckDBPyConnection) -> dict[str, Any]:
    rows = con.execute(
        """
        SELECT iso3, iso2, name, region, income_level, capital, lat, lon, metadata_source
        FROM dim_country WHERE NOT is_aggregate ORDER BY name
        """
    ).fetchall()
    return {
        "countries": [
            {
                "iso3": row[0],
                "iso2": row[1],
                "name": row[2],
                "region": row[3],
                "income_level": row[4],
                "capital": row[5],
                "lat": row[6],
                "lon": row[7],
                "metadata_source": row[8],
            }
            for row in rows
        ]
    }


def list_sources(catalogue: Catalogue) -> dict[str, Any]:
    return {"sources": [source_dict(source) for source in catalogue.sources]}


def _require_indicator(catalogue: Catalogue, indicator_id: str) -> IndicatorDef:
    try:
        return catalogue.indicator(indicator_id)
    except CatalogueError as exc:
        raise KeyError(indicator_id) from exc


def _meta_for_indicator(catalogue: Catalogue, indicator: IndicatorDef) -> dict[str, Any]:
    return {
        **_indicator_summary(catalogue, indicator),
        "source": _source_ref(catalogue, indicator),
    }


def _indicator_year_info(con: duckdb.DuckDBPyConnection, indicator_id: str) -> dict[str, Any]:
    counts = _year_counts(con, indicator_id).get(indicator_id, [])
    countries = con.execute(
        "SELECT COUNT(DISTINCT iso3) FROM fact_observation WHERE indicator_id = ?", [indicator_id]
    ).fetchone()[0]
    total = int(countries or 0)
    return {
        "first_year": counts[0][0] if counts else None,
        "latest_year": counts[-1][0] if counts else None,
        "default_year": default_year_for(counts, total),
        "years": [year for year, _ in counts],
        "countries": total,
    }


def map_data(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    indicator_id: str,
    *,
    year: int | None = None,
) -> dict[str, Any]:
    indicator = _require_indicator(catalogue, indicator_id)
    info = _indicator_year_info(con, indicator_id)
    if year is None:
        year = info["default_year"]
    if year is None:
        raise ValueError(f"indicator '{indicator_id}' has no observations yet")
    rows = con.execute(
        """
        SELECT iso3, value, RANK() OVER (ORDER BY value DESC) AS rank
        FROM fact_observation
        WHERE indicator_id = ? AND year = ?
        ORDER BY value DESC, iso3
        """,
        [indicator_id, year],
    ).fetchall()
    values = [{"iso3": iso3, "value": float(value), "rank": int(rank)} for iso3, value, rank in rows]
    numbers = [item["value"] for item in values]
    stats = (
        {
            "min": min(numbers),
            "max": max(numbers),
            "median": statistics.median(numbers),
            "count": len(numbers),
        }
        if numbers
        else {"min": None, "max": None, "median": None, "count": 0}
    )
    return {
        **_meta_for_indicator(catalogue, indicator),
        "year": year,
        "first_year": info["first_year"],
        "latest_year": info["latest_year"],
        "default_year": info["default_year"],
        "years": info["years"],
        "countries": info["countries"],
        "stats": stats,
        "values": values,
    }


def series_data(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    indicator_id: str,
    *,
    countries: list[str],
    start: int | None = None,
    end: int | None = None,
) -> dict[str, Any]:
    indicator = _require_indicator(catalogue, indicator_id)
    if not countries:
        raise ValueError("at least one country is required")
    if len(countries) > 8:
        raise ValueError("at most 8 countries are allowed per series request")
    sql = """
        SELECT f.iso3, f.year, f.value
        FROM fact_observation f
        JOIN dim_country c ON c.iso3 = f.iso3 AND NOT c.is_aggregate
        WHERE f.indicator_id = ?
    """
    params: list[Any] = [indicator_id]
    sql += f" AND f.iso3 IN ({_placeholders(countries)})"
    params.extend(countries)
    if start is not None:
        sql += " AND f.year >= ?"
        params.append(start)
    if end is not None:
        sql += " AND f.year <= ?"
        params.append(end)
    sql += " ORDER BY f.iso3, f.year"
    grouped: dict[str, list[list[float]]] = defaultdict(list)
    for iso3, year, value in con.execute(sql, params).fetchall():
        grouped[iso3].append([int(year), float(value)])
    names = dict(
        con.execute(
            f"SELECT iso3, name FROM dim_country WHERE iso3 IN ({_placeholders(countries)})",
            countries,
        ).fetchall()
    )
    return {
        **_meta_for_indicator(catalogue, indicator),
        "series": [
            {"iso3": iso3, "name": names.get(iso3, iso3), "points": grouped.get(iso3, [])}
            for iso3 in countries
        ],
    }


def median_series(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    indicator_id: str,
    *,
    start: int | None = None,
    end: int | None = None,
) -> dict[str, Any]:
    indicator = _require_indicator(catalogue, indicator_id)
    sql = """
        SELECT year, median(value)
        FROM fact_observation WHERE indicator_id = ?
    """
    params: list[Any] = [indicator_id]
    if start is not None:
        sql += " AND year >= ?"
        params.append(start)
    if end is not None:
        sql += " AND year <= ?"
        params.append(end)
    sql += " GROUP BY year ORDER BY year"
    points = [[int(year), float(value)] for year, value in con.execute(sql, params).fetchall()]
    return {
        "indicator_id": indicator.id,
        "name": indicator.name,
        "unit": indicator.unit,
        "decimals": indicator.decimals,
        "points": points,
    }


def _country_row(con: duckdb.DuckDBPyConnection, iso3: str) -> dict[str, Any] | None:
    row = con.execute(
        """
        SELECT iso3, iso2, name, region, income_level, capital, lat, lon, is_aggregate
        FROM dim_country WHERE iso3 = ?
        """,
        [iso3],
    ).fetchone()
    if row is None or row[8]:
        return None
    return {
        "iso3": row[0],
        "iso2": row[1],
        "name": row[2],
        "region": row[3],
        "income_level": row[4],
        "capital": row[5],
        "lat": row[6],
        "lon": row[7],
    }


def country_profile(
    con: duckdb.DuckDBPyConnection, catalogue: Catalogue, iso3: str
) -> dict[str, Any] | None:
    iso3 = iso3.upper()
    country = _country_row(con, iso3)
    if country is None:
        return None

    # Rank each indicator at this country's own latest year, against all economies.
    ranked_rows = con.execute(
        """
        WITH target AS (
          SELECT indicator_id, MAX(year) AS year
          FROM fact_observation WHERE iso3 = ? GROUP BY indicator_id
        ),
        peers AS (
          SELECT f.indicator_id, f.iso3, f.year, f.value
          FROM fact_observation f
          JOIN target t ON t.indicator_id = f.indicator_id AND t.year = f.year
        )
        SELECT indicator_id, year, value, rank_desc, peers
        FROM (
          SELECT indicator_id, iso3, year, value,
                 RANK() OVER (PARTITION BY indicator_id, year ORDER BY value DESC) AS rank_desc,
                 COUNT(*) OVER (PARTITION BY indicator_id, year) AS peers
          FROM peers
        )
        WHERE iso3 = ?
        """,
        [iso3, iso3],
    ).fetchall()
    latest_by_indicator = {
        row[0]: {
            "year": int(row[1]),
            "value": float(row[2]),
            "rank_desc": int(row[3]),
            "rank_asc": int(row[4]) - int(row[3]) + 1,
            "peers": int(row[4]),
        }
        for row in ranked_rows
    }

    points_rows = con.execute(
        "SELECT indicator_id, year, value FROM fact_observation WHERE iso3 = ? ORDER BY indicator_id, year",
        [iso3],
    ).fetchall()
    points_by_indicator: dict[str, list[list[float]]] = defaultdict(list)
    for indicator_id, year, value in points_rows:
        points_by_indicator[indicator_id].append([int(year), float(value)])

    indicators: list[dict[str, Any]] = []
    for indicator in catalogue.indicators:
        points = points_by_indicator.get(indicator.id, [])
        latest = latest_by_indicator.get(indicator.id)
        if latest is not None and len(points) >= 2:
            prev_value = points[-2][1]
            latest["previous_year"] = int(points[-2][0])
            latest["change"] = latest["value"] - prev_value
            latest["change_pct"] = (
                round((latest["value"] - prev_value) / abs(prev_value) * 100, 2) if prev_value != 0 else None
            )
        indicators.append(
            {
                **_meta_for_indicator(catalogue, indicator),
                "latest": latest,
                "points": points,
            }
        )
    return {"country": country, "indicators": indicators}


def compare_data(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    *,
    countries: list[str],
    indicators: list[str],
    year: int | None = None,
) -> dict[str, Any]:
    if not countries:
        raise ValueError("at least one country is required")
    if len(countries) > 5:
        raise ValueError("at most 5 countries are allowed")
    if not indicators:
        raise ValueError("at least one indicator is required")
    indicator_defs = [_require_indicator(catalogue, indicator_id) for indicator_id in indicators]
    if len(indicator_defs) > 6:
        raise ValueError("at most 6 indicators are allowed")

    country_rows = con.execute(
        f"""
        SELECT iso3, name FROM dim_country
        WHERE NOT is_aggregate AND iso3 IN ({_placeholders(countries)})
        """,
        countries,
    ).fetchall()
    names = {row[0]: row[1] for row in country_rows}

    rows_out: list[dict[str, Any]] = []
    series_out: list[dict[str, Any]] = []
    target_years: dict[str, int] = {}

    for indicator in indicator_defs:
        info = _indicator_year_info(con, indicator.id)
        target_year = year if year is not None else info["default_year"]
        if target_year is None:
            target_years[indicator.id] = 0
            continue
        target_years[indicator.id] = target_year

        picked = con.execute(
            f"""
            WITH target AS (
              SELECT iso3, MAX(year) AS year
              FROM fact_observation
              WHERE indicator_id = ? AND iso3 IN ({_placeholders(countries)}) AND year <= ?
              GROUP BY iso3
            ),
            chosen AS (
              SELECT f.indicator_id, f.iso3, f.year, f.value
              FROM fact_observation f
              JOIN target t ON t.iso3 = f.iso3 AND t.year = f.year
              WHERE f.indicator_id = ?
            ),
            ranked AS (
              SELECT p.indicator_id, p.iso3, p.year, p.value,
                     RANK() OVER (ORDER BY p.value DESC) AS rank_desc,
                     COUNT(*) OVER () AS peers
              FROM fact_observation p
              WHERE p.indicator_id = ? AND p.year IN (SELECT DISTINCT year FROM chosen)
            )
            SELECT r.iso3, r.year, r.value, r.rank_desc, r.peers
            FROM ranked r
            JOIN chosen c ON c.iso3 = r.iso3 AND c.year = r.year AND c.indicator_id = r.indicator_id
            ORDER BY r.value DESC, r.iso3
            """,
            [indicator.id, *countries, int(target_year), indicator.id, indicator.id],
        ).fetchall()
        for iso3, obs_year, value, rank_desc, peers in picked:
            rows_out.append(
                {
                    "iso3": iso3,
                    "name": names.get(iso3, iso3),
                    "indicator_id": indicator.id,
                    "year": int(obs_year),
                    "value": float(value),
                    "rank_desc": int(rank_desc),
                    "rank_asc": int(peers) - int(rank_desc) + 1,
                    "peers": int(peers),
                }
            )

        for country in countries:
            points = con.execute(
                """
                SELECT year, value FROM fact_observation
                WHERE indicator_id = ? AND iso3 = ? AND year <= ?
                ORDER BY year
                """,
                [indicator.id, country, int(target_year)],
            ).fetchall()
            series_out.append(
                {
                    "indicator_id": indicator.id,
                    "iso3": country,
                    "name": names.get(country, country),
                    "points": [[int(y), float(v)] for y, v in points],
                }
            )

    return {
        "year": year,
        "indicators": [
            {**_meta_for_indicator(catalogue, ind), "target_year": target_years.get(ind.id)}
            for ind in indicator_defs
        ],
        "countries": [{"iso3": c, "name": names.get(c, c)} for c in countries],
        "rows": rows_out,
        "series": series_out,
    }


GROUP_FIELDS = {"region": "c.region", "income": "c.income_level"}


def group_compare(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    indicator_id: str,
    *,
    group_by: str = "region",
    year: int | None = None,
) -> dict[str, Any]:
    """Median of an indicator per region or income group, for every year."""
    indicator = _require_indicator(catalogue, indicator_id)
    field = GROUP_FIELDS.get(group_by)
    if field is None:
        raise ValueError("group_by must be 'region' or 'income'")
    info = _indicator_year_info(con, indicator_id)
    target_year = year if year is not None else info["default_year"]
    if target_year is None:
        raise ValueError(f"indicator '{indicator_id}' has no observations yet")
    rows = con.execute(
        f"""
        SELECT COALESCE({field}, 'Not classified') AS grp, f.year,
               median(f.value) AS med, COUNT(DISTINCT f.iso3) AS n
        FROM fact_observation f
        JOIN dim_country c ON c.iso3 = f.iso3 AND NOT c.is_aggregate
        WHERE f.indicator_id = ?
        GROUP BY grp, f.year
        ORDER BY grp, f.year
        """,
        [indicator_id],
    ).fetchall()
    grouped: dict[str, dict[str, Any]] = {}
    for grp, obs_year, med, n in rows:
        entry = grouped.setdefault(
            grp, {"group": grp, "value": None, "count": 0, "points": []}
        )
        entry["points"].append([int(obs_year), float(med)])
        if int(obs_year) == target_year:
            entry["value"] = float(med)
            entry["count"] = int(n)
    groups = sorted(
        grouped.values(),
        key=lambda g: (g["value"] is None, -(g["value"] or 0.0), g["group"]),
    )
    return {
        **_meta_for_indicator(catalogue, indicator),
        "year": target_year,
        "default_year": info["default_year"],
        "latest_year": info["latest_year"],
        "group_by": group_by,
        "groups": groups,
    }


def rankings_data(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    indicator_id: str,
    *,
    year: int | None = None,
    order: str = "desc",
    limit: int = 10,
) -> dict[str, Any]:
    indicator = _require_indicator(catalogue, indicator_id)
    info = _indicator_year_info(con, indicator_id)
    if year is None:
        year = info["default_year"]
    if year is None:
        raise ValueError(f"indicator '{indicator_id}' has no observations yet")
    direction = "ASC" if order == "asc" else "DESC"
    rows = con.execute(
        f"""
        SELECT f.iso3, c.name, f.value,
               RANK() OVER (ORDER BY f.value {direction}) AS rank
        FROM fact_observation f
        JOIN dim_country c ON c.iso3 = f.iso3 AND NOT c.is_aggregate
        WHERE f.indicator_id = ? AND f.year = ?
        ORDER BY f.value {direction}, f.iso3
        LIMIT ?
        """,
        [indicator_id, year, limit],
    ).fetchall()
    total = int(
        con.execute(
            "SELECT COUNT(*) FROM fact_observation WHERE indicator_id = ? AND year = ?",
            [indicator_id, year],
        ).fetchone()[0]
    )
    return {
        "indicator_id": indicator.id,
        "name": indicator.name,
        "unit": indicator.unit,
        "decimals": indicator.decimals,
        "year": year,
        "order": "asc" if order == "asc" else "desc",
        "default_year": info["default_year"],
        "latest_year": info["latest_year"],
        "total_countries": total,
        "rows": [
            {"iso3": iso3, "name": name, "value": float(value), "rank": int(rank)}
            for iso3, name, value, rank in rows
        ],
    }


def search(
    con: duckdb.DuckDBPyConnection, catalogue: Catalogue, query: str, *, limit: int = 12
) -> dict[str, Any]:
    needle = query.strip().lower()
    if not needle:
        return {"query": query, "indicators": [], "countries": []}
    indicators = [
        {**_indicator_summary(catalogue, ind), "source": _source_ref(catalogue, ind)}
        for ind in catalogue.indicators
        if needle in ind.id.lower()
        or needle in ind.name.lower()
        or needle in (ind.short_name or "").lower()
    ]
    indicators.sort(
        key=lambda item: (
            0 if item["id"].lower().startswith(needle) else 1,
            0 if item["short_name"] and item["short_name"].lower().startswith(needle) else 1,
            item["name"],
        )
    )
    country_rows = con.execute(
        "SELECT iso3, iso2, name, region FROM dim_country WHERE NOT is_aggregate ORDER BY name"
    ).fetchall()
    countries = [
        {"iso3": row[0], "iso2": row[1], "name": row[2], "region": row[3]}
        for row in country_rows
        if needle in row[2].lower() or needle in row[0].lower() or (row[1] and needle == row[1].lower())
    ]
    countries.sort(key=lambda item: (0 if item["name"].lower().startswith(needle) else 1, item["name"]))
    return {
        "query": query,
        "indicators": indicators[:limit],
        "countries": countries[:limit],
    }


def health(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    *,
    warehouse_path: Any,
    report: dict[str, Any] | None,
) -> dict[str, Any]:
    observations = int(con.execute("SELECT COUNT(*) FROM fact_observation").fetchone()[0])
    economies = int(con.execute("SELECT COUNT(*) FROM dim_country WHERE NOT is_aggregate").fetchone()[0])
    indicators = int(con.execute("SELECT COUNT(*) FROM dim_indicator").fetchone()[0])
    runs = con.execute(
        """
        SELECT run_id, source_id, COUNT(*) AS items,
               SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok_items,
               CAST(MIN(started_at) AS VARCHAR) AS started_at,
               CAST(MAX(finished_at) AS VARCHAR) AS finished_at
        FROM ingest_run GROUP BY run_id, source_id
        ORDER BY MIN(started_at) DESC LIMIT 6
        """
    ).fetchall()
    last_validation = None
    if report is not None:
        last_validation = {
            "ok": report.get("ok"),
            "generated_at": report.get("generated_at"),
            "current_year": report.get("current_year"),
            "summary": report.get("summary"),
        }
    return {
        "status": "ok",
        "counts": {
            "observations": observations,
            "economies": economies,
            "indicators": indicators,
            "catalogue_indicators": len(catalogue.indicators),
        },
        "last_ingest": [
            {
                "run_id": int(row[0]),
                "source_id": row[1],
                "items": int(row[2]),
                "ok_items": int(row[3]),
                "started_at": row[4],
                "finished_at": row[5],
            }
            for row in runs
        ],
        "validation": last_validation,
    }
