import { useMemo, useRef, useState } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';
import { formatCompact, formatValue, niceTicks, tickFormat } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';

const Plot = createPlotlyComponent(Plotly);

export interface ScatterPoint {
  iso3: string;
  name: string;
  x: number;
  y: number;
  population: number | null;
}

interface Props {
  points: ScatterPoint[];
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  xDecimals: number;
  yDecimals: number;
  xLog: boolean;
  yLog: boolean;
  xMedian: number | null;
  yMedian: number | null;
  height?: number;
  onSelectCountry: (iso3: string) => void;
}

/** Bubble scatter: X vs Y indicator, bubble area = population, dotted lines = medians. */
export default function ScatterChart({
  points,
  xLabel,
  yLabel,
  xUnit,
  yUnit,
  xDecimals,
  yDecimals,
  xLog,
  yLog,
  xMedian,
  yMedian,
  height = 460,
  onSelectCountry,
}: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const lastClickRef = useRef<{ iso3: string; time: number } | null>(null);
  const [selected, setSelected] = useState<ScatterPoint | null>(null);

  const figure = useMemo(() => {
    const maxPop = Math.max(...points.map((p) => p.population ?? 0), 1);
    const sizeref = (2 * maxPop) / (36 * 36);
    const sizes = points.map((p) => (p.population && p.population > 0 ? p.population : maxPop * 0.001));
    const trace = {
      type: 'scatter',
      mode: 'markers',
      x: points.map((p) => p.x),
      y: points.map((p) => p.y),
      text: points.map((p) => p.name),
      customdata: points.map((p) => [
        formatValue(p.x, xUnit, xDecimals),
        formatValue(p.y, yUnit, yDecimals),
        p.population ? formatCompact(p.population) : 'No data',
        p.iso3,
      ]),
      marker: {
        size: sizes,
        sizemode: 'area',
        sizeref,
        sizemin: 4,
        color: t.colors[0],
        opacity: 0.7,
        line: { width: 0.8, color: t.paper },
      },
      hovertemplate:
        '<b>%{text}</b><br>' +
        xLabel +
        ': %{customdata[0]}<br>' +
        yLabel +
        ': %{customdata[1]}<br>Population: %{customdata[2]}<extra></extra>',
      hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
    };

    const shapes = [];
    if (xMedian !== null && Number.isFinite(xMedian)) {
      shapes.push({
        type: 'line',
        x0: xMedian,
        x1: xMedian,
        yref: 'paper',
        y0: 0,
        y1: 1,
        line: { color: t.muted, width: 1, dash: 'dot' },
      });
    }
    if (yMedian !== null && Number.isFinite(yMedian)) {
      shapes.push({
        type: 'line',
        y0: yMedian,
        y1: yMedian,
        xref: 'paper',
        x0: 0,
        x1: 1,
        line: { color: t.muted, width: 1, dash: 'dot' },
      });
    }

    const xs = points.map((p) => p.x).filter(Number.isFinite), ys = points.map((p) => p.y).filter(Number.isFinite);
    const xtv = xs.length ? niceTicks(Math.min(...xs), Math.max(...xs)) : [];
    const ytv = ys.length ? niceTicks(Math.min(...ys), Math.max(...ys)) : [];
    const xticks = xtv.length > 1 ? { tickvals: xtv, ticktext: xtv.map(tickFormat) } : {};
    const yticks = ytv.length > 1 ? { tickvals: ytv, ticktext: ytv.map(tickFormat) } : {};
    const layout = {
      height,
      margin: { l: 72, r: 20, t: 16, b: 56 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: { family: 'inherit', color: t.text, size: 12 },
      // Read-only chart: no drag/wheel zoom. Single-click selects a bubble;\n      // double-click/double-tap opens the country profile.
      dragmode: false as const,
      showlegend: false,
      hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
      xaxis: {
        title: { text: xLabel, font: { size: 12 } },
        type: xLog ? 'log' : 'linear',
        gridcolor: t.grid,
        zeroline: false,
        linecolor: t.border,
        tickfont: { size: 11 },
        ...xticks,
        fixedrange: true,
      },
      yaxis: {
        title: { text: yLabel, font: { size: 12 } },
        type: yLog ? 'log' : 'linear',
        gridcolor: t.grid,
        zeroline: false,
        linecolor: t.border,
        tickfont: { size: 11 },
        ...yticks,
        fixedrange: true,
      },
      shapes,
    };
    return { trace, layout };
  }, [points, xLabel, yLabel, xUnit, yUnit, xDecimals, yDecimals, xLog, yLog, xMedian, yMedian, height, t]);

  if (points.length === 0) {
    return (
      <div className="chart-empty" style={{ height }}>
        <p>No countries have values for both indicators in this year.</p>
      </div>
    );
  }

  return (
    <div className="line-chart-wrap">
    <Plot
      data={[figure.trace]}
      layout={figure.layout}
      config={{ ...PLOTLY_CONFIG, scrollZoom: false, displayModeBar: false }}
      style={{ width: '100%', height }}
      useResizeHandler
      onClick={(event: { points?: { customdata?: unknown[] }[] }) => {
        const custom = event?.points?.[0]?.customdata;
        const iso3 = Array.isArray(custom) ? (custom[3] as string | undefined) : undefined;
        if (!iso3) return;
        const now = Date.now();
        const last = lastClickRef.current;
        if (last && last.iso3 === iso3 && now - last.time < 400) {
          lastClickRef.current = null;
          onSelectCountry(iso3); // double-click / double-tap: open profile
          return;
        }
        lastClickRef.current = { iso3, time: now };
        const point = points.find((p) => p.iso3 === iso3);
        if (point) setSelected(point); // single click/tap: select only
      }}
    />
    {selected ? (
      <p className="bars-selected-hint" role="status">
        <strong>{selected.name}</strong> ({selected.iso3}) — double-click / double-tap to open the full profile →
      </p>
    ) : null}
    </div>
  );
}
