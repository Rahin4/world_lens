import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet, type SearchResponse } from '../api/client';
import { useDebounced } from '../lib/hooks';
import { topicLabel } from '../lib/format';

/** Global search for indicators and countries. */
export function SearchBox() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(query.trim(), 200);

  useEffect(() => {
    setOpen(false);
    setQuery('');
  }, [location.pathname, location.search]);

  const { data, isFetching } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => apiGet<SearchResponse>('/search', { q: debounced }),
    enabled: debounced.length >= 2,
    staleTime: 60_000,
  });

  const hasResults = Boolean(data && (data.indicators.length > 0 || data.countries.length > 0));

  return (
    <div className="search" role="search">
      <label className="sr-only" htmlFor="global-search">
        Search indicators and countries
      </label>
      <input
        id="global-search"
        type="search"
        placeholder="Search indicators or countries…"
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setOpen(false);
            setQuery('');
          }
        }}
      />
      {open && debounced.length >= 2 ? (
        <div className="search-panel" role="listbox" aria-label="Search results">
          {isFetching && !data ? <p className="search-hint">Searching…</p> : null}
          {data && !hasResults && !isFetching ? <p className="search-hint">No matches for “{debounced}”.</p> : null}
          {data && data.indicators.length > 0 ? (
            <div className="search-group">
              <p className="search-group-title">Indicators</p>
              {data.indicators.map((ind) => (
                <button
                  key={ind.id}
                  type="button"
                  className="search-item"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => navigate(`/?indicator=${encodeURIComponent(ind.id)}`)}
                >
                  <span>{ind.short_name ?? ind.name}</span>
                  <small>{topicLabel(ind.topic)}</small>
                </button>
              ))}
            </div>
          ) : null}
          {data && data.countries.length > 0 ? (
            <div className="search-group">
              <p className="search-group-title">Countries and economies</p>
              {data.countries.map((country) => (
                <button
                  key={country.iso3}
                  type="button"
                  className="search-item"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => navigate(`/country/${country.iso3}`)}
                >
                  <span>{country.name}</span>
                  <small>{country.iso3}</small>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
