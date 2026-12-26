import { useMemo } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';
import { axisTitle, formatValue } from '../lib/format';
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
  height?: number;
}

/** World median trendlines for key indicators. Read-only like every chart:
 *  axes are fixed and clicking a point shows that indicator's latest value. */
export default function OverviewChart({ series, height = 300 }: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);

  const chosen = useMemo(() => series.filter((s) => s.points.length > 1), [series]);

  const figure = useMemo(() => {
    const traces = chosen.map((s, index) => {
      const color = SERIES_COLORS[index % SERIES_COLORS.length];
      return {
        type: 'scatter',
        mode: 'lines+markers',
        name: s.name,
        x: s.points.map((p) => p[0]),
        y: s.points.map((p) => p[1]),
        customdata: s.points.map((p) => formatValue(p[1], s.unit, s.decimals)),
        line: { color, width: 2.4 },
        marker: { color, size: 5, line: { color: t.paper, width: 1.1 } },
        hovertemplate: '<b>%{fullData.name}</b><br>%{x}: %{customdata}<extra></extra>',
        yaxis: 'y' + (index + 1),
      };
    });

    const axes: Record<string, unknown> = {
      xaxis: {
        title: { text: 'Year', font: { size: 11 } },
        gridcolor: t.grid, zeroline: false, linecolor: t.border, tickfont: { size: 11 },
        fixedrange: true,
      },
    };
    chosen.forEach((s, index) => {
      axes['yaxis' + (index + 1)] = {
        title: { text: s.name, font: { size: 11 } },
        gridcolor: index === 0 ? t.grid : 'rgba(0,0,0,0)',
        zeroline: false, linecolor: index === 0 ? t.border : 'rgba(0,0,0,0)',
        tickfont: { size: 11 },
        showgrid: index === 0 ? true : false,
        fixedrange: true,
        ...(index > 0 ? { overlaying: 'y1', side: index % 2 === 1 ? 'right' : 'left' } : {}),
      };
    });

    return {
      traces,
      layout: {
        height,
        margin: { l: 56, r: 56, t: 14, b: 42 },
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        font: { family: 'inherit', color: t.text, size: 12 },
        dragmode: false as const,
        hovermode: 'x unified',
        hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
        showlegend: true,
        legend: { orientation: 'h', x: 0, y: 1.14, yanchor: 'bottom', font: { size: 11, color: t.text }, bgcolor: 'rgba(0,0,0,0)' },
        ...axes,
      },
    };
  }, [chosen, height, t]);

  if (chosen.length === 0) {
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
