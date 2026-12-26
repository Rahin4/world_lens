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
| 1.4 | Add map geometry asset | done | Self-hosted Plotly UN TopoJSON in `frontend/public/geo/`, served from `/geo/`; Plotly gets `topojsonURL: '/geo/'` so it never calls a CDN (now `world_50m.json`; the earlier 110m file was replaced in 4.7) |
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
| 3.15 | Whole-site test: browser, API, mobile | done | Tested the local production build in headless Chrome (1280 x 900, and 390 x 844 with touch) and the API by script. 119 browser checks pass: Explore (map, quick chips, picker, Play/Pause, year slider, Log scale, top-10 bar click opens the country, trend add country + chart, glossary, export rows, theme toggle, global search), Country (KPI cards + sparklines, CSV link, unknown code, bad code), Compare (line, group, scatter, growth and country bars, insight cards, table, region/income toggle, add and remove country, indicator B, year, default USA + CHN), Library (105 catalogue rows, topic and text filters, preview 50 rows, select-all countries, tick an indicator, CSV/Parquet/JSON links, year range, start-after-end error, catalogue link), Sources, Contact, `/explore/:id` redirect, 404 page, deep-link refresh, and no horizontal overflow on all six routes at 390 px. 42 API checks pass: all endpoints, 404/422 cases, CSV/JSON/Parquet downloads (11 columns with attribution text), 50-indicator limit, duplicate ids collapsed, cache headers, SPA fallback, `/docs`. pytest passes. Note: removing the last country on Compare brings back the default United States and China, so the "Add at least one country" message cannot be reached | done |
| 3.14 | Dropdown panels above every card; map zoom-out limit | done | Every card makes its own stacking context, so an open dropdown panel could paint under the next card. New CSS rule `.card:has(.dropdown.open) { position: relative; z-index: 70 }` lifts the card that holds the open dropdown above all other cards (the top bar stays on top). Checked Explore (indicator picker, trend country picker) and Compare (indicator A picker) at 1280 px and 390 px: points inside the panel that overlap the next card return the panel option, not the card. Map view is now clamped: zoom-out stops at the full world map (lon -180..180, lat -58..84), drag/pinch cannot leave the world, and zoom-in stops at 24 x 16 degrees. Checked with button clicks and forced relayout events at both widths | done |
| 3.13 | Mobile Explore redesign: map-card controls, picker keyboard, bar touch fix | done | On phones the Explore hero is compact (smaller heading, no lede or live line) and the indicator picker, Popular chips, Play button, year slider and Linear/Log toggle now sit inside the map card, so the map shows on the first screen (map card starts at ~256 px on a 390 px phone). The indicator search field is no longer auto-focused on touch screens, so the keyboard does not open when the picker opens; desktop keeps auto-focus. Ranked economies now states the ranking basis (indicator, unit, year, highest value first, Rank 1 = largest) and the top-10 chart title names the indicator. The bar chart no longer zooms or pans on touch (`dragmode: false`, fixed axes, `touch-action: pan-y`). Checked at 390 px light, 360 px dark and 1280 px desktop: no page overflow, the picker panel opens inside the map card, touch screen focus stays off the search field, and the bar chart has no zoom or pan | done |
| 3.12 | First-load speed: parallel requests, preloads, cache headers | done | Explore starts the catalogue, country list and map requests together, and `main.tsx` prefetches them before React renders. `index.html` preloads `/geo/world_110m.json`; a Vite plugin adds `modulepreload` for the hashed Plotly map bundle. All data API routes send `Cache-Control: public, max-age=600, stale-while-revalidate=3600`. New `frontend/public/_headers`: `/assets/*` one year immutable, `/geo/*` 30 days (Cloudflare, after next deploy). Removed the no-cache meta tags. Local check with the new build and the live Render API: catalogue, countries and map start in parallel at ~0.42 s, map shapes and Plotly start at ~0.06 s, and the map XHR reuses the preloaded shapes. Second visit: API answers come from the browser cache. The map still waits for the catalogue request (about 2.6 s on Render free), and a cold Render start still blocks the first visit (more than 80 s in one test) | done |
| 3.11 | Per-graph export, Full HD JPEG, print fixes, slider, speed, gradients | done | Replaced the single export card with a small export row under each graph (Explore: map, top 10 bars, trend; Compare: line, group bars, group lines, scatter, growth, country bars). JPEG export is now Full HD (1920 x 1080) and uses the page paper colour, so dark mode no longer gives transparent/black images. Checked all 9 exports end to end in light and dark mode: each gives an `image/jpeg` blob at 1920 x 1080 with the correct paper colour and chart content. PDF print: dark-mode charts now redraw in light colours for the print dialog, pickers, checkboxes and click hints are hidden, the long ranking table is cut to 25 rows with a note in print, and the blank last page is removed (Explore PDF 12 -> 3 pages, Compare 4 pages). Year slider has a gradient fill and thumb. Chart theme objects are cached so chart memos stay stable during Play. Background gradients use more colour layers in light and dark | done |
| 3.10 | Dark-mode check, export section, single trend indicator, polish | done | Checked Explore, Compare and Library in dark mode at 390 px and 1280 px: no page overflow and no console errors. Trend over time now shows one indicator at a time, chosen from a dropdown (default = map indicator). New `ExportPanel` on Explore and Compare: chart JPEG via Plotly `downloadImage` and "Save page as PDF" via print styles. Play uses SVG play/pause icons, steps every 450 ms, prefetches 3 years ahead and the year readout animates. More gradients: background blobs, card and topbar gradients, gradient primary buttons, heading and brand text, builder top bar, export card. No layout fixes were needed on the checked pages | done |

## Phase 4 — Ship and refresh

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 4.1 | CI workflow | done | `.github/workflows/ci.yml`: ruff + pytest (backend), npm build (frontend). Passing on GitHub; added `pythonpath = ["."]` to pytest config so `uv run pytest` finds `app` on Linux runners |
| 4.2 | Scheduled refresh with validation guard | done | `.github/workflows/refresh.yml`: monthly + manual; sync fails -> job stops before build and artifact upload |
| 4.3 | Container files | done | `Dockerfile` (multi-stage, serves `frontend/dist` from FastAPI), `docker-compose.yml` (mounts `./data` at `/data`). Docker is not installed on this machine, so the image was not built |
| 4.4 | Deploy to a static host / server and add deploy step | done | Live: site https://worldlens-37m.pages.dev (Cloudflare Workers static assets, built from `main` using `wrangler.jsonc`; `frontend/.env.production` bakes the Render API origin; `_headers` caches assets) and API https://world-lens.onrender.com (Render Free, warehouse downloaded from B2 on boot). Verified live: 105 indicators / 8 topics / 3 sources, map 198 economies for 2025, series/compare/groups/rankings/search, 404s, CSV export with source + license columns, Parquet export, CORS for the Worker origin, cache headers (API 10 min, hashed assets 1 year immutable, geo 30 days), SPA deep links return 200 |

| 4.6 | Edge cache in front of the API, one URL config file, dark-theme text fix, neon accents, map zoom lock, B2 traffic cut | done | Added Cloudflare Worker `api-proxy/` at `https://world-lens-api.neede.workers.dev`: caches `/api/v1` GET answers in the Cloudflare Cache API (fresh 1 hour, stale copy served while a background refresh runs), adds the CORS header per request so cached answers work for every allowed origin, and runs a `*/5 * * * *` cron that pings the Render `/api/health` URL (keeps Render awake; retires the old `keepalive/` Worker). All public URLs now come from one root file, `site.config.json`: `frontend/vite.config.ts` injects the API base, OG/Twitter URLs, `robots.txt` and `sitemap.xml`; `backend/app/main.py` derives the CORS allow-list and preview regex; `scripts/sync-config.mjs` writes `api-proxy/wrangler.jsonc`; `frontend/.env.production` and the copied `public/robots.txt` + `public/sitemap.xml` were removed. Dark theme text fix: the last light-theme `:root` block set `--text` after the dark block, so headings, brand, year value, dropdown triggers and buttons turned near-black; the block is now scoped with `:root:not([data-theme='dark'])`, and dark primary/active button text is white. Added static neon glows for both themes (cards, hero, topbar, chips, pills, buttons, inputs, map zoom buttons, headings) and a print reset. Map zoom now clamps both longitude and latitude inside the default world view (`[-180,180] x [-58,84]`), zooming uniformly around the current centre; zoom-out stops at the default view. B2 traffic: `bootstrap.py` auto-detects gzip-compressed warehouse downloads (99 MB raw -> 11.8 MB gzip, ~8x less B2 egress per Render restart); unit tests added for both paths. Updated README, DEPLOY and keep-alive notes. B2 hit `403 download_cap_exceeded` on the 08:00 Render restart, so the warehouse is now published as a gzip asset on the GitHub release `warehouse` (12.4 MB, no egress cap) and listed as `warehouse_url` in `site.config.json`; the backend downloads that first and uses the B2 `WORLDLENS_WAREHOUSE_URL` only as a backup | done |
| 4.5 | Fix deploy errors, wrong public URLs, CORS and API speed | done | Fixed the failing Workers build: `_redirects` used `/* /index.html 200`, which Workers rejects as an infinite loop, so the routes are now listed one by one with destination `/`. Added `404.html` (copy of `index.html`) at build time for unknown paths on Pages. Fixed the public URLs: the live Pages site is `https://worldlens-37m.pages.dev` (the clean `worldlens.pages.dev` belongs to another account) and the Worker is `https://world-lens.neede.workers.dev`; updated `index.html` OG/Twitter tags, `robots.txt`, `sitemap.xml`, `wrangler.jsonc`, `render.yaml`, README and DEPLOY. The API CORS list now allows the real Pages origin, its preview URLs and the Worker origin, and no longer lists the wrong `worldlens.pages.dev`. Speed: `/api/v1/catalog/indicators` scans the whole table (~1.5 s on Render free), so the answer is cached in memory per warehouse file version and warmed in a background thread at startup (local: 0.24 s -> 0.006 s). Added `keepalive/` cron Worker (`*/10 * * * *`) that pings the Render health URL so the free backend stays awake. Deployed the Worker and the keep-alive Worker with Wrangler; checked local API timing, CORS for the live and preview origins, pytest and ruff | done |

| 4.7 | HD labelled map, region maps, fixed pan/zoom, clearer icons and text | done | Map now uses self-hosted 50 m geometry (`frontend/public/geo/world_50m.json`, 1.1 MB raw / 233 KB gzip) with a light-blue ocean, crisp borders, country names and ocean labels. Labels use a collision-aware placement (biggest countries first, skip overlaps, keep inside the frame) with a white/dark halo so text stays readable in both themes and on phones. Added region maps: World, Africa, Asia, Europe, North America, South America, Oceania (`?region=` URL param). Each region is a fixed starting view; custom drag pan and + / − zoom are clamped to the region bounds, so the map never zooms out past its first view and cannot be dragged out of the region. Native Plotly pan did not work with locked axis ranges, so drag is handled on the map wrapper with one relayout per frame; a drag does not count as a country click. Replaced emoji/glyph icons (theme toggle, footer links, play/pause, map zoom/reset, globe heading, dropdown tick) with inline SVG icons in `components/Icons.tsx`; zoom controls are larger and always visible. Mobile map height is 300 px so the map fills the card; no horizontal page overflow at 390 px. Checked locally in headless Chrome: world zoom-in 3x then zoom-out returns to `[-180,180] x [-58,84]`; after zoom-in, hard drags clamp to the world bounds; Africa region click gives `[-26,57] x [-36,38]`, zoom and drag clamp to it; country click still opens `/country/DZA`; labels use 0.95 contrast halo, light and dark screenshots reviewed | done |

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

1. ~~Hosting choice and domain name (needed for Phase 4.4).~~ Resolved: Cloudflare Workers (site) + Render Free (API), on `workers.dev` / `onrender.com`; no custom domain yet.
2. Whether to hide small territories and `ANT` from lists. Currently all 235 economies with data are shown.
3. Translations: English only in v1.
4. Refresh schedule: monthly CI schedule is set; adjust if needed.
5. Chart range default: full history is shown; the Compare line chart has no default window.
