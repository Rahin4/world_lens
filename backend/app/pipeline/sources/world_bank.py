"""World Bank Open Data client and parsers.

Endpoints (no API key, CC BY 4.0):
  https://api.worldbank.org/v2/country
  https://api.worldbank.org/v2/country/all/indicator/{code}

The country list doubles as the master country dimension: entries whose region is
"Aggregates" (World, EU, income groups, ...) are flagged ``is_aggregate`` and are
never stored as observations.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.catalogue import IndicatorDef, SourceRef
from app.pipeline.http import FetchError, HttpClient, RawSnapshot, RawStore, loads_json

SOURCE_ID = "world_bank_wdi"
COUNTRIES_URL = "https://api.worldbank.org/v2/country"
INDICATOR_URL = "https://api.worldbank.org/v2/country/all/indicator/{code}"
PER_PAGE = 20_000
COUNTRY_PER_PAGE = 400


class WorldBankError(RuntimeError):
    """The World Bank API returned an error payload or an unexpected shape."""


@dataclass(frozen=True)
class CountryRow:
    iso3: str
    iso2: str | None
    name: str
    region: str | None
    income_level: str | None
    is_aggregate: bool
    capital: str | None
    lat: float | None
    lon: float | None


@dataclass(frozen=True)
class ParsedObservations:
    observations: list[tuple[str, int, float]]  # (iso3, year, value)
    rows_received: int
    skipped_unknown_country: int
    skipped_missing: int


def _to_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def parse_error_payload(payload: Any) -> str | None:
    """Return a readable message when the API answered with an error object."""
    if not isinstance(payload, dict):
        return None
    message = payload.get("message")
    if isinstance(message, list):
        parts = []
        for item in message:
            if isinstance(item, dict):
                parts.append(str(item.get("value") or item.get("key") or item))
            else:
                parts.append(str(item))
        return "; ".join(parts) or json.dumps(payload)[:300]
    return str(message or payload)[:300]


def parse_countries(payload: Any) -> list[CountryRow]:
    error = parse_error_payload(payload)
    if error:
        raise WorldBankError(error)
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise WorldBankError("unexpected World Bank country payload shape")

    countries: list[CountryRow] = []
    seen: set[str] = set()
    for raw in payload[1]:
        if not isinstance(raw, dict):
            continue
        iso3 = str(raw.get("id") or "").strip().upper()
        if not iso3 or iso3 in seen:
            continue
        region_raw = raw.get("region") or {}
        region_id = str(region_raw.get("id") or "").strip().upper()
        region_value = str(region_raw.get("value") or "").strip()
        is_aggregate = region_id == "NA" or region_value.lower() == "aggregates"
        income_value = str((raw.get("incomeLevel") or {}).get("value") or "").strip()
        income = income_value or None
        if is_aggregate or (income or "").lower() == "aggregate":
            income = None
        countries.append(
            CountryRow(
                iso3=iso3,
                iso2=str(raw.get("iso2Code") or "").strip() or None,
                name=str(raw.get("name") or iso3).strip(),
                region=None if is_aggregate else (region_value or None),
                income_level=income,
                is_aggregate=is_aggregate,
                capital=str(raw.get("capitalCity") or "").strip() or None,
                lat=_to_float(raw.get("latitude")),
                lon=_to_float(raw.get("longitude")),
            )
        )
        seen.add(iso3)
    return countries


def parse_indicator_payload(payload: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    error = parse_error_payload(payload)
    if error:
        raise WorldBankError(error)
    if not isinstance(payload, list) or len(payload) < 2:
        raise WorldBankError("unexpected World Bank indicator payload shape")
    meta = payload[0] if isinstance(payload[0], dict) else {}
    rows = payload[1] if isinstance(payload[1], list) else []
    return rows, meta


def rows_to_observations(
    rows: list[dict[str, Any]],
    valid_iso3: set[str],
    *,
    min_year: int,
    max_year: int,
) -> ParsedObservations:
    """Normalise raw World Bank indicator rows.

    Rows for aggregates/unknown economies, missing values, and years outside the
    requested window are dropped and counted. Duplicate (iso3, year) rows keep the
    last value.
    """
    values: dict[tuple[str, int], float] = {}
    received = 0
    skipped_unknown = 0
    skipped_missing = 0
    for row in rows:
        received += 1
        iso3 = str(row.get("countryiso3code") or "").strip().upper()
        if iso3 not in valid_iso3:
            skipped_unknown += 1
            continue
        value = _to_float(row.get("value"))
        if value is None:
            skipped_missing += 1
            continue
        try:
            year = int(str(row.get("date") or "").strip()[:4])
        except ValueError:
            skipped_missing += 1
            continue
        if not (min_year <= year <= max_year):
            skipped_missing += 1
            continue
        values[(iso3, year)] = value
    observations = [(iso3, year, value) for (iso3, year), value in sorted(values.items())]
    return ParsedObservations(
        observations=observations,
        rows_received=received,
        skipped_unknown_country=skipped_unknown,
        skipped_missing=skipped_missing,
    )


def _decode(content: bytes, context: str) -> Any:
    return loads_json(content, context=context)


def fetch_countries(
    client: HttpClient, store: RawStore, *, offline: bool
) -> tuple[list[CountryRow], RawSnapshot]:
    if offline:
        snapshot = store.latest(SOURCE_ID, "countries", "json")
        payload = _decode(snapshot.path.read_bytes(), str(snapshot.path))
        return parse_countries(payload), snapshot

    all_rows: list[Any] = []
    meta: dict[str, Any] = {}
    page = 1
    while True:
        response = client.get(
            COUNTRIES_URL, params={"format": "json", "per_page": COUNTRY_PER_PAGE, "page": page}
        )
        payload = _decode(response.content, COUNTRIES_URL)
        error = parse_error_payload(payload)
        if error:
            raise WorldBankError(error)
        if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
            raise WorldBankError("unexpected World Bank country payload shape")
        meta = payload[0] if isinstance(payload[0], dict) else {}
        all_rows.extend(payload[1])
        total_pages = int(meta.get("pages") or 1)
        if page >= total_pages:
            break
        page += 1

    merged = [meta, all_rows]
    snapshot = store.save(
        SOURCE_ID, "countries", json.dumps(merged, ensure_ascii=False).encode("utf-8"), "json"
    )
    return parse_countries(merged), snapshot


def fetch_indicator(
    client: HttpClient,
    store: RawStore,
    indicator: IndicatorDef,
    ref: SourceRef,
    *,
    valid_iso3: set[str],
    start_year: int,
    end_year: int,
    offline: bool,
) -> tuple[ParsedObservations, RawSnapshot]:
    if not ref.code:
        raise WorldBankError(f"indicator '{indicator.id}' has no World Bank code")

    if offline:
        snapshot = store.latest(SOURCE_ID, indicator.id, "json")
        payload = _decode(snapshot.path.read_bytes(), str(snapshot.path))
    else:
        url = INDICATOR_URL.format(code=ref.code)
        all_rows: list[dict[str, Any]] = []
        meta: dict[str, Any] = {}
        page = 1
        while True:
            params = {
                "format": "json",
                "per_page": PER_PAGE,
                "date": f"{start_year}:{end_year}",
                "page": page,
            }
            response = client.get(url, params=params)
            payload = _decode(response.content, url)
            rows, meta = parse_indicator_payload(payload)
            all_rows.extend(rows)
            total_pages = int(meta.get("pages") or 1)
            if page >= total_pages:
                break
            page += 1

        merged = [meta, all_rows]
        snapshot = store.save(
            SOURCE_ID,
            indicator.id,
            json.dumps(merged, ensure_ascii=False).encode("utf-8"),
            "json",
        )
        payload = merged

    rows, _meta = parse_indicator_payload(payload)
    parsed = rows_to_observations(rows, valid_iso3, min_year=start_year, max_year=end_year)
    return parsed, snapshot


def raw_snapshot_path(snapshot: RawSnapshot) -> Path:
    return snapshot.path
