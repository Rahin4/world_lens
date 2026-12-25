"""Parser tests for the World Bank and OWID sources."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.pipeline.http import FetchError, RawSnapshot
from app.pipeline.sources import owid, world_bank


def test_world_bank_parse_countries_flags_aggregates():
    payload = [
        {"page": 1, "pages": 1, "total": 2},
        [
            {
                "id": "USA",
                "iso2Code": "US",
                "name": "United States",
                "region": {"id": "NAC", "value": "North America"},
                "incomeLevel": {"id": "HIC", "value": "High income"},
                "capitalCity": "Washington D.C.",
                "latitude": "38.0",
                "longitude": "-97.0",
            },
            {
                "id": "WLD",
                "iso2Code": "1W",
                "name": "World",
                "region": {"id": "NA", "value": "Aggregates"},
                "incomeLevel": {"id": "NA", "value": ""},
            },
        ],
    ]
    rows = world_bank.parse_countries(payload)
    assert [r.iso3 for r in rows] == ["USA", "WLD"]
    assert rows[0].is_aggregate is False
    assert rows[0].region == "North America"
    assert rows[0].lat == 38.0
    assert rows[1].is_aggregate is True
    assert rows[1].region is None


def test_world_bank_rows_to_observations_drops_missing_and_aggregates():
    rows = [
        {"countryiso3code": "USA", "date": "2023", "value": 100.0},
        {"countryiso3code": "WLD", "date": "2023", "value": 999.0},
        {"countryiso3code": "FRA", "date": "2023", "value": None},
        {"countryiso3code": "FRA", "date": "2022", "value": 50.0},
        {"countryiso3code": "DEU", "date": "1800", "value": 1.0},
        {"countryiso3code": "DEU", "date": "2023", "value": "not a number"},
    ]
    parsed = world_bank.rows_to_observations(rows, {"USA", "FRA", "DEU"}, min_year=1960, max_year=2026)
    assert parsed.rows_received == 6
    assert parsed.observations == [("FRA", 2022, 50.0), ("USA", 2023, 100.0)]
    assert parsed.skipped_unknown_country == 1
    assert parsed.skipped_missing == 3


def test_world_bank_error_payload_raises():
    payload = [{"message": [{"id": "120", "key": "Invalid value", "value": "The indicator was not found"}]}]
    with pytest.raises(world_bank.WorldBankError):
        world_bank.parse_countries(payload)


OWID_CSV = """country,iso_code,year,primary_energy_consumption,renewables_share_elec
World,OWID_WRL,2023,1000,30
United States,USA,2023,100,20
United States,USA,2022,90,18
France,FRA,2023,50,25
France,FRA,2022,,
Nowhere,,2023,10,5
"""


def test_owid_parse_dataset_filters_non_iso_and_missing(catalogue):
    source = catalogue.source("owid_energy")
    indicators = [catalogue.indicator("renewables_share_elec")]
    # Add a second mapped indicator that uses the same CSV columns.
    snapshot = RawSnapshot(path=Path("memory.csv"), from_cache=True)
    dataset = owid.parse_dataset(
        source,
        indicators,
        OWID_CSV.replace("renewables_share_elec", "renewables_share_elec"),
        snapshot=snapshot,
        max_year=2026,
    )
    assert dataset.rows_scanned == 6
    assert dataset.skipped_rows == 2  # World aggregate + blank iso_code
    assert dataset.discovered_countries == {"USA": "United States", "FRA": "France"}
    assert dataset.observations["renewables_share_elec"] == [
        ("FRA", 2023, 25.0),
        ("USA", 2022, 18.0),
        ("USA", 2023, 20.0),
    ]


def test_owid_parse_dataset_missing_column_raises(catalogue):
    source = catalogue.source("owid_co2")
    indicators = [catalogue.indicator("co2_per_capita")]
    snapshot = RawSnapshot(path=Path("memory.csv"), from_cache=True)
    with pytest.raises(owid.OwidError, match="missing from CSV"):
        owid.parse_dataset(source, indicators, OWID_CSV, snapshot=snapshot, max_year=2026)


def test_raw_store_rejects_unsafe_segments(tmp_path):
    from app.pipeline.http import RawStore

    store = RawStore(tmp_path)
    with pytest.raises(ValueError):
        store.latest("../evil", "x", "csv")
    with pytest.raises(FetchError):
        store.latest("world_bank_wdi", "absent", "json")
