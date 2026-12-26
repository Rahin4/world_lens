// Number formatting helpers shared by every view.

const compactFormatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const wholeFormatter = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

function fixed(value: number, decimals: number): string {
  return new Intl.NumberFormat('en', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Format a value in its catalogue unit. Missing values never render as zero. */
export function formatValue(value: number | null | undefined, unit: string, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'No data';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';

  if (unit.startsWith('current US$')) {
    if (abs >= 1e6) return `${sign}$${compactFormatter.format(abs)}`;
    return `${sign}$${fixed(abs, Math.min(decimals, 2))}`;
  }
  if (unit.startsWith('current international $')) {
    if (abs >= 1e6) return `${sign}$${compactFormatter.format(abs)}`;
    return `${sign}$${fixed(abs, Math.min(decimals, 2))}`;
  }
  if (unit === 'people') {
    return abs >= 1e5 ? compactFormatter.format(value) : wholeFormatter.format(value);
  }
  if (unit === 'TWh') {
    return abs >= 1e5 ? `${compactFormatter.format(value)} TWh` : `${fixed(value, decimals)} TWh`;
  }
  if (unit === 'kWh per person') return `${fixed(value, decimals)} kWh`;
  if (unit === 't CO2 per person') return `${fixed(value, decimals)} t`;
  if (unit === 'annual %' || unit.startsWith('%')) return `${fixed(value, decimals)}%`;
  return unit ? `${fixed(value, decimals)} ${unit}` : fixed(value, decimals);
}

/** Short, readable axis title. Raw catalogue units ("current US$ per person")
 *  are shortened so they fit next to a chart instead of wrapping into mush. */
export function axisTitle(unit: string): string {
  if (unit === 'current US$ per person') return 'US$ per person';
  if (unit === 'current international $ per person') return 'Intl. $ per person';
  if (unit.startsWith('current US$')) return 'US$';
  if (unit.startsWith('current international $')) return 'Intl. $';
  if (unit === 'people') return 'people';
  if (unit === 'kWh per person') return 'kWh per person';
  if (unit === 't CO2 per person') return 't CO₂ per person';
  if (unit === 'annual %' || unit.startsWith('%')) return '%';
  if (unit.startsWith('% of')) return '% of total';
  return unit.length > 26 ? unit.slice(0, 26).trimEnd() + '…' : unit;
}

const tickFormatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** Compact axis tick label: 1463865525 -> "1.5B", never a wall of digits. */
export function tickFormat(value: number): string {
  if (!Number.isFinite(value)) return '';
  return tickFormatter.format(value);
}

/** ~5 "nice" tick values spanning [min, max] for text-labelled axes. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const lo = Math.min(min, max), hi = Math.max(min, max);
  const span = hi - lo;
  const step0 = span / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const norm = step0 / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const start = Math.ceil(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= hi + step * 1e-9 && ticks.length < 8; v += step) ticks.push(Number(v.toPrecision(10)));
  return ticks;
}

/** Two-line label helper: Plotly renders <br> in axis titles. */
export function axisLabel(title: string, unit?: string): string {
  const u = unit ? axisTitle(unit) : '';
  return u && u !== title ? title + '<br>' + u : title;
}

export function formatCompact(value: number): string {
  return compactFormatter.format(value);
}

export function formatPctChange(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'No data';
  const sign = value > 0 ? '+' : '';
  return `${sign}${fixed(value, decimals)}%`;
}

export function topicLabel(topic: string): string {
  const labels: Record<string, string> = {
    gdp: 'GDP',
    inflation: 'Inflation',
    trade: 'Trade',
    energy: 'Energy',
    context: 'Context',
    health: 'Health & life',
    poverty: 'Poverty & inequality',
    jobs_education: 'Jobs, education & digital',
  };
  return labels[topic] ?? topic.charAt(0).toUpperCase() + topic.slice(1);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'unknown';
  const date = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Shorten a chart label to at most maxChars, ending with an ellipsis when cut. */
export function shortenLabel(text: string, maxChars: number): string {
  const limit = Math.max(4, Math.floor(maxChars));
  if (text.length <= limit) return text;
  return text.slice(0, Math.max(1, limit - 1)).trimEnd() + '…';
}
