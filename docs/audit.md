# Orbichron audit — 2026-12-25

## Scope and method

- Read all backend code, the catalogue, `pyproject.toml`, `.gitignore`, the validation report, and the first sync log.
- Ran `git status`, `git log`, and the pipeline `status` command against `data/warehouse/orbichron.duckdb`.
- Checked the raw data folders and the country and indicator dimensions in the warehouse.
- No website code exists in the repository. This audit covers the data foundation the website needs, and what is missing to build it.

## Summary

The repository has a data pipeline and a catalogue. It has no website, no API, no export step, no tests, and no documentation. The first data sync failed through one pipeline bug. The warehouse has 0 observations. The site cannot be built on real data until that bug is fixed and the sync is rerun.

## What exists

| Part | State | Notes |
| --- | --- | --- |
| Git repository | Empty history | `main` has no commits. `.gitignore` and `backend/` are untracked. `data/` is ignored by git. |
| Backend pipeline | Exists | Python 3.13, uv, DuckDB, httpx, pydantic, pyyaml. Commands: `sync`, `validate`, `status`. |
| Catalogue | 42 indicators, 3 sources | Topics: energy 25, trade 7, gdp 6, context 3, inflation 1. Sources: World Bank WDI, OWID Energy, OWID CO2. All CC BY 4.0. |
| Warehouse schema | Exists | `dim_source`, `dim_country`, `dim_indicator`, `indicator_source`, `fact_observation`, `ingest_run`, two views. |
| Country dimension | 314 rows | 235 economies + 79 aggregates. 18 economies come from OWID only. |
| Raw data snapshots | Present | World Bank countries + 15 indicators, OWID Energy CSV (9 MB), OWID CO2 CSV (15 MB). An offline sync can use them. |
| Observations | 0 | `fact_observation` is empty. |
| Validation | Failed | 5 passed, 0 warnings, 43 failures. All 42 indicator checks fail on `has_rows`; `electricity_mix_sum` fails too. |
| Tests | Missing | `backend/tests/` exists but contains only an empty `fixtures/` folder. |
| API / export layer | Missing | The only reader of DuckDB is the CLI. Nothing serves data to a browser. |
| Frontend | Missing | No HTML, CSS, JS, package.json, or framework. |
| Docs | Missing | `docs/` was empty. No README. |

## Findings

### B1 — Sync writes 0 rows because of a SQL bug (blocker)

`backend/app/pipeline/warehouse.py:212` uses `current_timestamp` without parentheses:

```sql
value = EXCLUDED.value, ingested_at = current_timestamp
```

In the `ON CONFLICT DO UPDATE` clause, DuckDB reads this as a column name and fails:

```
BinderException: Table "fact_observation" does not have a column named "current_timestamp"
```

Each of the 42 indicators fails with this error. The fix is `now()` or `current_timestamp()`. The `DEFAULT current_timestamp` in `schema.sql:68` is valid and needs no change.

Evidence: `data/sync-first.log` (42 `FAIL` lines, all this error) and `data/reports/validation_latest.json`.

### B2 — Fresh data cannot reach the site without a fix and a rerun (blocker)

The raw snapshots are already on disk, so `python -m app.pipeline sync --offline` can rebuild the warehouse after the fix. Expect a real risk of follow-on validation failures on the first full load (value bounds, stale years, the electricity-share sum check). Treat those as data issues to review, not as site issues.

### B3 — No way to get data from DuckDB to a browser (blocker for the site)

There is no API and no static export. The planned site needs a build step or a server layer. DuckDB cannot be read by a browser directly.

### B4 — OWID-only economies lack map and grouping data (high)

`insert_discovered_countries` adds 18 economies with only `iso3` and `name`: AIA, ANT, ATA, BES, COK, ESH, FLK, GLP, GUF, MSR, MTQ, MYT, NIU, REU, SHN, SPM, TWN, WLF. In total, 24 non-aggregate rows have no latitude or longitude. These economies will be missing from a map, and they have no region or income group for filtering. ANT is a former entity. Taiwan is the main gap; the others are small territories. Decide whether to drop ANT, hide the rest from maps, or enrich them.

### B5 — No tests and no commits (high)

Nothing checks the parsers, upsert, derived calculation, or validation. The bug in B1 would have been caught by one upsert test. With no commits, there is no rollback point before site work starts.

### B6 — Coverage is uneven and lags by 1–3 years (medium, design constraint)

- All data is annual. Validation allows a lag of up to 3 years, so "latest" often means 2023 or 2024, not 2026.
- `govt_debt_pct_gdp` covers about 25–40 economies. `renewables_share_energy` covers about 70–80. `electricity_other_renewables_*` has a minimum of 160 countries.
- The validation code warns when the latest year has fewer than 60% of a series' countries. The site must show the latest year per country and must not rank a sparse year as if it were complete.
- `higher_is_better` is missing for many indicators (for example `renewables_share_elec` has it, `energy_consumption_twh` does not). Use it only where it is set.

### B7 — Attribution is a legal requirement for the site (medium)

All three sources use CC BY 4.0. Each page that shows a value must carry the source name and attribution text from the catalogue. A sources page is not enough on its own.

### B8 — Raw snapshots are ignored by git and the validation report is local only (low)

A fresh clone cannot rebuild data offline. That is acceptable if the site build always runs a sync first. Document the sequence.

## Conclusions

1. Fix B1 and rerun the sync before any site work. The site needs real numbers.
2. Add a small test suite around the pipeline at the same time, so B1 cannot return.
3. Make one decision on data delivery: static JSON export or a small read API. The plan recommends static export.
4. Start site work only when validation passes. Build the missing-data states into the design, because coverage is uneven.
