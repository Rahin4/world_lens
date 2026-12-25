import type { IndicatorSummary, Topic } from '../api/client';

const TOPIC_ORDER: Topic[] = ['gdp', 'inflation', 'trade', 'energy', 'context'];
const TOPIC_LABELS: Record<Topic, string> = {
  gdp: 'GDP',
  inflation: 'Inflation',
  trade: 'Trade',
  energy: 'Energy',
  context: 'Context',
};

/** Grouped indicator dropdown (by topic). */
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
  return (
    <span className="select-wrap">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {TOPIC_ORDER.map((topic) => {
          const items = indicators.filter((ind) => ind.topic === topic && !(exclude ?? []).includes(ind.id));
          if (items.length === 0) return null;
          return (
            <optgroup key={topic} label={TOPIC_LABELS[topic]}>
              {items.map((ind) => (
                <option key={ind.id} value={ind.id}>
                  {ind.short_name ?? ind.name}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
    </span>
  );
}
