# 🌍 WorldLens

<p align="center">
  <img src="frontend/public/logo.svg" width="110" alt="WorldLens logo"/>
</p>

<p align="center"><b>Play with the data. See the world change.</b></p>

<p align="center">
  Open economic, energy, climate, health and poverty data for ~235 economies —<br/>
  as interactive maps, rankings and trends <b>you can actually read</b>.
</p>

<p align="center">
  <a href="https://worldlens-37m.pages.dev/"><img src="https://img.shields.io/badge/Live%20site-worldlens--37m.pages.dev-blue?style=for-the-badge" alt="Live site"/></a>
  <a href="#-data-sources--licenses"><img src="https://img.shields.io/badge/Data-CC%20BY%204.0-lightgrey?style=for-the-badge" alt="CC BY 4.0"/></a>
  <a href="#-quick-start"><img src="https://img.shields.io/badge/Run%20locally-2-minutes-success?style=for-the-badge" alt="Quick start"/></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Indicators-105-0ea5e9?style=for-the-badge" alt="105 indicators"/>
  <img src="https://img.shields.io/badge/Observations-876k-14b8a6?style=for-the-badge" alt="876k observations"/>
  <img src="https://img.shields.io/badge/Economies-~235-22c55e?style=for-the-badge" alt="~235 economies"/>
  <img src="https://img.shields.io/badge/Topics-8-f59e0b?style=for-the-badge" alt="8 topics"/>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61dafb?logo=react&style=flat-square" alt="React 19"/>
  <img src="https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&style=flat-square" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/FastAPI-latest-009688?logo=fastapi&style=flat-square" alt="FastAPI"/>
  <img src="https://img.shields.io/badge/Python-3.13-3776ab?logo=python&style=flat-square" alt="Python 3.13"/>
  <img src="https://img.shields.io/badge/DuckDB-warehouse-fff176?logo=duckdb&style=flat-square" alt="DuckDB"/>
  <img src="https://img.shields.io/badge/Plotly-4-3f51b5?logo=plotly&style=flat-square" alt="Plotly"/>
  <img src="https://img.shields.io/badge/Vite-8-646cff?logo=vite&style=flat-square" alt="Vite"/>
</p>

<p align="center"><img src="docs/assets/explore.png" width="860" alt="WorldLens Explore page — world map, indicator picker and playback controls"/></p>

---

## 📑 Contents

- [🎯 Why WorldLens exists](#-why-worldlens-exists)
- [🏆 Goals](#-goals)
- [✨ Features — what each page does](#-features--what-each-page-does)
- [📖 How to use it](#-how-to-use-it)
- [🗂️ What data you get (105 indicators, 8 topics)](#-what-data-you-get-105-indicators-8-topics)
- [🛠️ Tech stack](#️-tech-stack)
- [🏗️ Architecture](#️-architecture)
- [🧩 Component map](#-component-map)
- [🔌 API reference](#-api-reference)
- [📊 Data sources & licenses](#-data-sources--licenses)
- [🚀 Quick start](#-quick-start)
- [☁️ Deploy for free](#️-deploy-for-free)
- [🧪 Testing](#-testing)
- [🤝 Contributing & citation](#-contributing--citation)
- [❓ FAQ](#-faq)

---

## 🎯 Why WorldLens exists

The world's most important numbers — GDP, poverty, emissions, life expectancy — are published by the World Bank and Our World in Data as giant spreadsheets and API dumps. That data is public, but almost nobody can *feel* it:

- A CSV with 200 columns tells you nothing at a glance.
- "GDP per capita, 1990–2024" is abstract until you watch it move.
- Students, journalists and curious citizens deserve better than downloads.

**WorldLens exists to fix that.** It takes the same open data and turns it into a playground:

> Pick any indicator. Press **Play**. Watch decades move across the map. Drag, zoom, click a country, and ask *"what happened here, and why?"*

The motive is simple: **data you can play with is data you remember.** A war, a crisis, a recovery, an energy transition — you see all of it happen on the map, year by year, before you ever read a table.

And because trust matters, every number keeps its source and license attached. Grey on the map means *"no data that year"* — never zero.

## 🏆 Goals

| Goal | How WorldLens achieves it |
|---|---|
| 🎮 Make global data explorable, not downloadable | Interactive map + Play button as the front door, tables behind it |
| 🌍 Cover the whole story, not one topic | 105 indicators: economy, trade, energy, climate, health, poverty, education, digital |
| 🔎 Answer "who's on top?" instantly | Rankings + Top-10 bars for every indicator and year |
| 📈 Show change over time, not snapshots | Trend charts with the world median as context |
| 🧭 Help people compare fairly | Side-by-side country comparison, region/income group medians |
| 🛡️ Keep data honest | Catalogue declares units and valid bounds; validation must pass (0 failures) on every sync |
| 📚 Be reusable by everyone | Free REST API + CSV/JSON/XLSX/Parquet downloads, always with license |
| ⚡ Feel instant, even on phones | Deferred charts, gzip + immutable caching, 50 m labelled map geometry, ref-based drag/zoom |
| 🆓 Cost nothing to run | Free-tier deployment: Cloudflare Workers + Render + Backblaze B2 (see [DEPLOY.md](DEPLOY.md)) |

**Non-goals:** forecasting, causal claims, or replacing official statistics. WorldLens *presents* open data clearly; the sources remain the World Bank and Our World in Data.

## ✨ Features — what each page does

### 🗺️ Explore — the playground (`/`)
- **Hero** with the WorldLens logo and the site's motive in one line.
- **Indicator picker** (below the hero): searchable dropdown with all 105 indicators grouped by topic, keyboard navigation, and popular quick-picks — GDP per capita, Population, CO₂ per capita, Renewables share, Inflation.
- **Play controls**: press Play and the year slider animates; drag to scrub any year. Linear/log scale toggle for skewed data.
- **World map**: HD 50 m outlines with readable country and ocean labels; drag to move, use + / − to zoom (zoom-out stops at the first view); pick a region map (World, Africa, Asia, Europe, North America, South America, Oceania) to see that region over time; tap a country for its numbers.
- **Top 10 economies** bars and a full **rankings table** (with change vs last year).
- **Trend chart**: picked countries vs the world median over time.
- **Numbers guide**: a plain-English explainer of K, M, B, US$, intl. $ (PPP), %, per capita, TWh, t CO₂, CPI… so no symbol is a mystery.

### ⚖️ Compare (`/compare`)
- Put up to several countries side by side across indicators: bar chart, trend lines, scatter plot.
- **Group comparison**: median per World Bank region or income group, by year.

### 🏳️ Country profile (`/country/{ISO3}`)
- Every indicator for one country: latest value, history sparkline, rank.

### 📚 Data library (`/library`)
- Browse the catalogue by topic; **download** CSV, JSON, XLSX or Parquet for any selection — source and license included in every file.

### 🔎 Search, Sources, Contact
- Header **search** jumps to any country or indicator.
- **Sources & about** (`/sources`): licenses, method, limits, citation.
- **Contact** (`/contact`): email and GitHub.

## 📖 How to use it

1. **Choose an indicator** — click the picker under the hero, type to search (e.g. "electricity", "poverty"), arrow keys + Enter, or tap a Popular chip.
2. **Press Play** — watch the map animate through the years; pause and drag the year slider to scrub.
3. **Explore the map** — drag to move, use + and − to zoom, pick a region map, then **click any country** to see its value, rank and neighbours.
4. **Read with context** — switch Linear/Log if one country dwarfs the rest; open the **numbers guide** if a symbol ($K, PPP, t CO₂…) is unfamiliar.
5. **Go deeper** — scroll to Top 10 + rankings for the leaderboard, the trend chart for the long view, then jump to **Compare** or a **country profile**.
6. **Take the data** — Data library → pick indicators/countries → download CSV/JSON/XLSX/Parquet with license attached.
7. **Use the API** — same data as JSON for your own app/notebook (see [API reference](#-api-reference)).

> 💡 **Tip:** URLs carry the state (indicator, year, countries). Share a link and friends land on exactly your view.

## 🗂️ What data you get (105 indicators, 8 topics)

| Topic | Indicators | Examples |
|---|---|---|
| 💰 GDP & incomes | 12 | GDP (US$), GDP per capita, GDP PPP per capita, GDP growth |
| 📈 Prices | 1 | Inflation (CPI, %) |
| 🌐 Trade | 17 | Trade % GDP, trade balance, exports/imports of goods & services, FDI |
| ⚡ Energy & climate | 29 | CO₂ per capita, renewables share, electricity mix, clean-fuels access |
| 🧭 Context | 16 | Population, urban share, land area, age structure |
| ❤️ Health & life | 14 | Life expectancy, infant & maternal mortality, doctors/beds, immunization, health spending |
| 🧑‍🤝‍🧑 Poverty & inequality | 5 | Poverty at $2.15/$3.65/$6.85 a day, Gini, bottom-20% income share |
| 💼 Jobs, education & digital | 11 | Unemployment, female employment, literacy, internet & mobile subscriptions, broadband |

Every indicator declares its **unit, valid range and coverage** in [`backend/catalogue/catalogue.yaml`](backend/catalogue/catalogue.yaml) — the single source of truth for the whole pipeline.

## 🛠️ Tech stack

| Layer | Tech | Why |
|---|---|---|
| Frontend | **React 19 + TypeScript + Vite 8** | Fast dev, strict types, instant HMR |
| Routing / data | **React Router 7**, **TanStack Query 5** | URL-as-state, caching, retries |
| Charts | **Plotly.js 4** (geo + cartesian bundles, lazy-loaded) | Choropleth map, bars, lines, scatter — GPU-smooth pan/zoom |
| Styling | Hand-written CSS design system | Aurora gradients, glass cards, neon dark theme, mobile-first |
| Backend | **Python 3.13 + FastAPI + Pydantic 2** | Typed, async-ready REST API with auto-docs at `/docs` |
| Warehouse | **DuckDB** (embedded, read-only at runtime) | ~955k observations in one ~99 MB file (~12 MB gzip for transfer); zero-ops analytics SQL |
| Pipeline | **httpx** fetchers + validation | World Bank WDI API + OWID Grapher CSVs, bounds/coverage checks |
| Catalogue | **YAML** (`catalogue.yaml`) | Human-readable contract: indicator id → upstream code, unit, bounds |
| Deploy | **Cloudflare Pages/Workers + API edge cache Worker + Render + Backblaze B2** (free tier) | [Live site](https://worldlens-37m.pages.dev/) · [API](https://world-lens-api.neede.workers.dev/api/v1/catalog/indicators) · [DEPLOY.md](DEPLOY.md); all URLs live in [`site.config.json`](site.config.json) |

## 🏗️ Architecture

```
┌───────────────────────────── Frontend (Cloudflare Pages / Workers) ───────────────────┐
│  Explore ── Compare ── Country ── Library ── Sources ── Contact                       │
│  MapChart (Plotly geo) · BarChart · LineChart · ScatterChart · Dropdown · Logo        │
└───────────────────────────────────────┬────────────────────────────────────────────────┘
                                        │  fetch /api/v1…  (site.config.json)
┌───────────────────────────────────────▼──── API edge cache (Cloudflare Worker) ────────┐
│  api-proxy/worker.js: Cache API (1 h fresh, stale-while-revalidate) · CORS · cron ping │
└───────────────────────────────────────┬────────────────────────────────────────────────┘
                                        │  origin fetch only on cache miss/refresh
┌───────────────────────────────────────▼──── Backend (Render Free / local) ─────────────┐
│  FastAPI: routes.py (13 endpoints) → services/queries.py → DuckDB (read-only)          │
│  main.py: gzip pre-compression · immutable asset caching · CORS · SPA fallback         │
└───────────────────────────────────────┬────────────────────────────────────────────────┘
                                        ▲  python -m app.pipeline sync
┌───────────────────────────────────────┴──── Pipeline (local, on demand) ───────────────┐
│  World Bank WDI API · Our World in Data (Energy, CO₂) → warehouse.py → validate.py     │
│  catalogue.yaml = source of truth (105 indicators, bounds, licenses)                   │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

Flow of one request: `ExplorePage → client.ts → GET /api/v1/map/{id} → routes.py → queries.py → DuckDB → JSON → Plotly`.

## 🧩 Component map

### Frontend — `frontend/src/`
| File | Role |
|---|---|
| `pages/ExplorePage.tsx` | Hero, picker, Play/year controls, map, Top 10, rankings, trend, numbers guide |
| `pages/ComparePage.tsx` | Multi-country & group comparison (bars, lines, scatter) |
| `pages/CountryPage.tsx` | Single-country profile with sparklines |
| `pages/LibraryPage.tsx` | Topic browser + downloads (CSV/JSON/XLSX/Parquet) |
| `pages/SourcesPage.tsx` · `ContactPage.tsx` | Licenses/method/citation · contact info |
| `components/MapChart.tsx` | Choropleth with ref-based pan/zoom (lag-free), +/−/⌂ buttons, touch pan |
| `components/LineChart.tsx` · `BarChart.tsx` · `ScatterChart.tsx` | Lazy Plotly charts |
| `components/IndicatorSelect.tsx` · `Dropdown.tsx` · `MultiPicker.tsx` | Searchable grouped pickers with keyboard support |
| `components/Logo.tsx` | Universal lens-over-globe logo — header, footer, hero, favicon |
| `components/Layout.tsx` | Glass nav-card header + gradient footer, active-page pills |
| `components/SearchBox.tsx` · `ExportPanel.tsx` · `Attribution.tsx` · `Status.tsx` | Header search · chart export · license notes · loading/error states |
| `api/client.ts` | Typed API client; production API base comes from `site.config.json` (dev uses the Vite proxy) |
| `components/Icons.tsx` | Shared inline SVG icons (theme, play/pause, map zoom, footer links) |
| `lib/mapRegions.ts` · `mapGeo.ts` | Fixed region map views · country label anchors and sizes from the 50 m geometry |
| `lib/theme.ts` · `theme-context.tsx` · `format.ts` · `hooks.ts` · `defer.ts` | Chart and map colours/dark-neon tokens · K/M/B formatting · URL state · deferred below-fold loading |

### Backend — `backend/app/`
| File | Role |
|---|---|
| `main.py` | App factory: gzip pre-compression, immutable caching, CORS, frontend serving |
| `api/routes.py` · `api/deps.py` | 13 endpoints · cached read-only DuckDB connection + catalogue cache |
| `services/queries.py` · `downloads.py` | Parameter-bound read queries · CSV/JSON/XLSX/Parquet generation |
| `catalogue.py` · `config.py` | YAML catalogue loading/validation · env-overridable settings |
| `bootstrap.py` | Free-deploy helper: downloads the warehouse if missing (GitHub release first, B2 backup; raw DuckDB or gzip, auto-detected) |
| `pipeline/sync.py` · `warehouse.py` · `validate.py` · `schema.sql` | Sync orchestration · DuckDB schema/upserts/derived metrics · quality gates |
| `pipeline/sources/world_bank.py` · `owid.py` | World Bank WDI client · Our World in Data Grapher client |
| `catalogue/catalogue.yaml` | **Source of truth:** 105 indicators, 8 topics, units, bounds, licenses |

## 🔌 API reference

Base: `/api/v1` — interactive docs at `/docs` when running locally. Live example: `GET /api/v1/map/gdp_per_capita_usd`

| Endpoint | Returns |
|---|---|
| `GET /catalog/indicators?topic=` | All indicators (+ coverage, default year) |
| `GET /catalog/countries` · `GET /catalog/sources` | Country list · sources & licenses |
| `GET /map/{indicator}?year=` | Map values for one year |
| `GET /series/{indicator}?countries=` · `/series/{indicator}/median` | Country series · world-median series |
| `GET /rankings/{indicator}?year=&limit=` | Ranked table with year change |
| `GET /countries/{iso3}` | Full country profile |
| `GET /compare?countries=&indicators=` · `/compare/groups?group_by=region\|income` | Side-by-side rows · group medians |
| `GET /search?q=` | Country + indicator search |
| `GET /download?indicators=&countries=&format=csv\|json\|xlsx\|parquet` | Download with license header |
| `GET /health` · root `/api/health` | `{"status":"ok"}` |

## 📊 Data sources & licenses

All data is **open data under CC BY 4.0** — free to use with attribution.

| Source | What it provides | Links |
|---|---|---|
| **World Bank — World Development Indicators (WDI)** | GDP, trade, inflation, health, poverty, jobs, education, context (~80 of 105 indicators) | [data.worldbank.org](https://data.worldbank.org/) · [License](https://datacatalog.worldbank.org/public-licenses) |
| **Our World in Data — Energy** | Energy consumption/production, electricity mix, renewables | [Dataset (GitHub)](https://github.com/owid/energy-data) · [Licenses](https://docs.owid.io/projects/etl/licenses/) |
| **Our World in Data — CO₂ & GHG Emissions** | CO₂ (incl. land-use), methane, total GHG, temperature change | [Dataset (GitHub)](https://github.com/owid/co2-data) · [Licenses](https://docs.owid.io/projects/etl/licenses/) |

Underlying upstream credits: Energy Institute Statistical Review of World Energy, Ember, Global Carbon Project. Every download and chart carries its source + license; see the in-app [Sources page](https://worldlens-37m.pages.dev/sources).

## 🚀 Quick start

**Prerequisites:** Python 3.13+, Node 20+, [uv](https://docs.astral.sh/uv/) (or pip).

```powershell
# 1) Backend
cd backend
uv sync
python -m app.pipeline sync          # fetch World Bank + OWID -> DuckDB warehouse
uv run uvicorn app.main:app --port 8000

# 2) Frontend (new terminal)
cd frontend
npm install
npm run dev                          # http://127.0.0.1:5173  (proxies /api -> :8000)
```

Or open `http://127.0.0.1:8000` — FastAPI serves the built frontend + API on one port after `npm run build`.

**Refresh data anytime:** `python -m app.pipeline sync` · **Validate:** `python -m app.pipeline validate` · **Status:** `python -m app.pipeline status`

## ☁️ Deploy for free

Live deployment: **site** <https://worldlens-37m.pages.dev/> · **API edge cache** <https://world-lens-api.neede.workers.dev> · **origin API** <https://world-lens.onrender.com> (`/api/health`).

All public URLs are in **[`site.config.json`](site.config.json)**. The frontend build, the backend CORS list and the API Worker config read that file, so URLs cannot drift between files. `node scripts/sync-config.mjs` regenerates `api-proxy/wrangler.jsonc`.

Full checklist in [**DEPLOY.md**](DEPLOY.md):

1. **Frontend → Cloudflare Pages / Workers (static assets)** — auto-deploys from `Rahin4/world_lens` using `wrangler.jsonc` (`frontend/dist`, SPA fallback); the API origin, OG tags, `robots.txt`, `sitemap.xml` are generated from `site.config.json` at build time, and `frontend/public/_headers` sets long-lived asset caching
2. **API edge cache → Cloudflare Worker (`api-proxy/`)** — caches `/api/v1` answers in the nearest Cloudflare region (fresh 1 hour, stale copy served while refreshing) and pings `/api/health` every 5 minutes to keep Render awake
3. **Backend → Render Free** — reads `render.yaml`, and downloads the gzip warehouse (≈12 MB) from the GitHub release on boot; Backblaze B2 is only a backup source
4. **Database → GitHub release `warehouse`** — `worldlens.duckdb.gz` (~12 MB, no egress cap); B2 still holds a private backup of the same gzip file

Docker alternative: `Dockerfile` + `docker-compose.yml` (mount warehouse at `/data`).

## 🧪 Testing

```powershell
cd backend
uv run pytest        # 27 tests: API, catalogue, warehouse
uv run ruff check .  # lint
cd ../frontend
npm run build        # tsc typecheck + production build
```

Validation gate: every sync ends with `app.pipeline validate` — bounds, coverage and duplicate checks must pass with **0 failures** before data is served.

## 🤝 Contributing & citation

Issues and PRs welcome on [GitHub](https://github.com/Rahin4/world_lens). To add an indicator: add it to `catalogue.yaml` (upstream code, unit, bounds), run `python -m app.pipeline sync`, then `validate` — the catalogue is the contract.

**Cite WorldLens as:** *WorldLens — open economic, energy, climate, health and poverty data from the World Bank (WDI) and Our World in Data, CC BY 4.0. <https://worldlens-37m.pages.dev/>*

## ❓ FAQ

**Is the data free to reuse?** Yes — CC BY 4.0 with attribution to the World Bank / Our World in Data (included in every download).

**Why is grey different from zero?** Grey = no observation that year (often survey-based poverty/Gini data). Zero is a real measured zero.

**Why did the first visit after a while take ~1 minute before?** The free backend sleeps when idle. A Cloudflare cron ping in the API Worker now keeps it awake every 5 minutes, and the API edge cache answers repeat data requests from the nearest Cloudflare region. Locally it's instant.

**Can I run everything on one port?** Yes — `npm run build`, then FastAPI serves frontend + API together (that's the local default).

**How fresh is the data?** As fresh as the last `python -m app.pipeline sync` — World Bank WDI and OWID are refreshed upstream continuously; re-sync anytime.

---

<p align="center">
  <b>🌍 WorldLens</b> · Play with the data. See the world change.<br/>
  <sub>A product of Need Systems · <a href="https://rahin4.github.io/">rahin4.github.io</a> · <a href="https://github.com/Rahin4/world_lens">GitHub</a> · Code MIT · Data CC BY 4.0</sub>
</p>
