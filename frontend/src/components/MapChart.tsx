import { useMemo, useRef } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-geo-dist-min';
import type { Country, MapValue } from '../api/client';
import { formatCompact, formatValue } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';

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
  height?: number;
  onSelectCountry: (iso3: string) => void;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(base + 1, sorted.length - 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

const WORLD_LON: [number, number] = [-180, 180];
const WORLD_LAT: [number, number] = [-58, 84];
const WORLD_VIEW = { lonaxis: { range: WORLD_LON }, lataxis: { range: WORLD_LAT } };
const MIN_LON_SPAN = 24;
const MIN_LAT_SPAN = 16;

/** Keep the view on the world: zoom-out stops at the full map, and a drag cannot leave the globe. */
function clampAxis(range: [number, number], world: [number, number], minSpan: number): [number, number] {
  const worldSpan = world[1] - world[0];
  const span = Math.min(worldSpan, Math.max(minSpan, range[1] - range[0]));
  const center = Math.min(world[1] - span / 2, Math.max(world[0] + span / 2, (range[0] + range[1]) / 2));
  return [center - span / 2, center + span / 2];
}

function clampView(lon: [number, number], lat: [number, number]) {
  // Latitude is LOCKED to the default world view: the map can only move
  // left/right (longitude pan + button zoom). It can never move up/down,
  // and zooming in never crops the top or bottom off the world.
  void lat;
  return {
    lon: clampAxis(lon, WORLD_LON, MIN_LON_SPAN),
    lat: [...WORLD_LAT] as [number, number],
  };
}

/** World choropleth. Geometry is self-hosted from /geo/world_110m.json (fast to load and pan; 50m was ~6x larger and laggy). */
export default function MapChart({
  values,
  countries,
  name,
  unit,
  decimals,
  year,
  scale,
  sourceName,
  height = 520,
  onSelectCountry,
}: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const plotRef = useRef<unknown>(null);
  // Viewport lives in a ref, NOT React state: pan/zoom must never rebuild the
  // figure (that sync was the main source of map lag). Plotly keeps the user's
  // view itself thanks to a constant uirevision below.
  const viewRef = useRef<{ lon: [number, number]; lat: [number, number] }>({
    lon: [...WORLD_VIEW.lonaxis.range] as [number, number],
    lat: [...WORLD_VIEW.lataxis.range] as [number, number],
  });

  const applyView = (lon: [number, number], lat: [number, number]) => {
    const next = clampView(lon, lat);
    viewRef.current = next;
    const gd = plotRef.current as HTMLElement | null;
    const relayout = (Plotly as unknown as { relayout?: (g: HTMLElement, u: object) => Promise<unknown> }).relayout;
    if (gd && typeof relayout === 'function') {
      void relayout(gd, { 'geo.lonaxis.range': next.lon, 'geo.lataxis.range': next.lat });
    }
  };

  const zoomBy = (factor: number) => {
    const { lon, lat } = viewRef.current;
    const lonSpan = (lon[1] - lon[0]) * factor;
    const latSpan = (lat[1] - lat[0]) * factor;
    const lonCenter = (lon[0] + lon[1]) / 2;
    const latCenter = (lat[0] + lat[1]) / 2;
    // clampView keeps the span between the minimum zoom and the full world map.
    applyView(
      [lonCenter - lonSpan / 2, lonCenter + lonSpan / 2],
      [latCenter - latSpan / 2, latCenter + latSpan / 2],
    );
  };

  const resetView = () =>
    applyView(
      [...WORLD_VIEW.lonaxis.range] as [number, number],
      [...WORLD_VIEW.lataxis.range] as [number, number],
    );

  // Remember the viewport Plotly reports, but never trigger a React re-render.
  // If a wheel/pinch zoom or drag goes past the world limits, pull the view back.
  // Latitude is fixed, so any vertical pan/zoom from Plotly is pulled back.
  const rememberView = (event: Record<string, unknown>) => {
    const lon = event['geo.lonaxis.range'] as [number, number] | undefined;
    const lat = event['geo.lataxis.range'] as [number, number] | undefined;
    if (!lon || !lat) return;
    const next = clampView(lon, lat);
    viewRef.current = next;
    const moved =
      Math.abs(next.lon[0] - lon[0]) > 0.01 ||
      Math.abs(next.lon[1] - lon[1]) > 0.01 ||
      Math.abs(next.lat[0] - lat[0]) > 0.01 ||
      Math.abs(next.lat[1] - lat[1]) > 0.01;
    if (moved) applyView(next.lon, next.lat);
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

    const colorbar: Record<string, unknown> = {
      thickness: 12,
      len: 0.7,
      x: 1.01,
      outlinewidth: 0,
      tickfont: { size: 11, color: t.text },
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
      marker: { line: { width: 0.7, color: t.border } },
      colorbar,
      hovertemplate:
        '<b>%{customdata[0]}</b><br>%{customdata[1]} (%{customdata[4]})<br>Rank %{customdata[2]} of %{customdata[3]}<br>' +
        '<span style="font-size:11px">%{customdata[5]}</span><extra></extra>',
      hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
    };

    const layout = {
      height,
      uirevision: 'worldlens-map',
      margin: { l: 0, r: 0, t: 8, b: height <= 380 ? 46 : 0 },
      paper_bgcolor: t.paper,
      plot_bgcolor: t.paper,
      font: { family: 'inherit', color: t.text, size: 12 },
      showlegend: false,
      dragmode: 'pan',
      geo: {
        scope: 'world',
        resolution: 110,
        projection: { type: 'natural earth' },
        showland: true,
        landcolor: t.land,
        showcountries: true,
        countrycolor: t.border,
        countrywidth: 0.7,
        showcoastlines: true,
        coastcolor: t.border,
        coastwidth: 0.6,
        showocean: true,
        oceancolor: t.ocean,
        showframe: false,
        bgcolor: t.paper,
        lataxis: WORLD_VIEW.lataxis,
        lonaxis: WORLD_VIEW.lonaxis,
      },
    };
    return { trace, layout };
  }, [values, countries, unit, decimals, year, scale, sourceName, height, t]);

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
    <div className="map-wrap">
      <div className="map-zoom-controls" role="group" aria-label="Map zoom">
        <button type="button" className="map-zoom-btn" onClick={() => zoomBy(0.65)} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" className="map-zoom-btn" onClick={() => zoomBy(1.5)} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" className="map-zoom-btn map-zoom-reset" onClick={resetView} aria-label="Reset map view" title="Reset view">⌂</button>
      </div>
    <Plot
      ref={(instance: unknown) => { plotRef.current = instance; }}
      data={[figure.trace]}
      layout={figure.layout}
      config={{ ...PLOTLY_CONFIG, displayModeBar: false, scrollZoom: false }}
      style={{ width: '100%', height }}
      onRelayout={(event: Record<string, unknown>) => rememberView(event)}
      onClick={(event: { points?: { location?: string }[] }) => {
        const iso3 = event?.points?.[0]?.location;
        if (iso3) onSelectCountry(iso3);
      }}
    />
    </div>
  );
}
