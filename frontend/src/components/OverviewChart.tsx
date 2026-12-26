import { useMemo } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';
import { axisTitle, formatValue, niceTicks, tickFormat } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme, SERIES_COLORS } from '../lib/theme';
import { useTheme } from '../lib/theme-context';

const Plot = createPlotlyComponent(Plotly);

export interface OverviewSeries {
  id: string;
  name: string;
  unit: string;
  decimals: number;
  points: [number, number][];

}
interface Props {
  series: OverviewSeries[];
  /** The single indicator to draw cleanly (defaults to the first series). */
  selectedId?: string;
  height?: number;
  compact?: boolean;
}

/**
 * One median line at a time, with one honest axis: title = indicator name,
 * ticks compact ("5.2K", "1.5M"). Drawing six differently-scaled series on six
 * overlapping axes made every axis label unreadable, so the overview now
 * follows the active stat card instead. Hover gives the exact formatted value.
 */
export default function OverviewChart({ series, selectedId, height = 300, compact = false }: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const chosen = useMemo(() => series.filter((s) => s.points.length > 1), [series]);
  const active = chosen.find((s) => s.id === selectedId) ?? chosen[0];

  const figure = useMemo(() => {
    if (!active) return null;
    const color = SERIES_COLORS[Math.max(0, chosen.findIndex((s) => s.id === active.id)) % SERIES_COLORS.length];
    const ys = active.points.map((p) => p[1]).filter(Number.isFinite);
    const tickVals = ys.length ? niceTicks(Math.min(...ys), Math.max(...ys)) : [];
    const ticks = tickVals.length > 1 ? { tickvals: tickVals, ticktext: tickVals.map(tickFormat) } : {};
    const xs = active.points.map((p) => p[0]);
    return {
      traces: [{
        type: 'scatter',
        mode: 'lines+markers',
        name: active.name,
        x: xs,
        y: active.points.map((p) => p[1]),
        customdata: active.points.map((p) => formatValue(p[1], active.unit, active.decimals)),
        line: { color, width: 2.6 },
        marker: { color, size: 5, line: { color: t.paper, width: 1.1 } },
        hovertemplate: '<b>' + active.name + '</b><br>%{x}: %{customdata}<extra></extra>',
        fill: 'tozeroy',
        fillcolor: color + '22',
      }],
      layout: {
        height,
        margin: { l: compact ? 54 : 64, r: 14, t: 12, b: 44 },
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        font: { family: 'inherit', color: t.text, size: 12 },
        dragmode: false as const,
        hovermode: 'x unified',
        hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
        showlegend: false,
        xaxis: {
          title: { text: 'Year', font: { size: 11 } },
          gridcolor: t.grid, zeroline: false, linecolor: t.border,
          tickfont: { size: 11 }, tickformat: 'd', dtick: compact ? 10 : 5, fixedrange: true,
        },
        yaxis: {
          title: { text: axisTitle(active.unit), font: { size: 11 } },
          gridcolor: t.grid, zeroline: false, linecolor: t.border,
          tickfont: { size: 11 }, ...ticks, fixedrange: true,
        },
      },
    };
  }, [active, chosen, height, compact, t]);

  if (!active || !figure) {
    return (
      <div className="chart-empty" style={{ height }}>
        <p>No world trend data available right now.</p>
      </div>
    );
  }

  return (
    <div className="overview-chart">
      <Plot
        data={figure.traces}
        layout={figure.layout}
        config={{ ...PLOTLY_CONFIG, scrollZoom: false, displayModeBar: false }}
        style={{ width: '100%', height }}
        useResizeHandler
      />
    </div>
  );
}
