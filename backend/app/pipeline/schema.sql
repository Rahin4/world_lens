-- WorldLens DuckDB schema: a small star schema around fact_observation.
-- Observation grain: one row per indicator x country x year x source.

CREATE TABLE IF NOT EXISTS dim_source (
  source_id        VARCHAR PRIMARY KEY,
  name             VARCHAR NOT NULL,
  driver           VARCHAR NOT NULL,
  homepage         VARCHAR,
  license          VARCHAR,
  terms_url        VARCHAR,
  attribution_text VARCHAR,
  data_url         VARCHAR
);

CREATE TABLE IF NOT EXISTS dim_country (
  iso3            VARCHAR PRIMARY KEY,
  iso2            VARCHAR,
  numeric_code    VARCHAR,
  name            VARCHAR NOT NULL,
  region          VARCHAR,
  income_level    VARCHAR,
  is_aggregate    BOOLEAN NOT NULL DEFAULT FALSE,
  capital         VARCHAR,
  lat             DOUBLE,
  lon             DOUBLE,
  metadata_source VARCHAR NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_indicator (
  indicator_id     VARCHAR PRIMARY KEY,
  name             VARCHAR NOT NULL,
  short_name       VARCHAR,
  topic            VARCHAR NOT NULL,
  unit             VARCHAR NOT NULL,
  value_type       VARCHAR NOT NULL,
  decimals         INTEGER NOT NULL DEFAULT 1,
  description      VARCHAR,
  frequency        VARCHAR NOT NULL DEFAULT 'annual',
  coverage_note    VARCHAR,
  higher_is_better BOOLEAN,
  min_value        DOUBLE,
  max_value        DOUBLE,
  min_countries    INTEGER,
  max_lag_years    INTEGER,
  derived          BOOLEAN NOT NULL DEFAULT FALSE,
  derived_formula  VARCHAR,
  derived_from     VARCHAR[],
  display_order    INTEGER NOT NULL
);

-- Which upstream code feeds each canonical indicator. A canonical indicator can
-- list several sources (priority 1 = primary); v1 ships one per indicator.
CREATE TABLE IF NOT EXISTS indicator_source (
  indicator_id     VARCHAR NOT NULL,
  source_id        VARCHAR NOT NULL,
  source_code      VARCHAR,
  source_indicator VARCHAR,
  priority         INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (indicator_id, source_id)
);

CREATE TABLE IF NOT EXISTS fact_observation (
  indicator_id VARCHAR NOT NULL,
  iso3         VARCHAR NOT NULL,
  year         INTEGER NOT NULL,
  value        DOUBLE NOT NULL,
  source_id    VARCHAR NOT NULL,
  ingested_at  TIMESTAMP NOT NULL DEFAULT current_timestamp,
  PRIMARY KEY (indicator_id, iso3, year, source_id)
);

CREATE TABLE IF NOT EXISTS ingest_run (
  run_id        BIGINT NOT NULL,
  source_id     VARCHAR NOT NULL,
  indicator_id  VARCHAR,
  started_at    TIMESTAMP NOT NULL,
  finished_at   TIMESTAMP,
  status        VARCHAR NOT NULL,
  rows_received BIGINT,
  rows_upserted BIGINT,
  error         VARCHAR
);

CREATE OR REPLACE VIEW v_indicator_coverage AS
WITH latest AS (
  SELECT indicator_id, source_id, MAX(year) AS latest_year
  FROM fact_observation
  GROUP BY indicator_id, source_id
)
SELECT
  f.indicator_id,
  f.source_id,
  COUNT(*)::BIGINT AS observations,
  COUNT(DISTINCT f.iso3)::INTEGER AS countries,
  MIN(f.year)::INTEGER AS first_year,
  MAX(f.year)::INTEGER AS latest_year,
  MIN(f.value)::DOUBLE AS min_value,
  MAX(f.value)::DOUBLE AS max_value,
  COUNT(DISTINCT CASE WHEN f.year = l.latest_year THEN f.iso3 END)::INTEGER AS latest_year_countries
FROM fact_observation f
JOIN latest l
  ON l.indicator_id = f.indicator_id AND l.source_id = f.source_id
GROUP BY f.indicator_id, f.source_id;

CREATE OR REPLACE VIEW v_indicator_overview AS
SELECT
  i.indicator_id,
  i.name,
  i.topic,
  i.unit,
  i.derived,
  i.display_order,
  s.source_id,
  s.source_code,
  c.observations,
  c.countries,
  c.first_year,
  c.latest_year,
  c.latest_year_countries,
  c.min_value,
  c.max_value
FROM dim_indicator i
JOIN indicator_source s
  ON s.indicator_id = i.indicator_id AND s.priority = 1
LEFT JOIN v_indicator_coverage c
  ON c.indicator_id = i.indicator_id AND c.source_id = s.source_id;
