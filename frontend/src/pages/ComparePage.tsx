import { lazy, Suspense, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  apiGet,
  type CatalogResponse,
  type CompareResponse,
  type Country,
  type MapResponse,
} from '../api/client';
import { parseList, useMediaQuery, useQueryState } from '../lib/hooks';
import { axisTitle, formatValue } from '../lib/format';
import { SERIES_COLORS, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { Attribution } from '../components/Attribution';
import { IndicatorSelect } from '../components/IndicatorSelect';
import { ChartSkeleton, ErrorBox, Loading } from '../components/Status';
import type { LineSeries } from '../components/LineChart';
import type { ScatterPoint } from '../components/ScatterChart';

const LineChart = lazy(() => import('../components/LineChart'));
const ScatterChart = lazy(() => import('../components/ScatterChart'));

const DEFAULT_A = 'gdp_per_capita_usd';
const DEFAULT_B = 'inflation_cpi_pct';
const MAX_COUNTRIES = 5;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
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

  const allCountries = countriesQuery.data?.countries ?? [];
  const nameByIso = useMemo(() => new Map(allCountries.map((c) => [c.iso3, c.name])), [allCountries]);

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
    if (!xMap || !yMap) return { points: [] as ScatterPoint[], canLogX: false, canLogY: false, xMedian: null as number | null, yMedian: null as number | null };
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
    return {
      points,
      canLogX,
      canLogY,
      xMedian: median(points.map((p) => p.x)),
      yMedian: median(points.map((p) => p.y)),
    };
  }, [mapAQuery.data, mapBQuery.data, mapPopQuery.data, nameByIso, logParam]);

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

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Compare</p>
          <h1>Compare countries</h1>
          <p className="lede">Overlay up to {MAX_COUNTRIES} countries on one indicator, then cross two indicators in a bubble scatter.</p>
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
            <label className="sr-only" htmlFor="add-compare-country">
              Add a country
            </label>
            <select
              id="add-compare-country"
              value=""
              disabled={countries.length >= MAX_COUNTRIES}
              onChange={(event) => addCountry(event.target.value)}
            >
              <option value="">
                {countries.length >= MAX_COUNTRIES ? `Maximum ${MAX_COUNTRIES} countries` : 'Add a country…'}
              </option>
              {allCountries
                .filter((country) => !countries.includes(country.iso3))
                .map((country) => (
                  <option key={country.iso3} value={country.iso3}>
                    {country.name}
                  </option>
                ))}
            </select>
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
          <select
            id="compare-year"
            value={yearParam != null ? String(yearParam) : ''}
            onChange={(event) => set({ year: event.target.value || null })}
          >
            <option value="">Latest default year</option>
            {availableYears.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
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
          <section className="card chart-card" aria-label="Line chart">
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
            <Suspense fallback={<ChartSkeleton height={420} />}>
              <LineChart
                series={line.series}
                unit={metaA?.unit ?? ''}
                decimals={metaA?.decimals ?? 0}
                height={narrow ? 340 : 420}
                yTitle={indexed && line.baseYear ? `Index (100 = ${line.baseYear})` : axisTitle(metaA?.unit ?? '')}
              />
            </Suspense>
            <p className="chart-note muted">
              {indexed
                ? `Each country is rebased to 100 in ${line.baseYear ?? 'its first common year'}, so levels and growth rates can be compared.`
                : 'Lines break where a year has no value. Hover for exact values.'}{' '}
              Latest values are shown in the table below.
            </p>
            {metaA ? <Attribution source={metaA.source} /> : null}
          </section>

          <section className="card chart-card" aria-label="Bubble scatter">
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
              <Suspense fallback={<ChartSkeleton height={narrow ? 340 : 460} />}>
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
              </Suspense>
            )}
            <p className="chart-note muted">
              Bubble area = population ({scatterYearLabel}). Dotted lines = medians of the {scatter.points.length}{' '}
              economies with values for both indicators. Click a bubble to open the country profile.
            </p>
            {metaA && metaB ? (
              <div className="attribution-pair">
                <Attribution source={metaA.source} prefix="X source" />
                <Attribution source={metaB.source} prefix="Y source" />
              </div>
            ) : null}
          </section>

          <section className="card table-card" aria-label="Comparison table">
            <div className="card-head">
              <h2>Latest values and ranks</h2>
              <Link className="text-link" to="/library">
                Build a custom download →
              </Link>
            </div>
            <div className="table-scroll">
              <table className="data-table compare-table">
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
        </>
      ) : null}
    </div>
  );
}
