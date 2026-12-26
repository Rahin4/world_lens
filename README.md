# WorldLens

<p align="center"><img src="frontend/public/logo.svg" width="110" alt="WorldLens logo"/></p>

<p align="center"><strong>Play with the data. See the world change.</strong></p>

Open economic, trade, energy, climate, health and poverty data for 236 economies — as an interactive map, rankings, trends and comparisons you can actually read.

**Live site:** https://worldlens-37m.pages.dev/ · **API:** https://world-lens-api.neede.workers.dev/api/v1 · **Data:** CC BY 4.0 (World Bank + Our World in Data)

---

## What you can do

- **Explore (`/`)** — pick from 105 indicators, press Play and watch decades move across the HD canvas world map. Drag to pan, pinch or scroll to zoom, choose a region (World, Africa, Asia, Europe, North America, South America, Oceania).
- **One-tap country profiles** — single-click / tap a country on the map or any chart to preview its HD profile card; double-click / double-tap opens the full profile page. Works on the map, bars, line charts and the bubble scatter.
- **World right now (`/`)** — a live overview with stat cards, % change, indexed growth, Top-10 bars, biggest movers and six insight cards for the selected indicator.
- **Compare (`/compare`)** — overlay up to 5 countries over time, cross two indicators in a bubble scatter (bubble size = population), and compare region / income-group medians. Click a country chip to remove it; Add a country searches all 236 economies.
- **Country profiles (`/country/:iso3`)** — every indicator for one country: latest value, history, rank and neighbours.
- **Data library (`/library`)** — browse the catalogue by topic and download CSV, JSON, XLSX or Parquet with source + licence attached.
- **Numbers guide** — plain-English explanations of K/M/B, US$, PPP, %, per capita, TWh, t CO₂, CPI and more, right on the Explore page.
- **Export** — download any chart as a Full HD 1920×1080 JPEG, or print the page to PDF.

Grey on the map means *no data that year* — never zero.

## Highlights

| | |
|---|---|
| Indicators | 105 across 8 topics: GDP, inflation, trade, energy, context, health, poverty, jobs/education/digital |
| Data | ~955k observations · 236 economies · World Bank WDI + Our World in Data |
| Map | Custom canvas renderer, 50 m borders, full device-pixel-ratio (pin-sharp on HD phones), viewport-culled redraws |
| Charts | Lightweight hand-built SVG (no chart library) — bars, lines, bubble scatter, overview |
| Mobile | Big full-bleed map, page scrolls when swiping on the map, bottom-sheet country card, 44px tap targets |
| Zoom reliability | Aspect-correct pinch/drag zoom; viewport culling uses the actually-shown lon/lat area (countries no longer vanish on mobile zoom) |
| Performance | Edge-cached API (country profiles ~30ms cached), near-viewport chart loading, idle geometry preload, service-worker cache |
| Security | CSP + security headers, anchored CORS (look-alike origins blocked), parameterized SQL, `npm audit` clean |

## Tech stack

- **Frontend:** React 19 + TypeScript + Vite, TanStack Query, lightweight SVG charts, canvas map
- **Backend:** FastAPI + DuckDB warehouse (Python 3.13)
- **Edge:** Cloudflare Pages (site) + Cloudflare Worker API cache/proxy
- **Origin API hosting:** Render free tier, kept awake by the Worker cron; warehouse on Backblaze B2 / GitHub release

## Architecture

```
Visitor ──► Cloudflare Pages (frontend) ──► Cloudflare Worker (edge cache, CORS, 1h refresh)
                                              └─► Render origin API (FastAPI + DuckDB)
Data ──► World Bank WDI + Our World in Data ──► pipeline sync ──► DuckDB warehouse ──► API
```

All public URLs live in [`site.config.json`](site.config.json); the frontend build, backend CORS and Worker config are generated from it (`scripts/sync-config.mjs`).

## Repository layout

| Path | What it is |
|---|---|
| `frontend/src/pages/` | Explore, Compare, Country profile, Library, Sources, Contact |
| `frontend/src/components/` | Canvas map (`MapChart.tsx`), SVG charts, export panel, layout, search |
| `frontend/src/lib/` | Formatting (units, ticks, axis titles), themes, hooks, deferred loading |
| `frontend/public/geo/` | `countries-50m.json` map geometry (~1.4 MB) |
| `backend/app/` | FastAPI app, API routes, DuckDB queries, downloads |
| `backend/app/pipeline/` | Sync from World Bank / OWID, warehouse, validation |
| `backend/app/catalogue/catalogue.yaml` | Source of truth: 105 indicators, units, bounds, licences |
| `api-proxy/` | Cloudflare Worker: edge cache + CORS + keep-alive cron |
| `site.config.json` | Live site/API URLs used by every deploy target |

## API reference

Base: `/api/v1` — live example: `GET /api/v1/map/gdp_per_capita_usd`. Interactive docs at `/docs` when running locally.

| Endpoint | Returns |
|---|---|
| `GET /catalog/indicators?topic=` | All indicators (+ coverage, default year) |
| `GET /catalog/countries` · `GET /catalog/sources` | Country list · sources & licences |
| `GET /map/{indicator}?year=` | Map values for one year |
| `GET /series/{indicator}?countries=` · `/series/{indicator}/median` | Country series · world-median series |
| `GET /rankings/{indicator}?year=&limit=` | Ranked table with year change |
| `GET /countries/{iso3}` | Full country profile |
| `GET /compare?countries=&indicators=` · `/compare/groups?group_by=region\|income` | Side-by-side rows · group medians |
| `GET /search?q=` | Country + indicator search |
| `GET /download?indicators=&countries=&format=csv\|json\|xlsx\|parquet` | Download with licence header |
| `GET /health` · `/api/health` | `{"status":"ok"}` + data counts |

## Quick start (local)

Prerequisites: Python 3.13+, Node 20+, uv (or pip).

```powershell
# 1) Backend
cd backend
uv sync
python -m app.pipeline sync          # fetch World Bank + OWID -> DuckDB warehouse
uv run uvicorn app.main:app --port 8000

# 2) Frontend (new terminal)
cd frontend
npm install
npm run dev                          # http://127.0.0.1:5173 (proxies /api -> :8000)
```

Refresh data: `python -m app.pipeline sync` · Validate: `python -m app.pipeline validate` · Status: `python -m app.pipeline status`

## Deploy (free tier)

- **Site:** Cloudflare Pages auto-deploys `frontend/` on push to `main`.
- **API origin:** Render auto-deploys `backend/` on push to `main`. The Worker cron pings `/api/health` every 5 minutes so the free instance stays awake.
- **API edge proxy (manual, after Worker/config changes):** from the repo root run `npx wrangler deploy --config api-proxy/wrangler.jsonc`.
- After any deploy that changes asset hashing, hard-refresh once on mobile to drop the old cached bundle (current cache headers are 1h + stale-while-revalidate, with automatic chunk-recovery reload).

## Data sources & licences

All data is open data under **CC BY 4.0** with attribution.

| Source | Provides |
|---|---|
| World Bank — World Development Indicators | GDP, trade, inflation, health, poverty, jobs, education, context |
| Our World in Data — Energy | Consumption/production, electricity mix, renewables |
| Our World in Data — CO2 & GHG | CO2 (incl. land use), methane, total GHG, temperature change |

Every chart and download carries its source and licence. See the in-app [Sources page](https://worldlens-37m.pages.dev/sources).

## Testing & audits

- Live smoke checks: routes, API endpoints, security headers, CORS (including evil look-alike origins), injection probes, and bundle contents.
- `npm audit` — 0 vulnerabilities.
- Build: `npm --prefix frontend run build` (TypeScript + Vite must pass clean).

## Notes for contributors

- Single-click selects, double-click opens — this rule applies to the map, bars, line charts and scatter. Double-tap window is 400 ms.
- The canvas map must stay clamped to its region base view; countries are tested in lon/lat degrees (hit-test) — never mix degrees with projected coordinates.
- Mobile: vertical swipe on the map scrolls the page (`touch-action: pan-y`); the country card is a CSS-docked bottom sheet under 760px — JS must not set a tap-point transform there.
- Zoom/pan must use ONE units-per-pixel scale (the renderer's fit scale); scaling lon and lat independently makes pinch drift and drop countries.
- Viewport culling must test against the actually-shown area derived from the render transform — the raw view rect is smaller than the shown area on tall canvases, which made countries disappear on mobile zoom (fixed in `344e141`).
- Missing values always render as “No data”, never 0; grey on the map means no data.


## Recent fixes

- **Mobile zoom country disappearance (fixed):** aspect-correct zoom/pan plus culling against the actually-shown area — countries no longer vanish when pinching on phones.
- **Invisible map (Tier 1 regression, fixed):** culling compared degree bboxes to projected coords; now culls in degrees with the coastline pass restored.
- **Overlapping chart text (fixed):** adaptive legend columns with truncated names, capped bar label columns, adaptive scatter/overview margins.
- **Whole-site audit:** legacy coarse-pointer touch rules neutralized, security headers deduped, dead Plotly code removed.

---

WorldLens presents open data clearly; it does not forecast or make causal claims. Sources remain the World Bank and Our World in Data.

