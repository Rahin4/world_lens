"""Data-quality checks for the WorldLens warehouse.

Validation is intentionally strict: a missing indicator, a stale series, a value
outside the catalogue bounds, or a broken accounting identity fails the pipeline
(non-zero exit) so problems surface in CI instead of on the website.
"""

from __future__ import annotations

import json
import math
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import duckdb

from app.catalogue import Catalogue

CheckStatus = Literal["pass", "warn", "fail"]

ELECTRICITY_GENERATION_ID = "electricity_generation_twh"
ELECTRICITY_MIX_SHARE_IDS: tuple[str, ...] = (
    "electricity_coal_share_pct",
    "electricity_gas_share_pct",
    "electricity_oil_share_pct",
    "electricity_nuclear_share_pct",
    "electricity_hydro_share_pct",
    "electricity_solar_share_pct",
    "electricity_wind_share_pct",
    "electricity_bioenergy_share_pct",
    "electricity_other_renewables_share_pct",
)
MIX_SUM_TOLERANCE_PP = 0.5
LATEST_YEAR_COVERAGE_WARN_RATIO = 0.6


@dataclass(frozen=True)
class Check:
    name: str
    status: CheckStatus
    detail: str
    indicator_id: str | None = None


@dataclass(frozen=True)
class CoverageRow:
    indicator_id: str
    name: str
    topic: str
    unit: str
    derived: bool
    source_id: str
    source_code: str | None
    observations: int = 0
    countries: int = 0
    first_year: int | None = None
    latest_year: int | None = None
    latest_year_countries: int | None = None
    min_value: float | None = None
    max_value: float | None = None


@dataclass
class ValidationReport:
    generated_at: str
    current_year: int
    checks: list[Check] = field(default_factory=list)
    coverage: list[CoverageRow] = field(default_factory=list)

    @property
    def failures(self) -> list[Check]:
        return [c for c in self.checks if c.status == "fail"]

    @property
    def warnings(self) -> list[Check]:
        return [c for c in self.checks if c.status == "warn"]

    @property
    def passed(self) -> list[Check]:
        return [c for c in self.checks if c.status == "pass"]

    @property
    def ok(self) -> bool:
        return not self.failures

    def to_dict(self) -> dict[str, Any]:
        return {
            "generated_at": self.generated_at,
            "current_year": self.current_year,
            "ok": self.ok,
            "summary": {
                "passed": len(self.passed),
                "warnings": len(self.warnings),
                "failures": len(self.failures),
            },
            "checks": [asdict(c) for c in self.checks],
            "coverage": [asdict(r) for r in self.coverage],
        }


def _fetch_coverage(con: duckdb.DuckDBPyConnection) -> dict[tuple[str, str], tuple[Any, ...]]:
    rows = con.execute(
        """
        SELECT indicator_id, source_id, observations, countries, first_year, latest_year,
               latest_year_countries, min_value, max_value
        FROM v_indicator_coverage
        """
    ).fetchall()
    return {(row[0], row[1]): row[2:] for row in rows}


def build_coverage(
    con: duckdb.DuckDBPyConnection, catalogue: Catalogue
) -> list[CoverageRow]:
    actual = _fetch_coverage(con)
    coverage: list[CoverageRow] = []
    for indicator in catalogue.indicators:
        source_id = indicator.primary_ref.source_id
        stats = actual.get((indicator.id, source_id))
        coverage.append(
            CoverageRow(
                indicator_id=indicator.id,
                name=indicator.name,
                topic=indicator.topic,
                unit=indicator.unit,
                derived=indicator.derived,
                source_id=source_id,
                source_code=indicator.primary_ref.code,
                observations=int(stats[0]) if stats else 0,
                countries=int(stats[1]) if stats else 0,
                first_year=int(stats[2]) if stats and stats[2] is not None else None,
                latest_year=int(stats[3]) if stats and stats[3] is not None else None,
                latest_year_countries=int(stats[4]) if stats and stats[4] is not None else None,
                min_value=float(stats[5]) if stats and stats[5] is not None else None,
                max_value=float(stats[6]) if stats and stats[6] is not None else None,
            )
        )
    return coverage


def _fmt_num(value: float | None) -> str:
    if value is None:
        return "n/a"
    if value == 0 or not math.isfinite(value):
        return f"{value:g}"
    magnitude = abs(value)
    if magnitude >= 1e6 or magnitude < 1e-3:
        return f"{value:.3g}"
    return f"{value:,.2f}"


def _indicator_checks(
    con: duckdb.DuckDBPyConnection, catalogue: Catalogue, row: CoverageRow, current_year: int
) -> list[Check]:
    indicator = catalogue.indicator(row.indicator_id)
    checks: list[Check] = []

    def add(name: str, ok: bool, detail: str, *, warn: bool = False) -> None:
        status: CheckStatus = "pass" if ok else ("warn" if warn else "fail")
        checks.append(Check(name=f"{indicator.id}:{name}", status=status, detail=detail, indicator_id=indicator.id))

    if row.observations == 0:
        add("has_rows", False, f"no observations for source '{row.source_id}' (code {row.source_code or 'derived'})")
        return checks
    add("has_rows", True, f"{row.observations:,} observations")

    # Freshness
    assert row.latest_year is not None
    lag = current_year - row.latest_year
    add(
        "freshness",
        lag <= indicator.max_lag_years,
        f"latest year {row.latest_year} (lag {lag}y, allowed {indicator.max_lag_years}y, current year {current_year})",
    )

    # Breadth of coverage across all years
    add(
        "coverage",
        row.countries >= indicator.min_countries,
        f"{row.countries} countries with data (minimum {indicator.min_countries})",
    )

    # Latest-year coverage cliff: informative warning, not a failure
    latest_count = row.latest_year_countries or 0
    ratio = latest_count / row.countries if row.countries else 0.0
    add(
        "latest_year_coverage",
        ratio >= LATEST_YEAR_COVERAGE_WARN_RATIO,
        f"latest year {row.latest_year} has {latest_count} of {row.countries} countries "
        f"({ratio:.0%}); prefer a broader year as the default view",
        warn=True,
    )

    # Value bounds
    violations: list[str] = []
    if indicator.min_value is not None and (row.min_value is None or row.min_value < indicator.min_value):
        violations.append(f"min {_fmt_num(row.min_value)} < {_fmt_num(indicator.min_value)}")
    if indicator.max_value is not None and (row.max_value is None or row.max_value > indicator.max_value):
        violations.append(f"max {_fmt_num(row.max_value)} > {_fmt_num(indicator.max_value)}")
    if violations:
        examples = con.execute(
            """
            SELECT iso3, year, value FROM fact_observation
            WHERE indicator_id = ? AND source_id = ?
              AND ((? IS NOT NULL AND value < ?) OR (? IS NOT NULL AND value > ?))
            ORDER BY value LIMIT 3
            """,
            [
                indicator.id,
                row.source_id,
                indicator.min_value,
                indicator.min_value,
                indicator.max_value,
                indicator.max_value,
            ],
        ).fetchall()
        sample = ", ".join(f"{iso3} {year}={_fmt_num(float(value))}" for iso3, year, value in examples)
        add(
            "value_range",
            False,
            f"values outside catalogue bounds [{_fmt_num(indicator.min_value)}, {_fmt_num(indicator.max_value)}]: "
            + "; ".join(violations)
            + (f" (e.g. {sample})" if sample else ""),
        )
    else:
        bounds = f"[{_fmt_num(indicator.min_value)}, {_fmt_num(indicator.max_value)}]"
        add("value_range", True, f"observed range [{_fmt_num(row.min_value)}, {_fmt_num(row.max_value)}] within {bounds}")

    return checks


def _global_checks(
    con: duckdb.DuckDBPyConnection, catalogue: Catalogue, current_year: int
) -> list[Check]:
    checks: list[Check] = []

    def scalar(sql: str, params: list[Any] | None = None) -> int:
        row = con.execute(sql, params or []).fetchone()
        return int(row[0]) if row else 0

    def add(name: str, ok: bool, detail: str) -> None:
        checks.append(Check(name=name, status="pass" if ok else "fail", detail=detail))

    future = scalar("SELECT COUNT(*) FROM fact_observation WHERE year > ?", [current_year])
    add("global:future_years", future == 0, f"{future} observations with year > {current_year}")

    orphans = scalar(
        """
        SELECT COUNT(*) FROM fact_observation f
        LEFT JOIN dim_indicator i ON i.indicator_id = f.indicator_id
        LEFT JOIN dim_country c ON c.iso3 = f.iso3
        LEFT JOIN dim_source s ON s.source_id = f.source_id
        WHERE i.indicator_id IS NULL OR c.iso3 IS NULL OR s.source_id IS NULL
        """
    )
    add("global:referential_integrity", orphans == 0, f"{orphans} observations with a missing indicator, country or source")

    aggregate_facts = scalar(
        """
        SELECT COUNT(*) FROM fact_observation f
        JOIN dim_country c ON c.iso3 = f.iso3
        WHERE c.is_aggregate
        """
    )
    add("global:no_aggregate_facts", aggregate_facts == 0, f"{aggregate_facts} observations attached to aggregate economies")

    registered_sources = {row[0] for row in con.execute("SELECT source_id FROM dim_source").fetchall()}
    missing_sources = sorted({i.primary_ref.source_id for i in catalogue.indicators} - registered_sources)
    add(
        "global:registered_sources",
        not missing_sources,
        "all catalogue sources registered" if not missing_sources else f"missing from dim_source: {', '.join(missing_sources)}",
    )

    registered_indicators = {row[0] for row in con.execute("SELECT indicator_id FROM dim_indicator").fetchall()}
    missing_indicators = sorted({i.id for i in catalogue.indicators} - registered_indicators)
    add(
        "global:registered_indicators",
        not missing_indicators,
        "all catalogue indicators registered" if not missing_indicators else f"missing from dim_indicator: {', '.join(missing_indicators)}",
    )

    # Accounting identity: the nine electricity fuel shares must add up to ~100%.
    catalogue_ids = {i.id for i in catalogue.indicators}
    required = {ELECTRICITY_GENERATION_ID, *ELECTRICITY_MIX_SHARE_IDS}
    if required <= catalogue_ids:
        placeholders = ", ".join("?" for _ in ELECTRICITY_MIX_SHARE_IDS)
        row = con.execute(
            f"""
            WITH shares AS (
              SELECT iso3, year, COUNT(*) AS n, SUM(value) AS total_share
              FROM fact_observation
              WHERE indicator_id IN ({placeholders})
              GROUP BY iso3, year
              HAVING COUNT(*) = ?
            ),
            checked AS (
              SELECT s.iso3, s.year, s.total_share
              FROM shares s
              JOIN fact_observation g
                ON g.iso3 = s.iso3 AND g.year = s.year AND g.indicator_id = ?
              WHERE g.value > 0
            )
            SELECT
              (SELECT COUNT(*) FROM checked) AS complete,
              (SELECT COUNT(*) FROM checked WHERE ABS(total_share - 100) > ?) AS bad,
              (SELECT MIN(total_share) FROM checked) AS min_sum,
              (SELECT MAX(total_share) FROM checked) AS max_sum
            """,
            [*ELECTRICITY_MIX_SHARE_IDS, len(ELECTRICITY_MIX_SHARE_IDS), ELECTRICITY_GENERATION_ID, MIX_SUM_TOLERANCE_PP],
        ).fetchone()
        complete, bad, min_sum, max_sum = int(row[0] or 0), int(row[1] or 0), row[2], row[3]
        if complete == 0:
            add("global:electricity_mix_sum", False, "no complete country-years to reconcile electricity shares")
        else:
            add(
                "global:electricity_mix_sum",
                bad == 0,
                f"{complete:,} country-years with all 9 fuel shares; sums range "
                f"{min_sum:.3f}-{max_sum:.3f}%; {bad} outside tolerance {MIX_SUM_TOLERANCE_PP} pp",
            )

    return checks


def run_validation(
    con: duckdb.DuckDBPyConnection,
    catalogue: Catalogue,
    *,
    current_year: int | None = None,
) -> ValidationReport:
    year = current_year if current_year is not None else datetime.now(UTC).year
    coverage = build_coverage(con, catalogue)
    checks: list[Check] = []
    for row in coverage:
        checks.extend(_indicator_checks(con, catalogue, row, year))
    checks.extend(_global_checks(con, catalogue, year))
    return ValidationReport(
        generated_at=datetime.now(UTC).isoformat(timespec="seconds"),
        current_year=year,
        checks=checks,
        coverage=coverage,
    )


def write_report(report: ValidationReport, reports_dir: Path) -> tuple[Path, Path]:
    reports_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    timestamped = reports_dir / f"validation_{stamp}.json"
    latest = reports_dir / "validation_latest.json"
    payload = json.dumps(report.to_dict(), indent=2, ensure_ascii=True)
    timestamped.write_text(payload + "\n", encoding="utf-8")
    latest.write_text(payload + "\n", encoding="utf-8")
    return timestamped, latest


def format_report(report: ValidationReport) -> str:
    lines: list[str] = []
    lines.append("Coverage")
    lines.append(f"{'indicator':34s} {'rows':>8s} {'ctry':>5s} {'from':>5s} {'to':>5s} {'to_n':>5s}  source")
    for row in report.coverage:
        lines.append(
            f"{row.indicator_id:34s} {row.observations:8,d} {row.countries:5d} "
            f"{(row.first_year if row.first_year is not None else '-'):>5} "
            f"{(row.latest_year if row.latest_year is not None else '-'):>5} "
            f"{(row.latest_year_countries if row.latest_year_countries is not None else '-'):>5}  "
            f"{row.source_id}"
        )

    lines.append("")
    lines.append("Checks")
    for check in report.checks:
        if check.status == "pass":
            continue
        lines.append(f"  [{check.status.upper()}] {check.name}: {check.detail}")

    lines.append("")
    lines.append(
        f"Validation {'PASSED' if report.ok else 'FAILED'} - {len(report.passed)} passed, "
        f"{len(report.warnings)} warnings, {len(report.failures)} failures "
        f"(current year {report.current_year})"
    )
    return "\n".join(lines)
