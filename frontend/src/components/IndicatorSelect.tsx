import type { IndicatorSummary, Topic } from '../api/client';
import { Dropdown, type DropdownOption } from './Dropdown';

const TOPIC_ORDER: Topic[] = ['gdp', 'inflation', 'trade', 'energy', 'context', 'health', 'poverty', 'jobs_education'];
const TOPIC_LABELS: Record<Topic, string> = {
  gdp: 'GDP',
  inflation: 'Inflation',
  trade: 'Trade',
  energy: 'Energy',
  context: 'Context',
  health: 'Health & life',
  poverty: 'Poverty & inequality',
  jobs_education: 'Jobs, education & digital',
};

/** Grouped, searchable indicator dropdown (by topic, alphabetical inside each topic). */
export function IndicatorSelect({
  indicators,
  value,
  onChange,
  id,
  label,
  exclude,
}: {
  indicators: IndicatorSummary[];
  value: string;
  onChange: (indicatorId: string) => void;
  id: string;
  label: string;
  exclude?: string[];
}) {
  const options: DropdownOption[] = TOPIC_ORDER.flatMap((topic) =>
    indicators
      .filter((ind) => ind.topic === topic && !(exclude ?? []).includes(ind.id))
      .map((ind) => ({ value: ind.id, label: ind.short_name ?? ind.name, group: TOPIC_LABELS[topic], hint: ind.unit }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  return (
    <Dropdown
      id={id}
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      searchable
      searchPlaceholder="Search indicators…"
    />
  );
}
