"""Sync orchestration: fetch -> normalise -> upsert -> derive -> validate."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import TextIO

from app.catalogue import Catalogue, load_catalogue
from app.config import Settings
from app.pipeline import warehouse as wh
from app.pipeline.http import HttpClient, RawStore
from app.pipeline.sources import owid, world_bank
from app.pipeline.validate import ValidationReport, format_report, run_validation, write_report

WORLD_BANK_MIN_YEAR = 1960
OWID_MIN_YEAR = 1750
SOURCE_CHOICES = ("all", "world_bank", "owid", "derived")


def _emit(stream: TextIO | None, text: str) -> None:
    if stream is None:
        return
    try:
        stream.write(text + "\n")
    except UnicodeEncodeError:
        encoding = getattr(stream, "encoding", None) or "ascii"
        stream.write(text.encode(encoding, errors="replace").decode(encoding) + "\n")
    stream.flush()


@dataclass
class SyncStats:
    run_id: int
    ok: int = 0
    failed: int = 0
    rows_upserted: int = 0
    errors: list[str] = field(default_factory=list)
    countries: int = 0
    owid_only_countries: int = 0


@dataclass
class SyncOutcome:
    stats: SyncStats
    report: ValidationReport | None
    report_paths: tuple | None
    exit_code: int


def _record_failure(
    con,
    stats: SyncStats,
    *,
    run_id: int,
    source_id: str,
    indicator_id: str | None,
    started_at: datetime,
    exc: Exception,
    stream: TextIO | None,
    label: str,
) -> None:
    message = f"{type(exc).__name__}: {exc}"
    wh.record_ingest_run(
        con,
        run_id=run_id,
        source_id=source_id,
        indicator_id=indicator_id,
        started_at=started_at,
        finished_at=wh.utcnow(),
        status="error",
        error=message,
    )
    stats.failed += 1
    stats.errors.append(f"{label}: {message}")
    _emit(stream, f"  {label:34s} FAIL  {message}")


def _sync_countries(
    con,
    client: HttpClient,
    store: RawStore,
    *,
    run_id: int,
    offline: bool,
    stats: SyncStats,
    stream: TextIO | None,
) -> None:
    started_at = wh.utcnow()
    _emit(stream, "[world_bank_wdi] syncing country dimension")
    try:
        countries, snapshot = world_bank.fetch_countries(client, store, offline=offline)
        inserted = wh.upsert_countries(con, countries)
    except Exception as exc:
        wh.record_ingest_run(
            con,
            run_id=run_id,
            source_id=world_bank.SOURCE_ID,
            indicator_id=None,
            started_at=started_at,
            finished_at=wh.utcnow(),
            status="error",
            error=f"{type(exc).__name__}: {exc}",
        )
        raise
    aggregates = sum(1 for c in countries if c.is_aggregate)
    wh.record_ingest_run(
        con,
        run_id=run_id,
        source_id=world_bank.SOURCE_ID,
        indicator_id=None,
        started_at=started_at,
        finished_at=wh.utcnow(),
        status="ok",
        rows_received=len(countries),
        rows_upserted=inserted,
    )
    stats.countries = inserted
    origin = "cache" if snapshot.from_cache else "api"
    _emit(
        stream,
        f"  countries: {inserted} entries ({inserted - aggregates} economies, {aggregates} aggregates flagged) from {origin}",
    )


def _sync_world_bank(
    con,
    catalogue: Catalogue,
    client: HttpClient,
    store: RawStore,
    *,
    run_id: int,
    offline: bool,
    current_year: int,
    stats: SyncStats,
    stream: TextIO | None,
) -> None:
    indicators = catalogue.indicators_for_source(world_bank.SOURCE_ID)
    if not indicators:
        return
    valid_iso3 = wh.non_aggregate_iso3(con)
    _emit(stream, f"[world_bank_wdi] syncing {len(indicators)} indicators ({WORLD_BANK_MIN_YEAR}-{current_year})")
    for indicator in indicators:
        started_at = wh.utcnow()
        try:
            parsed, snapshot = world_bank.fetch_indicator(
                client,
                store,
                indicator,
                indicator.primary_ref,
                valid_iso3=valid_iso3,
                start_year=WORLD_BANK_MIN_YEAR,
                end_year=current_year,
                offline=offline,
            )
            upserted = wh.upsert_observations(con, indicator.id, world_bank.SOURCE_ID, parsed.observations)
            if upserted == 0:
                raise world_bank.WorldBankError(
                    f"no observations for code '{indicator.primary_ref.code}' "
                    "(retired indicator code or empty payload)"
                )
            wh.record_ingest_run(
                con,
                run_id=run_id,
                source_id=world_bank.SOURCE_ID,
                indicator_id=indicator.id,
                started_at=started_at,
                finished_at=wh.utcnow(),
                status="ok",
                rows_received=parsed.rows_received,
                rows_upserted=upserted,
            )
            stats.ok += 1
            stats.rows_upserted += upserted
            origin = "cache" if snapshot.from_cache else "api"
            _emit(
                stream,
                f"  {indicator.id:34s} ok    {upserted:>6,d} values "
                f"({parsed.skipped_unknown_country:,d} aggregate rows skipped, {origin})",
            )
        except Exception as exc:
            _record_failure(
                con,
                stats,
                run_id=run_id,
                source_id=world_bank.SOURCE_ID,
                indicator_id=indicator.id,
                started_at=started_at,
                exc=exc,
                stream=stream,
                label=indicator.id,
            )


def _sync_owid(
    con,
    catalogue: Catalogue,
    client: HttpClient,
    store: RawStore,
    *,
    run_id: int,
    offline: bool,
    current_year: int,
    stats: SyncStats,
    stream: TextIO | None,
) -> None:
    for source in catalogue.sources:
        if source.driver != "owid":
            continue
        indicators = catalogue.indicators_for_source(source.id)
        if not indicators:
            continue

        started_at = wh.utcnow()
        _emit(stream, f"[{source.id}] syncing {len(indicators)} columns from {source.data_url}")
        try:
            dataset = owid.fetch_dataset(
                client,
                store,
                source,
                indicators,
                offline=offline,
                max_year=current_year,
                min_year=OWID_MIN_YEAR,
            )
        except Exception as exc:
            for indicator in indicators:
                _record_failure(
                    con,
                    stats,
                    run_id=run_id,
                    source_id=source.id,
                    indicator_id=indicator.id,
                    started_at=started_at,
                    exc=exc,
                    stream=stream,
                    label=indicator.id,
                )
            continue

        added = wh.insert_discovered_countries(con, dataset.discovered_countries)
        stats.owid_only_countries += added
        _emit(
            stream,
            f"  {dataset.rows_scanned:,d} CSV rows, {dataset.skipped_rows:,d} aggregate/non-ISO rows skipped, "
            f"{added} OWID-only countries added, {len(dataset.discovered_countries)} ISO entities seen",
        )
        for indicator in indicators:
            started_i = wh.utcnow()
            try:
                observations = dataset.observations.get(indicator.id, [])
                upserted = wh.upsert_observations(con, indicator.id, source.id, observations)
                if upserted == 0:
                    raise owid.OwidError(
                        f"column '{indicator.primary_ref.code}' produced no observations"
                    )
                wh.record_ingest_run(
                    con,
                    run_id=run_id,
                    source_id=source.id,
                    indicator_id=indicator.id,
                    started_at=started_i,
                    finished_at=wh.utcnow(),
                    status="ok",
                    rows_received=len(observations),
                    rows_upserted=upserted,
                )
                stats.ok += 1
                stats.rows_upserted += upserted
                _emit(
                    stream,
                    f"  {indicator.id:34s} ok    {upserted:>6,d} values (column {indicator.primary_ref.code})",
                )
            except Exception as exc:
                _record_failure(
                    con,
                    stats,
                    run_id=run_id,
                    source_id=source.id,
                    indicator_id=indicator.id,
                    started_at=started_i,
                    exc=exc,
                    stream=stream,
                    label=indicator.id,
                )


def _sync_derived(
    con,
    catalogue: Catalogue,
    *,
    run_id: int,
    stats: SyncStats,
    stream: TextIO | None,
) -> None:
    derived = catalogue.derived_indicators()
    if not derived:
        return
    _emit(stream, f"[derived] computing {len(derived)} indicators")
    started_at = wh.utcnow()
    try:
        results = wh.compute_derived(con, catalogue)
    except Exception as exc:
        for indicator in derived:
            _record_failure(
                con,
                stats,
                run_id=run_id,
                source_id=indicator.primary_ref.source_id,
                indicator_id=indicator.id,
                started_at=started_at,
                exc=exc,
                stream=stream,
                label=indicator.id,
            )
        return

    for indicator in derived:
        started_i = wh.utcnow()
        count = results.get(indicator.id, 0)
        if count == 0:
            _record_failure(
                con,
                stats,
                run_id=run_id,
                source_id=indicator.primary_ref.source_id,
                indicator_id=indicator.id,
                started_at=started_i,
                exc=RuntimeError(
                    f"derived from {indicator.derived_from}: no matching input rows in the warehouse"
                ),
                stream=stream,
                label=indicator.id,
            )
            continue
        wh.record_ingest_run(
            con,
            run_id=run_id,
            source_id=indicator.primary_ref.source_id,
            indicator_id=indicator.id,
            started_at=started_i,
            finished_at=wh.utcnow(),
            status="ok",
            rows_received=count,
            rows_upserted=count,
        )
        stats.ok += 1
        stats.rows_upserted += count
        _emit(stream, f"  {indicator.id:34s} ok    {count:>6,d} values (derived: {indicator.derived_formula})")


def run_sync(
    settings: Settings,
    *,
    catalogue: Catalogue | None = None,
    source: str = "all",
    offline: bool = False,
    validate: bool = True,
    current_year: int | None = None,
    stream: TextIO | None = None,
    client: HttpClient | None = None,
) -> SyncOutcome:
    """Run the ingestion pipeline and return an outcome (never raises for data errors)."""
    if source not in SOURCE_CHOICES:
        raise ValueError(f"unknown source '{source}'; expected one of {', '.join(SOURCE_CHOICES)}")

    cat = catalogue if catalogue is not None else load_catalogue(settings.catalogue_path)
    year = current_year if current_year is not None else datetime.now(UTC).year
    run_id = time.time_ns() // 1_000_000
    stats = SyncStats(run_id=run_id)
    store = RawStore(settings.raw_dir)
    owns_client = client is None
    http_client = client if client is not None else HttpClient()
    mode = "offline (cached raw snapshots)" if offline else "online"

    _emit(stream, f"WorldLens sync run {run_id} - source={source}, mode={mode}, year={year}")
    con = wh.connect(settings.warehouse_path)
    report: ValidationReport | None = None
    report_paths: tuple | None = None
    exit_code = 0
    try:
        wh.init_schema(con)
        wh.sync_catalogue(con, cat)

        if source != "derived":
            try:
                _sync_countries(con, http_client, store, run_id=run_id, offline=offline, stats=stats, stream=stream)
            except Exception as exc:
                stats.errors.append(f"countries: {type(exc).__name__}: {exc}")
                _emit(stream, f"FATAL: could not sync countries: {type(exc).__name__}: {exc}")
                return SyncOutcome(stats=stats, report=None, report_paths=None, exit_code=1)

        if source in ("all", "world_bank"):
            _sync_world_bank(
                con, cat, http_client, store, run_id=run_id, offline=offline,
                current_year=year, stats=stats, stream=stream,
            )
        if source in ("all", "owid"):
            _sync_owid(
                con, cat, http_client, store, run_id=run_id, offline=offline,
                current_year=year, stats=stats, stream=stream,
            )
        if source in ("all", "derived"):
            _sync_derived(con, cat, run_id=run_id, stats=stats, stream=stream)

        if validate:
            report = run_validation(con, cat, current_year=year)
            report_paths = write_report(report, settings.reports_dir)
            _emit(stream, "")
            _emit(stream, format_report(report))

        exit_code = 0 if (stats.failed == 0 and (report is None or report.ok)) else 1
        _emit(
            stream,
            f"Sync finished: {stats.ok} indicators ok, {stats.failed} failed, "
            f"{stats.rows_upserted:,d} values written; validation "
            f"{'skipped' if report is None else ('passed' if report.ok else 'failed')}.",
        )
        if report_paths is not None:
            _emit(stream, f"Validation report: {report_paths[1]}")
        return SyncOutcome(stats=stats, report=report, report_paths=report_paths, exit_code=exit_code)
    finally:
        con.close()
        if owns_client:
            http_client.close()
