"""API tests against a small temporary warehouse."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.pipeline import warehouse as wh
from app.pipeline.sources.world_bank import CountryRow


@pytest.fixture()
def client(tmp_path: Path, monkeypatch, catalogue):
    monkeypatch.setenv("ORBICHRON_DATA_DIR", str(tmp_path))
    db_path = tmp_path / "warehouse" / "orbichron.duckdb"
    con = wh.connect(db_path)
    wh.init_schema(con)
    wh.sync_catalogue(con, catalogue)
    countries = [
        CountryRow("USA", "US", "United States", "North America", "High income", False, "Washington", 38.0, -97.0),
        CountryRow("FRA", "FR", "France", "Europe & Central Asia", "High income", False, "Paris", 46.0, 2.0),
        CountryRow(
            "DEU", "DE", "Germany", "Europe & Central Asia", "High income", False, "Berlin", 51.0, 10.0
        ),
        CountryRow("WLD", "1W", "World", None, None, True, None, None, None),
    ]
    wh.upsert_countries(con, countries)
    wh.insert_discovered_countries(con, {"TWN": "Taiwan"})

    wb = "world_bank_wdi"
    wh.upsert_observations(con, "gdp_nominal_usd", wb, [
        ("USA", 2022, 1000.0), ("USA", 2023, 1100.0), ("FRA", 2023, 300.0), ("DEU", 2023, 400.0),
        ("TWN", 2023, 50.0),
    ])
    wh.upsert_observations(con, "exports_usd", wb, [("USA", 2023, 200.0), ("FRA", 2023, 80.0)])
    wh.upsert_observations(con, "imports_usd", wb, [("USA", 2023, 300.0), ("FRA", 2023, 70.0)])
    wh.upsert_observations(con, "population", wb, [
        ("USA", 2022, 330.0), ("USA", 2023, 335.0), ("FRA", 2023, 68.0), ("DEU", 2023, 84.0),
    ])
    wh.compute_derived(con, catalogue)
    con.close()
    return TestClient(app)


def test_catalog_indicators(client):
    response = client.get("/api/v1/catalog/indicators")
    assert response.status_code == 200
    body = response.json()
    assert len(body["indicators"]) == 105
    by_id = {item["id"]: item for item in body["indicators"]}
    gdp = by_id["gdp_nominal_usd"]
    assert gdp["unit"] == "current US$"
    assert gdp["source"]["id"] == "world_bank_wdi"
    assert gdp["source"]["license"] == "CC BY 4.0"
    assert gdp["years"] == [2022, 2023]
    assert gdp["default_year"] == 2023
    assert gdp["countries"] == 4
    assert {t["id"] for t in body["topics"]} == {"gdp", "inflation", "trade", "energy", "context", "health", "poverty", "jobs_education"}

    filtered = client.get("/api/v1/catalog/indicators", params={"topic": "inflation"}).json()
    assert [i["id"] for i in filtered["indicators"]] == ["inflation_cpi_pct"]


def test_catalog_countries_and_sources(client):
    countries = client.get("/api/v1/catalog/countries").json()["countries"]
    codes = {c["iso3"] for c in countries}
    assert codes == {"USA", "FRA", "DEU", "TWN"}
    assert "WLD" not in codes
    sources = client.get("/api/v1/catalog/sources").json()["sources"]
    assert {s["id"] for s in sources} == {"world_bank_wdi", "owid_energy", "owid_co2"}
    assert all(s["attribution_text"] for s in sources)


def test_map_default_year_and_ranks(client):
    body = client.get("/api/v1/map/gdp_nominal_usd").json()
    assert body["year"] == 2023
    assert body["stats"] == {"min": 50.0, "max": 1100.0, "median": 350.0, "count": 4}
    assert [(v["iso3"], v["rank"]) for v in body["values"]] == [
        ("USA", 1), ("DEU", 2), ("FRA", 3), ("TWN", 4)
    ]
    year_2022 = client.get("/api/v1/map/gdp_nominal_usd", params={"year": 2022}).json()
    assert [v["iso3"] for v in year_2022["values"]] == ["USA"]
    missing = client.get("/api/v1/map/gdp_nominal_usd", params={"year": 2020}).json()
    assert missing["values"] == []
    assert missing["stats"]["count"] == 0
    assert client.get("/api/v1/map/not_an_indicator").status_code == 404


def test_series_and_median(client):
    body = client.get("/api/v1/series/gdp_nominal_usd", params={"countries": "usa,FRA"}).json()
    assert [s["iso3"] for s in body["series"]] == ["USA", "FRA"]
    assert body["series"][0]["points"] == [[2022, 1000.0], [2023, 1100.0]]
    assert body["series"][1]["points"] == [[2023, 300.0]]
    bounded = client.get("/api/v1/series/gdp_nominal_usd", params={"countries": "USA", "start": 2023}).json()
    assert bounded["series"][0]["points"] == [[2023, 1100.0]]
    assert client.get("/api/v1/series/gdp_nominal_usd").status_code == 422
    median = client.get("/api/v1/series/gdp_nominal_usd/median").json()
    assert median["points"] == [[2022, 1000.0], [2023, 350.0]]


def test_country_profile(client):
    body = client.get("/api/v1/countries/usa").json()
    assert body["country"]["name"] == "United States"
    by_id = {item["id"]: item for item in body["indicators"]}
    gdp = by_id["gdp_nominal_usd"]
    assert gdp["latest"]["year"] == 2023
    assert gdp["latest"]["value"] == 1100.0
    assert gdp["latest"]["rank_desc"] == 1
    assert gdp["latest"]["peers"] == 4
    assert gdp["latest"]["change"] == 100.0
    assert gdp["latest"]["change_pct"] == 10.0
    assert gdp["points"] == [[2022, 1000.0], [2023, 1100.0]]
    # Derived trade balance: exports - imports = -100.
    assert by_id["trade_balance_usd"]["latest"]["value"] == -100.0
    # No data for this country in other indicators.
    assert by_id["population_growth_pct"]["latest"] is None
    assert client.get("/api/v1/countries/XXX").status_code == 404
    assert client.get("/api/v1/countries/WLD").status_code == 404


def test_compare(client):
    body = client.get(
        "/api/v1/compare",
        params={"countries": "USA,FRA", "indicators": "gdp_nominal_usd,population"},
    ).json()
    assert [c["iso3"] for c in body["countries"]] == ["USA", "FRA"]
    rows = {(r["indicator_id"], r["iso3"]): r for r in body["rows"]}
    assert rows[("gdp_nominal_usd", "USA")]["value"] == 1100.0
    assert rows[("gdp_nominal_usd", "USA")]["rank_desc"] == 1
    assert rows[("gdp_nominal_usd", "FRA")]["rank_desc"] == 3
    assert rows[("population", "USA")]["value"] == 335.0
    assert rows[("population", "FRA")]["value"] == 68.0
    series = {(s["indicator_id"], s["iso3"]): s["points"] for s in body["series"]}
    assert series[("gdp_nominal_usd", "USA")] == [[2022, 1000.0], [2023, 1100.0]]
    too_many = client.get(
        "/api/v1/compare", params={"countries": "A,B,C,D,E,F", "indicators": "population"}
    )
    assert too_many.status_code == 422


def test_compare_groups(client):
    body = client.get(
        "/api/v1/compare/groups", params={"indicator": "gdp_nominal_usd", "group_by": "region"}
    ).json()
    assert body["year"] == 2023
    assert body["group_by"] == "region"
    by_group = {g["group"]: g for g in body["groups"]}
    # FRA and DEU share a region: median of 300 and 400 is 350.
    europe = by_group["Europe & Central Asia"]
    assert europe["value"] == 350.0
    assert europe["count"] == 2
    assert europe["points"] == [[2023, 350.0]]
    assert by_group["North America"]["value"] == 1100.0
    assert by_group["Not classified"]["value"] == 50.0
    assert body["groups"][0]["group"] == "North America"
    income = client.get(
        "/api/v1/compare/groups", params={"indicator": "gdp_nominal_usd", "group_by": "income"}
    ).json()
    assert {g["group"] for g in income["groups"]} == {"High income", "Not classified"}
    assert client.get("/api/v1/compare/groups", params={"indicator": "nope"}).status_code == 404
    assert (
        client.get(
            "/api/v1/compare/groups", params={"indicator": "gdp_nominal_usd", "group_by": "topic"}
        ).status_code
        == 422
    )


def test_rankings_and_search(client):
    body = client.get("/api/v1/rankings/gdp_nominal_usd", params={"limit": 2}).json()
    assert [(r["iso3"], r["rank"]) for r in body["rows"]] == [("USA", 1), ("DEU", 2)]
    assert body["total_countries"] == 4
    asc = client.get("/api/v1/rankings/gdp_nominal_usd", params={"order": "asc", "limit": 1}).json()
    assert asc["rows"][0]["iso3"] == "TWN"
    found = client.get("/api/v1/search", params={"q": "gdp"}).json()
    assert any(i["id"] == "gdp_nominal_usd" for i in found["indicators"])
    country_hits = client.get("/api/v1/search", params={"q": "fran"}).json()
    assert [c["iso3"] for c in country_hits["countries"]] == ["FRA"]


def test_download_csv_json_parquet(client):
    csv_response = client.get(
        "/api/v1/download", params={"indicators": "gdp_nominal_usd", "countries": "USA"}
    )
    assert csv_response.status_code == 200
    assert csv_response.headers["content-type"].startswith("text/csv")
    assert "orbichron_gdp_nominal_usd_usa_first-latest.csv" in csv_response.headers["content-disposition"]
    lines = csv_response.text.strip().splitlines()
    assert lines[0].startswith("indicator_id,indicator_name,unit,iso3,country,year,value,source_id")
    assert "World Bank" in lines[1]  # attribution text is present
    assert len(lines) == 3

    json_response = client.get(
        "/api/v1/download",
        params={"indicators": "gdp_nominal_usd", "format": "json", "start": 2023, "end": 2023},
    )
    rows = json.loads(json_response.content)
    assert len(rows) == 4
    assert rows[0]["license"] == "CC BY 4.0"

    parquet_response = client.get(
        "/api/v1/download", params={"indicators": "gdp_nominal_usd", "format": "parquet"}
    )
    assert parquet_response.status_code == 200
    assert parquet_response.content[:4] == b"PAR1"

    bad = client.get("/api/v1/download", params={"indicators": "nope"})
    assert bad.status_code == 422
    bad_format = client.get("/api/v1/download", params={"indicators": "gdp_nominal_usd", "format": "xml"})
    assert bad_format.status_code == 422


def test_health(client):
    body = client.get("/api/v1/health").json()
    assert body["status"] == "ok"
    assert body["counts"]["indicators"] == 105
    assert body["counts"]["economies"] == 4
