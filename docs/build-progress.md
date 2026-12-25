# WorldLens build progress

Tracker for the development plan (WorldLens — Development Plan, Dec 2026).
Status: `todo`, `doing`, `done`, `blocked`.

Stack as built: Python 3.13 + DuckDB + FastAPI, React 19 + Vite + TypeScript, Plotly
partial bundles (geo + cartesian), TanStack Query, plain CSS with design tokens.

## Phase 0 — Repair the data foundation

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 0.1 | Fix `current_timestamp` SQL bug in `warehouse.py` | done | DuckDB needs `now()`. Also replaced row-by-row `executemany` with batched multi-row upserts (sync went from >5 min to ~1 min) |
| 0.2 | Add pipeline tests (catalogue, parsers, upsert, derived, validation) | done | 17 pipeline tests in `backend/tests/` |
| 0.3 | Rerun sync offline and fix follow-on validation failures | done | 42 indicators ok, 339,942 values. One failure left: `govt_debt_pct_gdp` outliers (Somalia 1.2M%, Spain 1970 2004%). Catalogue bounds widened to -5..1.5M with a coverage note |
| 0.4 | Make the first git commit | done | `6c34894 Fix pipeline upsert and establish data foundation` |
| 0.5 | Check: validation passes, warehouse has observations, tests pass | done | Validation PASSED: 191 passed, 25 warnings, 0 failures. Warehouse: 235 economies + 79 aggregates, 42 indicators, 339,942 observations (37 MB) |

## Phase 1 — Data model and API

The API reads DuckDB directly in read-only mode (one connection per request). No export step is needed.

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 1.1 | Add FastAPI app and `/api/v1` routers | done | `backend/app/main.py`, `backend/app/api/routes.py`, `deps.py`; CORS for the Vite dev origin; SPA fallback when `frontend/dist` exists |
| 1.2 | Add services: catalogue, map, series, country, compare, rankings, download, health, search | done | `backend/app/services/queries.py`, `downloads.py`. Map/series/compare use parameterised SQL. Default map year = newest year with ≥60% of an indicator's economies |
| 1.3 | Add API tests | done | 9 API tests (26 total) against a temporary warehouse, including CSV/JSON/Parquet downloads |
| 1.4 | Add map geometry asset | done | Self-hosted Plotly UN TopoJSON (`world_110m.json`, `world_50m.json`) in `frontend/public/geo/`, served from `/geo/`; Plotly gets `topojsonURL: '/geo/'` so it never calls a CDN |
| 1.5 | Check: API serves map, series, country, download | done | Real warehouse: map 68 ms, country profile 79 ms, compare 113 ms, catalog 400 ms (first call). Map response 12 KB |

Endpoints: `/api/v1/catalog/{indicators,countries,sources}`, `/map/{indicator}`, `/series/{indicator}`,
`/series/{indicator}/median`, `/rankings/{indicator}`, `/countries/{iso3}`, `/compare`, `/search`,
`/download` (csv, parquet, json), `/health`. Interactive docs at `/docs`.

## Phase 2 — Frontend foundation

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 2.1 | Create `frontend/` with Vite + React + TS | done | Vite 8, React 19, TypeScript 7, React Router 7, TanStack Query 5 |
| 2.2 | API client, formatting, URL state, theme tokens | done | `src/api/client.ts`, `src/lib/{format,hooks,theme,theme-context}` |
| 2.3 | Layout, search, light/dark theme | done | Header nav, global search (indicators + countries), theme toggle stored in localStorage |
| 2.4 | `/` Explore: Plotly choropleth, year slider + Play, scale toggle, ranked table, trend | done | Map, table (sort by value/name), median trend with up to 4 countries, coverage note, attribution, CSV download |
| 2.5 | Check: explore flow works with real data | done | Checked in the local browser: map renders real 2025 GDP per capita (198 of 235 economies), URL state `?indicator=&year=&scale=&countries=` restores the view, log scale ticks correct, dark theme re-themes charts |

## Phase 3 — Remaining pages

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 3.1 | `/country/:iso3` profile | done | Header, 42 KPI cards grouped by topic, sparklines, rank, change vs previous year, CSV download for the country |
| 3.2 | `/compare` line, index, scatter, rankings | done | Up to 5 countries, index-to-100 toggle, bubble scatter (indicator A vs B, bubble = population, median lines, log axes), latest-value + rank table |
| 3.3 | `/library` catalogue, filter builder, preview, download | done | Topic chips + text filter; multi-select builder; preview first 50 rows via JSON; CSV/Parquet/JSON download links |
| 3.4 | `/sources` provenance and attribution | done | Three sources, licenses, links, attribution text, method notes, live data status (counts, validation, recent sync runs) |
| 3.5 | Check: all pages work, mobile layout | done | All pages loaded in the local browser with no console errors. Checked at a 390 x 844 viewport: Explore, Country, Compare, Library, Sources, Contact. Fixed nav wrapping (single scrollable row), search width, year controls, and wide tables (scroll inside the card) |
| 3.6 | Contact page and gradient background | done | `/contact` page: product of Need Systems, developer email rahin4464@gmail.com, GitHub link rahin4.github.io. Light and dark page backgrounds are gradients |
| 3.7 | Simplify and speed review | done | API: one cached read-only DuckDB connection with a cursor per request (map 68 -> 20 ms, country 79 -> 42 ms, catalog 400 -> 100 ms), removed unused fields (`requested_year`, `coverage_by_year`) and dead code. Frontend: shared Plotly config, shared preview fetch, hashed assets cached for a year |
| 3.9 | Library builder, trend indicators, insights, custom dropdowns | done | Library build section: searchable checkbox pickers (`MultiPicker`) for many indicators (max 50) and many countries (max 60), alphabetical order, select-all/clear, format pills and a selection summary pill. New `Dropdown` component (styled panel, search, groups, click-outside/Escape) replaces native selects on Explore, Compare and the trend pickers. Explore: Play prefetches the next years and runs at 700 ms, map fills fade, the play button has an active state, and a glossary under the map and trend charts explains the words. Trend over time: add up to 3 indicators, each in its own chart with its own unit, and pick countries from a searchable dropdown. Compare: insight cards (highest, gap, fastest change, A–B correlation), a change-over-time bar chart, and each selected country's position against the world medians under the scatter | done |
| 3.8 | More visualizations, grouping, nicer controls | done | New `/api/v1/compare/groups?indicator=&group_by=region\|income&year=` returns the median per World Bank region or income group, by year (1 new test, 27 total). New `BarChart` (lazy, cartesian bundle). Compare page: grouped comparison card (group bar chart + group median line chart, `?group=income` in URL) and selected-country bar chart next to the table. Explore page: top 10 bar chart above the full ranking table. Dropdowns now use a custom chevron and rounded borders; buttons, chips, pills, cards, nav and table rows have hover/active states. Mobile: 16 px inputs, 42 px touch targets, compact chart labels and legend spacing, Plotly toolbar hidden |
| 3.11 | Per-graph export, Full HD JPEG, print fixes, slider, speed, gradients | done | Replaced the single export card with a small export row under each graph (Explore: map, top 10 bars, trend; Compare: line, group bars, group lines, scatter, growth, country bars). JPEG export is now Full HD (1920 x 1080) and uses the page paper colour, so dark mode no longer gives transparent/black images. Checked all 9 exports end to end in light and dark mode: each gives an `image/jpeg` blob at 1920 x 1080 with the correct paper colour and chart content. PDF print: dark-mode charts now redraw in light colours for the print dialog, pickers, checkboxes and click hints are hidden, the long ranking table is cut to 25 rows with a note in print, and the blank last page is removed (Explore PDF 12 -> 3 pages, Compare 4 pages). Year slider has a gradient fill and thumb. Chart theme objects are cached so chart memos stay stable during Play. Background gradients use more colour layers in light and dark | done |
| 3.10 | Dark-mode check, export section, single trend indicator, polish | done | Checked Explore, Compare and Library in dark mode at 390 px and 1280 px: no page overflow and no console errors. Trend over time now shows one indicator at a time, chosen from a dropdown (default = map indicator). New `ExportPanel` on Explore and Compare: chart JPEG via Plotly `downloadImage` and "Save page as PDF" via print styles. Play uses SVG play/pause icons, steps every 450 ms, prefetches 3 years ahead and the year readout animates. More gradients: background blobs, card and topbar gradients, gradient primary buttons, heading and brand text, builder top bar, export card. No layout fixes were needed on the checked pages | done |

## Phase 4 — Ship and refresh

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 4.1 | CI workflow | done | `.github/workflows/ci.yml`: ruff + pytest (backend), npm build (frontend). Not run on GitHub yet |
| 4.2 | Scheduled refresh with validation guard | done | `.github/workflows/refresh.yml`: monthly + manual; sync fails -> job stops before build and artifact upload |
| 4.3 | Container files | done | `Dockerfile` (multi-stage, serves `frontend/dist` from FastAPI), `docker-compose.yml` (mounts `./data` at `/data`). Docker is not installed on this machine, so the image was not built |
| 4.4 | Deploy to a static host / server and add deploy step | todo | Needs the hosting choice and domain (open question 1). The FastAPI app serves the built SPA and API from one process |

## How to run locally

```bash
# 1. Data (from backend/)
cd backend
.venv/Scripts/python.exe -m app.pipeline sync          # online; add --offline to replay data/raw
.venv/Scripts/python.exe -m app.pipeline validate          # exits 1 on failure

# 2. API + built site on http://127.0.0.1:8000 (from frontend/, once)
cd ../frontend
npm install
npm run build
cd ../backend
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 3. Dev mode (two terminals): API on :8000, Vite on http://127.0.0.1:5173 with /api proxy
cd backend && .venv/Scripts/python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
cd frontend && npm run dev
```

Checks: `cd backend && .venv/Scripts/python.exe -m pytest` (26 tests), `.venv/Scripts/ruff.exe check app tests`
(clean), `cd frontend && npm run build` (typecheck + build: app JS 99 KB gzip, map chart 452 KB gzip lazy,
cartesian chart 450 KB gzip lazy).

## Decisions made during the build

- **Data delivery:** the API reads DuckDB read-only; no static JSON export. The earlier
  `docs/website-plan.md` proposed a static export with ECharts; the development plan (FastAPI + Plotly)
  supersedes it. Routes follow the development plan: `/`, `/country/:iso3`, `/compare`, `/library`, `/sources`.
  `/explore/:indicatorId` redirects to `/?indicator=...`.
- **Map geometry:** Plotly's UN TopoJSON with ISO-3 ids, self-hosted (not Natural Earth via world-atlas),
  because Plotly's `locationmode: 'ISO-3'` needs ISO-3 ids and this avoids any runtime CDN request.
- **Styling:** plain CSS with design tokens instead of Tailwind + shadcn; keeps the dependency list short.
- **Map colour scale:** capped at the 2nd–98th percentile; linear and log modes; grey land = no data.
- **Sparse indicators:** the default map year is the newest year with at least 60% coverage (same rule as
  the validation warning). Each value shows its own year.

## Open questions from the plan (unchanged)

1. Hosting choice and domain name (needed for Phase 4.4).
2. Whether to hide small territories and `ANT` from lists. Currently all 235 economies with data are shown.
3. Translations: English only in v1.
4. Refresh schedule: monthly CI schedule is set; adjust if needed.
5. Chart range default: full history is shown; the Compare line chart has no default window.
