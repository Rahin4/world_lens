# WorldLens website plan

> Superseded by the WorldLens Development Plan (Dec 2026): FastAPI + DuckDB read API, React + Plotly,
> routes `/`, `/country/:iso3`, `/compare`, `/library`, `/sources`. This file is kept as the earlier
> audit-stage proposal (static JSON export + ECharts). See `docs/build-progress.md` for what was built.

## Goal

A public, read-only site that lets a visitor explore 42 economic, trade, energy, and climate indicators for about 235 economies. The visitor can pick an indicator, see a world map, a ranked table, and a time trend, and open a page for any country.

## Assumptions

- Audience: general public, students, journalists, analysts. No login, no editing, no uploads.
- The catalogue in `backend/catalogue/catalogue.yaml` is the source of truth for names, units, topics, decimals, descriptions, and attribution.
- Data is annual and can lag by up to 3 years. The site states the year for every value.
- All sources need CC BY 4.0 attribution on every view that shows data.

## Recommended approach

**Static export + static frontend.** An export script in the backend reads DuckDB and writes compact JSON files. A Vite + React + TypeScript single-page app reads those files. No API server is needed at runtime.

Why this approach:

- The dataset is small: 42 indicators × about 200 economies × about 60 years. A JSON file per indicator keeps each file small and lets the browser load only what it shows.
- The backend stays simple. DuckDB is read at build time only. There is no server to secure or keep alive.
- The site can be hosted on any static host, with a cheap refresh when new data arrives.
- The export script can run the validation report too, so the site shows the data status and a timestamp.

If live querying becomes a requirement later, add a small read-only API (for example, FastAPI with DuckDB in read-only mode). The JSON shapes below stay the same.

Proposed stack: Vite, React, TypeScript, ECharts for charts and maps, plain CSS with design tokens. Keep the dependency list short.

## Data contract (files the export writes)

```
web/public/data/
  manifest.json                 # topics, indicators, sources, generated_at, validation summary
  countries.json                # iso3, iso2, name, region, income_level, capital, lat, lon
  indicators/{indicator_id}.json  # meta + latest year + series per iso3
  status.json                   # validation checks summary, optional
```

Example `indicators/gdp_per_capita_usd.json`:

```json
{
  "id": "gdp_per_capita_usd",
  "name": "GDP per capita (current US$)",
  "short_name": "GDP per capita",
  "topic": "gdp",
  "unit": "current US$ per person",
  "decimals": 0,
  "description": "...",
  "coverage_note": null,
  "higher_is_better": null,
  "source": { "id": "world_bank_wdi", "name": "...", "license": "CC BY 4.0", "attribution": "..." },
  "first_year": 1960,
  "latest_year": 2024,
  "default_year": 2023,
  "years": [2024, 2023, 2022],
  "series": { "DEU": [[1960, 17400], [1961, 19500]], "FRA": [[1960, 13500]] }
}
```

Notes:

- Keep only non-aggregate economies. Aggregates are already excluded from `fact_observation`.
- `default_year` is the newest year where at least 60% of the indicator's economies have a value (the same rule validation uses). Each row in the UI shows that country's own latest year when the selected year is empty.
- Round values to the catalogue `decimals` during export to cut file size.
- OWID-only economies with no coordinates (see audit B4) stay in tables and country pages, but the map marks them as "not shown on map" or the site omits them from the map with a note.

## Pages and features

### 1. Home (`/`)

- One-line description of the site and the data refresh date.
- Search box for an indicator or a country.
- Five topic cards (GDP, Inflation, Trade, Energy, Context) with the indicator count.
- A few featured indicators with a small world map or top-5 list.
- Footer with source links and license text.

### 2. Explore an indicator (`/explore/:indicatorId`)

- Title, description, unit, source attribution, and year selector.
- World map: choropleth by country for the selected year. Sequential palette; no red/green-only meaning.
- Ranked table: all economies with data, with rank and value. Sortable by value and by name. Click a row to open the country page. Show "no data for this year" clearly.
- Time trend: world median and, when countries are selected, their lines.
- Coverage note when `coverage_note` is set, for example for government debt.
- A short "about this indicator" block: source code, first and latest year, number of economies.

### 3. Country profile (`/country/:iso3`)

- Name, region, income group, capital.
- Latest value and a sparkline for every indicator in the catalogue, grouped by topic.
- Each value shows its own year.
- Link back to the same indicator on the map.

### 4. Compare (`/compare/:indicatorId?countries=DEU,FRA`)

- Up to 3 or 4 countries on one indicator.
- A line chart, a small table of the latest values, and a note on the year.

### 5. Sources and method (`/sources`)

- The three sources, licenses, links, and attribution text from the catalogue.
- How values are normalized, why aggregates are excluded, and the data refresh process.

### 6. Data status (`/status`)

- Last validation result: passed, warnings, failures, and the generated time.
- A table of indicators with latest year and number of economies.

## Cross-cutting requirements

- **URL state.** Choose the indicator, year, and compare list in the URL so views can be shared with a link.
- **Formatting.** Use `decimals` and `unit` from the catalogue. Use compact forms for large US dollar amounts (for example, $1.2T) and full values on hover.
- **Missing data.** Every view handles "no value for this year" without breaking the map or the table.
- **Attribution.** Put the source name and attribution on every chart and table heading, plus the full text on `/sources`.
- **Accessibility.** Keyboard-usable controls, visible focus, text labels with units, a table alternative for each map, and a palette that works for color-blind users.
- **Performance.** Lazy-load indicator JSON. Target under 200 KB of JavaScript on the first screen and a fast first chart on a laptop.
- **Mobile.** Stack the map, table, and trend in one column. Tables scroll sideways.
- **Errors.** Show a clear message when a data file fails to load.

## Phases

### Phase 0 — Repair the data foundation (before site work)

1. Fix the timestamp bug in `backend/app/pipeline/warehouse.py` (audit B1).
2. Add pipeline tests: catalogue parse, World Bank and OWID parsers, a DuckDB upsert with `ON CONFLICT`, the derived trade balance, and a validation run on a small fixture.
3. Rerun the sync and fix any follow-on validation failures.
4. Make the first git commit.
5. Done when: validation passes, the warehouse holds real observations, and tests pass.

### Phase 1 — Data export

1. Add `backend/app/web/export.py` that reads the warehouse and writes the files in the data contract above.
2. Add a command such as `python -m app.web.export --out web/public/data`.
3. Add a test for the export shapes and sizes.
4. Done when: the exported files load in a browser without errors and file sizes are measured.

### Phase 2 — Frontend foundation and one full flow

1. Create `web/` with Vite, React, and TypeScript.
2. Build the manifest, countries, and indicator loaders.
3. Build `/explore/:indicatorId` with the map, ranked table, year selector, and attribution.
4. Build `/` and `/sources`.
5. Done when: a visitor can land on the home page, pick an indicator, change the year, and open a country page, and the URL is shareable.

### Phase 3 — Country profiles, compare, and status

1. Add `/country/:iso3` and `/compare/:indicatorId`.
2. Add `/status` from the validation summary.
3. Polish mobile layout, empty states, and accessibility.
4. Done when: the four main flows work with real data on desktop and mobile.

### Phase 4 — Ship and refresh

1. Build the static site and deploy it to a static host (the plan does not pick a host yet).
2. Script the refresh: sync, validate, export, build, deploy. Stop if validation fails.
3. Show the data refresh date and status on the site.
4. Done when: the deployed site shows current data and a failed refresh cannot publish bad data.

## Open questions

1. Hosting choice and domain name.
2. Whether to show all 235 economies, or hide the small territories and `ANT` from lists.
3. Whether the site needs translated content. The plan assumes English only.
4. Whether the data should refresh on a schedule (for example monthly) or only by hand.
5. Whether a chart range default (for example, the last 30 years) is acceptable over full history.

## First next step

Do Phase 0. Without it the site has no numbers to show.
