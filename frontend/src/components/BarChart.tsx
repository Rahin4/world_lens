import { useMemo, useRef, useState } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';
import { niceTicks, tickFormat } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';

const Plot = createPlotlyComponent(Plotly);

export interface BarItem {
  id: string;
  label: string;
  title?: string;
  value: number;
  color?: string;
  note?: string;
}

interface Props {
  items: BarItem[];
  format: (value: number) => string;
  height?: number;
  xTitle?: string;
  compact?: boolean;
  onSelect?: (id: string) => void;
}

/** Horizontal bar chart, with the largest bar at the top. */
export default function BarChart({ items, format, height = 320, xTitle, compact = false, onSelect }: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);

  const ordered = useMemo(() => [...items].sort((a, b) => a.value - b.value), [items]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);
  const selectedItem = ordered.find((d) => d.id === selectedId);

  const figure = useMemo(() => {
    const longest = Math.max(...ordered.map((d) => d.label.length), 1);
    const leftMargin = Math.min(compact ? 138 : 200, Math.max(52, longest * (compact ? 5.7 : 6.4) + 16));
    const trace = {
      type: 'bar',
      orientation: 'h',
      x: ordered.map((d) => d.value),
      y: ordered.map((d) => d.label),
      customdata: ordered.map((d) => [format(d.value), d.note ?? '', d.title ?? d.label]),
      marker: { color: ordered.map((d, i) => (d.id === selectedId ? '#f59e0b' : d.color ?? t.colors[i % t.colors.length])) },
      hovertemplate: '<b>%{customdata[2]}</b><br>%{customdata[0]}<br>%{customdata[1]}<extra></extra>',
      hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
    };
    const xmax = ordered.length ? Math.max(...ordered.map((d) => d.value)) : 0;
    const xtickVals = xmax > 0 ? niceTicks(0, xmax) : [];
    const xticks = xtickVals.length > 1 ? { tickvals: xtickVals, ticktext: xtickVals.map(tickFormat) } : {};
    const layout = {
      height,
      margin: { l: leftMargin, r: 16, t: 8, b: 36 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: { family: 'inherit', color: t.text, size: 12 },
      showlegend: false,
      bargap: 0.3,
      // Rows are read-only: a touch or drag must not move or zoom the bars.
      dragmode: false as const,
      xaxis: {
        title: { text: xTitle ?? '', font: { size: 11 } },
        ...xticks,
        gridcolor: t.grid,
        zeroline: false,
        linecolor: t.border,
        tickfont: { size: 11 },
        fixedrange: true,
      },
      yaxis: { tickfont: { size: compact ? 10 : 11 }, gridcolor: 'rgba(0,0,0,0)', fixedrange: true },
    };
    return { trace, layout };
  }, [ordered, format, height, xTitle, t, compact, selectedId]);

  if (ordered.length === 0) {
    return (
      <div className="chart-empty" style={{ height }}>
        <p>No data to plot for the current selection.</p>
      </div>
    );
  }

  return (
    <div className="bars-chart">
      <Plot
        data={[figure.trace]}
        layout={figure.layout}
        config={{ ...PLOTLY_CONFIG, displayModeBar: false, scrollZoom: false }}
        style={{ width: '100%', height }}
        useResizeHandler
        onClick={(event: { points?: { pointIndex?: number }[] }) => {
          const index = event?.points?.[0]?.pointIndex;
          const item = index != null ? ordered[index] : undefined;
          if (!item) return;
          const now = Date.now();
          const last = lastClickRef.current;
          if (last && last.id === item.id && now - last.time < 400) {
            lastClickRef.current = null;
            onSelect?.(item.id); // double-click / double-tap: open the country page
            return;
          }
          lastClickRef.current = { id: item.id, time: now };
          setSelectedId(item.id); // single click/tap: highlight the bar only
        }}
      />
      {selectedItem ? (
        <p className="bars-selected-hint" role="status">
          <strong>{selectedItem.label}</strong> · {format(selectedItem.value)} — double-click / double-tap to open the full profile →
        </p>
      ) : null}
    </div>
  );
}
