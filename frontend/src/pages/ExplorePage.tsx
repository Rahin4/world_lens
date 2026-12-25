import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  apiGet,
  apiUrl,
  type CatalogResponse,
  type Country,
  type MapResponse,
  type MedianResponse,
  type SeriesResponse,
} from '../api/client';
import { parseList, useMediaQuery, useQueryState } from '../lib/hooks';
import { formatValue, topicLabel } from '../lib/format';
import { SERIES_COLORS, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { Attribution } from '../components/Attribution';
import { IndicatorSelect } from '../components/IndicatorSelect';
import { ChartSkeleton, ErrorBox, Loading } from '../components/Status';
import type { LineSeries } from '../components/LineChart';

const MapChart = lazy(() => import('../components/MapChart'));
const LineChart = lazy(() => import('../components/LineChart'));

const DEFAULT_INDICATOR = 'gdp_per_capita_usd';
const MAX_TREND_COUNTRIES = 4;

type SortMode = 'value' | 'name';

export default function ExplorePage() {
  const navigate = useNavigate();
  const { params, set } = useQueryState();
  const { isDark } = useTheme();
  const narrow = useMediaQuery('(max-width: 760px)');
  const t = chartTheme(isDark);

  const indicatorId = params.get('indicator') || DEFAULT_INDICATOR;
  const yearParam = params.get('year') ? Number(params.get('year')) : undefined;
  const scale: 'linear' | 'log' = params.get('scale') === 'log' ? 'log' : 'linear';
  const trendCountries = parseList(params.get('countries'))
    .slice(0, MAX_TREND_COUNTRIES)
    .map((code) => code.toUpperCase());

  const [sortMode, setSortMode] = useState<SortMode>('value');
  const [playing, setPlaying] = useState(false);

  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => apiGet<CatalogResponse>('/catalog/indicators'),
    staleTime: 5 * 60_000,
  });
  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => apiGet<{ countries: Country[] }>('/catalog/countries'),
    staleTime: 5 * 60_000,
  });

  const catalog = catalogQuery.data;
  const indicator = catalog?.indicators.find((item) => item.id === indicatorId);
  const validIndicator = Boolean(indicator);

  const mapQuery = useQuery({
    queryKey: ['map', indicatorId, yearParam ?? null],
    queryFn: () => apiGet<MapResponse>(`/map/${indicatorId}`, { year: yearParam }),
    enabled: validIndicator,
    placeholderData: keepPreviousData,
  });
  const medianQuery = useQuery({
    queryKey: ['median', indicatorId],
    queryFn: () => apiGet<MedianResponse>(`/series/${indicatorId}/median`),
    enabled: validIndicator,
  });
  const trendQuery = useQuery({
    queryKey: ['series', indicatorId, trendCountries.join(',')],
    queryFn: () => apiGet<SeriesResponse>(`/series/${indicatorId}`, { countries: trendCountries.join(',') }),
    enabled: validIndicator && trendCountries.length > 0,
  });

  const mapData = mapQuery.data;
  const years = mapData?.years ?? [];
  const currentYear = mapData?.year;
  const yearIndex = currentYear != null ? years.indexOf(currentYear) : -1;
  const allCountries = countriesQuery.data?.countries ?? [];
  const totalEconomies = allCountries.length || 235;

  // Play animation: advance one year at a time, wrapping at the latest year.
  useEffect(() => {
    if (!playing || years.length < 2) return;
    const timer = window.setInterval(() => {
      const data = mapQuery.data;
      if (!data || data.years.length < 2) return;
      const index = data.years.indexOf(data.year);
      const next = data.years[(index + 1) % data.years.length];
      set({ year: next }, { replace: true });
    }, 900);
    return () => window.clearInterval(timer);
  }, [playing, years.length, mapQuery.data, set]);

  useEffect(() => {
    if (years.length < 2) setPlaying(false);
  }, [years.length]);

  const nameByIso = useMemo(() => new Map(allCountries.map((c) => [c.iso3, c.name])), [allCountries]);

  const rows = useMemo(() => {
    const values = mapData?.values ?? [];
    const withNames = values.map((v) => ({ ...v, name: nameByIso.get(v.iso3) ?? v.iso3 }));
    if (sortMode === 'name') return [...withNames].sort((a, b) => a.name.localeCompare(b.name));
    return withNames;
  }, [mapData, nameByIso, sortMode]);

  const trendSeries = useMemo<LineSeries[]>(() => {
    const out: LineSeries[] = [];
    if (medianQuery.data) {
      out.push({ name: 'World median', points: medianQuery.data.points, color: t.muted, dash: 'dash' });
    }
    if (trendQuery.data) {
      for (const item of trendQuery.data.series) {
        out.push({
          name: item.name,
          points: item.points,
          color: SERIES_COLORS[(out.length + 1) % SERIES_COLORS.length],
        });
      }
    }
    return out;
  }, [medianQuery.data, trendQuery.data, t.muted]);

  const canLog = (mapData?.stats.min ?? 0) > 0;
  const effectiveScale = scale === 'log' && canLog ? 'log' : 'linear';

  const changeIndicator = (nextId: string) => {
    setPlaying(false);
    set({ indicator: nextId, year: null, countries: null });
  };

  const setYear = (year: number) => set({ year }, { replace: true });

  const addTrendCountry = (iso3: string) => {
    if (!iso3 || trendCountries.includes(iso3) || trendCountries.length >= MAX_TREND_COUNTRIES) return;
    set({ countries: [...trendCountries, iso3].join(',') });
  };
  const removeTrendCountry = (iso3: string) => {
    set({ countries: trendCountries.filter((code) => code !== iso3).join(',') });
  };

  if (catalogQuery.isLoading) {
    return <Loading label="Loading indicator catalogue…" />;
  }
  if (catalogQuery.isError || !catalog) {
    return <ErrorBox message={catalogQuery.error?.message ?? 'Unknown error'} onRetry={() => catalogQuery.refetch()} />;
  }
  if (!indicator) {
    return (
      <div className="page">
        <ErrorBox message={`Unknown indicator “${indicatorId}”.`} />
        <div className="card picker-recover">
          <label htmlFor="recover-indicator">Choose an indicator</label>
          <IndicatorSelect
            id="recover-indicator"
            label="Choose an indicator"
            indicators={catalog.indicators}
            value=""
            onChange={changeIndicator}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">
            {topicLabel(indicator.topic)} <span aria-hidden="true">·</span> {indicator.unit}
          </p>
          <h1>{indicator.name}</h1>
          <p className="lede">{indicator.description}</p>
        </div>
        <div className="page-head-picker">
          <label htmlFor="indicator-select">Indicator</label>
          <IndicatorSelect
            id="indicator-select"
            label="Indicator"
            indicators={catalog.indicators}
            value={indicatorId}
            onChange={changeIndicator}
          />
        </div>
      </div>

      {mapQuery.isError && !mapData ? (
        <ErrorBox message={mapQuery.error?.message ?? 'Unknown error'} onRetry={() => mapQuery.refetch()} />
      ) : (
        <>
          <section className="card controls-card" aria-label="Map controls">
            <div className="year-control">
              <button
                type="button"
                className="btn play-btn"
                onClick={() => setPlaying((p) => !p)}
                disabled={years.length < 2}
                aria-pressed={playing}
              >
                {playing ? '❚❚ Pause' : '▶ Play'}
              </button>
              <div className="year-slider">
                <div className="year-readout">
                  <span className="year-value">{currentYear ?? '—'}</span>
                  {mapData ? (
                    <span className="muted">
                      {mapData.values.length} of {totalEconomies} economies have data
                      {indicator.latest_year ? ` · data latest: ${indicator.latest_year}` : ''}
                    </span>
                  ) : null}
                </div>
                <label className="sr-only" htmlFor="year-slider">
                  Year
                </label>
                <input
                  id="year-slider"
                  type="range"
                  min={0}
                  max={Math.max(years.length - 1, 0)}
                  step={1}
                  value={yearIndex < 0 ? Math.max(years.length - 1, 0) : yearIndex}
                  disabled={years.length < 2}
                  onChange={(event) => {
                    const year = years[Number(event.target.value)];
                    if (year != null) setYear(year);
                  }}
                />
                <div className="year-range muted">
                  <span>{years[0] ?? ''}</span>
                  <span>{years[years.length - 1] ?? ''}</span>
                </div>
              </div>
            </div>
            <div className="scale-control" role="group" aria-label="Colour scale">
              <span className="muted">Colour scale</span>
              <button
                type="button"
                className={`seg-btn ${effectiveScale === 'linear' ? 'active' : ''}`}
                aria-pressed={effectiveScale === 'linear'}
                onClick={() => set({ scale: 'linear' })}
              >
                Linear
              </button>
              <button
                type="button"
                className={`seg-btn ${effectiveScale === 'log' ? 'active' : ''}`}
                aria-pressed={effectiveScale === 'log'}
                disabled={!canLog}
                title={canLog ? undefined : 'Log scale needs positive values'}
                onClick={() => set({ scale: 'log' })}
              >
                Log
              </button>
              {!canLog ? <span className="muted small">Log needs positive values</span> : null}
            </div>
          </section>

          <div className="explore-grid">
            <section className="card chart-card" aria-label={`World map of ${indicator.name} in ${currentYear ?? ''}`}>
              <div className="card-head">
                <h2>
                  {indicator.short_name ?? indicator.name} <span className="muted">· {currentYear ?? ''}</span>
                </h2>
                <span className="pill">
                  {effectiveScale === 'log' ? 'Log colour scale' : 'Linear colour scale'} · 2–98th percentile cap
                </span>
              </div>
              {mapQuery.isLoading && !mapData ? (
                <ChartSkeleton height={narrow ? 340 : 520} />
              ) : (
                <Suspense fallback={<ChartSkeleton height={narrow ? 340 : 520} />}>
                  {mapData ? (
                    <MapChart
                      values={mapData.values}
                      countries={allCountries}
                      name={indicator.name}
                      unit={indicator.unit}
                      decimals={indicator.decimals}
                      year={mapData.year}
                      scale={scale}
                      sourceName={indicator.source.name}
                      height={narrow ? 340 : 520}
                      onSelectCountry={(iso3) => navigate(`/country/${iso3}`)}
                    />
                  ) : null}
                </Suspense>
              )}
              <p className="chart-note muted">
                Grey land = no data for the selected year. Small states may not be drawn at this map scale; use the
                table. Click a country to open its profile.
              </p>
              <Attribution source={indicator.source} />
            </section>

            <aside className="card side-card" aria-label="About this indicator">
              <h2>About this indicator</h2>
              <dl className="facts">
                <div>
                  <dt>Unit</dt>
                  <dd>{indicator.unit}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>
                    {indicator.source.homepage ? (
                      <a href={indicator.source.homepage} target="_blank" rel="noreferrer">
                        {indicator.source.name}
                      </a>
                    ) : (
                      indicator.source.name
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Source code</dt>
                  <dd>{indicator.source.code ?? (indicator.derived ? 'derived' : 'n/a')}</dd>
                </div>
                <div>
                  <dt>Years</dt>
                  <dd>
                    {indicator.first_year ?? '—'} to {indicator.latest_year ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt>Economies with data</dt>
                  <dd>{indicator.countries}</dd>
                </div>
                <div>
                  <dt>Default map year</dt>
                  <dd>
                    {indicator.default_year ?? '—'} <span className="muted small">(broadest recent coverage)</span>
                  </dd>
                </div>
                {indicator.higher_is_better !== null ? (
                  <div>
                    <dt>Direction</dt>
                    <dd>{indicator.higher_is_better ? 'Higher is better' : 'Lower is better'}</dd>
                  </div>
                ) : null}
              </dl>
              {indicator.coverage_note ? (
                <div className="callout">
                  <strong>Coverage note.</strong> {indicator.coverage_note}
                </div>
              ) : null}
              {indicator.derived ? (
                <div className="callout">
                  <strong>Derived indicator.</strong> Trade balance is calculated by WorldLens as exports minus imports.
                </div>
              ) : null}
              <p className="muted small">
                Values are annual. The map uses the selected year only; a missing year never means zero. Each map
                colour is capped at the 2nd and 98th percentile so outliers do not hide the rest of the world.
              </p>
              <a className="btn" href={apiUrl('/download', { indicators: indicatorId, format: 'csv' })}>
                Download this indicator (CSV)
              </a>
            </aside>
          </div>

          <div className="explore-grid-2">
            <section className="card table-card" aria-label="Ranked table">
              <div className="card-head">
                <h2>
                  Ranked economies <span className="muted">· {currentYear ?? ''}</span>
                </h2>
                <div className="seg-group" role="group" aria-label="Sort table">
                  <button
                    type="button"
                    className={`seg-btn ${sortMode === 'value' ? 'active' : ''}`}
                    aria-pressed={sortMode === 'value'}
                    onClick={() => setSortMode('value')}
                  >
                    By value
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${sortMode === 'name' ? 'active' : ''}`}
                    aria-pressed={sortMode === 'name'}
                    onClick={() => setSortMode('name')}
                  >
                    By name
                  </button>
                </div>
              </div>
              {rows.length === 0 ? (
                <p className="state state-empty">No economies have data for {currentYear ?? 'this year'}.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <caption className="sr-only">
                      {indicator.name} in {currentYear}, ranked by value
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Rank</th>
                        <th scope="col">Country</th>
                        <th scope="col" className="num">
                          Value
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.iso3}>
                          <td className="num muted">{row.rank}</td>
                          <td>
                            <Link to={`/country/${row.iso3}`}>{row.name}</Link>
                          </td>
                          <td className="num">{formatValue(row.value, indicator.unit, indicator.decimals)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="chart-note muted">
                Rank 1 is the highest value. {rows.length} economies are ranked for {currentYear ?? 'this year'}.
              </p>
            </section>

            <section className="card chart-card" aria-label="Time trend">
              <div className="card-head">
                <h2>Trend over time</h2>
                {trendCountries.length > 0 ? (
                  <Link
                    className="text-link"
                    to={`/compare?countries=${trendCountries.join(',')}&a=${indicatorId}`}
                  >
                    Open in Compare →
                  </Link>
                ) : null}
              </div>
              <div className="chip-row">
                {trendCountries.map((iso3) => (
                  <span className="chip" key={iso3}>
                    {nameByIso.get(iso3) ?? iso3}
                    <button
                      type="button"
                      aria-label={`Remove ${nameByIso.get(iso3) ?? iso3} from trend`}
                      onClick={() => removeTrendCountry(iso3)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <label className="sr-only" htmlFor="trend-country">
                  Add a country to the trend
                </label>
                <select
                  id="trend-country"
                  value=""
                  disabled={trendCountries.length >= MAX_TREND_COUNTRIES}
                  onChange={(event) => addTrendCountry(event.target.value)}
                >
                  <option value="">
                    {trendCountries.length >= MAX_TREND_COUNTRIES ? 'Maximum 4 countries' : 'Add a country…'}
                  </option>
                  {allCountries
                    .filter((country) => !trendCountries.includes(country.iso3))
                    .map((country) => (
                      <option key={country.iso3} value={country.iso3}>
                        {country.name}
                      </option>
                    ))}
                </select>
              </div>
              {medianQuery.isError || trendQuery.isError ? (
                <ErrorBox
                  message={(medianQuery.error ?? trendQuery.error)?.message ?? 'Unknown error'}
                  onRetry={() => {
                    if (medianQuery.isError) medianQuery.refetch();
                    if (trendQuery.isError) trendQuery.refetch();
                  }}
                />
              ) : medianQuery.isLoading ? (
                <ChartSkeleton height={340} />
              ) : (
                <Suspense fallback={<ChartSkeleton height={340} />}>
                  <LineChart
                    series={trendSeries}
                    unit={indicator.unit}
                    decimals={indicator.decimals}
                    height={340}
                    xTitle="Year"
                  />
                </Suspense>
              )}
              <p className="chart-note muted">
                Dashed line = median of all economies with a value in each year. Add up to {MAX_TREND_COUNTRIES}{' '}
                countries to compare with the world median.
              </p>
              <Attribution source={indicator.source} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
