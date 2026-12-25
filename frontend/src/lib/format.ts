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
  if (value === null || value === undefined || !Number.isFinite(value)) return 'n/a';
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
  return `${fixed(value, decimals)} ${unit}`;
}

/** Short unit symbol for chart axes. */
export function axisTitle(unit: string): string {
  if (unit === 'current US$ per person') return 'current US$ per person';
  if (unit === 'current international $ per person') return 'current intl. $ per person';
  if (unit.startsWith('current US$')) return 'current US$';
  if (unit.startsWith('current international $')) return 'current intl. $';
  if (unit === 'people') return 'people';
  if (unit === 'kWh per person') return 'kWh per person';
  if (unit === 't CO2 per person') return 't CO2 per person';
  if (unit === 'annual %' || unit.startsWith('% of')) return '%';
  return unit;
}

export function formatCompact(value: number): string {
  return compactFormatter.format(value);
}

export function formatPctChange(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'n/a';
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
