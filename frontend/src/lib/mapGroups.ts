// Map colour categories: income groups (World Bank) and world regions.
// Palettes are colour-blind safe (Okabe-Ito) so neighbouring groups stay
// distinguishable in both light and dark themes.

export type ColorMode = 'value' | 'income' | 'region';

export interface CategoryDef {
  key: string;
  label: string;
  shortLabel: string;
  color: string;
}

export const INCOME_GROUPS: CategoryDef[] = [
  { key: 'High income', label: 'High income', shortLabel: 'High income', color: '#0072B2' },
  { key: 'Upper middle income', label: 'Upper middle income', shortLabel: 'Upper middle', color: '#009E73' },
  { key: 'Lower middle income', label: 'Lower middle income', shortLabel: 'Lower middle', color: '#E69F00' },
  { key: 'Low income', label: 'Low income', shortLabel: 'Low income', color: '#D55E00' },
];

export const REGION_GROUPS: CategoryDef[] = [
  { key: 'Europe & Central Asia', label: 'Europe & Central Asia', shortLabel: 'Europe & C. Asia', color: '#0072B2' },
  { key: 'East Asia & Pacific', label: 'East Asia & Pacific', shortLabel: 'East Asia & Pacific', color: '#009E73' },
  { key: 'Latin America & Caribbean', label: 'Latin America & Caribbean', shortLabel: 'Latin America', color: '#CC79A7' },
  { key: 'Middle East, North Africa, Afghanistan & Pakistan', label: 'Middle East, North Africa, Afghanistan & Pakistan', shortLabel: 'Middle East & N. Africa', color: '#E69F00' },
  { key: 'South Asia', label: 'South Asia', shortLabel: 'South Asia', color: '#D55E00' },
  { key: 'Sub-Saharan Africa', label: 'Sub-Saharan Africa', shortLabel: 'Sub-Saharan Africa', color: '#56B4E9' },
  { key: 'North America', label: 'North America', shortLabel: 'North America', color: '#F0E442' },
];

export const UNCLASSIFIED_COLOR = '#9aa7b4';

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function lookup(mode: Exclude<ColorMode, 'value'>, value: string | null | undefined): CategoryDef | undefined {
  const list = mode === 'income' ? INCOME_GROUPS : REGION_GROUPS;
  const needle = normalize(value);
  if (!needle) return undefined;
  // Match exact first, then tolerate "&" vs "and" and punctuation differences.
  const plain = (s: string) => s.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const want = plain(needle);
  return list.find((g) => normalize(g.key) === needle) ?? list.find((g) => plain(g.key) === want);
}

export function groupDefFor(mode: Exclude<ColorMode, 'value'>, value: string | null | undefined): CategoryDef | undefined {
  return lookup(mode, value);
}

export function categoryValue(country: { income_level?: string | null; region?: string | null }, mode: Exclude<ColorMode, 'value'>): string | null | undefined {
  return mode === 'income' ? country.income_level : country.region;
}

export interface LegendGroup extends CategoryDef {
  count: number;
}

/** Colour lookup (iso3 -> colour) and legend groups for a category mode. */
export function buildCategoryColours(
  countries: { iso3: string; income_level?: string | null; region?: string | null }[],
  mode: Exclude<ColorMode, 'value'>,
): { colours: Map<string, string>; groups: LegendGroup[]; unclassified: number } {
  const list = mode === 'income' ? INCOME_GROUPS : REGION_GROUPS;
  const counts = new Map<string, number>();
  const colours = new Map<string, string>();
  let unclassified = 0;
  for (const c of countries) {
    const def = lookup(mode, categoryValue(c, mode));
    if (def) {
      colours.set(c.iso3, def.color);
      counts.set(def.key, (counts.get(def.key) ?? 0) + 1);
    } else {
      colours.set(c.iso3, UNCLASSIFIED_COLOR);
      unclassified += 1;
    }
  }
  const groups = list
    .map((g) => ({ ...g, count: counts.get(g.key) ?? 0 }))
    .filter((g) => g.count > 0);
  return { colours, groups, unclassified };
}

export const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  value: 'Indicator value',
  income: 'Income group',
  region: 'World region',
};
