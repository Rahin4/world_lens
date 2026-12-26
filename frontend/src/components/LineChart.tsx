import { useMemo } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';
import { axisTitle, formatValue, niceTicks, tickFormat } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';

const Plot = createPlotlyComponent(Plotly);

export interface LineSeries {
  name: string;
  points: [number, number][];
  color?: string;
  dash?: 'solid' | 'dot' | 'dash';
}

interface Props {
  series: LineSeries[];
  /** Fired when a point is clicked/tapped: series name, year, value. */
  onSelectPoint?: (seriesName: string, year: number, value: number) => void;
  unit: string;
  decimals: number;
  yTitle?: string;
  height?: number;
  xTitle?: string;
  compact?: boolean;
}

/** Time-series line chart (cartesian Plotly bundle, lazy-loaded by the page). */
export default function LineChart({
  series,
  unit,
  decimals,
  yTitle,
  height = 360,
  xTitle = 'Year',
  compact = false,
  onSelectPoint,
}: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);

  const figure = useMemo(() => {
    const legendRows = Math.ceil(series.length / (compact ? 2 : 4));
    const topMargin = 30 + legendRows * 18;
    const traces = series.map((s, index) => ({
      type: 'scatter',
      mode: 'lines+markers',
      name: s.name,
      x: s.points.map((p) => p[0]),
      y: s.points.map((p) => p[1]),
      customdata: s.points.map((p) => formatValue(p[1], unit, decimals)),
      line: { color: s.color ?? t.colors[index % t.colors.length], width: 2, dash: s.dash ?? 'solid' },
      marker: { color: s.color ?? t.colors[index % t.colors.length], size: 7, line: { color: t.paper, width: 1.2 } },
      hovertemplate: '<b>%{fullData.name}</b><br>%{x}: %{customdata}<extra></extra>',
      connectgaps: false,
    }));

    const allY = series.flatMap((s) => s.points.map((p) => p[1])).filter((v) => Number.isFinite(v));
    const ytickVals = allY.length ? niceTicks(Math.min(...allY), Math.max(...allY)) : [];
    const yTicks = ytickVals.length > 1 ? { tickvals: ytickVals, ticktext: ytickVals.map(tickFormat) } : {};
    const layout = {
      height,
      margin: { l: compact ? 56 : 68, r: compact ? 10 : 16, t: topMargin, b: 46 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: { family: 'inherit', color: t.text, size: 12 },
      // Read-only chart: hover/touch/drag never zoom or pan. Only a click/
      // tap on a point selects (onClick below).
      dragmode: false as const,
      hovermode: 'x unified',
      hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
      legend: {
        orientation: 'h',
        x: 0,
        y: 1.02,
        yanchor: 'bottom',
        font: { size: compact ? 10 : 11, color: t.text },
        bgcolor: 'rgba(0,0,0,0)',
      },
      xaxis: { title: { text: xTitle, font: { size: 11 } }, gridcolor: t.grid, zeroline: false, linecolor: t.border, tickfont: { size: 11 }, tickformat: 'd', dtick: compact ? undefined : 5, tickangle: compact ? -35 : 0, fixedrange: true },
      yaxis: {
        title: { text: yTitle ?? axisTitle(unit), font: { size: 11 } },
        ...yTicks,
        gridcolor: t.grid,
        zeroline: true,
        zerolinecolor: t.grid,
        tickfont: { size: 11 },
        fixedrange: true,
      },
    };
    return { traces, layout };
  }, [series, unit, decimals, yTitle, height, xTitle, t, compact]);

  if (series.every((s) => s.points.length === 0)) {
    return (
      <div className="chart-empty" style={{ height }}>
        <p>No data to plot for the current selection.</p>
      </div>
    );
  }

  return (
    <Plot
      data={figure.traces}
      layout={figure.layout}
      config={{ ...PLOTLY_CONFIG, scrollZoom: false, displayModeBar: false }}
      style={{ width: '100%', height }}
      useResizeHandler
      onClick={(event: { points?: { curveNumber?: number; x?: number | string; y?: number }[] }) => {
        const point = event?.points?.[0];
        if (!point || point.curveNumber == null) return;
        const s = series[point.curveNumber];
        const year = typeof point.x === 'number' ? point.x : Number(point.x);
        const value = typeof point.y === 'number' ? point.y : Number.NaN;
        if (s && Number.isFinite(year) && Number.isFinite(value)) onSelectPoint?.(s.name, year, value);
      }}
    />
  );
}
