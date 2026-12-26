import { useMemo, useRef, useState } from 'react';
import { formatCompact, formatValue, niceTicks, shortenLabel, tickFormat } from '../lib/format';
import { chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { useChartWidth } from './useChartWidth';

export interface ScatterPoint { iso3: string; name: string; x: number; y: number; population: number | null; }

interface Props { points: ScatterPoint[]; xLabel: string; yLabel: string; xUnit: string; yUnit: string; xDecimals: number; yDecimals: number; xLog: boolean; yLog: boolean; xMedian: number | null; yMedian: number | null; height?: number; onSelectCountry: (iso3: string) => void; }

/** Bubble scatter (lightweight SVG): X vs Y, bubble area = population, dotted medians. Single-click selects; double-click opens. */
export default function ScatterChart({ points, xLabel, yLabel, xUnit, yUnit, xDecimals, yDecimals, xLog, yLog, xMedian, yMedian, height = 460, onSelectCountry }: Props) {
  const { isDark } = useTheme(); const t = chartTheme(isDark); const { ref, width } = useChartWidth();
  const lastClickRef = useRef<{ iso3: string; time: number } | null>(null);
  const [selected, setSelected] = useState<ScatterPoint | null>(null);
  const model = useMemo(() => {
    const xs = points.map((p) => p.x).filter(Number.isFinite); const ys = points.map((p) => p.y).filter(Number.isFinite);
    if (!xs.length || !ys.length) return null;
    const tx = (v: number) => (xLog && v > 0 ? Math.log10(v) : v); const ty = (v: number) => (yLog && v > 0 ? Math.log10(v) : v);
    const minX = Math.min(...xs.map(tx)), maxX = Math.max(...xs.map(tx)), minY = Math.min(...ys.map(ty)), maxY = Math.max(...ys.map(ty));
    return { minX, maxX, minY, maxY, tx, ty, xt: niceTicks(minX, maxX), yt: niceTicks(minY, maxY) };
  }, [points, xLog, yLog]);
  if (points.length === 0 || !model) return <div className="chart-empty" style={{ height }}><p>No countries have values for both indicators in this year.</p></div>;
  const right = 20, top = 16, bottom = 56;
  const longestTick = Math.max(...model.yt.map((tick) => tickFormat(yLog ? Math.pow(10, tick) : tick).length), 3);
  const left = Math.max(56, Math.min(104, longestTick * 6.5 + 18));
  const plotW = Math.max(80, width - left - right); const plotH = Math.max(40, height - top - bottom);
  const { minX, maxX, minY, maxY } = model; const spanX = maxX - minX || 1; const spanY = maxY - minY || 1;
  const X = (v: number) => left + ((model.tx(v) - minX) / spanX) * plotW; const Y = (v: number) => top + (1 - (model.ty(v) - minY) / spanY) * plotH;
  const maxPop = Math.max(...points.map((p) => p.population ?? 0), 1);
  const radius = (p: ScatterPoint) => { const pop = p.population && p.population > 0 ? p.population : maxPop * 0.001; return Math.max(3, Math.min(22, Math.sqrt(pop / Math.PI) / Math.sqrt(maxPop) * 22)); };
  const inv = (log: boolean, tick: number) => (log ? Math.pow(10, tick) : tick);
  const handle = (p: ScatterPoint) => { const now = Date.now(); const last = lastClickRef.current; if (last && last.iso3 === p.iso3 && now - last.time < 400) { lastClickRef.current = null; onSelectCountry(p.iso3); return; } lastClickRef.current = { iso3: p.iso3, time: now }; setSelected(p); };
  return (
    <div className="line-chart-wrap wl-chart" ref={ref}>
      <svg className="wl-svg" width={width} height={height} viewBox={"0 0 " + width + " " + height} role="img" aria-label="Bubble scatter chart">
        {model.yt.map((tick) => <g key={'y'+tick}><line x1={left} y1={Y(inv(yLog, tick))} x2={left + plotW} y2={Y(inv(yLog, tick))} stroke={t.grid} strokeWidth="1" /><text x={left - 8} y={Y(inv(yLog, tick)) + 4} textAnchor="end" fontSize="11" fill={t.muted}>{tickFormat(inv(yLog, tick))}</text></g>)}
        {model.xt.map((tick) => <text key={'x'+tick} x={X(inv(xLog, tick))} y={height - 36} textAnchor="middle" fontSize="11" fill={t.muted}>{tickFormat(inv(xLog, tick))}</text>)}
        {xMedian != null && Number.isFinite(xMedian) && xMedian > minX ? <line x1={X(xMedian)} y1={top} x2={X(xMedian)} y2={top + plotH} stroke={t.muted} strokeWidth="1" strokeDasharray="2 4" /> : null}
        {yMedian != null && Number.isFinite(yMedian) && yMedian > minY ? <line x1={left} y1={Y(yMedian)} x2={left + plotW} y2={Y(yMedian)} stroke={t.muted} strokeWidth="1" strokeDasharray="2 4" /> : null}
        {points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => <g key={p.iso3} className="wl-point" onClick={() => handle(p)}><title>{p.name + ' — ' + xLabel + ': ' + formatValue(p.x, xUnit, xDecimals) + '; ' + yLabel + ': ' + formatValue(p.y, yUnit, yDecimals) + '; Population: ' + (p.population ? formatCompact(p.population) : 'No data')}</title><circle cx={X(p.x)} cy={Y(p.y)} r={radius(p)} fill={t.colors[0]} opacity="0.65" stroke={t.paper} strokeWidth="0.8" /></g>)}
        <text x={left + plotW / 2} y={height - 14} textAnchor="middle" fontSize="12" fill={t.text}>{shortenLabel(xLabel, Math.max(10, Math.floor(plotW / 7)))}</text>
        <text x={16} y={top + plotH / 2} textAnchor="middle" fontSize="12" fill={t.text} transform={"rotate(-90 16 " + (top + plotH / 2) + ")"}>{shortenLabel(yLabel, Math.max(8, Math.floor(plotH / 7)))}</text>
      </svg>
      {selected ? <p className="bars-selected-hint" role="status"><strong>{selected.name}</strong> ({selected.iso3}) — double-click / double-tap to open the full profile →</p> : null}
    </div>);
}
