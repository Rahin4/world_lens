"""Warehouse tests: schema, upserts, derived metrics, and validation."""

from __future__ import annotations

import pytest

from app.pipeline import warehouse as wh
from app.pipeline.validate import run_validation


@pytest.fixture()
def con():
    connection = wh.connect(":memory:")
    wh.init_schema(connection)
    yield connection
    connection.close()


def test_upsert_observations_inserts_and_updates(con, catalogue):
    wh.sync_catalogue(con, catalogue)
    n = wh.upsert_observations(con, "population", "world_bank_wdi", [("USA", 2023, 1.0), ("USA", 2022, 0.5)])
    assert n == 2
    # Same key again must update, not fail (regression test for the SQL bug in audit B1).
    n = wh.upsert_observations(con, "population", "world_bank_wdi", [("USA", 2023, 2.0)])
    assert n == 1
    rows = con.execute(
        "SELECT year, value FROM fact_observation "
        "WHERE indicator_id = 'population' AND iso3 = 'USA' ORDER BY year"
    ).fetchall()
    assert rows == [(2022, 0.5), (2023, 2.0)]
    assert con.execute("SELECT COUNT(*) FROM fact_observation").fetchone()[0] == 2


def test_upsert_observations_empty_input(con, catalogue):
    wh.sync_catalogue(con, catalogue)
    assert wh.upsert_observations(con, "population", "world_bank_wdi", []) == 0


def test_compute_derived_trade_balance(con, catalogue):
    wh.sync_catalogue(con, catalogue)
    wh.upsert_observations(con, "exports_usd", "world_bank_wdi", [("USA", 2023, 300.0), ("FRA", 2023, 120.0)])
    wh.upsert_observations(con, "imports_usd", "world_bank_wdi", [("USA", 2023, 100.0), ("FRA", 2023, 150.0)])
    result = wh.compute_derived(con, catalogue)
    assert result == {"trade_balance_usd": 2}
    rows = con.execute(
        "SELECT iso3, value FROM fact_observation WHERE indicator_id = 'trade_balance_usd' ORDER BY iso3"
    ).fetchall()
    assert rows == [("FRA", -30.0), ("USA", 200.0)]


def test_discovered_countries_are_not_overwritten(con, catalogue):
    wh.sync_catalogue(con, catalogue)
    con.execute(
        "INSERT INTO dim_country (iso3, name, is_aggregate, metadata_source) "
        "VALUES ('USA', 'United States', FALSE, 'world_bank')"
    )
    added = wh.insert_discovered_countries(con, {"USA": "Different name", "TWN": "Taiwan"})
    assert added == 1
    assert con.execute("SELECT name FROM dim_country WHERE iso3 = 'USA'").fetchone()[0] == "United States"
    assert con.execute("SELECT metadata_source FROM dim_country WHERE iso3 = 'TWN'").fetchone()[0] == "owid"


def test_validation_reports_missing_observations(con, catalogue):
    wh.sync_catalogue(con, catalogue)
    report = run_validation(con, catalogue, current_year=2026)
    assert not report.ok
    has_rows = [c for c in report.checks if c.name.endswith(":has_rows")]
    assert len(has_rows) == 105
    assert all(c.status == "fail" for c in has_rows)
