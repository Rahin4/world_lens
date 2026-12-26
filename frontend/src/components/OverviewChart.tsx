import { useMemo } from 'react';
import { axisTitle, formatValue, niceTicks, tickFormat } from '../lib/format';
import { chartTheme, SERIES_COLORS } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { useChartWidth } from './useChartWidth';

export interface OverviewSeries { id: string; name: string; unit: string; decimals: number; points: [number, number][]; }
interface Props { series: OverviewSeries[]; selectedId?: string; height?: number; compact?: boolean; }

/** One median line at a time with one honest axis (lightweight SVG). Follows the active stat card. */
export default function OverviewChart({ series, selectedId, height = 300, compact = false }: Props) {
  const { isDark } = useTheme(); const t = chartTheme(isDark); const { ref, width } = useChartWidth();
  const chosen = useMemo(() => series.filter((s) => s.points.length > 1), [series]);
  const active = chosen.find((s) => s.id === selectedId) ?? chosen[0];
  const model = useMemo(() => { if (!active) return null; const ys = active.points.map((p) => p[1]).filter(Number.isFinite); const xs = active.points.map((p) => p[0]).filter(Number.isFinite); if (!ys.length || !xs.length) return null; const minY = Math.min(...ys), maxY = Math.max(...ys); const pad = (maxY - minY) * 0.08 || 1; return { minY: minY - pad, maxY: maxY + pad, minX: Math.min(...xs), maxX: Math.max(...xs), ticks: niceTicks(minY, maxY) }; }, [active]);
  if (!active || !model) return <div className="chart-empty" style={{ height }}><p>No world trend data available right now.</p></div>;
  const color = SERIES_COLORS[Math.max(0, chosen.findIndex((s) => s.id === active.id)) % SERIES_COLORS.length];
  const longestTick = Math.max(...model.ticks.map((tick) => tickFormat(tick).length), 3);
  const left = Math.max(compact ? 52 : 62, Math.min(104, longestTick * 6.5 + 18)), right = 14, top = 12, bottom = 44; const plotW = Math.max(80, width - left - right); const plotH = Math.max(40, height - top - bottom);
  const spanX = model.maxX - model.minX || 1; const spanY = model.maxY - model.minY || 1;
  const x = (year: number) => left + ((year - model.minX) / spanX) * plotW; const y = (v: number) => top + (1 - (v - model.minY) / spanY) * plotH;
  const xStep = compact ? 10 : 5; const xTicks: number[] = []; for (let yr = Math.ceil(model.minX / xStep) * xStep; yr <= model.maxX; yr += xStep) xTicks.push(yr); if (!xTicks.length) xTicks.push(model.minX, model.maxX);
  const line = active.points.filter((p) => Number.isFinite(p[1])).map(([year, v], i) => (i === 0 ? 'M' : 'L') + x(year).toFixed(1) + ',' + y(v).toFixed(1)).join(' ');
  const area = line + ' L' + x(model.maxX).toFixed(1) + ',' + (top + plotH) + ' L' + x(model.minX).toFixed(1) + ',' + (top + plotH) + ' Z';
  return (
    <div className="overview-chart wl-chart" ref={ref}>
      <svg className="wl-svg" width={width} height={height} viewBox={"0 0 " + width + " " + height} role="img" aria-label={active.name + ' median trend'}>
        {model.ticks.map((tick) => <g key={tick}><line x1={left} y1={y(tick)} x2={left + plotW} y2={y(tick)} stroke={t.grid} strokeWidth="1" /><text x={left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill={t.muted}>{tickFormat(tick)}</text></g>)}
        {xTicks.map((yr) => <text key={yr} x={x(yr)} y={height - 18} textAnchor="middle" fontSize="11" fill={t.muted}>{yr}</text>)}
        <path d={area} fill={color} opacity="0.14" stroke="none" />
        <path d={line} fill="none" stroke={color} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
        {active.points.filter((p) => Number.isFinite(p[1])).map(([year, v]) => <g key={year}><title>{active.name + ' ' + year + ': ' + formatValue(v, active.unit, active.decimals)}</title><circle cx={x(year)} cy={y(v)} r="3.4" fill={color} stroke={t.paper} strokeWidth="1.1" /></g>)}
        <text x={left + plotW / 2} y={height - 3} textAnchor="middle" fontSize="11" fill={t.muted}>Year</text>
        <text x={14} y={top + plotH / 2} textAnchor="middle" fontSize="11" fill={t.muted} transform={"rotate(-90 14 " + (top + plotH / 2) + ")"}>{axisTitle(active.unit)}</text>
      </svg>
    </div>);
}
