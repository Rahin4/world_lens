"""Command line interface for the WorldLens open-data pipeline.

Usage (from the ``backend`` directory):
    python -m app.pipeline sync [--source all|world_bank|owid|derived] [--offline] [--skip-validate]
    python -m app.pipeline validate
    python -m app.pipeline status
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence

import duckdb

from app.catalogue import CatalogueError, load_catalogue
from app.config import load_settings
from app.pipeline import warehouse as wh
from app.pipeline.sync import SOURCE_CHOICES, run_sync
from app.pipeline.validate import format_report, run_validation, write_report


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.pipeline",
        description="WorldLens open-data ingestion pipeline (World Bank + Our World in Data -> DuckDB).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sync = sub.add_parser("sync", help="fetch upstream data, update the DuckDB warehouse, and validate")
    sync.add_argument(
        "--source",
        choices=SOURCE_CHOICES,
        default="all",
        help="which group to ingest (default: all)",
    )
    sync.add_argument(
        "--offline",
        action="store_true",
        help="replay the latest cached raw snapshots instead of calling the network",
    )
    sync.add_argument("--skip-validate", action="store_true", help="skip validation after syncing")
    sub.add_parser("validate", help="run data-quality checks against the existing warehouse")
    sub.add_parser("status", help="show warehouse coverage and recent ingest runs")
    return parser


def _cmd_sync(args: argparse.Namespace) -> int:
    settings = load_settings()
    try:
        catalogue = load_catalogue(settings.catalogue_path)
    except CatalogueError as exc:
        print(f"Catalogue error: {exc}", file=sys.stderr)
        return 2
    outcome = run_sync(
        settings,
        catalogue=catalogue,
        source=args.source,
        offline=args.offline,
        validate=not args.skip_validate,
        stream=sys.stdout,
    )
    return outcome.exit_code


def _cmd_validate(_args: argparse.Namespace) -> int:
    settings = load_settings()
    try:
        catalogue = load_catalogue(settings.catalogue_path)
    except CatalogueError as exc:
        print(f"Catalogue error: {exc}", file=sys.stderr)
        return 2
    if not settings.warehouse_path.exists():
        print("Warehouse not found. Run `python -m app.pipeline sync` first.", file=sys.stderr)
        return 2
    try:
        con = wh.connect(settings.warehouse_path, read_only=True)
        try:
            report = run_validation(con, catalogue)
        finally:
            con.close()
    except duckdb.Error as exc:
        print(f"Warehouse error: {exc}", file=sys.stderr)
        return 2
    report_paths = write_report(report, settings.reports_dir)
    print(format_report(report))
    print(f"\nReport written to {report_paths[1]}")
    return 0 if report.ok else 1


def _cmd_status(_args: argparse.Namespace) -> int:
    settings = load_settings()
    if not settings.warehouse_path.exists():
        print("Warehouse not found. Run `python -m app.pipeline sync` first.", file=sys.stderr)
        return 1
    con = wh.connect(settings.warehouse_path, read_only=True)
    try:
        size_mb = settings.warehouse_path.stat().st_size / (1024 * 1024)
        print(f"Warehouse: {settings.warehouse_path} ({size_mb:.1f} MB)")

        country_rows = con.execute("SELECT is_aggregate, COUNT(*) FROM dim_country GROUP BY is_aggregate").fetchall()
        counts = {bool(flag): int(n) for flag, n in country_rows}
        indicator_count = con.execute("SELECT COUNT(*) FROM dim_indicator").fetchone()[0]
        fact_count = con.execute("SELECT COUNT(*) FROM fact_observation").fetchone()[0]
        print(
            f"Countries: {counts.get(False, 0)} economies + {counts.get(True, 0)} aggregates; "
            f"indicators: {indicator_count}; observations: {fact_count:,d}"
        )

        print("")
        print(
            f"{'indicator':34s} {'topic':9s} {'rows':>8s} {'ctry':>5s} {'from':>5s} {'to':>5s} {'to_n':>5s}  source"
        )
        rows = con.execute(
            """
            SELECT indicator_id, topic, COALESCE(observations, 0), COALESCE(countries, 0),
                   first_year, latest_year, latest_year_countries, source_id
            FROM v_indicator_overview ORDER BY display_order
            """
        ).fetchall()
        for indicator_id, topic, observations, countries, first_year, latest_year, latest_n, source_id in rows:
            print(
                f"{indicator_id:34s} {topic:9s} {int(observations):8,d} {int(countries):5d} "
                f"{(first_year if first_year is not None else '-'):>5} "
                f"{(latest_year if latest_year is not None else '-'):>5} "
                f"{(latest_n if latest_n is not None else '-'):>5}  {source_id}"
            )

        print("")
        print("Recent sync runs:")
        runs = con.execute(
            """
            SELECT run_id, COUNT(*) AS items,
                   SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok_items,
                   CAST(MIN(started_at) AS VARCHAR) AS started
            FROM ingest_run GROUP BY run_id ORDER BY MIN(started_at) DESC LIMIT 5
            """
        ).fetchall()
        for run_id, items, ok_items, started in runs:
            print(f"  run {run_id}  started {started}  ok {int(ok_items)}/{int(items)}")
        errors = con.execute(
            """
            SELECT indicator_id, error FROM ingest_run
            WHERE status <> 'ok' ORDER BY finished_at DESC NULLS LAST LIMIT 5
            """
        ).fetchall()
        if errors:
            print("Recent errors:")
            for indicator_id, error in errors:
                print(f"  {indicator_id or '(countries)'}: {error}")

        latest_report = settings.reports_dir / "validation_latest.json"
        if latest_report.exists():
            payload = json.loads(latest_report.read_text(encoding="utf-8"))
            summary = payload.get("summary", {})
            print("")
            print(
                f"Last validation: {'PASSED' if payload.get('ok') else 'FAILED'} at {payload.get('generated_at')} "
                f"({summary.get('passed', 0)} passed, {summary.get('warnings', 0)} warnings, "
                f"{summary.get('failures', 0)} failures)"
            )
    except duckdb.Error as exc:
        print(f"Warehouse error: {exc}", file=sys.stderr)
        return 2
    finally:
        con.close()
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.command == "sync":
        return _cmd_sync(args)
    if args.command == "validate":
        return _cmd_validate(args)
    if args.command == "status":
        return _cmd_status(args)
    parser.print_help()
    return 2
