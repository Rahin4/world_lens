import { useMemo, useRef, useState } from 'react';
import { niceTicks, shortenLabel, tickFormat } from '../lib/format';
import { chartTheme, SERIES_COLORS } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { useChartWidth } from './useChartWidth';

export interface BarItem { id: string; label: string; title?: string; value: number; color?: string; note?: string; }

interface Props { items: BarItem[]; format: (value: number) => string; height?: number; xTitle?: string; compact?: boolean; onSelect?: (id: string) => void; }

/** Horizontal bars (lightweight SVG, largest at top). Single click selects; double-click/double-tap opens. */
export default function BarChart({ items, format, height = 320, xTitle, compact = false, onSelect }: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const { ref, width } = useChartWidth();
  const ordered = useMemo(() => [...items].sort((a, b) => b.value - a.value), [items]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);
  const selectedItem = ordered.find((d) => d.id === selectedId);
  const hoverItem = ordered.find((d) => d.id === hoverId);
  if (!ordered.length) return <div className="chart-empty" style={{ height }}><p>No data to plot for the current selection.</p></div>;
  const longest = Math.max(...ordered.map((d) => d.label.length), 1);
  const longestVal = Math.max(...ordered.map((d) => format(d.value).length), 3);
  const right = Math.max(52, longestVal * 6 + 14);
  const bottom = xTitle ? 42 : 28; const top = 8;
  // Label column never takes more than 40% of the chart; longer names are
  // shortened to fit it (full name stays in the tooltip).
  const labelW = Math.max(52, Math.min(compact ? 132 : 190, width * 0.4, longest * (compact ? 5.7 : 6.4) + 12));
  const labelChars = Math.max(6, Math.floor((labelW - 14) / (compact ? 5.7 : 6.4)));
  // Grow taller when there are many rows instead of squeezing them together.
  const effHeight = Math.max(height, top + bottom + ordered.length * 27);
  const plotW = Math.max(80, width - labelW - right); const plotH = Math.max(40, effHeight - top - bottom);
  const values = ordered.map((d) => d.value).filter(Number.isFinite);
  const minV = Math.min(0, ...values); const maxV = Math.max(0, ...values); const span = maxV - minV || 1;
  const x = (v: number) => labelW + ((v - minV) / span) * plotW;
  const ticks = niceTicks(minV, maxV); const rowH = plotH / ordered.length; const barH = Math.max(6, rowH * 0.62);
  const handle = (item: BarItem) => { const now = Date.now(); const last = lastClickRef.current; if (last && last.id === item.id && now - last.time < 400) { lastClickRef.current = null; onSelect?.(item.id); return; } lastClickRef.current = { id: item.id, time: now }; setSelectedId(item.id); };
  return (
    <div className="bars-chart wl-chart" ref={ref}>
      <svg className="wl-svg" width={width} height={effHeight} viewBox={"0 0 " + width + " " + effHeight} role="img" aria-label="Bar chart">
        {ticks.map((tick) => <g key={tick}><line x1={x(tick)} y1={top} x2={x(tick)} y2={top + plotH} stroke={t.grid} strokeWidth="1" /><text x={x(tick)} y={effHeight - (xTitle ? 18 : 8)} textAnchor="middle" fontSize="11" fill={t.muted}>{tickFormat(tick)}</text></g>)}
        {minV < 0 ? <line x1={x(0)} y1={top} x2={x(0)} y2={top + plotH} stroke={t.border} strokeWidth="1.2" /> : null}
        {ordered.map((d, i) => { const y = top + i * rowH + (rowH - barH) / 2; const x0 = Math.min(x(0), x(d.value)); const wbar = Math.max(1, Math.abs(x(d.value) - x(0))); const fill = d.id === selectedId ? '#f59e0b' : d.color ?? t.colors[i % t.colors.length]; return (
          <g key={d.id} className="wl-point" onClick={() => handle(d)} onMouseEnter={() => setHoverId(d.id)} onMouseLeave={() => setHoverId(null)}>
            <title>{(d.title ?? d.label) + ': ' + format(d.value) + (d.note ? ' (' + d.note + ')' : '')}</title>
            <rect x={labelW - 6} y={Math.max(top, y - 3)} width={Math.max(6, width - labelW - right + 6)} height={barH + 6} fill="transparent" />
            <text x={labelW - 8} y={y + barH / 2 + 4} textAnchor="end" fontSize={compact ? 11 : 12} fill={t.text}>{shortenLabel(d.label, labelChars)}</text>
            <rect x={x0} y={y} width={wbar} height={barH} rx="3" fill={fill} opacity={d.id === hoverId || !hoverId ? 1 : 0.72} />
            <text x={x(d.value) + (d.value >= 0 ? 5 : -5)} y={y + barH / 2 + 4} textAnchor={d.value >= 0 ? 'start' : 'end'} fontSize="11" fill={t.muted}>{format(d.value)}</text>
          </g>); })}
        {xTitle ? <text x={labelW + plotW / 2} y={effHeight - 4} textAnchor="middle" fontSize="11" fill={t.muted}>{xTitle}</text> : null}
      </svg>
      {hoverItem && hoverItem.id !== selectedId ? <p className="bars-selected-hint" role="status"><strong>{hoverItem.label}</strong> · {format(hoverItem.value)}{hoverItem.note ? ' · ' + hoverItem.note : ''}</p> : null}
      {selectedItem ? <p className="bars-selected-hint" role="status"><strong>{selectedItem.label}</strong> · {format(selectedItem.value)} — double-click / double-tap to open the full profile →</p> : null}
    </div>);
}
