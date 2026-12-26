import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckIcon } from './Icons';

export interface DropdownOption {
  value: string;
  label: string;
  group?: string;
  hint?: string;
}

interface Props {
  id: string;
  label: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Custom select with a styled panel, optional search, and optional groups. */
export function Dropdown({
  id,
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  searchPlaceholder = 'Search…',
  searchable = false,
  disabled = false,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (!searchable) return;
    // On touch screens, do not focus the search field: the keyboard would open
    // at once and cover the list. The user can tap the field to type.
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (!coarse) searchRef.current?.focus();
  }, [open, searchable]);

  const current = options.find((option) => option.value === value);
  const filterText = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      filterText
        ? options.filter(
            (option) =>
              option.label.toLowerCase().includes(filterText) ||
              (option.group ?? '').toLowerCase().includes(filterText),
          )
        : options,
    [options, filterText],
  );

  const groups = useMemo(() => {
    const out: { name: string; items: DropdownOption[] }[] = [];
    for (const option of shown) {
      const name = option.group ?? '';
      const last = out[out.length - 1];
      if (last && last.name === name) last.items.push(option);
      else out.push({ name, items: [option] });
    }
    return out;
  }, [shown]);

  const select = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  const listRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(0);
  const flat = shown;
  useEffect(() => { setHighlight(0); }, [query, open]);
  const moveHighlight = (delta: number) => {
    if (flat.length === 0) return;
    setHighlight((h) => (h + delta + flat.length) % flat.length);
  };
  const onListKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveHighlight(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); moveHighlight(-1); }
    else if (event.key === 'Enter' && flat[highlight]) { event.preventDefault(); select(flat[highlight].value); }
  };

  return (
    <div className={`dropdown ${open ? 'open' : ''} ${className ?? ''}`} ref={rootRef}>
      <button
        type="button"
        id={id}
        className="dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen((previous) => !previous)}
      >
        <span className={`dropdown-value ${current ? '' : 'muted'}`}>{current ? current.label : placeholder}</span>
        <svg className="dropdown-chevron" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
          <path
            d="M1 1.5 6 6.5l5-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open ? (
        <div className="dropdown-panel">
          {searchable ? (
            <input
              ref={searchRef}
              type="search"
              className="dropdown-search"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onListKeyDown}
              aria-label={searchPlaceholder}
            />
          ) : null}
          <div className="dropdown-meta muted small">Showing {shown.length} of {options.length} — type to search, arrow keys + Enter to pick</div>
          <div className="dropdown-list" role="listbox" aria-label={label} ref={listRef}>
            {groups.map((group) => (
              <div key={group.name || 'ungrouped'}>
                {group.name ? <div className="dropdown-group">{group.name}</div> : null}
                {group.items.map((option) => {
                  const flatIndex = flat.findIndex((o) => o.value === option.value);
                  const isHighlighted = flatIndex === highlight;
                  return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    className={`dropdown-option ${option.value === value ? 'selected' : ''} ${isHighlighted ? 'highlighted' : ''}`}
                    onMouseEnter={() => setHighlight(flatIndex)}
                    onFocus={() => setHighlight(flatIndex)}
                    onClick={() => select(option.value)}
                  >
                    <span className="dropdown-option-main">
                      <span>{option.label}</span>
                      {option.hint ? <span className="dropdown-option-hint">{option.hint}</span> : null}
                    </span>
                    {option.value === value ? (
                      <span className="dropdown-check" aria-hidden="true">
                        <CheckIcon size={14} />
                      </span>
                    ) : null}
                  </button>
                  );
                })}
              </div>
            ))}
            {groups.length === 0 ? <p className="dropdown-empty muted small">No matches.</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
