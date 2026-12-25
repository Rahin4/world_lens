"""Our World in Data CSV ingestion (Energy and CO2 datasets).

OWID publishes tidy-by-column CSV snapshots on GitHub. Each canonical indicator
maps to one column in the dataset; the whole file is fetched once and all mapped
columns are melted into long observations.
"""

from __future__ import annotations

import csv
import io
import math
import re
from dataclasses import dataclass

from app.catalogue import IndicatorDef, SourceDef
from app.pipeline.http import HttpClient, RawSnapshot, RawStore

RAW_NAME = "dataset"
ISO3_PATTERN = re.compile(r"^[A-Z]{3}$")


class OwidError(RuntimeError):
    """The OWID file is unreachable, unreadable, or missing expected columns."""


@dataclass
class OwidDataset:
    source: SourceDef
    snapshot: RawSnapshot
    rows_scanned: int
    skipped_rows: int
    observations: dict[str, list[tuple[str, int, float]]]  # indicator_id -> [(iso3, year, value)]
    discovered_countries: dict[str, str]  # iso3 -> name, for ISO3 codes found in the file


def _decode(content: bytes, context: str) -> str:
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise OwidError(f"{context}: response is not valid UTF-8: {exc}") from exc


def parse_dataset(
    source: SourceDef,
    indicators: list[IndicatorDef],
    text: str,
    *,
    snapshot: RawSnapshot,
    max_year: int,
    min_year: int = 1750,
) -> OwidDataset:
    """Melt the configured columns of an OWID CSV into long observations."""
    reader = csv.DictReader(io.StringIO(text))
    fields = set(reader.fieldnames or [])
    required = {"iso_code", "year", "country"}
    missing_required = sorted(required - fields)
    if missing_required:
        raise OwidError(f"{source.id}: CSV lacks required columns: {', '.join(missing_required)}")

    mappings: list[tuple[IndicatorDef, str]] = []
    missing_columns: list[str] = []
    for indicator in indicators:
        code = indicator.primary_ref.code
        if not code:
            raise OwidError(f"{source.id}: indicator '{indicator.id}' has no source column")
        if code not in fields:
            missing_columns.append(code)
        mappings.append((indicator, code))
    if missing_columns:
        raise OwidError(
            f"{source.id}: columns missing from CSV: {', '.join(sorted(missing_columns))}. "
            "Upstream may have renamed them; update the catalogue."
        )

    values: dict[str, dict[tuple[str, int], float]] = {ind.id: {} for ind in indicators}
    names: dict[str, str] = {}
    rows_scanned = 0
    skipped_rows = 0
    for row in reader:
        rows_scanned += 1
        iso3 = (row.get("iso_code") or "").strip().upper()
        if not ISO3_PATTERN.match(iso3):
            # Blank iso_code rows are regional aggregates; OWID_* codes are custom groupings.
            skipped_rows += 1
            continue
        try:
            year = int((row.get("year") or "").strip())
        except ValueError:
            skipped_rows += 1
            continue
        if not (min_year <= year <= max_year):
            skipped_rows += 1
            continue

        has_value = False
        for indicator, code in mappings:
            raw = (row.get(code) or "").strip()
            if not raw:
                continue
            try:
                value = float(raw)
            except ValueError as exc:
                raise OwidError(
                    f"{source.id}: non-numeric value {raw!r} in column '{code}' at {iso3} {year}"
                ) from exc
            if not math.isfinite(value):
                raise OwidError(f"{source.id}: non-finite value in column '{code}' at {iso3} {year}")
            values[indicator.id][(iso3, year)] = value
            has_value = True

        if has_value:
            names.setdefault(iso3, (row.get("country") or "").strip() or iso3)

    observations = {
        indicator_id: [(iso3, year, value) for (iso3, year), value in sorted(by_key.items())]
        for indicator_id, by_key in values.items()
    }
    return OwidDataset(
        source=source,
        snapshot=snapshot,
        rows_scanned=rows_scanned,
        skipped_rows=skipped_rows,
        observations=observations,
        discovered_countries=names,
    )


def fetch_dataset(
    client: HttpClient,
    store: RawStore,
    source: SourceDef,
    indicators: list[IndicatorDef],
    *,
    offline: bool,
    max_year: int,
    min_year: int = 1750,
) -> OwidDataset:
    if not source.data_url:
        raise OwidError(f"{source.id}: source has no data_url")
    if offline:
        snapshot = store.latest(source.id, RAW_NAME, "csv")
        content = snapshot.path.read_bytes()
    else:
        response = client.get(source.data_url)
        content = response.content
        snapshot = store.save(source.id, RAW_NAME, content, "csv")
    text = _decode(content, source.data_url)
    return parse_dataset(
        source, indicators, text, snapshot=snapshot, max_year=max_year, min_year=min_year
    )
