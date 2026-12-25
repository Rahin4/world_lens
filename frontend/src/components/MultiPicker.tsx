import { useMemo, useState } from 'react';

export interface PickerOption {
  value: string;
  label: string;
  tag?: string;
  keywords?: string;
}

interface Props {
  id: string;
  ariaLabel: string;
  options: PickerOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  searchPlaceholder?: string;
  max?: number;
}

/** Searchable checkbox list. Options are sorted alphabetically. */
export function MultiPicker({
  id,
  ariaLabel,
  options,
  selected,
  onChange,
  searchPlaceholder = 'Search…',
  max,
}: Props) {
  const [query, setQuery] = useState('');

  const sorted = useMemo(() => [...options].sort((a, b) => a.label.localeCompare(b.label)), [options]);
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      sorted.filter((option) => {
        if (!needle) return true;
        return (
          option.label.toLowerCase().includes(needle) ||
          option.value.toLowerCase().includes(needle) ||
          (option.tag ?? '').toLowerCase().includes(needle) ||
          (option.keywords ?? '').toLowerCase().includes(needle)
        );
      }),
    [sorted, needle],
  );

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const limitHit = max !== undefined && selected.length >= max;

  const toggle = (value: string, checked: boolean) => {
    if (checked) {
      if (limitHit || selectedSet.has(value)) return;
      onChange([...selected, value]);
    } else {
      onChange(selected.filter((item) => item !== value));
    }
  };

  const selectAllShown = () => {
    const next = [...selected];
    const seen = new Set(next);
    for (const option of shown) {
      if (max !== undefined && next.length >= max) break;
      if (!seen.has(option.value)) {
        next.push(option.value);
        seen.add(option.value);
      }
    }
    onChange(next);
  };

  const allShownSelected = shown.length > 0 && shown.every((option) => selectedSet.has(option.value));

  return (
    <div className="multi-picker">
      <input
        id={id}
        type="search"
        className="mp-search"
        placeholder={searchPlaceholder}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={ariaLabel}
      />
      <div className="mp-actions">
        <button
          type="button"
          className="link-btn"
          onClick={selectAllShown}
          disabled={allShownSelected || shown.length === 0 || limitHit}
        >
          Select all shown
        </button>
        <button type="button" className="link-btn" onClick={() => onChange([])} disabled={selected.length === 0}>
          Clear
        </button>
        <span className="muted small mp-count">
          {selected.length} selected{max !== undefined ? ` / ${max}` : ''}
        </span>
      </div>
      <div className="mp-list" role="group" aria-label={ariaLabel}>
        {shown.map((option) => {
          const checked = selectedSet.has(option.value);
          return (
            <label key={option.value} className={`mp-item ${checked ? 'checked' : ''}`}>
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && limitHit}
                onChange={(event) => toggle(option.value, event.target.checked)}
              />
              <span className="mp-label">{option.label}</span>
              {option.tag ? <span className="mp-tag">{option.tag}</span> : null}
            </label>
          );
        })}
        {shown.length === 0 ? <p className="muted small mp-empty">No matches.</p> : null}
      </div>
    </div>
  );
}
