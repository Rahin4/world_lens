import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-geo-dist-min';
import { apiGet, type Country, type CountryProfile, type MapValue } from '../api/client';
import { formatCompact, formatValue } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { COUNTRY_LABEL_META } from '../lib/mapGeo';
import type { MapRegion } from '../lib/mapRegions';
import { MinusIcon, PlusIcon, ResetIcon } from './Icons';

const Plot = createPlotlyComponent(Plotly);

interface Props {
  values: MapValue[];
  countries: Country[];
  name: string;
  unit: string;
  decimals: number;
  year: number;
  scale: 'linear' | 'log';
  sourceName: string;
  region: MapRegion;
  compact?: boolean;
  height?: number;
  onSelectCountry: (iso3: string) => void;
}

interface ViewRange {
  lon: [number, number];
  lat: [number, number];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(base + 1, sorted.length - 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

const MIN_LON_SPAN = 16;
const MIN_LAT_SPAN = 10;

/** Short names for map labels, so long World Bank names do not cover their neighbours. */
const SHORT_NAMES: Record<string, string> = {
  'Bahamas, The': 'Bahamas',
  'Congo, Dem. Rep.': 'DR Congo',
  'Congo, Rep.': 'Congo',
  'Egypt, Arab Rep.': 'Egypt',
  'Gambia, The': 'Gambia',
  'Hong Kong SAR, China': 'Hong Kong',
  'Iran, Islamic Rep.': 'Iran',
  "Korea, Dem. People's Rep.": 'North Korea',
  'Korea, Rep.': 'South Korea',
  'Kyrgyz Republic': 'Kyrgyzstan',
  'Lao PDR': 'Laos',
  'Macao SAR, China': 'Macao',
  'Micronesia, Fed. Sts.': 'Micronesia',
  'Russian Federation': 'Russia',
  'Slovak Republic': 'Slovakia',
  'Somalia, Fed. Rep.': 'Somalia',
  'Syrian Arab Republic': 'Syria',
  'Venezuela, RB': 'Venezuela',
  'Yemen, Rep.': 'Yemen',
  'Central African Republic': 'C. African Rep.',
  'United Arab Emirates': 'UAE',
  'Bosnia and Herzegovina': 'Bosnia & Herz.',
  'Trinidad and Tobago': 'Trinidad & Tobago',
  'Equatorial Guinea': 'Eq. Guinea',
  'Dominican Republic': 'Dominican Rep.',
  'Antigua and Barbuda': 'Antigua & Barbuda',
  'Saint Vincent and the Grenadines': 'St. Vincent',
  'South Sudan': 'S. Sudan',
  'Solomon Islands': 'Solomon Is.',
  'Marshall Islands': 'Marshall Is.',
};

const OCEAN_LABELS = [
  { text: 'NORTH PACIFIC OCEAN', lon: -150, lat: 22 },
  { text: 'SOUTH PACIFIC OCEAN', lon: -122, lat: -36 },
  { text: 'NORTH ATLANTIC OCEAN', lon: -36, lat: 32 },
  { text: 'SOUTH ATLANTIC OCEAN', lon: -16, lat: -32 },
  { text: 'INDIAN OCEAN', lon: 78, lat: -26 },
  { text: 'ARCTIC OCEAN', lon: -10, lat: 81 },
  { text: 'SOUTHERN OCEAN', lon: 70, lat: -55 },
] as const;

function shortName(name: string): string {
  return SHORT_NAMES[name] ?? name;
}

/** Regional-indicator flag emoji from an ISO-2 code. Empty string when unknown. */
function flagEmoji(iso2: string | null | undefined): string {
  if (!iso2 || iso2.length !== 2) return '';
  const base = 127397;
  return String.fromCodePoint(...[...iso2.toUpperCase()].map((c) => base + c.charCodeAt(0)));
}

/** Keep one axis inside its base view: zoom-out stops at the base span, and drag stays inside. */
function clampAxis(range: [number, number], base: [number, number], minSpan: number): [number, number] {
  const baseSpan = base[1] - base[0];
  const span = Math.min(baseSpan, Math.max(Math.min(minSpan, baseSpan), range[1] - range[0]));
  const center = Math.min(base[1] - span / 2, Math.max(base[0] + span / 2, (range[0] + range[1]) / 2));
  return [center - span / 2, center + span / 2];
}

function clampView(lon: [number, number], lat: [number, number], base: ViewRange): ViewRange {
  return {
    lon: clampAxis(lon, base.lon, MIN_LON_SPAN),
    lat: clampAxis(lat, base.lat, MIN_LAT_SPAN),
  };
}

/** World choropleth with HD (50m) borders and readable country labels.
 *  Geometry is self-hosted from /geo/world_50m.json. The view is fixed to a
 *  base region view: drag moves inside it, zoom-in is allowed, and zoom-out
 *  never goes wider than the first view of the selected region. */
export default function MapChart({
  values,
  countries,
  name,
  unit,
  decimals,
  year,
  scale,
  sourceName,
  region,
  compact = false,
  height = 520,
  onSelectCountry,
}: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const plotRef = useRef<unknown>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [wrapWidth, setWrapWidth] = useState(0);
  const dragRef = useRef<{ id: number; x: number; y: number; view: ViewRange; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const pendingViewRef = useRef<ViewRange | null>(null);

  // Label placement needs the real map width (phone vs desktop). Bucket the
  // width to 80px steps: rebuilding the HD figure on every resize pixel was
  // a main source of lag.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      setWrapWidth((prev) => {
        const bucket = Math.round(w / 80) * 80;
        return Math.abs(bucket - prev) >= 80 ? bucket : prev;
      });
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const base = useMemo<ViewRange>(
    () => ({ lon: [...region.lon] as [number, number], lat: [...region.lat] as [number, number] }),
    [region],
  );
  const baseRef = useRef<ViewRange>(base);
  baseRef.current = base;
  // Viewport lives in a ref, NOT React state: pan/zoom must never rebuild the
  // figure. Plotly keeps the user's view itself thanks to uirevision below.
  const viewRef = useRef<ViewRange>(base);

  // HD hover profile: iso of the country under the cursor (null over ocean).
  // The card is positioned via a ref so mousemove never re-renders.
  const [hoverIso, setHoverIso] = useState<string | null>(null);
  const hoverCardRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const queryClient = useQueryClient();
  const valueByIso = useMemo(() => new Map(values.map((v) => [v.iso3, v])), [values]);
  const countryByIso = useMemo(() => new Map(countries.map((c) => [c.iso3, c])), [countries]);
  const hoverPoint = hoverIso ? valueByIso.get(hoverIso) : undefined;
  const hoverCountry = hoverIso ? countryByIso.get(hoverIso) : undefined;

  // Warm the full country profile while the user hovers, so a click opens it instantly.
  useEffect(() => {
    if (!hoverIso) return;
    const timer = window.setTimeout(() => {
      void queryClient.prefetchQuery({
        queryKey: ['country', hoverIso],
        queryFn: () => apiGet<CountryProfile>(`/countries/${hoverIso}`),
        staleTime: 5 * 60_000,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [hoverIso, queryClient]);

  useEffect(() => {
    if (hoverIso) positionHoverCard(lastPointerRef.current.x, lastPointerRef.current.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverIso]);

  const positionHoverCard = (clientX: number, clientY: number) => {
    const card = hoverCardRef.current;
    const wrap = wrapRef.current;
    if (!card || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const flipX = x > rect.width - 320;
    const flipY = y > rect.height - 210;
    card.style.transform = `translate(${flipX ? x - 296 : x + 16}px, ${flipY ? y - 176 : y + 14}px)`;
  };

  const relayoutGeo = (lon: [number, number], lat: [number, number]) => {
    const gd = plotRef.current as (HTMLElement & { _fullLayout?: unknown }) | null;
    const relayout = (Plotly as unknown as { relayout?: (g: HTMLElement, u: object) => Promise<unknown> }).relayout;
    // Wait until Plotly has finished its first draw; relayout before that has no layout to read.
    if (gd?._fullLayout && typeof relayout === 'function') {
      void relayout(gd, { 'geo.lonaxis.range': lon, 'geo.lataxis.range': lat });
    }
  };

  const applyView = (lon: [number, number], lat: [number, number]) => {
    const next = clampView(lon, lat, baseRef.current);
    viewRef.current = next;
    // One relayout per animation frame keeps dragging smooth with HD shapes.
    pendingViewRef.current = next;
    if (frameRef.current == null) {
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        const pending = pendingViewRef.current;
        if (pending) relayoutGeo(pending.lon, pending.lat);
      });
    }
  };

  // A new region sets a new fixed starting view.
  useEffect(() => {
    viewRef.current = base;
    relayoutGeo(base.lon, base.lat);
    return () => {
      if (frameRef.current != null) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  const zoomBy = (factor: number) => {
    const { lon, lat } = viewRef.current;
    const lonSpan = (lon[1] - lon[0]) * factor;
    const latSpan = (lat[1] - lat[0]) * factor;
    const lonCenter = (lon[0] + lon[1]) / 2;
    const latCenter = (lat[0] + lat[1]) / 2;
    applyView(
      [lonCenter - lonSpan / 2, lonCenter + lonSpan / 2],
      [latCenter - latSpan / 2, latCenter + latSpan / 2],
    );
  };

  const resetView = () => applyView(baseRef.current.lon, baseRef.current.lat);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.map-zoom-btn')) return;
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      view: { lon: [...viewRef.current.lon] as [number, number], lat: [...viewRef.current.lat] as [number, number] },
      moved: false,
    };
    suppressClickRef.current = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional (older browsers).
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    if (!dragRef.current && hoverIso) positionHoverCard(event.clientX, event.clientY);
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    suppressClickRef.current = true;
    const gd = plotRef.current as (HTMLElement & { _fullLayout?: { _size?: { w: number; h: number } } }) | null;
    const plotW = gd?._fullLayout?._size?.w || Math.max(160, (wrapRef.current?.clientWidth ?? 320) - (compact ? 46 : 62));
    const plotH = gd?._fullLayout?._size?.h || height;
    const lonSpan = drag.view.lon[1] - drag.view.lon[0];
    const latSpan = drag.view.lat[1] - drag.view.lat[0];
    let contentW: number;
    let contentH: number;
    if (region.id === 'world') {
      contentW = plotW;
      contentH = plotW / 1.9;
    } else {
      const aspect = lonSpan / Math.max(1, latSpan);
      contentW = plotW;
      contentH = plotW / aspect;
      if (contentH > plotH) {
        contentH = plotH;
        contentW = plotH * aspect;
      }
    }
    // Drag right moves the map right, so the view moves left (lower longitude).
    const dLon = (dx * lonSpan) / Math.max(1, contentW);
    const dLat = (dy * latSpan) / Math.max(1, contentH);
    applyView(
      [drag.view.lon[0] - dLon, drag.view.lon[1] - dLon],
      [drag.view.lat[0] + dLat, drag.view.lat[1] + dLat],
    );
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      // A drag should never count as a click on a country.
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);
    }
  };

  // Remember the viewport Plotly reports, but never trigger a React re-render.
  // If a drag or zoom goes past the base region, pull the view back.
  const rememberView = (event: Record<string, unknown>) => {
    const lon = event['geo.lonaxis.range'] as [number, number] | undefined;
    const lat = event['geo.lataxis.range'] as [number, number] | undefined;
    if (!lon || !lat) return;
    const next = clampView(lon, lat, baseRef.current);
    viewRef.current = next;
    const moved =
      Math.abs(next.lon[0] - lon[0]) > 0.01 ||
      Math.abs(next.lon[1] - lon[1]) > 0.01 ||
      Math.abs(next.lat[0] - lat[0]) > 0.01 ||
      Math.abs(next.lat[1] - lat[1]) > 0.01;
    if (moved) relayoutGeo(next.lon, next.lat);
  };

  const figure = useMemo(() => {
    if (values.length === 0) return null;
    const nameByIso = new Map(countries.map((c) => [c.iso3, c.name]));
    const sorted = values.map((v) => v.value).sort((a, b) => a - b);
    const low = quantile(sorted, 0.02);
    const high = quantile(sorted, 0.98);
    const canLog = low > 0 && high > 0;
    const effectiveScale = scale === 'log' && canLog ? 'log' : 'linear';
    const logLow = Math.log10(Math.max(low, 1e-9));
    const logHigh = Math.log10(Math.max(high, 1e-8));
    const count = values.length;
    const zoomedRegion = region.id !== 'world';
    const labelSize = compact ? (zoomedRegion ? 10.4 : 9.2) : zoomedRegion ? 12.4 : 11.4;
    const oceanSize = compact ? 7.5 : 10;
    const mapW = wrapWidth || (compact ? 330 : 860);
    const drawW = Math.max(160, mapW - (compact ? 46 : 62));
    const drawH = Math.max(120, height - 16);
    const lonSpan = base.lon[1] - base.lon[0];
    const latSpan = base.lat[1] - base.lat[0];
    const project = (lon: number, lat: number) => ({
      x: ((lon - base.lon[0]) / lonSpan) * drawW,
      y: ((base.lat[1] - lat) / latSpan) * drawH,
    });
    const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
    const overlaps = (box: { x0: number; x1: number; y0: number; y1: number }) =>
      boxes.some((b) => !(box.x1 <= b.x0 || box.x0 >= b.x1 || box.y1 <= b.y0 || box.y0 >= b.y1));

    const colorbar: Record<string, unknown> = {
      thickness: 13,
      len: 0.72,
      x: 1.01,
      outlinewidth: 0,
      tickfont: { size: compact ? 10.5 : 12, color: t.text },
      ticks: 'outside',
      tickcolor: t.border,
    };

    if (effectiveScale === 'log') {
      const tickvals: number[] = [];
      const ticktext: string[] = [];
      const startExp = Math.floor(logLow);
      const endExp = Math.ceil(logHigh);
      for (let exp = startExp; exp <= endExp; exp += 1) {
        const value = 10 ** exp;
        if (value >= low && value <= high) {
          tickvals.push(Math.log10(value));
          ticktext.push(formatCompact(value));
        }
      }
      if (tickvals.length < 3) {
        for (let exp = startExp; exp <= endExp; exp += 1) {
          for (const multiple of [2, 5]) {
            const value = multiple * 10 ** exp;
            if (value > low && value < high) {
              tickvals.push(Math.log10(value));
              ticktext.push(formatCompact(value));
            }
          }
        }
        const paired = tickvals
          .map((v, i) => ({ v, text: ticktext[i] }))
          .sort((a, b) => a.v - b.v);
        colorbar.tickvals = paired.map((p) => p.v);
        colorbar.ticktext = paired.map((p) => p.text);
      } else {
        colorbar.tickvals = tickvals;
        colorbar.ticktext = ticktext;
      }
    } else {
      colorbar.tickformat = '~s';
    }

    const trace = {
      type: 'choropleth',
      locationmode: 'ISO-3',
      locations: values.map((v) => v.iso3),
      z: values.map((v) => (effectiveScale === 'log' ? Math.log10(v.value) : v.value)),
      customdata: values.map((v) => [
        nameByIso.get(v.iso3) ?? v.iso3,
        formatValue(v.value, unit, decimals),
        v.rank,
        count,
        year,
        sourceName,
      ]),
      colorscale: t.colorscale,
      zmin: effectiveScale === 'log' ? logLow : low,
      zmax: effectiveScale === 'log' ? logHigh : high,
      marker: { line: { width: 1.15, color: t.border } },
      colorbar,
      // No built-in Plotly tooltip: the custom HD profile card replaces it
      // (and the on-canvas names fade out while you hover).
      hoverinfo: 'none',
    };

    // Pick readable country labels: biggest countries first, skip any label that would touch one already placed.
    const labelCandidates = countries
      .map((c) => ({ country: c, meta: COUNTRY_LABEL_META[c.iso3] }))
      .filter(({ country, meta }) => {
        if (!meta) return false;
        if (meta.lon < region.lon[0] || meta.lon > region.lon[1]) return false;
        if (meta.lat < region.lat[0] || meta.lat > region.lat[1]) return false;
        return Boolean(nameByIso.get(country.iso3));
      })
      .sort((a, b) => b.meta.area - a.meta.area);
    const labels: typeof labelCandidates = [];
    for (const candidate of labelCandidates) {
      const label = shortName(nameByIso.get(candidate.country.iso3) ?? candidate.country.iso3);
      const point = project(candidate.meta.lon, candidate.meta.lat);
      const halfW = (label.length * labelSize * 0.62) / 2 + 3;
      const halfH = labelSize * 0.74 + 2;
      const box = { x0: point.x - halfW, x1: point.x + halfW, y0: point.y - halfH, y1: point.y + halfH };
      if (box.x0 < 0 || box.x1 > drawW || box.y0 < 0 || box.y1 > drawH) continue;
      if (overlaps(box)) continue;
      boxes.push(box);
      labels.push(candidate);
    }

    // Ocean names add context, like a printed world map. They only appear where they fit in open water.
    const oceanText = OCEAN_LABELS.filter((o) => {
      if (o.lon < region.lon[0] || o.lon > region.lon[1] || o.lat < region.lat[0] || o.lat > region.lat[1]) return false;
      if (compact && !zoomedRegion) return false;
      const point = project(o.lon, o.lat);
      const halfW = (o.text.length * oceanSize * 0.66) / 2 + 4;
      const halfH = oceanSize * 0.74 + 2;
      const box = { x0: point.x - halfW, x1: point.x + halfW, y0: point.y - halfH, y1: point.y + halfH };
      if (box.x0 < 0 || box.x1 > drawW || box.y0 < 0 || box.y1 > drawH) return false;
      if (overlaps(box)) return false;
      boxes.push(box);
      return true;
    });
    const oceanTrace = {
      type: 'scattergeo',
      mode: 'text',
      lon: oceanText.map((o) => o.lon),
      lat: oceanText.map((o) => o.lat),
      text: oceanText.map((o) => o.text),
      textfont: { size: oceanSize, color: t.oceanLabel, family: 'Segoe UI, system-ui, sans-serif' },
      textposition: 'middle center',
      hoverinfo: 'skip',
      showlegend: false,
    };

    const labelTrace = {
      type: 'scattergeo',
      mode: 'text',
      lon: labels.map(({ meta }) => meta.lon),
      lat: labels.map(({ meta }) => meta.lat),
      text: labels.map(({ country }) => shortName(nameByIso.get(country.iso3) ?? country.iso3)),
      customdata: labels.map(({ country }) => country.iso3),
      textfont: {
        size: labelSize,
        color: t.mapLabel,
        family: 'Segoe UI, system-ui, -apple-system, Arial, sans-serif',
      },
      textposition: 'middle center',
      hoverinfo: 'skip',
      showlegend: false,
    };

    const layout = {
      height,
      uirevision: `worldlens-map-${region.id}`,
      margin: { l: 0, r: 0, t: 8, b: 0 },
      paper_bgcolor: t.ocean,
      plot_bgcolor: t.ocean,
      font: { family: 'inherit', color: t.text, size: 12 },
      showlegend: false,
      // Pan is handled by the map wrapper so the view can be clamped to the region.
      dragmode: false,
      geo: {
        scope: 'world',
        resolution: 50,
        projection: { type: 'natural earth' },
        showland: true,
        landcolor: t.land,
        showcountries: true,
        countrycolor: t.border,
        countrywidth: 1.15,
        showcoastlines: true,
        coastcolor: t.coast,
        coastwidth: 1.1,
        showocean: true,
        oceancolor: t.ocean,
        showframe: false,
        bgcolor: t.ocean,
        lataxis: { range: base.lat, showgrid: false },
        lonaxis: { range: base.lon, showgrid: false },
      },
    };
    return { trace, oceanTrace, labelTrace, layout };
  }, [values, countries, unit, decimals, year, scale, sourceName, height, t, region, compact, base, wrapWidth]);

  if (!figure) {
    return (
      <div className="chart-empty" style={{ height }}>
        <p>
          <strong>No data for {year}.</strong> Try another year, or pick a different indicator.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className={hoverIso ? 'map-wrap is-hovering' : 'map-wrap'}
      onPointerLeave={() => setHoverIso(null)}
      style={{ '--map-label-halo': t.mapLabelHalo } as CSSProperties}
      data-region={region.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div className="map-zoom-controls" role="group" aria-label="Map zoom">
        <button type="button" className="map-zoom-btn" onClick={() => zoomBy(0.65)} aria-label="Zoom in" title="Zoom in">
          <PlusIcon size={18} />
        </button>
        <button type="button" className="map-zoom-btn" onClick={() => zoomBy(1.54)} aria-label="Zoom out" title="Zoom out (stops at the first view)">
          <MinusIcon size={18} />
        </button>
        <button type="button" className="map-zoom-btn map-zoom-reset" onClick={resetView} aria-label="Reset map view" title={`Reset to ${region.label} view`}>
          <ResetIcon size={17} />
        </button>
      </div>
      <Plot
        ref={(instance: unknown) => { plotRef.current = instance; }}
        data={[figure.trace, figure.oceanTrace, figure.labelTrace]}
        layout={figure.layout}
        config={{ ...PLOTLY_CONFIG, displayModeBar: false, scrollZoom: false }}
        style={{ width: '100%', height }}
        onRelayout={(event: Record<string, unknown>) => rememberView(event)}
        onClick={(event: { points?: { location?: string; customdata?: unknown }[] }) => {
          if (suppressClickRef.current) return;
          const point = event?.points?.[0];
          const iso3 = point?.location ?? (typeof point?.customdata === 'string' ? point.customdata : undefined);
          if (iso3) onSelectCountry(iso3);
        }}
        onHover={(event: { points?: { location?: string }[] }) => {
          const iso3 = event?.points?.[0]?.location;
          if (iso3) setHoverIso((prev) => (prev === iso3 ? prev : iso3));
        }}
        onUnhover={() => setHoverIso(null)}
      />
      {hoverIso && hoverCountry ? (
        <div className="map-hover-card" ref={hoverCardRef} role="status" aria-label={`Profile for ${hoverCountry.name}`}>
          <div className="map-hover-head">
            <span className="map-hover-flag" aria-hidden="true">{flagEmoji(hoverCountry.iso2)}</span>
            <span className="map-hover-titles">
              <strong>{hoverCountry.name}</strong>
              <span>{hoverCountry.iso3}{hoverCountry.capital ? ` · ${hoverCountry.capital}` : ''}</span>
            </span>
            <span className="map-hover-year">{year}</span>
          </div>
          {[hoverCountry.region, hoverCountry.income_level].filter(Boolean).length ? (
            <p className="map-hover-meta">{[hoverCountry.region, hoverCountry.income_level].filter(Boolean).join(' · ')}</p>
          ) : null}
          <p className="map-hover-indicator">{name}</p>
          {hoverPoint ? (
            <>
              <p className="map-hover-value">{formatValue(hoverPoint.value, unit, decimals)}</p>
              <div className="map-hover-rankbar" aria-hidden="true">
                <span style={{ width: `${Math.max(2, Math.min(100, (1 - (hoverPoint.rank - 1) / Math.max(1, values.length))) * 100)}%` }} />
              </div>
              <p className="map-hover-rank">Rank #{hoverPoint.rank} of {values.length} economies</p>
            </>
          ) : (
            <p className="map-hover-value muted">No {year} data</p>
          )}
          <p className="map-hover-foot">
            <span>{sourceName}</span>
            <span className="map-hover-open">Click for full profile →</span>
          </p>
        </div>
      ) : null}
    </div>
  );
}
