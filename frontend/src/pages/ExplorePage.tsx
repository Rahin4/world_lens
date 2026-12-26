import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiGet,
  apiUrl,
  type CatalogResponse,
  type Country,
  type IndicatorMeta,
  type MapResponse,
  type MedianResponse,
  type SeriesResponse,
} from '../api/client';
import { parseList, useMediaQuery, useQueryState } from '../lib/hooks';
import { formatValue, topicLabel } from '../lib/format';
import { SERIES_COLORS, chartTheme } from '../lib/theme';
import { NearViewport, useIdleReady, useNearViewport } from '../lib/defer';
import { useTheme } from '../lib/theme-context';
import { Attribution } from '../components/Attribution';
import { Logo, LogoMark } from '../components/Logo';
import { GlobeIcon, PauseIcon, PlayIcon } from '../components/Icons';
import { MAP_REGIONS, findRegion } from '../lib/mapRegions';
import { COLOR_MODE_LABELS, type ColorMode } from '../lib/mapGroups';
import { Dropdown, type DropdownOption } from '../components/Dropdown';
import { ChartExport } from '../components/ExportPanel';
import { IndicatorSelect } from '../components/IndicatorSelect';
import { ChartSkeleton, ErrorBox, Loading } from '../components/Status';
import type { LineSeries } from '../components/LineChart';
import type { BarItem } from '../components/BarChart';

const MapChart = lazy(() => import('../components/MapChart'));
const LineChart = lazy(() => import('../components/LineChart'));
const BarChart = lazy(() => import('../components/BarChart'));
const OverviewChart = lazy(() => import('../components/OverviewChart'));
const OverviewGrowthChart = lazy(() => import('../components/LineChart'));
import type { OverviewSeries } from '../components/OverviewChart';

const DEFAULT_INDICATOR = 'gdp_per_capita_usd';
const MAX_TREND_COUNTRIES = 4;
const PLAY_SPEED_MS = 450;
const MAP_STALE_MS = 5 * 60_000;

type SortMode = 'value' | 'name';

/** One trend chart: world median (dashed) plus the selected countries for one indicator.
 *  Its Plotly bundle is only requested once the card scrolls near the viewport,
 *  so it never competes with the map on first load. */
function TrendBlock({ indicator, countries, narrow, onPointOpen }: { indicator: IndicatorMeta; countries: string[]; narrow: boolean; onPointOpen?: (seriesName: string, year: number, value: number) => void }) {
  const { ref: trendRef, near: trendNear } = useNearViewport<HTMLDivElement>();

  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const chartHeight = narrow ? 260 : 300;

  const seriesQuery = useQuery({
    queryKey: ['series', indicator.id, countries.join(',')],
    queryFn: () => apiGet<SeriesResponse>(`/series/${indicator.id}`, { countries: countries.join(',') }),
    enabled: countries.length > 0,
  });
  const medianQuery = useQuery({
    queryKey: ['median', indicator.id],
    queryFn: () => apiGet<MedianResponse>(`/series/${indicator.id}/median`),
  });

  const series = useMemo<LineSeries[]>(() => {
    const out: LineSeries[] = [];
    if (medianQuery.data) {
      out.push({ name: 'World median', points: medianQuery.data.points, color: t.muted, dash: 'dash' });
    }
    if (seriesQuery.data) {
      for (const item of seriesQuery.data.series) {
        out.push({
          name: item.name,
          points: item.points,
          color: SERIES_COLORS[(out.length + 1) % SERIES_COLORS.length],
        });
      }
    }
    return out;
  }, [medianQuery.data, seriesQuery.data, t.muted]);

  return (
    <div className="trend-block" ref={trendRef}>
      <h3 className="trend-title">
        {indicator.short_name ?? indicator.name} <span className="muted small">· {indicator.unit}</span>
      </h3>
      {seriesQuery.isError || medianQuery.isError ? (
        <ErrorBox
          message={(seriesQuery.error ?? medianQuery.error)?.message ?? 'Unknown error'}
          onRetry={() => {
            if (seriesQuery.isError) seriesQuery.refetch();
            if (medianQuery.isError) medianQuery.refetch();
          }}
        />
      ) : medianQuery.isLoading || !trendNear ? (
        <ChartSkeleton height={chartHeight} />
      ) : (
        <Suspense fallback={<ChartSkeleton height={chartHeight} />}>
          <LineChart
            series={series}
            unit={indicator.unit}
            decimals={indicator.decimals}
            height={chartHeight}
            compact={narrow}
            xTitle="Year"
            onOpenPoint={onPointOpen}
          />
        </Suspense>
      )}
      <Attribution source={indicator.source} />
    </div>
  );
}

/** Headline indicators for the 'World right now' overview: world medians over
 *  time plus the latest value and direction of travel. Data is live from the
 *  same API the map uses; nothing here is hard-coded. */

/** World right now: live medians, % change since the first year, latest-
 *  year spread (min/median/max) and a Top-10 snapshot — all from the same
 *  live API endpoints the map uses. Click a stat card or a bar to jump to
 *  that indicator on the map; click a bar name to open its country page. */
const OVERVIEW_IDS = ['population', 'gdp_per_capita_usd', 'life_expectancy_years', 'co2_per_capita', 'renewables_share_energy', 'inflation_cpi_pct'] as const;

function pctChange(points: [number, number][]): number | null {
  if (points.length < 2) return null;
  const first = points[0][1], last = points[points.length - 1][1];
  if (!Number.isFinite(first) || first === 0) return null;
  return ((last - first) / Math.abs(first)) * 100;
}

function WorldOverview({ catalog, narrow, onJumpToIndicator }: { catalog?: CatalogResponse; narrow: boolean; onJumpToIndicator?: (id: string) => void }) {
  const navigate = useNavigate();
  const { ref: boxRef, near } = useNearViewport<HTMLDivElement>();
  const byId = useMemo(() => new Map((catalog?.indicators ?? []).map((i) => [i.id, i])), [catalog]);
  const ids = useMemo(() => OVERVIEW_IDS.filter((id) => byId.has(id)), [byId]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const medians = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['overview-median', id],
      queryFn: () => apiGet<MedianResponse>(`/series/${id}/median`),
      enabled: near && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
  });

  // Latest-year spread for the active (or first) indicator: min / median / max
  // already rides on the map response; reused here via the same query key.
  const activeSeriesId = activeId && ids.includes(activeId as typeof OVERVIEW_IDS[number]) ? activeId : ids[0];
  const activeMapQuery = useQuery({
    queryKey: ['map', activeSeriesId ?? null, null],
    queryFn: () => apiGet<MapResponse>(`/map/${activeSeriesId}`),
    enabled: near && !!activeSeriesId,
    staleTime: MAP_STALE_MS,
  });

  const series: OverviewSeries[] = useMemo(() => {
    return ids
      .map((id, i) => {
        const meta = byId.get(id);
        const data = medians[i]?.data;
        if (!meta || !data || data.points.length < 2) return null;
        return { id, name: meta.short_name ?? meta.name, unit: meta.unit, decimals: meta.decimals, points: data.points } as OverviewSeries;
      })
      .filter((s): s is OverviewSeries => s !== null);
  }, [ids, byId, medians]);

  const loading = near && medians.some((m) => m.isLoading);
  const growthSeries: LineSeries[] = useMemo(
    () =>
      series.map((s, i) => ({
        name: s.name,
        points: s.points,
        color: SERIES_COLORS[i % SERIES_COLORS.length],
      })),
    [series],
  );
  const indexedSeries: LineSeries[] = useMemo(() => {
    return series.map((s, i) => {
      const base = s.points[0]?.[1];
      if (!base) return { name: s.name, points: [], color: SERIES_COLORS[i % SERIES_COLORS.length] };
      return {
        name: s.name,
        points: s.points.map(([y, v]) => [y, (v / base) * 100] as [number, number]),
        color: SERIES_COLORS[i % SERIES_COLORS.length],
      };
    });
  }, [series]);

  const stats = activeMapQuery.data?.stats;
  const topValues = useMemo(() => (activeMapQuery.data?.values ?? []).slice(0, 10), [activeMapQuery.data]);
  const activeMeta = activeSeriesId ? byId.get(activeSeriesId) : undefined;
  const movers = useMemo(() => series.map((s) => ({ s, chg: pctChange(s.points) })).filter((m): m is { s: OverviewSeries; chg: number } => m.chg != null).sort((x, y) => Math.abs(y.chg) - Math.abs(x.chg)), [series]);
  const biggestMover = movers[0];
  const activeSeries = series.find((s) => s.id === activeSeriesId);
  const activeLastChange = activeSeries && activeSeries.points.length > 1 ? ((activeSeries.points[activeSeries.points.length - 1][1] - activeSeries.points[activeSeries.points.length - 2][1]) / Math.abs(activeSeries.points[activeSeries.points.length - 2][1])) * 100 : null;
  const bottomValue = useMemo(() => { const v = activeMapQuery.data?.values ?? []; return v.length ? v[v.length - 1] : undefined; }, [activeMapQuery.data]);
  const changeItems = useMemo(() => movers.map((m, i) => ({ id: m.s.id, label: m.s.name, value: m.chg, color: m.chg >= 0 ? '#059669' : '#dc2626', note: 'Since ' + (m.s.points[0]?.[0] ?? '') })), [movers]);

  return (
    <section className="card overview-card" id="world-overview" aria-label="World overview">
      <div className="card-head">
        <h2><span className="h2-with-icon"><GlobeIcon size={18} /> World right now</span></h2>
        <span className="pill pill-small">Live from the dataset</span>
      </div>
      <p className="muted overview-lede">
        The big picture at a glance — the middle country (median) for each headline indicator, and how it has
        grown since the first recorded year, and who leads today. Click any card below to explore it in place — the page stays where you are.
      </p>
      <div ref={boxRef}>
        {!near || loading ? (
          <ChartSkeleton height={narrow ? 260 : 320} />
        ) : series.length === 0 ? (
          <p className="muted">World overview data is unavailable right now. Please try again in a moment.</p>
        ) : (
          <>
            <div className="overview-stats" role="group" aria-label="Headline indicators: click to view on map">
              {series.map((s) => {
                const last = s.points[s.points.length - 1];
                const prev = s.points[s.points.length - 2];
                const up = last[1] >= prev[1];
                const chg = pctChange(s.points);
                const isActive = s.id === activeSeriesId;
                return (
                  <button type="button" key={s.id} className={'overview-stat' + (isActive ? ' is-active' : '')} aria-pressed={isActive} onClick={() => { setActiveId(s.id); onJumpToIndicator?.(s.id); }} title={'Show ' + s.name + ' here'}>
                    <span className="overview-stat-name">{s.name}</span>
                    <span className="overview-stat-value">{formatValue(last[1], s.unit, s.decimals)}</span>
                    <span className="overview-stat-sub">{last[0]} · {up ? '▲' : '▼'} vs {prev?.[0]}</span>
                    {chg != null ? (<span className={'overview-stat-delta ' + (chg >= 0 ? 'up' : 'down')}>{chg >= 0 ? '+' : ''}{chg.toFixed(1)}% since {s.points[0][0]}</span>) : null}
                  </button>
                );
              })}
            </div>

            <div className="overview-insights" aria-label="Key insights">
              <div className="overview-insight"><h3>Spread today</h3><p>{stats && activeMeta ? (<>Lowest <strong>{formatValue(stats.min, activeMeta.unit, activeMeta.decimals)}</strong> · Median <strong>{formatValue(stats.median, activeMeta.unit, activeMeta.decimals)}</strong> · highest <strong>{formatValue(stats.max, activeMeta.unit, activeMeta.decimals)}</strong> <span className="muted">({stats.count} economies, {activeMapQuery.data?.year ?? 'latest year'})</span></>) : '—'}</p></div>
              <div className="overview-insight"><h3>Coverage</h3><p>{activeMeta ? (<><strong>{activeMapQuery.data?.values.length ?? '—'}</strong> of about 235 economies have {activeMeta.short_name ?? activeMeta.name} data for {activeMapQuery.data?.year ?? 'the latest year'}</>) : '—'}</p></div>
              <div className="overview-insight"><h3>Biggest mover</h3><p>{biggestMover ? (<><strong>{biggestMover.s.name}</strong> <span className={"overview-stat-delta " + (biggestMover.chg >= 0 ? "up" : "down")}>{biggestMover.chg >= 0 ? "+" : ""}{biggestMover.chg.toFixed(1)}%</span> since {biggestMover.s.points[0]?.[0]}</>) : "—"}</p></div>
              <div className="overview-insight"><h3>Latest move</h3><p>{activeSeries && activeLastChange != null && activeMeta ? (<><strong>{activeMeta.short_name ?? activeMeta.name}</strong> moved <span className={"overview-stat-delta " + (activeLastChange >= 0 ? "up" : "down")}>{activeLastChange >= 0 ? "+" : ""}{activeLastChange.toFixed(1)}%</span> in its latest year ({activeSeries.points[activeSeries.points.length - 1][0]})</>) : "—"}</p></div>
              <div className="overview-insight"><h3>Lowest today</h3><p>{bottomValue && activeMeta ? (<>{bottomValue.iso3} · <strong>{formatValue(bottomValue.value, activeMeta.unit, activeMeta.decimals)}</strong> <span className="muted">(rank #{bottomValue.rank} of {stats?.count ?? "—"})</span></>) : "—"}</p></div>
              <div className="overview-insight"><h3>Leader today</h3><p>{topValues[0] && activeMeta ? (<><strong>#{topValues[0].rank}</strong> · {formatValue(topValues[0].value, activeMeta.unit, activeMeta.decimals)} <span className="muted">(top of {activeMeta.short_name ?? activeMeta.name})</span></>) : '—'}</p></div>
            </div>

            <div className="overview-chart-grid">
              <div className="overview-chart-card">
                <h3>Median trend — {activeMeta ? (activeMeta.short_name ?? activeMeta.name) : 'selected indicator'}</h3>
                <p className="muted">One clean axis at a time. Click a stat card above to switch the indicator here.</p>
                <NearViewport height={narrow ? 240 : 280}><Suspense fallback={<ChartSkeleton height={260} />}><OverviewChart series={series} selectedId={activeSeriesId} compact={narrow} height={narrow ? 240 : 280} /></Suspense></NearViewport>
              </div>
              <div className="overview-chart-card">
                <h3>Growth since the first year (indexed)</h3>
                <p className="muted">First year = 100 for every indicator, so growth rates compare fairly.</p>
                <NearViewport height={narrow ? 240 : 280}><Suspense fallback={<ChartSkeleton height={260} />}><OverviewGrowthChart series={indexedSeries} unit="index (first year = 100)" decimals={0} height={narrow ? 240 : 280} compact={narrow} yTitle="Index" /></Suspense></NearViewport>
              </div>
            </div>

            <div className="overview-chart-card" style={{ marginTop: 14 }}>
              <h3>Top 10 today — {activeMeta ? (activeMeta.short_name ?? activeMeta.name) : ''} ({activeMapQuery.data?.year ?? ''})</h3>
              <p className="muted">Single-click to select a bar. Double-click or double-tap it to open the country profile.</p>
              {activeMeta && topValues.length ? (
                <NearViewport height={300}><Suspense fallback={<ChartSkeleton height={300} />}>
                  <BarChart items={topValues.map((v, i) => ({ id: v.iso3, label: v.iso3, value: v.value, color: SERIES_COLORS[i % SERIES_COLORS.length], note: 'Rank #' + v.rank }))} format={(value) => formatValue(value, activeMeta.unit, activeMeta.decimals)} xTitle={activeMeta.unit} height={narrow ? 280 : 300} compact={narrow} onSelect={(iso3) => navigate(`/country/${iso3}`)} />
                </Suspense></NearViewport>
              ) : (<p className="muted">Ranking loads with the map data…</p>)}
            </div>

            <div className="overview-chart-card" style={{ marginTop: 14 }}>
              <h3>Biggest movers — change since the first recorded year</h3>
              <p className="muted">Percent change of the median country, green = up, red = down. Click a stat card above to switch the indicator here.</p>
              {changeItems.length ? (
                <NearViewport height={240}><Suspense fallback={<ChartSkeleton height={240} />}>
                  <BarChart items={changeItems} format={(value) => (value >= 0 ? '+' : '') + value.toFixed(1) + '%'} xTitle="Percent change since first year" height={narrow ? 220 : 250} compact={narrow} onSelect={(id) => { setActiveId(id); onJumpToIndicator?.(id); }} />
                </Suspense></NearViewport>
              ) : (<p className="muted">Change data loads with the medians above…</p>)}
            </div>

            <p className="chart-note muted no-print">
              Hover or tap a point for the exact median value.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
export default function ExplorePage() {
  const navigate = useNavigate();
  const idleReady = useIdleReady();
  const barsWatch = useNearViewport<HTMLDivElement>();
  const { params, set } = useQueryState();
  const { isDark } = useTheme();
  const narrow = useMediaQuery('(max-width: 760px)');
  const t = chartTheme(isDark);
  const queryClient = useQueryClient();

  const indicatorId = params.get('indicator') || DEFAULT_INDICATOR;
  const yearParam = params.get('year') ? Number(params.get('year')) : undefined;
  const scale: 'linear' | 'log' = params.get('scale') === 'log' ? 'log' : 'linear';
  const trendCountries = parseList(params.get('countries'))
    .slice(0, MAX_TREND_COUNTRIES)
    .map((code) => code.toUpperCase());
  const trendParam = params.get('trend');
  const region = findRegion(params.get('region'));
  const colorMode: ColorMode =
    params.get('color') === 'income' ? 'income' : params.get('color') === 'region' ? 'region' : 'value';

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

  // The map request starts with the page, in parallel with the catalogue request.
  // An unknown indicator fails here too, but the page shows the catalogue error below.
  const mapQuery = useQuery({
    queryKey: ['map', indicatorId, yearParam ?? null],
    queryFn: () => apiGet<MapResponse>(`/map/${indicatorId}`, { year: yearParam }),
    placeholderData: keepPreviousData,
    staleTime: MAP_STALE_MS,
  });

  const mapData = mapQuery.data;
  const years = mapData?.years ?? [];
  const currentYear = mapData?.year;
  const yearIndex = currentYear != null ? years.indexOf(currentYear) : -1;
  const progressPct = years.length > 1 && yearIndex >= 0 ? (yearIndex / (years.length - 1)) * 100 : 0;
  const atEnd = years.length > 0 && yearIndex >= years.length - 1;
  const allCountries = countriesQuery.data?.countries ?? [];
  const totalEconomies = allCountries.length || 235;

  const mapDataRef = useRef(mapData);
  mapDataRef.current = mapData;
  // When Play restarts from the end, wait for the jump to the first year to load.
  const playTargetRef = useRef<{ year: number; at: number } | null>(null);

  // Cache the map for a year before play reaches it, so the next step is instant.
  const prefetchYear = useCallback(
    (year: number | null | undefined) => {
      if (year == null) return;
      void queryClient.prefetchQuery({
        queryKey: ['map', indicatorId, year],
        queryFn: () => apiGet<MapResponse>(`/map/${indicatorId}`, { year }),
        staleTime: MAP_STALE_MS,
      });
    },
    [indicatorId, queryClient],
  );

  useEffect(() => {
    if (currentYear == null || years.length < 2) return;
    const index = years.indexOf(currentYear);
    // Prefetch the next year only while there is one; Play stops at the latest year.
    if (index >= 0 && index + 1 < years.length) prefetchYear(years[index + 1]);
  }, [currentYear, years, prefetchYear]);

  // Play animation: advance one year at a time and STOP at the latest year (no loop).
  useEffect(() => {
    if (!playing || years.length < 2) return;
    const timer = window.setInterval(() => {
      const data = mapDataRef.current;
      if (!data || data.years.length < 2) { setPlaying(false); return; }
      const target = playTargetRef.current;
      if (target) {
        if (data.year !== target.year) {
          // Jump back to the first year is still loading; give up only on a long stall.
          if (Date.now() - target.at > 4000) { playTargetRef.current = null; setPlaying(false); }
          return;
        }
        playTargetRef.current = null;
      }
      const index = data.years.indexOf(data.year);
      const nextIndex = index + 1;
      if (index < 0 || nextIndex >= data.years.length) { setPlaying(false); return; }
      const next = data.years[nextIndex];
      for (let ahead = nextIndex + 1; ahead <= nextIndex + 2 && ahead < data.years.length; ahead++) {
        prefetchYear(data.years[ahead]);
      }
      set({ year: next }, { replace: true });
      // Reaching the final year finishes playback: the button returns to Play.
      if (nextIndex >= data.years.length - 1) setPlaying(false);
    }, PLAY_SPEED_MS);
    return () => window.clearInterval(timer);
  }, [playing, years.length, prefetchYear, set]);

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

  const topBars: BarItem[] = (mapData?.values ?? []).slice(0, 10).map((item) => ({
    id: item.iso3,
    label: nameByIso.get(item.iso3) ?? item.iso3,
    value: item.value,
    color: t.colors[0],
    note: `Rank #${item.rank} of ${mapData?.values.length ?? 0}`,
  }));

  // The trend chart shows one indicator at a time. By default it follows the map indicator.
  const trendIndicator = useMemo<IndicatorMeta | undefined>(() => {
    if (!trendParam || trendParam === indicatorId) return indicator;
    return catalog?.indicators.find((item) => item.id === trendParam) ?? indicator;
  }, [catalog, indicator, indicatorId, trendParam]);

  const countryOptions: DropdownOption[] = useMemo(
    () =>
      allCountries
        .filter((country) => !trendCountries.includes(country.iso3))
        .map((country) => ({ value: country.iso3, label: country.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [allCountries, trendCountries],
  );

  const trendIndicatorOptions: DropdownOption[] = useMemo(
    () =>
      (catalog?.indicators ?? [])
        .map((ind) => ({ value: ind.id, label: ind.short_name ?? ind.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [catalog],
  );

  const canLog = (mapData?.stats.min ?? 0) > 0;
  const effectiveScale = scale === 'log' && canLog ? 'log' : 'linear';
  const coveragePct =
    mapData && totalEconomies > 0 ? Math.round((mapData.values.length / totalEconomies) * 100) : null;

  const changeIndicator = (nextId: string) => {
    playTargetRef.current = null;
    setPlaying(false);
    set({ indicator: nextId, year: null, countries: null, trend: null });
  };

  const setYear = (year: number) => set({ year }, { replace: true });

  const addTrendCountry = (iso3: string) => {
    if (!iso3 || trendCountries.includes(iso3) || trendCountries.length >= MAX_TREND_COUNTRIES) return;
    set({ countries: [...trendCountries, iso3].join(',') });
  };
  const removeTrendCountry = (iso3: string) => {
    set({ countries: trendCountries.filter((code) => code !== iso3).join(',') });
  };
  const setTrendIndicator = (nextId: string) => {
    set({ trend: !nextId || nextId === indicatorId ? null : nextId });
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

  // Indicator picker and Play controls live inside the map card, so the map is
  // the first thing on a phone screen after the hero.
  const mapToolbar = (
    <div className="map-toolbar no-print" id="explore-controls">
      <div className="map-picker" id="explore-picker">
        <span className="map-picker-label">Choose an indicator</span>
        <IndicatorSelect
          id="indicator-select"
          label="Indicator"
          indicators={catalog.indicators}
          value={indicatorId}
          onChange={changeIndicator}
        />
        <div className="indicator-quick-row" aria-label="Popular indicators">
          <span className="muted small">Popular:</span>
          {(['gdp_per_capita_usd', 'population', 'co2_per_capita', 'renewables_share_energy', 'inflation_cpi_pct'] as const).map((id) => {
            const ind = catalog.indicators.find((item) => item.id === id);
            return ind ? (
              <button key={id} type="button" className={`quick-chip ${id === indicatorId ? 'active' : ''}`} onClick={() => changeIndicator(id)}>
                {ind.short_name ?? ind.name}
              </button>
            ) : null;
          })}
        </div>
        <p className="muted small map-picker-note">
          {indicator.name} ({indicator.unit}) · {indicator.first_year ?? '—'}–{indicator.latest_year ?? '—'} · source: {indicator.source.name}
        </p>
      </div>
      <div className="map-play">
        <button
          type="button"
          className={`btn play-btn ${playing ? 'playing' : ''}`}
          onClick={() => {
            if (playing) { playTargetRef.current = null; setPlaying(false); return; }
            // At the latest year, Play restarts from the first year.
            if (years.length > 1 && yearIndex >= years.length - 1) {
              playTargetRef.current = { year: years[0], at: Date.now() };
              prefetchYear(years[0]);
              setYear(years[0]);
            }
            setPlaying(true);
          }}
          disabled={years.length < 2}
          aria-pressed={playing}
          title={!playing && atEnd ? 'Play from the first year' : playing ? 'Pause playback' : 'Play through the years (stops at the latest year)'}
        >
          <span className="play-icon" aria-hidden="true">{playing ? <PauseIcon size={13} /> : <PlayIcon size={13} />}</span>
          {playing ? 'Pause' : 'Play'}
        </button>
        <div className="year-slider">
          <div className="year-readout">
            <span className="year-value" key={currentYear ?? 'none'}>
              {currentYear ?? '—'}
            </span>
            {mapData ? (
              <span className="muted">
                {mapData.values.length} of {totalEconomies} economies have data
                {indicator.latest_year ? <span className="hide-sm"> · data latest: {indicator.latest_year}</span> : null}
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
            style={{ '--pct': `${progressPct}%` } as CSSProperties}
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
      </div>
    </div>
  );

  return (
    <div className="page explore-page">
      <div className="explore-hero explore-hero-cool hero-v2">
        <div className="hero-v2-stars" aria-hidden="true" />
        <div className="explore-hero-text hero-v2-text">
          <div className="hero-brand hero-v2-brand" aria-hidden="true">
            <span className="hero-brand-icon hero-v2-icon">
              <Logo size={44} />
            </span>
            <span className="hero-brand-text">
              <span className="hero-brand-name hero-v2-name">Orbichron</span>
              <span className="hero-brand-tagline hero-v2-tagline">The world over time</span>
            </span>
          </div>
          <p className="eyebrow explore-hero-eyebrow hero-v2-eyebrow">Play with real world data</p>
          <h1 className="hero-v2-title">Play with the data. <span className="hero-gradient-text">See the world change.</span></h1>
          <p className="lede explore-hero-lede hero-v2-lede">
            Pick any indicator, press Play, and watch decades move across the map. Pick a region, zoom in, drag around, click a country, and compare it against the rest — every number keeps its source and license.
          </p>
          <div className="hero-v2-row">
            <a className="hero-v2-cta" href="#explore-map">Start exploring <span aria-hidden="true">↓</span></a>
            <span className="hero-v2-live"><span className="live-dot" aria-hidden="true" /> Live warehouse data</span>
          </div>
          <div className="hero-v2-stats" aria-label="Coverage">
            <span className="hero-v2-stat"><strong>236</strong> economies</span>
            <span className="hero-v2-stat"><strong>105</strong> indicators</span>
            <span className="hero-v2-stat"><strong>1960–today</strong> history</span>
          </div>
          <p className="hero-v2-hint">Drag to move · + / − or pinch to zoom · Tap any country for its profile</p>
        </div>
        <div className="explore-hero-globe hero-v2-globe" aria-hidden="true">
          <div className="hero-v2-orbit orbit-back" />
          <div className="hero-v2-orbit orbit-front" />
          <span className="hero-v2-sat sat-a" />
          <span className="hero-v2-sat sat-b" />
          <span className="hero-v2-sat sat-c" />
          <div className="hero-v2-core"><LogoMark size={150} /></div>
          <div className="hero-globe-caption hero-v2-caption">One planet · every economy · every year</div>
        </div>
      </div>

      {mapQuery.isError && !mapData ? (
        <section
          className="card chart-card map-card"
          id="explore-map"
          aria-label={`World map of ${indicator.name} in ${currentYear ?? ''}`}
        >
          {mapToolbar}
          <ErrorBox message={mapQuery.error?.message ?? 'Unknown error'} onRetry={() => mapQuery.refetch()} />
        </section>
      ) : (
        <>
          <div className="explore-grid">
            <section
              className="card chart-card map-card"
              id="explore-map"
              aria-label={`World map of ${indicator.name} in ${currentYear ?? ''}`}
            >
              {mapToolbar}
              <div className="map-region-row no-print" role="group" aria-label="Map region">
                <span className="map-region-label">Map region</span>
                <div className="map-region-chips">
                  {MAP_REGIONS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`region-chip ${item.id === region.id ? 'active' : ''}`}
                      aria-pressed={item.id === region.id}
                      onClick={() => set({ region: item.id === 'world' ? null : item.id })}
                    >
                      {narrow ? item.shortLabel : item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="map-color-row no-print" role="group" aria-label="Colour countries by">
                <span className="map-region-label">Colour by</span>
                <div className="seg-row">
                  {(['value', 'income', 'region'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`seg-btn ${colorMode === mode ? 'active' : ''}`}
                      aria-pressed={colorMode === mode}
                      onClick={() => set({ color: mode === 'value' ? null : mode })}
                    >
                      {COLOR_MODE_LABELS[mode]}
                    </button>
                  ))}
                </div>
                <span className="muted small map-color-hint">
                  {colorMode === 'value'
                    ? 'Countries fill by the indicator value for the chosen year.'
                    : colorMode === 'income'
                      ? 'Countries fill by World Bank income group — the year still drives each country’s value on hover.'
                      : 'Countries fill by world region — the year still drives each country’s value on hover.'}
                </span>
              </div>
              <div className="card-head">
                <h2>
                  {indicator.short_name ?? indicator.name} <span className="muted">· {currentYear ?? ''}</span>
                </h2>
                <span className="pill">
                  {colorMode === 'value' ? (
                    <>{effectiveScale === 'log' ? 'Log colour scale' : 'Linear colour scale'} · 2–98th percentile cap</>
                  ) : (
                    <>{COLOR_MODE_LABELS[colorMode]} colours</>
                  )}
                </span>
              </div>
              {mapQuery.isLoading && !mapData ? (
                <ChartSkeleton height={narrow ? 620 : 520} />
              ) : (
                <Suspense fallback={<ChartSkeleton height={narrow ? 620 : 520} />}>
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
                      region={region}
                      colorMode={colorMode}
                      compact={narrow}
                      height={narrow ? 620 : 520}
                      onSelectCountry={(iso3) => navigate(`/country/${iso3}`)}
                    />
                  ) : null}
                </Suspense>
              )}
              {mapData ? (
                <ChartExport
                  item={{
                    targetId: 'explore-map',
                    bundle: 'geo',
                    filename: `orbichron-${indicatorId}-${currentYear ?? 'latest'}-map`,
                  }}
                />
              ) : null}
              {mapData ? (
                <div className={`year-card ${playing ? 'is-playing' : ''}`} aria-label={`Year shown: ${currentYear ?? 'unknown'}`}>
                  <div className="year-card-main">
                    <span className="year-card-kicker">
                      {playing ? '▶ Playing' : atEnd && years.length > 1 ? 'Latest year' : 'Year shown'}
                    </span>
                    <span className="year-card-year" key={currentYear ?? 'none'}>{currentYear ?? '—'}</span>
                    <span className="year-card-sub">
                      {indicator.short_name ?? indicator.name} · {indicator.unit}
                    </span>
                  </div>
                  <div className="year-card-side">
                    <div className="year-card-progress" role="presentation">
                      <span className="year-card-progress-fill" style={{ width: `${progressPct}%` }} />
                      <span className="year-card-progress-dot" style={{ left: `${progressPct}%` }} />
                    </div>
                    <div className="year-card-range">
                      <span>{years[0] ?? '—'}</span>
                      <span className="year-card-count">
                        {yearIndex >= 0 ? `Year ${yearIndex + 1} of ${years.length}` : `${years.length} years`}
                      </span>
                      <span>{years[years.length - 1] ?? '—'}</span>
                    </div>
                    <p className="year-card-note">
                      {mapData.values.length} of {totalEconomies} economies have data ·{' '}
                      {playing
                        ? 'Press Pause to stop early; playback stops by itself at the last year.'
                        : years.length > 1 && atEnd
                          ? 'Playback finished here — press Play to restart from the first year.'
                          : years.length > 1
                            ? 'Press Play to step through the years. Drag the slider above to jump.'
                            : 'Only one year is available for this indicator.'}
                    </p>
                  </div>
                </div>
              ) : null}
              <p className="chart-note muted">
                {colorMode === 'value'
                  ? 'Grey land = no data for the selected year.'
                  : `Colours show ${colorMode === 'income' ? 'income group' : 'world region'}, so every economy is coloured even without a value for ${currentYear ?? 'this year'}.`}{' '}
                Drag to move. Zoom out stops at the first view. Pick a map region above to focus on that part of the
                world over time. Small states may not be drawn at this map scale; use the table.
                <span className="no-print"> Double-click / double-tap a country to open its profile.</span>
              </p>
              <details className="glossary">
                <summary>What the words on this graph mean</summary>
                <dl className="glossary-grid">
                  <div>
                    <dt>Indicator</dt>
                    <dd>
                      {indicator.name}. {indicator.description}
                    </dd>
                  </div>
                  <div>
                    <dt>Unit</dt>
                    <dd>Every value on the map is in {indicator.unit}.</dd>
                  </div>
                  <div>
                    <dt>Grey land (no data)</dt>
                    <dd>The country has no value for the selected year. A missing value never means zero.</dd>
                  </div>
                  <div>
                    <dt>Rank</dt>
                    <dd>Rank 1 is the highest value among the economies with data in that year.</dd>
                  </div>
                  <div>
                    <dt>2–98th percentile cap</dt>
                    <dd>
                      The colour scale stops at the 2nd and 98th percentile. A few very high or very low values do
                      not hide the rest of the world.
                    </dd>
                  </div>
                  <div>
                    <dt>Linear scale</dt>
                    <dd>Equal steps in colour show equal changes in value.</dd>
                  </div>
                  <div>
                    <dt>Log scale</dt>
                    <dd>
                      Equal steps in colour show equal percentage changes. Use it when values span a wide range. It
                      needs positive values only.
                    </dd>
                  </div>
                  <div>
                    <dt>Map region</dt>
                    <dd>
                      Pick a continent to lock the map to that region. Play and the year slider still show the region
                      over time. Drag to move inside the region. Zoom out stops at the region view.
                    </dd>
                  </div>
                  <div>
                    <dt>Play</dt>
                    <dd>
                      Moves through the years one by one and stops at the latest year — it does not loop. Years
                      load ahead of time, so the map changes fast. Press Pause to stop early, drag the slider to
                      pick a year, or press Play again at the end to restart from the first year.
                    </dd>
                  </div>
                </dl>
              </details>
              <Attribution source={indicator.source} />
            </section>

            <aside className="card side-card explore-side" aria-label="About this indicator">
              <h2>About this indicator</h2>
              <div className="explore-stat-grid" aria-label="Coverage summary">
                <div className="explore-stat">
                  <span className="explore-stat-value">{currentYear ?? '—'}</span>
                  <span className="explore-stat-label">Year shown</span>
                </div>
                <div className="explore-stat">
                  <span className="explore-stat-value">{mapData ? mapData.values.length : '—'}</span>
                  <span className="explore-stat-label">With data this year</span>
                </div>
                <div className="explore-stat">
                  <span className="explore-stat-value">{coveragePct !== null ? coveragePct + '%' : '—'}</span>
                  <span className="explore-stat-label">Coverage</span>
                </div>
                <div className="explore-stat">
                  <span className="explore-stat-value">{indicator.default_year ?? '—'}</span>
                  <span className="explore-stat-label">Broadest recent year</span>
                </div>
              </div>
              <dl className="facts">
                <div>
                  <dt>Unit</dt>
                  <dd>{indicator.unit}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>
                    {indicator.source.homepage ? (
                      <a href={indicator.source.homepage} target="_blank" rel="noopener noreferrer">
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
                  <strong>Derived indicator.</strong> Trade balance is calculated by Orbichron as exports minus imports.
                </div>
              ) : null}
              <p className="muted small">
                Values are annual. The map uses the selected year only; a missing year never means zero. Each map
                colour is capped at the 2nd and 98th percentile so outliers do not hide the rest of the world.
              </p>
              <p className="muted small"><a href="#numbers-guide">Not sure what K, M, B, TWh or “per capita” mean? See the numbers guide ↓</a></p>
              <a className="btn btn-primary explore-download" href={apiUrl('/download', { indicators: indicatorId, format: 'csv' })}>
                Download this indicator (CSV)
              </a>
            </aside>
          </div>

          <div className="explore-grid-2">
            <section className="card table-card" id="explore-rankings" aria-label="Ranked table">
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
              <p className="rank-basis">
                Ranked by <strong>{indicator.short_name ?? indicator.name}</strong> ({indicator.unit}) — highest value first, in{' '}
                {currentYear ?? 'the selected year'}. Rank 1 = the largest value.
              </p>
              {rows.length === 0 ? (
                <p className="state state-empty">No economies have data for {currentYear ?? 'this year'}.</p>
              ) : (
                <>
                  <h3 className="chart-subtitle">
                    Top 10 economies by {indicator.short_name ?? indicator.name}
                  </h3>
                  <div id="explore-top-bars" ref={barsWatch.ref}>
                    {barsWatch.near && idleReady ? (
                      <Suspense fallback={<ChartSkeleton height={narrow ? 300 : 340} />}>
                        <BarChart
                        items={topBars}
                        format={(value) => formatValue(value, indicator.unit, indicator.decimals)}
                        height={narrow ? 300 : 340}
                        compact={narrow}
                          onSelect={(iso3) => navigate(`/country/${iso3}`)}
                        />
                      </Suspense>
                    ) : (
                      <ChartSkeleton height={narrow ? 300 : 340} />
                    )}
                    <ChartExport
                      item={{
                        targetId: 'explore-top-bars',
                        bundle: 'cartesian',
                        filename: `orbichron-${indicatorId}-${currentYear ?? 'latest'}-top10`,
                      }}
                    />
                  </div>
                  <p className="chart-note muted print-only">
                    This PDF shows the top 25 economies. Open the page or download the CSV file for the full ranking.
                  </p>
                  <p className="chart-note muted no-print">Click a bar to select it. Double-click / double-tap a bar to open the country profile.</p>
                  <h3 className="chart-subtitle">Full ranking</h3>
                  <div className="table-scroll">
                    <table className="data-table">
                      <caption className="sr-only">
                        {indicator.name} in {currentYear}, ranked by value, highest first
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
                </>
              )}
              <p className="chart-note muted">
                {rows.length} economies have a value in {currentYear ?? 'this year'} and are ranked. An economy with no
                value is not ranked; a missing value never means zero.
              </p>
            </section>

            <section className="card chart-card trend-card" id="explore-trend" aria-label="Time trend">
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
              <div className="trend-pickers">
                <div className="chip-row">
                  <span className="picker-label">Countries</span>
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
                  <Dropdown
                    id="trend-country"
                    label="Add a country to the trend"
                    value=""
                    options={countryOptions}
                    onChange={addTrendCountry}
                    placeholder={trendCountries.length >= MAX_TREND_COUNTRIES ? 'Maximum 4 countries' : 'Add a country…'}
                    searchable
                    searchPlaceholder="Search countries…"
                    disabled={trendCountries.length >= MAX_TREND_COUNTRIES}
                    className="inline-dropdown"
                  />
                </div>
                <div className="chip-row">
                  <span className="picker-label">Indicator</span>
                  <Dropdown
                    id="trend-indicator"
                    label="Indicator for the trend chart"
                    value={trendIndicator?.id ?? indicatorId}
                    options={trendIndicatorOptions}
                    onChange={setTrendIndicator}
                    placeholder="Choose an indicator…"
                    searchable
                    searchPlaceholder="Search indicators…"
                    className="inline-dropdown trend-indicator-picker"
                  />
                  {trendIndicator && trendIndicator.id !== indicatorId ? (
                    <button type="button" className="link-btn" onClick={() => setTrendIndicator(indicatorId)}>
                      Use map indicator
                    </button>
                  ) : null}
                </div>
              </div>
              {trendIndicator ? (
                <>
                  <TrendBlock indicator={trendIndicator} countries={trendCountries} narrow={narrow} onPointOpen={(seriesName) => { if (seriesName !== 'World median') { const match = allCountries.find((c) => c.name === seriesName); if (match) navigate(`/country/${match.iso3}`); } }} />
                  <ChartExport
                    item={{
                      targetId: 'explore-trend',
                      bundle: 'cartesian',
                      filename: `orbichron-${trendIndicator.id}-trend`,
                    }}
                  />
                </>
              ) : null}
              <p className="chart-note muted">
                Dashed line = median of all economies with a value in each year. Add up to {MAX_TREND_COUNTRIES}{' '}
                countries to compare with the world median. The chart shows one indicator at a time; pick another
                indicator above to change it.
              </p>
              <details className="glossary">
                <summary>What the lines mean</summary>
                <dl className="glossary-grid">
                  <div>
                    <dt>Dashed line (World median)</dt>
                    <dd>
                      The middle value of all economies with data in that year. Half of them are higher and half are
                      lower.
                    </dd>
                  </div>
                  <div>
                    <dt>Line break</dt>
                    <dd>The country has no value for that year. The value is not zero.</dd>
                  </div>
                  <div>
                    <dt>Unit</dt>
                    <dd>The unit under each chart title applies to the whole chart.</dd>
                  </div>
                </dl>
              </details>
            </section>
          </div>

          <WorldOverview catalog={catalog} narrow={narrow} onJumpToIndicator={(id) => { setPlaying(false); set({ indicator: id, year: null }); }} />

          <section className="card numbers-guide" id="numbers-guide" aria-label="What the numbers and symbols mean">
            <div className="card-head">
              <h2>What K, M, B — and the other symbols — mean</h2>
              <span className="pill pill-small">Plain-English guide</span>
            </div>
            <p className="muted">
              Orbichron shortens very large numbers so they fit on charts. The letter simply replaces a lot of
              zeros — it never changes the real value. For example, <strong>$4.2B</strong> is exactly{' '}
              <strong>$4,200,000,000</strong>.
            </p>

            <div className="numbers-guide-grid">
              <div className="numbers-group">
                <h3>Big-number shortcuts</h3>
                <dl>
                  <div><dt><span className="sym">K</span> Thousand</dt><dd>1,000 — e.g. 12K = 12,000</dd></div>
                  <div><dt><span className="sym">M</span> Million</dt><dd>1,000,000 — e.g. 3.5M = 3,500,000</dd></div>
                  <div><dt><span className="sym">B</span> Billion</dt><dd>1,000,000,000 — e.g. $900B = $900,000,000,000</dd></div>
                  <div><dt><span className="sym">T</span> Trillion</dt><dd>1,000,000,000,000 (a thousand billions)</dd></div>
                </dl>
              </div>

              <div className="numbers-group">
                <h3>Units you will see here</h3>
                <dl>
                  <div><dt><span className="sym">US$</span> Current dollars</dt><dd>Money in US dollars, at that year’s prices — not adjusted for inflation. Good for comparing sizes in money terms.</dd></div>
                  <div><dt><span className="sym">intl. $</span> PPP dollars</dt><dd>“International dollars” remove price differences between countries (PPP = purchasing power parity), so they are better for comparing living standards.</dd></div>
                  <div><dt><span className="sym">%</span> Percent</dt><dd>Parts out of 100. “% of GDP” means a share of the whole economy; “annual %” means the change over one year (e.g. inflation or population growth).</dd></div>
                  <div><dt><span className="sym">per capita</span> Per person</dt><dd>The total divided by the number of people, so big and small countries can be compared fairly.</dd></div>
                  <div><dt><span className="sym">TWh</span> Terawatt-hours</dt><dd>A very large amount of energy/electricity. 1 TWh = 1 billion kWh.</dd></div>
                  <div><dt><span className="sym">kWh</span> Kilowatt-hours</dt><dd>Energy use per person, e.g. “kWh per person”.</dd></div>
                  <div><dt><span className="sym">t CO₂</span> Tonnes of CO₂</dt><dd>Tonnes of carbon dioxide emitted per person.</dd></div>
                  <div><dt><span className="sym">people</span> Head count</dt><dd>Simply the number of people (population).</dd></div>
                </dl>
              </div>

              <div className="numbers-group">
                <h3>Indicator words</h3>
                <dl>
                  <div><dt>GDP</dt><dd>Gross domestic product — the total value of everything a country produces in a year.</dd></div>
                  <div><dt>Inflation (CPI)</dt><dd>How fast everyday prices (consumer price index) rise over a year.</dd></div>
                  <div><dt>Trade balance</dt><dd>Exports minus imports (not a World Bank series — calculated by Orbichron).</dd></div>
                  <div><dt>Renewables / low-carbon share</dt><dd>The % of energy or electricity coming from renewable or low-carbon sources.</dd></div>
                  <div><dt><span className="sym">n/a</span> No data</dt><dd>No value was published for that year. It is <strong>not zero</strong> — grey countries on the map mean “no data”.</dd></div>
                  <div><dt>Rank 1</dt><dd>The highest value that year. Rank still depends on whether higher or lower is “better” for that indicator.</dd></div>
                </dl>
              </div>
            </div>

            <div className="numbers-current">
              <strong>For the indicator you are viewing now — {indicator.short_name ?? indicator.name}:</strong>{' '}
              unit shown on the charts is “{indicator.unit}”.{' '}
              {indicator.unit.includes('per person') || indicator.unit.includes('per capita')
                ? '“Per person” means the total has already been divided by population, so countries of different sizes are comparable.'
                : indicator.unit.startsWith('%') || indicator.unit.includes('%')
                  ? 'Percentages are shares or yearly changes — always check whether it says “% of GDP”, “% of electricity”, or just “annual %”.'
                  : indicator.unit === 'people'
                    ? 'This is a head count of people, shortened with K / M / B when large (e.g. 1.4B = 1.4 billion people).'
                    : indicator.unit.startsWith('current')
                      ? 'Current dollars are at that year’s prices and exchange rates; K / M / B / T are just shortened zeros.'
                      : 'K / M / B / T are shortened zeros (thousand / million / billion / trillion).'}
            </div>
          </section>

        </>
      )}
    </div>
  );
}
