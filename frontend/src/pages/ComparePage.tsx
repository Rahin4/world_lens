import { lazy, Suspense, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  apiGet,
  type CatalogResponse,
  type CompareResponse,
  type CompareRow,
  type Country,
  type GroupCompareResponse,
  type MapResponse,
} from '../api/client';
import { parseList, useMediaQuery, useQueryState } from '../lib/hooks';
import { NearViewport } from '../lib/defer';
import { axisTitle, formatValue } from '../lib/format';
import { SERIES_COLORS, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { Attribution } from '../components/Attribution';
import { Dropdown } from '../components/Dropdown';
import { ChartExport } from '../components/ExportPanel';
import { IndicatorSelect } from '../components/IndicatorSelect';
import { ChartSkeleton, ErrorBox, Loading } from '../components/Status';
import type { LineSeries } from '../components/LineChart';
import type { ScatterPoint } from '../components/ScatterChart';
import type { BarItem } from '../components/BarChart';

const LineChart = lazy(() => import('../components/LineChart'));
const ScatterChart = lazy(() => import('../components/ScatterChart'));
const BarChart = lazy(() => import('../components/BarChart'));

const DEFAULT_A = 'gdp_per_capita_usd';
const DEFAULT_B = 'inflation_cpi_pct';
const MAX_COUNTRIES = 5;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function correlationText(r: number): string {
  const abs = Math.abs(r);
  if (abs < 0.05) return 'no clear link';
  const strength = abs < 0.2 ? 'very weak' : abs < 0.4 ? 'weak' : abs < 0.6 ? 'moderate' : abs < 0.8 ? 'strong' : 'very strong';
  return `${strength} ${r > 0 ? 'positive' : 'negative'} link`;
}

/** Index a series to 100 at the first year common to every country. */
function indexSeries(
  series: { iso3: string; name: string; points: [number, number][] }[],
  colors: string[],
): { series: LineSeries[]; baseYear: number | null } {
  const withData = series.filter((item) => item.points.length > 0);
  if (withData.length === 0) return { series: [], baseYear: null };
  const baseYear = Math.max(...withData.map((item) => item.points[0][0]));
  const out: LineSeries[] = [];
  withData.forEach((item, index) => {
    const basePoint = item.points.find(([year]) => year >= baseYear);
    if (!basePoint || basePoint[1] === 0) return;
    const base = basePoint[1];
    out.push({
      name: item.name,
      color: colors[index % colors.length],
      points: item.points.filter(([year]) => year >= basePoint[0]).map(([year, value]) => [year, (value / base) * 100]),
    });
  });
  return { series: out, baseYear };
}

export default function ComparePage() {
  const navigate = useNavigate();
  const { params, set } = useQueryState();
  const { isDark } = useTheme();
  const narrow = useMediaQuery('(max-width: 760px)');
  const t = chartTheme(isDark);

  const countries = useMemo(() => {
    const raw = parseList(params.get('countries')).map((code) => code.toUpperCase());
    return (raw.length > 0 ? raw : ['USA', 'CHN']).slice(0, MAX_COUNTRIES);
  }, [params]);
  const indicatorA = params.get('a') || DEFAULT_A;
  const indicatorB = params.get('b') || DEFAULT_B;
  const yearParam = params.get('year') ? Number(params.get('year')) : undefined;
  const indexed = params.get('index') === '1';
  const logParam = params.get('log') === '1';
  const groupBy: 'region' | 'income' = params.get('group') === 'income' ? 'income' : 'region';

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
  const metaA = catalog?.indicators.find((item) => item.id === indicatorA);
  const metaB = catalog?.indicators.find((item) => item.id === indicatorB);
  const validSelection = Boolean(metaA && metaB && countries.length > 0);

  const compareQuery = useQuery({
    queryKey: ['compare', countries.join(','), indicatorA, indicatorB, yearParam ?? null],
    queryFn: () =>
      apiGet<CompareResponse>('/compare', {
        countries: countries.join(','),
        indicators: [indicatorA, indicatorB].join(','),
        year: yearParam,
      }),
    enabled: validSelection,
    placeholderData: keepPreviousData,
  });

  const compare = compareQuery.data;
  const compareMetaA = compare?.indicators.find((item) => item.id === indicatorA);
  const compareMetaB = compare?.indicators.find((item) => item.id === indicatorB);
  const scatterYear = yearParam ?? compareMetaA?.target_year ?? undefined;

  const mapAQuery = useQuery({
    queryKey: ['map', indicatorA, scatterYear ?? null],
    queryFn: () => apiGet<MapResponse>(`/map/${indicatorA}`, { year: scatterYear }),
    enabled: Boolean(compare) && validSelection,
    placeholderData: keepPreviousData,
  });
  const mapBQuery = useQuery({
    queryKey: ['map', indicatorB, scatterYear ?? null],
    queryFn: () => apiGet<MapResponse>(`/map/${indicatorB}`, { year: scatterYear }),
    enabled: Boolean(compare) && validSelection,
    placeholderData: keepPreviousData,
  });
  const mapPopQuery = useQuery({
    queryKey: ['map', 'population', scatterYear ?? null],
    queryFn: () => apiGet<MapResponse>('/map/population', { year: scatterYear }),
    enabled: Boolean(compare) && validSelection,
    placeholderData: keepPreviousData,
  });

  const groupQuery = useQuery({
    queryKey: ['groups', indicatorA, groupBy, yearParam ?? null],
    queryFn: () =>
      apiGet<GroupCompareResponse>('/compare/groups', {
        indicator: indicatorA,
        group_by: groupBy,
        year: yearParam,
      }),
    enabled: Boolean(metaA),
    placeholderData: keepPreviousData,
  });

  const allCountries = countriesQuery.data?.countries ?? [];
  const nameByIso = useMemo(() => new Map(allCountries.map((c) => [c.iso3, c.name])), [allCountries]);

  const countryOptions = useMemo(
    () =>
      allCountries
        .filter((country) => !countries.includes(country.iso3))
        .map((country) => ({ value: country.iso3, label: country.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [allCountries, countries],
  );

  const line = useMemo(() => {
    if (!compare) return { series: [] as LineSeries[], baseYear: null as number | null };
    const raw = compare.series.filter((item) => item.indicator_id === indicatorA);
    if (indexed) return indexSeries(raw, SERIES_COLORS);
    return {
      series: raw.map((item, index) => ({
        name: item.name,
        points: item.points,
        color: SERIES_COLORS[index % SERIES_COLORS.length],
      })),
      baseYear: null,
    };
  }, [compare, indicatorA, indexed]);

  const scatter = useMemo(() => {
    const xMap = mapAQuery.data;
    const yMap = mapBQuery.data;
    if (!xMap || !yMap)
      return {
        points: [] as ScatterPoint[],
        canLogX: false,
        canLogY: false,
        xMedian: null as number | null,
        yMedian: null as number | null,
        correlation: null as number | null,
      };
    const popByIso = new Map((mapPopQuery.data?.values ?? []).map((v) => [v.iso3, v.value]));
    const yByIso = new Map(yMap.values.map((v) => [v.iso3, v.value]));
    const basePoints = xMap.values
      .filter((v) => yByIso.has(v.iso3))
      .map((v) => ({
        iso3: v.iso3,
        name: nameByIso.get(v.iso3) ?? v.iso3,
        x: v.value,
        y: yByIso.get(v.iso3) as number,
        population: popByIso.get(v.iso3) ?? null,
      }));
    const canLogX = basePoints.length > 0 && basePoints.every((p) => p.x > 0);
    const canLogY = basePoints.length > 0 && basePoints.every((p) => p.y > 0);
    const useLogX = logParam && canLogX;
    const useLogY = logParam && canLogY;
    const points = basePoints.filter((p) => (!useLogX || p.x > 0) && (!useLogY || p.y > 0));
    let correlation: number | null = null;
    if (points.length >= 3) {
      const n = points.length;
      const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
      const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
      let cov = 0;
      let varX = 0;
      let varY = 0;
      for (const p of points) {
        cov += (p.x - meanX) * (p.y - meanY);
        varX += (p.x - meanX) ** 2;
        varY += (p.y - meanY) ** 2;
      }
      if (varX > 0 && varY > 0) correlation = cov / Math.sqrt(varX * varY);
    }
    return {
      points,
      canLogX,
      canLogY,
      xMedian: median(points.map((p) => p.x)),
      yMedian: median(points.map((p) => p.y)),
      correlation,
    };
  }, [mapAQuery.data, mapBQuery.data, mapPopQuery.data, nameByIso, logParam]);

  const insights = useMemo(() => {
    if (!compare) return null;
    const rowsA = compare.rows.filter((row) => row.indicator_id === indicatorA);
    const selected = countries
      .map((iso3) => rowsA.find((row) => row.iso3 === iso3))
      .filter((row): row is CompareRow => Boolean(row));
    const ranked = [...selected].sort((a, b) => b.value - a.value);
    const growth = compare.series
      .filter((item) => item.indicator_id === indicatorA && countries.includes(item.iso3))
      .flatMap((item) => {
        if (item.points.length < 2) return [];
        const first = item.points[0];
        const last = item.points[item.points.length - 1];
        if (first[1] === 0) return [];
        return [
          {
            iso3: item.iso3,
            name: item.name,
            firstYear: first[0],
            lastYear: last[0],
            pct: ((last[1] - first[1]) / Math.abs(first[1])) * 100,
          },
        ];
      })
      .sort((a, b) => b.pct - a.pct);
    return { leader: ranked[0] ?? null, laggard: ranked[ranked.length - 1] ?? null, growth };
  }, [compare, countries, indicatorA]);

  const quadrants =
    scatter.xMedian != null && scatter.yMedian != null
      ? scatter.points
          .filter((point) => countries.includes(point.iso3))
          .map((point) => ({
            iso3: point.iso3,
            name: point.name,
            xHigh: point.x >= (scatter.xMedian as number),
            yHigh: point.y >= (scatter.yMedian as number),
          }))
      : [];

  const availableYears = metaA?.years ? [...metaA.years].reverse() : [];

  const addCountry = (iso3: string) => {
    if (!iso3 || countries.includes(iso3) || countries.length >= MAX_COUNTRIES) return;
    set({ countries: [...countries, iso3].join(',') });
  };
  const removeCountry = (iso3: string) => {
    const next = countries.filter((code) => code !== iso3);
    set({ countries: next.join(',') });
  };

  if (catalogQuery.isLoading) return <Loading label="Loading catalogue…" />;
  if (catalogQuery.isError || !catalog) {
    return <ErrorBox message={catalogQuery.error?.message ?? 'Unknown error'} onRetry={() => catalogQuery.refetch()} />;
  }

  const rowsByIndicator = new Map<string, Map<string, CompareResponse['rows'][number]>>();
  for (const row of compare?.rows ?? []) {
    if (!rowsByIndicator.has(row.indicator_id)) rowsByIndicator.set(row.indicator_id, new Map());
    rowsByIndicator.get(row.indicator_id)!.set(row.iso3, row);
  }
  const rowFor = (indicatorId: string, iso3: string) => rowsByIndicator.get(indicatorId)?.get(iso3);

  const scatterYearLabel = yearParam ?? scatterYear ?? 'latest';
  const unitA = metaA?.unit ?? '';
  const decimalsA = metaA?.decimals ?? 0;
  const formatA = (value: number) => formatValue(value, unitA, decimalsA);

  const countryBars: BarItem[] = (compare?.rows ?? [])
    .filter((row) => row.indicator_id === indicatorA)
    .map((row) => ({
      id: row.iso3,
      label: row.name,
      value: row.value,
      color: SERIES_COLORS[Math.max(countries.indexOf(row.iso3), 0) % SERIES_COLORS.length],
      note: `Rank #${row.rank_desc} of ${row.peers} (${row.year})`,
    }));
  const countryBarHeight = Math.min(420, (narrow ? 46 : 64) + Math.max(countryBars.length, 1) * (narrow ? 38 : 42));

  const groupData = groupQuery.data;
  const shortLabel = (name: string) => (name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name);
  const groupBars: BarItem[] = (groupData?.groups ?? [])
    .filter((g) => g.value !== null)
    .map((g, index) => ({
      id: g.group,
      label: shortLabel(g.group),
      title: g.group,
      value: g.value as number,
      color: SERIES_COLORS[index % SERIES_COLORS.length],
      note: `${g.count} economies (${groupData?.year})`,
    }));
  const groupLines: LineSeries[] = (groupData?.groups ?? [])
    .filter((g) => g.points.length > 0)
    .map((g, index) => ({
      name: g.group,
      points: g.points,
      color: SERIES_COLORS[index % SERIES_COLORS.length],
    }));
  const groupBarHeight = Math.min(460, (narrow ? 50 : 70) + Math.max(groupBars.length, 1) * (narrow ? 38 : 40));

  const signedPct = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
  const growthBars: BarItem[] = (insights?.growth ?? []).map((item) => ({
    id: item.iso3,
    label: item.name,
    value: item.pct,
    color: SERIES_COLORS[Math.max(countries.indexOf(item.iso3), 0) % SERIES_COLORS.length],
    note: `${item.firstYear} → ${item.lastYear}`,
  }));
  const growthBarHeight = Math.min(420, (narrow ? 46 : 64) + Math.max(growthBars.length, 1) * (narrow ? 38 : 42));
  const spreadLabel =
    insights?.leader && insights?.laggard
      ? insights.laggard.value > 0 && insights.leader.value > 0
        ? `${(insights.leader.value / insights.laggard.value).toFixed(1)}×`
        : formatA(insights.leader.value - insights.laggard.value)
      : '';

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Compare</p>
          <h1>Compare countries</h1>
          <p className="lede">
            Overlay up to {MAX_COUNTRIES} countries on one indicator, cross two indicators in a bubble scatter, and
            read the key numbers in the insight cards.
          </p>
        </div>
      </div>

      <section className="card controls-card compare-controls" aria-label="Compare controls">
        <div className="control-col">
          <span className="control-label">Countries</span>
          <div className="chip-row">
            {countries.map((iso3) => (
              <span className="chip" key={iso3}>
                {nameByIso.get(iso3) ?? iso3}
                <button type="button" aria-label={`Remove ${nameByIso.get(iso3) ?? iso3}`} onClick={() => removeCountry(iso3)}>
                  ×
                </button>
              </span>
            ))}
            <Dropdown
              id="add-compare-country"
              label="Add a country"
              value=""
              options={countryOptions}
              onChange={addCountry}
              placeholder={countries.length >= MAX_COUNTRIES ? `Maximum ${MAX_COUNTRIES} countries` : 'Add a country…'}
              searchable
              searchPlaceholder="Search countries…"
              disabled={countries.length >= MAX_COUNTRIES}
              className="inline-dropdown"
            />
          </div>
        </div>
        <div className="control-col">
          <label className="control-label" htmlFor="compare-indicator-a">
            Indicator A (line and scatter X)
          </label>
          <IndicatorSelect
            id="compare-indicator-a"
            label="Indicator A"
            indicators={catalog.indicators}
            value={indicatorA}
            onChange={(id) => set({ a: id })}
          />
        </div>
        <div className="control-col">
          <label className="control-label" htmlFor="compare-indicator-b">
            Indicator B (scatter Y)
          </label>
          <IndicatorSelect
            id="compare-indicator-b"
            label="Indicator B"
            indicators={catalog.indicators}
            value={indicatorB}
            onChange={(id) => set({ b: id })}
            exclude={[indicatorA]}
          />
        </div>
        <div className="control-col">
          <label className="control-label" htmlFor="compare-year">
            Year (scatter and table)
          </label>
          <Dropdown
            id="compare-year"
            label="Year (scatter and table)"
            value={yearParam != null ? String(yearParam) : ''}
            options={[
              { value: '', label: 'Latest default year' },
              ...availableYears.map((year) => ({ value: String(year), label: String(year) })),
            ]}
            onChange={(next) => set({ year: next || null })}
          />
        </div>
      </section>

      {countries.length === 0 ? (
        <p className="state state-empty">Add at least one country to compare.</p>
      ) : compareQuery.isError && !compare ? (
        <ErrorBox message={compareQuery.error?.message ?? 'Unknown error'} onRetry={() => compareQuery.refetch()} />
      ) : compareQuery.isLoading && !compare ? (
        <Loading label="Loading comparison…" />
      ) : compare ? (
        <>
          {insights?.leader ? (
            <section className="insight-grid" aria-label="Comparison insights">
              <div className="insight-card">
                <p className="insight-label">Highest in your selection</p>
                <p className="insight-value">{formatA(insights.leader.value)}</p>
                <p className="insight-note">
                  {insights.leader.name} · rank #{insights.leader.rank_desc} of {insights.leader.peers} (
                  {insights.leader.year})
                </p>
              </div>
              {insights.laggard && insights.laggard.iso3 !== insights.leader.iso3 ? (
                <div className="insight-card">
                  <p className="insight-label">Gap from lowest</p>
                  <p className="insight-value">{spreadLabel}</p>
                  <p className="insight-note">
                    {insights.laggard.name}: {formatA(insights.laggard.value)} ({insights.laggard.year})
                  </p>
                </div>
              ) : null}
              {insights.growth.length > 0 ? (
                <div className="insight-card">
                  <p className="insight-label">Fastest change</p>
                  <p className="insight-value">{signedPct(insights.growth[0].pct)}</p>
                  <p className="insight-note">
                    {insights.growth[0].name}, {insights.growth[0].firstYear}–{insights.growth[0].lastYear}
                  </p>
                </div>
              ) : null}
              {scatter.correlation != null ? (
                <div className="insight-card">
                  <p className="insight-label">Link between A and B</p>
                  <p className="insight-value">r = {scatter.correlation.toFixed(2)}</p>
                  <p className="insight-note">
                    {correlationText(scatter.correlation)} across {scatter.points.length} economies (
                    {scatterYearLabel})
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="card chart-card" id="compare-line" aria-label="Line chart">
            <div className="card-head">
              <h2>
                {metaA?.name} <span className="muted">· over time</span>
              </h2>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={indexed}
                  onChange={(event) => set({ index: event.target.checked ? '1' : null })}
                />
                Index to 100 at first common year
              </label>
            </div>
            <NearViewport height={420}><Suspense fallback={<ChartSkeleton height={420} />}>
              <LineChart
                series={line.series}
                unit={metaA?.unit ?? ''}
                decimals={metaA?.decimals ?? 0}
                height={narrow ? 340 : 420}
                compact={narrow}
                yTitle={indexed && line.baseYear ? `Index (100 = ${line.baseYear})` : axisTitle(metaA?.unit ?? '')}
                onOpenPoint={(seriesName) => {
                  const match = allCountries.find((c) => c.name === seriesName);
                  if (match) navigate(`/country/${match.iso3}`);
                }}
              />
            </Suspense></NearViewport>
            <ChartExport
              item={{ targetId: 'compare-line', bundle: 'cartesian', filename: `orbichron-compare-${indicatorA}-trend` }}
            />
            <p className="chart-note muted">
              {indexed
                ? `Each country is rebased to 100 in ${line.baseYear ?? 'its first common year'}, so levels and growth rates can be compared.`
                : 'Lines break where a year has no value.'}{' '}
              <span className="no-print">Hover for exact values. </span>
              Latest values are shown in the table below.
            </p>
            {metaA ? <Attribution source={metaA.source} /> : null}
          </section>

          <section className="card chart-card" id="compare-group" aria-label="Group comparison">
            <div className="card-head">
              <h2>
                {metaA?.short_name ?? metaA?.name} by group <span className="muted">· median</span>
              </h2>
              <div className="seg-group" role="group" aria-label="Group countries by">
                <button
                  type="button"
                  className={`seg-btn ${groupBy === 'region' ? 'active' : ''}`}
                  aria-pressed={groupBy === 'region'}
                  onClick={() => set({ group: null })}
                >
                  Region
                </button>
                <button
                  type="button"
                  className={`seg-btn ${groupBy === 'income' ? 'active' : ''}`}
                  aria-pressed={groupBy === 'income'}
                  onClick={() => set({ group: 'income' })}
                >
                  Income group
                </button>
              </div>
            </div>
            {groupQuery.isError && !groupData ? (
              <ErrorBox
                message={groupQuery.error?.message ?? 'Unknown error'}
                onRetry={() => groupQuery.refetch()}
              />
            ) : !groupData ? (
              <ChartSkeleton height={narrow ? 300 : 340} />
            ) : (
              <div className="two-col">
                <div>
                  <h3 className="chart-subtitle">Median in {groupData.year}</h3>
                  <div id="compare-group-bars">
                    <NearViewport height={groupBarHeight}><Suspense fallback={<ChartSkeleton height={groupBarHeight} />}>
                      <BarChart items={groupBars} format={formatA} height={groupBarHeight} compact={narrow} />
                    </Suspense>
                    </NearViewport>
                    <ChartExport
                      item={{
                        targetId: 'compare-group-bars',
                        bundle: 'cartesian',
                        filename: `orbichron-compare-${indicatorA}-groups-${groupBy}`,
                      }}
                    />
                  </div>
                </div>
                <div>
                  <h3 className="chart-subtitle">Median over time</h3>
                  <div id="compare-group-lines">
                    <NearViewport height={narrow ? 320 : 340}><Suspense fallback={<ChartSkeleton height={narrow ? 320 : 340} />}>
                      <LineChart
                        series={groupLines}
                        unit={unitA}
                        decimals={decimalsA}
                        height={narrow ? 320 : 340}
                        compact={narrow}
                        yTitle={axisTitle(unitA)}
                      />
                    </Suspense>
                    </NearViewport>
                    <ChartExport
                      item={{
                        targetId: 'compare-group-lines',
                        bundle: 'cartesian',
                        filename: `orbichron-compare-${indicatorA}-groups-${groupBy}-trend`,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
            <p className="chart-note muted">
              Each value is the median of the economies with data in that group ({groupBy === 'income' ? 'World Bank income level' : 'World Bank region'}).
              Groups with fewer economies move more between years.
            </p>
            {metaA ? <Attribution source={metaA.source} /> : null}
          </section>

          <section className="card chart-card" id="compare-scatter" aria-label="Bubble scatter">
            <div className="card-head">
              <h2>
                {metaA?.short_name ?? metaA?.name} vs {metaB?.short_name ?? metaB?.name}{' '}
                <span className="muted">· {scatterYearLabel}</span>
              </h2>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={logParam && scatter.canLogX && scatter.canLogY}
                  disabled={!scatter.canLogX || !scatter.canLogY}
                  onChange={(event) => set({ log: event.target.checked ? '1' : null })}
                />
                Log axes{!scatter.canLogX || !scatter.canLogY ? ' (needs positive values)' : ''}
              </label>
            </div>
            {mapAQuery.isLoading || mapBQuery.isLoading || mapPopQuery.isLoading ? (
              <ChartSkeleton height={narrow ? 340 : 460} />
            ) : mapAQuery.isError || mapBQuery.isError ? (
              <ErrorBox
                message={(mapAQuery.error ?? mapBQuery.error)?.message ?? 'Unknown error'}
                onRetry={() => {
                  mapAQuery.refetch();
                  mapBQuery.refetch();
                }}
              />
            ) : (
              <NearViewport height={narrow ? 340 : 460}><Suspense fallback={<ChartSkeleton height={narrow ? 340 : 460} />}>
                <ScatterChart
                  points={scatter.points}
                  xLabel={metaA?.short_name ?? metaA?.name ?? indicatorA}
                  yLabel={metaB?.short_name ?? metaB?.name ?? indicatorB}
                  xUnit={metaA?.unit ?? ''}
                  yUnit={metaB?.unit ?? ''}
                  xDecimals={metaA?.decimals ?? 0}
                  yDecimals={metaB?.decimals ?? 0}
                  xLog={logParam && scatter.canLogX && scatter.canLogY}
                  yLog={logParam && scatter.canLogX && scatter.canLogY}
                  xMedian={scatter.xMedian}
                  yMedian={scatter.yMedian}
                  height={narrow ? 340 : 460}
                  onSelectCountry={(iso3) => navigate(`/country/${iso3}`)}
                />
              </Suspense></NearViewport>
            )}
            {!mapAQuery.isLoading && !mapBQuery.isLoading && !mapAQuery.isError && !mapBQuery.isError ? (
              <ChartExport
                item={{
                  targetId: 'compare-scatter',
                  bundle: 'cartesian',
                  filename: `orbichron-compare-${indicatorA}-${indicatorB}-scatter`,
                }}
              />
            ) : null}
            <p className="chart-note muted">
              Bubble area = population ({scatterYearLabel}). Dotted lines = medians of the {scatter.points.length}{' '}
              economies with values for both indicators.
              <span className="no-print"> Single-click to select a bubble. Double-click or double-tap to open the country profile.</span>
            </p>
            {quadrants.length > 0 ? (
              <div className="quadrant-wrap">
                <h3 className="chart-subtitle">Your countries against the world medians</h3>
                <ul className="quadrant-list">
                  {quadrants.map((item) => (
                    <li key={item.iso3}>
                      <Link to={`/country/${item.iso3}`}>{item.name}</Link>
                      <span className="pill pill-small">
                        {item.xHigh ? 'Above' : 'Below'} {metaA?.short_name ?? 'A'} median · {item.yHigh ? 'above' : 'below'}{' '}
                        {metaB?.short_name ?? 'B'} median
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {metaA && metaB ? (
              <div className="attribution-pair">
                <Attribution source={metaA.source} prefix="X source" />
                <Attribution source={metaB.source} prefix="Y source" />
              </div>
            ) : null}
          </section>

          <section className="card chart-card" id="compare-growth" aria-label="Change over time">
            <div className="card-head">
              <h2>
                {metaA?.short_name ?? metaA?.name} <span className="muted">· change over time</span>
              </h2>
              <span className="pill">First to last year with data</span>
            </div>
            {growthBars.length === 0 ? (
              <p className="state state-empty">
                Not enough years of data to show a change for the selected countries.
              </p>
            ) : (
              <NearViewport height={growthBarHeight}><Suspense fallback={<ChartSkeleton height={growthBarHeight} />}>
                <BarChart
                  items={growthBars}
                  format={signedPct}
                  height={growthBarHeight}
                  compact={narrow}
                  xTitle="Change (%)"
                  onSelect={(iso3) => navigate(`/country/${iso3}`)}
                />
              </Suspense></NearViewport>
            )}
            {growthBars.length > 0 ? (
              <ChartExport
                item={{
                  targetId: 'compare-growth',
                  bundle: 'cartesian',
                  filename: `orbichron-compare-${indicatorA}-change`,
                }}
              />
            ) : null}
            <p className="chart-note muted">
              Each bar is the total change from the first to the last year that the country has data for this
              indicator. A bar below zero is a fall.
              <span className="no-print"> Single-click to select a bar. Double-click or double-tap to open the country profile.</span>
            </p>
            {metaA ? <Attribution source={metaA.source} /> : null}
          </section>

          <div className="two-col">
          <section className="card chart-card" id="compare-country-bars" aria-label="Selected countries bar chart">
            <div className="card-head">
              <h2>
                {metaA?.short_name ?? metaA?.name}{' '}
                <span className="muted">· {compareMetaA?.target_year ?? scatterYearLabel}</span>
              </h2>
            </div>
            <NearViewport height={countryBarHeight}><Suspense fallback={<ChartSkeleton height={countryBarHeight} />}>
              <BarChart
                items={countryBars}
                format={formatA}
                height={countryBarHeight}
                compact={narrow}
                onSelect={(iso3) => navigate(`/country/${iso3}`)}
              />
            </Suspense></NearViewport>
            <ChartExport
              item={{
                targetId: 'compare-country-bars',
                bundle: 'cartesian',
                filename: `orbichron-compare-${indicatorA}-countries`,
              }}
            />
            <p className="chart-note muted">
              Each bar is the latest value at or before {scatterYearLabel}.
              <span className="no-print"> Single-click to select a bar. Double-click or double-tap to open the country profile.</span>
            </p>
          </section>

          <section className="card table-card" aria-label="Comparison table">
            <div className="card-head">
              <h2>Latest values and ranks</h2>
              <Link className="text-link" to="/library">
                Build a custom download →
              </Link>
            </div>
            <div className="table-scroll">
              <table className="data-table compare-table table-wide">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col" className="num">
                      {metaA?.short_name ?? metaA?.name}
                    </th>
                    <th scope="col" className="num">
                      Rank A
                    </th>
                    <th scope="col" className="num">
                      {metaB?.short_name ?? metaB?.name}
                    </th>
                    <th scope="col" className="num">
                      Rank B
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((iso3) => {
                    const rowA = rowFor(indicatorA, iso3);
                    const rowB = rowFor(indicatorB, iso3);
                    return (
                      <tr key={iso3}>
                        <td>
                          <Link to={`/country/${iso3}`}>{nameByIso.get(iso3) ?? iso3}</Link>
                        </td>
                        <td className="num">
                          {rowA ? (
                            <>
                              {formatValue(rowA.value, metaA?.unit ?? '', metaA?.decimals ?? 0)}
                              <span className="muted small"> ({rowA.year})</span>
                            </>
                          ) : (
                            <span className="muted">No data</span>
                          )}
                        </td>
                        <td className="num">{rowA ? `#${rowA.rank_desc} of ${rowA.peers}` : '—'}</td>
                        <td className="num">
                          {rowB ? (
                            <>
                              {formatValue(rowB.value, metaB?.unit ?? '', metaB?.decimals ?? 0)}
                              <span className="muted small"> ({rowB.year})</span>
                            </>
                          ) : (
                            <span className="muted">No data</span>
                          )}
                        </td>
                        <td className="num">{rowB ? `#${rowB.rank_desc} of ${rowB.peers}` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="chart-note muted">
              Each cell uses the latest value at or before {yearParam ?? 'the default year'}; the year in brackets is
              that value&apos;s own year. Rank 1 = highest value among economies with data in that year.
              {compareMetaA?.target_year && compareMetaB?.target_year && compareMetaA.target_year !== compareMetaB.target_year
                ? ' The two indicators use different target years for their scatter (B uses the same year as A when available).'
                : ''}
            </p>
          </section>
          </div>

        </>
      ) : null}
    </div>
  );
}
