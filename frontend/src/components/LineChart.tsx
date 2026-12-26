import { useMemo, useRef, useState } from 'react';
import { axisTitle, formatValue, niceTicks, shortenLabel, tickFormat } from '../lib/format';
import { chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { useChartWidth } from './useChartWidth';

export interface LineSeries { name: string; points: [number, number][]; color?: string; dash?: 'solid' | 'dot' | 'dash'; }

interface Props { series: LineSeries[]; onSelectPoint?: (seriesName: string, year: number, value: number) => void; onOpenPoint?: (seriesName: string, year: number, value: number) => void; unit: string; decimals: number; yTitle?: string; height?: number; xTitle?: string; compact?: boolean; }

/** Time-series lines (lightweight SVG). Single click selects a point; double-click/double-tap opens it. */
export default function LineChart({ series, unit, decimals, yTitle, height = 360, xTitle = 'Year', compact = false, onSelectPoint, onOpenPoint }: Props) {
  const { isDark } = useTheme(); const t = chartTheme(isDark); const { ref, width } = useChartWidth();
  const lastClickRef = useRef<{ name: string; time: number } | null>(null);
  const [selected, setSelected] = useState<{ name: string; year: number; value: number } | null>(null);
  const [hover, setHover] = useState<{ name: string; year: number; value: number } | null>(null);
  const model = useMemo(() => {
    const allX = series.flatMap((s) => s.points.map((p) => p[0])).filter(Number.isFinite);
    const allY = series.flatMap((s) => s.points.map((p) => p[1])).filter(Number.isFinite);
    if (!allX.length || !allY.length) return null;
    const minX = Math.min(...allX), maxX = Math.max(...allX), minY = Math.min(...allY), maxY = Math.max(...allY);
    const yTicks = niceTicks(minY, maxY); const pad = (maxY - minY) * 0.06 || 1;
    return { minX, maxX, minY: minY - pad, maxY: maxY + pad, yTicks };
  }, [series]);
  if (series.every((s) => s.points.length === 0) || !model) return <div className="chart-empty" style={{ height }}><p>No data to plot for the current selection.</p></div>;
  const left = compact ? 58 : 70; const right = compact ? 12 : 18; const bottom = 48;
  const availW = Math.max(120, width - left - right);
  // Legend columns adapt to the longest name so entries never run into the
  // next one; names are shortened to fit their slot (full name on hover).
  const longestName = series.reduce((m, s) => Math.max(m, s.name.length), 1);
  const wantCols = Math.max(1, Math.floor(availW / (longestName * 6 + 34)));
  const perRow = Math.max(1, Math.min(compact ? 2 : 4, wantCols, series.length || 1));
  const legendRows = series.length > 1 ? Math.ceil(series.length / perRow) : 0;
  const rowHgt = compact ? 16 : 18;
  const top = 14 + legendRows * rowHgt + 10;
  const plotW = availW; const plotH = Math.max(40, height - top - bottom);
  const slotChars = Math.max(6, Math.floor((plotW / perRow - 28) / 6));
  const { minX, maxX, minY, maxY } = model; const spanX = maxX - minX || 1; const spanY = maxY - minY || 1;
  const x = (year: number) => left + ((year - minX) / spanX) * plotW; const y = (v: number) => top + (1 - (v - minY) / spanY) * plotH;
  const xStep = compact ? 10 : 5; const xTicks: number[] = []; for (let yr = Math.ceil(minX / xStep) * xStep; yr <= maxX; yr += xStep) xTicks.push(yr); if (!xTicks.length) xTicks.push(minX, maxX);
  const handle = (name: string, year: number, value: number) => { const now = Date.now(); const last = lastClickRef.current; if (last && last.name === name && now - last.time < 400) { lastClickRef.current = null; if (onOpenPoint) onOpenPoint(name, year, value); else onSelectPoint?.(name, year, value); return; } lastClickRef.current = { name, time: now }; setSelected({ name, year, value }); onSelectPoint?.(name, year, value); };
  const shown = hover ?? selected;
  return (
    <div className="line-chart-wrap wl-chart" ref={ref}>
      <svg className="wl-svg" width={width} height={height} viewBox={"0 0 " + width + " " + height} role="img" aria-label="Line chart">
        {series.length > 1 ? series.map((s, i) => { const lx = left + (i % perRow) * (plotW / perRow); const ly = 14 + Math.floor(i / perRow) * rowHgt + 4; const c = s.color ?? t.colors[i % t.colors.length]; const label = shortenLabel(s.name, slotChars); return <g key={s.name}><title>{s.name}</title><line x1={lx} y1={ly} x2={lx + 18} y2={ly} stroke={c} strokeWidth="3" strokeDasharray={s.dash === 'dash' ? '5 3' : s.dash === 'dot' ? '1.5 3' : undefined} /><text x={lx + 24} y={ly + 4} fontSize="11" fill={t.text}>{label}</text></g>; }) : null}
        {model.yTicks.map((tick) => <g key={tick}><line x1={left} y1={y(tick)} x2={left + plotW} y2={y(tick)} stroke={t.grid} strokeWidth="1" /><text x={left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill={t.muted}>{tickFormat(tick)}</text></g>)}
        {xTicks.map((yr) => <text key={yr} x={x(yr)} y={height - (xTitle ? 16 : 8)} textAnchor="middle" fontSize="11" fill={t.muted} transform={compact ? "rotate(-35 " + x(yr) + " " + (height - 16) + ")" : undefined}>{yr}</text>)}
        {series.map((s, idx) => { const c = s.color ?? t.colors[idx % t.colors.length]; const segs: string[] = []; let cur = ''; const pt = (year: number, v: number) => x(year).toFixed(1) + ',' + y(v).toFixed(1); for (const [year, v] of s.points) { if (!Number.isFinite(v)) { if (cur) segs.push(cur); cur = ''; continue; } cur += (cur ? ' L' : 'M') + pt(year, v) + ' '; } if (cur) segs.push(cur); return (
          <g key={s.name}>
            {segs.map((d, i) => <path key={i} d={d} fill="none" stroke={c} strokeWidth="2" strokeDasharray={s.dash === 'dash' ? '6 4' : s.dash === 'dot' ? '2 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />)}
            {s.points.filter((p) => Number.isFinite(p[1])).map(([year, v]) => <g key={year} className="wl-point" onClick={() => handle(s.name, year, v)} onMouseEnter={() => setHover({ name: s.name, year, value: v })} onMouseLeave={() => setHover(null)}><title>{s.name + ' ' + year + ': ' + formatValue(v, unit, decimals)}</title><circle cx={x(year)} cy={y(v)} r="9" fill="transparent" /><circle cx={x(year)} cy={y(v)} r={hover?.name === s.name && hover?.year === year ? 5 : 3.5} fill={c} stroke={t.paper} strokeWidth="1.2" /></g>)}
          </g>); })}
        <text x={left + plotW / 2} y={height - 3} textAnchor="middle" fontSize="11" fill={t.muted}>{xTitle}</text>
        <text x={14} y={top + plotH / 2} textAnchor="middle" fontSize="11" fill={t.muted} transform={"rotate(-90 14 " + (top + plotH / 2) + ")"}>{yTitle ?? axisTitle(unit)}</text>
      </svg>
      {shown ? <p className="bars-selected-hint" role="status"><strong>{shown.name}</strong> ({shown.year}): {formatValue(shown.value, unit, decimals)}{onOpenPoint && selected && shown.name === selected.name && shown.year === selected.year ? ' — double-click / double-tap to open the full profile →' : ''}</p> : null}
    </div>);
}
