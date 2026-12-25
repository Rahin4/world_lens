/** Small inline SVG line chart for KPI cards (no chart library needed). */
export function Sparkline({
  points,
  width = 132,
  height = 34,
  label,
}: {
  points: [number, number][];
  width?: number;
  height?: number;
  label?: string;
}) {
  const tail = points.slice(-30);
  if (tail.length < 2) return null;
  const values = tail.map((p) => p[1]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 3;
  const coords = tail.map((p, index) => {
    const x = pad + (index / (tail.length - 1)) * (width - pad * 2);
    const y = height - pad - ((p[1] - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const firstYear = tail[0][0];
  const lastYear = tail[tail.length - 1][0];
  return (
    <svg
      className="sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label ?? `Trend from ${firstYear} to ${lastYear}`}
    >
      <polyline points={coords.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={coords[coords.length - 1].split(',')[0]} cy={coords[coords.length - 1].split(',')[1]} r="2.4" fill="currentColor" />
    </svg>
  );
}
