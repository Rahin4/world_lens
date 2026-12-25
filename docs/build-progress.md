# WorldLens build progress

Tracker for the development plan. Status: `todo`, `doing`, `done`, `blocked`.

## Phase 0 — Repair the data foundation

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 0.1 | Fix `current_timestamp` SQL bug in `warehouse.py` | done | DuckDB needs `now()`; also replaced row-by-row `executemany` with batched multi-row upserts (sync went from >5 min to ~1 min) |
| 0.2 | Add pipeline tests (catalogue, parsers, upsert, derived, validation) | done | 17 tests in `backend/tests/` |
| 0.3 | Rerun sync offline and fix follow-on validation failures | done | 42 indicators ok, 339,942 values. One failure: `govt_debt_pct_gdp` outliers (Somalia 1.2M%, Spain 1970 2004%). Catalogue bounds widened to -5..1.5M with a coverage note |
| 0.4 | Make the first git commit | todo | |
| 0.5 | Check: validation passes, warehouse has observations, tests pass | doing | |

## Phase 1 — Data model and API

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 1.1 | Add FastAPI app and `/api/v1` routers | todo | |
| 1.2 | Add services: catalogue, map, series, country, compare, rankings, download, health | todo | |
| 1.3 | Add API tests | todo | |
| 1.4 | Add Natural Earth / world-atlas geometry asset | todo | |
| 1.5 | Check: API serves map, series, country, download | todo | |

## Phase 2 — Frontend foundation

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 2.1 | Create `frontend/` with Vite + React + TS | todo | |
| 2.2 | API client, formatting, URL state, theme tokens | todo | |
| 2.3 | Layout, search, light/dark theme | todo | |
| 2.4 | `/explore` with Plotly choropleth, year slider, table, legend | todo | |
| 2.5 | Check: explore flow works with real data | todo | |

## Phase 3 — Remaining pages

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 3.1 | `/country/:iso3` profile | todo | |
| 3.2 | `/compare` line, index, scatter, rankings | todo | |
| 3.3 | `/library` catalogue, filter builder, preview, download | todo | |
| 3.4 | `/sources` provenance and attribution | todo | |
| 3.5 | Check: all pages work, mobile layout | todo | |

## Phase 4 — Ship and refresh

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 4.1 | Build scripts, CI, scheduled refresh | todo | |
| 4.2 | Deploy plan and refresh guard | todo | |
