import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiUrl, type CatalogResponse, type Country } from '../api/client';
import { useQueryState } from '../lib/hooks';
import { formatValue, topicLabel } from '../lib/format';
import { ErrorBox, Loading } from '../components/Status';
import { MultiPicker, type PickerOption } from '../components/MultiPicker';

type Format = 'csv' | 'parquet' | 'json';
const PREVIEW_LIMIT = 50;
const MAX_INDICATORS = 50;
const MAX_COUNTRIES = 60;

const PREVIEW_COLUMNS = ['indicator_name', 'country', 'year', 'value', 'unit', 'source_name', 'license'] as const;

export default function LibraryPage() {
  const { params, set } = useQueryState();
  const topicFilter = params.get('topic') ?? 'all';
  const [textFilter, setTextFilter] = useState('');

  const [selectedIndicators, setSelectedIndicators] = useState<string[]>(['gdp_per_capita_usd']);
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);
  const [startYear, setStartYear] = useState('');
  const [endYear, setEndYear] = useState('');
  const [format, setFormat] = useState<Format>('csv');
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => apiGet<CatalogResponse>('/catalog/indicators'),
    staleTime: 5 * 60_000,
  });
  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => apiGet<{ countries: Country[] }>('/catalog/countries'),
    staleTime: 5 * 60_000,
  });

  const catalog = catalogQuery.data;
  const allCountries = countriesQuery.data?.countries ?? [];

  const filtered = useMemo(() => {
    const indicators = catalog?.indicators ?? [];
    const needle = textFilter.trim().toLowerCase();
    return indicators
      .filter((ind) => {
        if (topicFilter !== 'all' && ind.topic !== topicFilter) return false;
        if (!needle) return true;
        return (
          ind.name.toLowerCase().includes(needle) ||
          (ind.short_name ?? '').toLowerCase().includes(needle) ||
          ind.id.includes(needle)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [catalog, topicFilter, textFilter]);

  const indicatorOptions: PickerOption[] = useMemo(
    () =>
      (catalog?.indicators ?? []).map((ind) => ({
        value: ind.id,
        label: ind.short_name ?? ind.name,
        tag: topicLabel(ind.topic),
        keywords: ind.name,
      })),
    [catalog],
  );

  const countryOptions: PickerOption[] = useMemo(
    () => allCountries.map((country) => ({ value: country.iso3, label: country.name, keywords: country.iso3 })),
    [allCountries],
  );

  const downloadParams = useMemo(() => {
    const paramsObj: Record<string, string> = { indicators: selectedIndicators.join(',') };
    if (selectedCountries.length > 0) paramsObj.countries = selectedCountries.join(',');
    if (startYear) paramsObj.start = startYear;
    if (endYear) paramsObj.end = endYear;
    return paramsObj;
  }, [selectedIndicators, selectedCountries, startYear, endYear]);

  const canDownload = selectedIndicators.length > 0 && (!startYear || !endYear || Number(startYear) <= Number(endYear));

  const runPreview = async () => {
    if (!canDownload) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      setPreviewRows(
        await apiGet<Record<string, unknown>[]>('/download', { ...downloadParams, format: 'json', limit: PREVIEW_LIMIT }),
      );
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : 'Unknown error');
      setPreviewRows(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  if (catalogQuery.isLoading) return <Loading label="Loading indicator catalogue…" />;
  if (catalogQuery.isError || !catalog) {
    return <ErrorBox message={catalogQuery.error?.message ?? 'Unknown error'} onRetry={() => catalogQuery.refetch()} />;
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Data library</p>
          <h1>Indicators and downloads</h1>
          <p className="lede">
            {catalog.indicators.length} indicators from the World Bank WDI and Our World in Data. Filter the
            catalogue, then build a tidy CSV, Parquet, or JSON extract with source and license columns.
          </p>
        </div>
      </div>

      <section className="card" aria-label="Indicator catalogue">
        <div className="card-head wrap">
          <h2>Indicator catalogue</h2>
          <div className="topic-chips" role="group" aria-label="Filter by topic">
            <button
              type="button"
              className={`seg-btn ${topicFilter === 'all' ? 'active' : ''}`}
              aria-pressed={topicFilter === 'all'}
              onClick={() => set({ topic: null }, { replace: true })}
            >
              All ({catalog.indicators.length})
            </button>
            {catalog.topics.map((topic) => (
              <button
                key={topic.id}
                type="button"
                className={`seg-btn ${topicFilter === topic.id ? 'active' : ''}`}
                aria-pressed={topicFilter === topic.id}
                onClick={() => set({ topic: topic.id }, { replace: true })}
              >
                {topic.name} ({topic.count})
              </button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <label className="sr-only" htmlFor="catalogue-filter">
            Filter indicators by name
          </label>
          <input
            id="catalogue-filter"
            type="search"
            placeholder="Filter by name or id…"
            value={textFilter}
            onChange={(event) => setTextFilter(event.target.value)}
          />
          <span className="muted small">{filtered.length} shown</span>
        </div>
        <div className="table-scroll table-tall">
          <table className="data-table table-wide">
            <caption className="sr-only">Indicator catalogue</caption>
            <thead>
              <tr>
                <th scope="col">Indicator</th>
                <th scope="col">Topic</th>
                <th scope="col">Unit</th>
                <th scope="col" className="num">
                  Economies
                </th>
                <th scope="col">Years</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ind) => (
                <tr key={ind.id}>
                  <td>
                    <Link to={`/?indicator=${ind.id}`}>{ind.name}</Link>
                    <div className="muted small">{ind.id}</div>
                  </td>
                  <td>{topicLabel(ind.topic)}</td>
                  <td>{ind.unit}</td>
                  <td className="num">{ind.countries}</td>
                  <td>
                    {ind.first_year ?? '—'}–{ind.latest_year ?? '—'}
                  </td>
                  <td>{ind.source.name}</td>
                </tr>
              ))}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    No indicators match this filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card builder-card" aria-label="Download builder">
        <div className="card-head wrap">
          <h2>Build a download</h2>
          <span className="pill">
            {selectedIndicators.length} {selectedIndicators.length === 1 ? 'indicator' : 'indicators'} ·{' '}
            {selectedCountries.length === 0 ? 'all economies' : `${selectedCountries.length} countries`}
            {startYear || endYear ? ` · ${startYear || 'first'}–${endYear || 'latest'}` : ''}
          </span>
        </div>
        <p className="muted">
          Search and tick any number of indicators and countries. Tick no country to include all economies. Files are
          tidy: one row per indicator, economy, and year, with source, license, and attribution columns.
        </p>
        <div className="builder-grid">
          <div className="control-col">
            <span className="control-label" id="dl-indicators-label">
              Indicators (max {MAX_INDICATORS})
            </span>
            <MultiPicker
              id="dl-indicators"
              ariaLabel="Choose indicators"
              options={indicatorOptions}
              selected={selectedIndicators}
              max={MAX_INDICATORS}
              searchPlaceholder="Search indicators…"
              onChange={(next) => {
                setSelectedIndicators(next);
                setPreviewRows(null);
              }}
            />
          </div>
          <div className="control-col">
            <span className="control-label" id="dl-countries-label">
              Countries (none = all, max {MAX_COUNTRIES})
            </span>
            <MultiPicker
              id="dl-countries"
              ariaLabel="Choose countries"
              options={countryOptions}
              selected={selectedCountries}
              max={MAX_COUNTRIES}
              searchPlaceholder="Search countries…"
              onChange={(next) => {
                setSelectedCountries(next);
                setPreviewRows(null);
              }}
            />
          </div>
          <div className="control-col builder-options">
            <span className="control-label">Years</span>
            <div className="year-pair">
              <div className="year-field">
                <label className="sr-only" htmlFor="dl-start">
                  From year
                </label>
                <input
                  id="dl-start"
                  type="number"
                  min={1900}
                  max={2100}
                  placeholder="From year"
                  value={startYear}
                  onChange={(event) => {
                    setStartYear(event.target.value);
                    setPreviewRows(null);
                  }}
                />
              </div>
              <div className="year-field">
                <label className="sr-only" htmlFor="dl-end">
                  To year
                </label>
                <input
                  id="dl-end"
                  type="number"
                  min={1900}
                  max={2100}
                  placeholder="To year"
                  value={endYear}
                  onChange={(event) => {
                    setEndYear(event.target.value);
                    setPreviewRows(null);
                  }}
                />
              </div>
            </div>
            {startYear && endYear && Number(startYear) > Number(endYear) ? (
              <span className="form-error">The start year must not be after the end year.</span>
            ) : null}
            <fieldset className="format-group">
              <legend className="control-label">Format</legend>
              <div className="format-options">
                {(['csv', 'parquet', 'json'] as const).map((option) => (
                  <label key={option} className={`format-option ${format === option ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="download-format"
                      value={option}
                      checked={format === option}
                      onChange={() => setFormat(option)}
                    />
                    {option.toUpperCase()}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="builder-actions">
              <button type="button" className="btn" onClick={runPreview} disabled={!canDownload || previewLoading}>
                {previewLoading ? 'Loading preview…' : `Preview first ${PREVIEW_LIMIT} rows`}
              </button>
              {canDownload ? (
                <a className="btn btn-primary" href={apiUrl('/download', { ...downloadParams, format })}>
                  Download {format.toUpperCase()}
                </a>
              ) : (
                <button type="button" className="btn btn-primary" disabled>
                  Download {format.toUpperCase()}
                </button>
              )}
            </div>
            <p className="muted small">
              Attribution is required: keep the <code>license</code> and <code>attribution_text</code> columns when
              you share the file. See <Link to="/sources">Sources &amp; about</Link>.
            </p>
          </div>
        </div>

        {previewError ? <ErrorBox message={previewError} onRetry={runPreview} /> : null}
        {previewRows ? (
          <div className="preview">
            <h3>
              Preview <span className="muted small">· first {previewRows.length} rows, up to {PREVIEW_LIMIT}</span>
            </h3>
            {previewRows.length === 0 ? (
              <p className="state state-empty">No rows match this selection.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table table-wide">
                  <thead>
                    <tr>
                      {PREVIEW_COLUMNS.map((column) => (
                        <th key={column} scope="col">
                          {column.replace(/_/g, ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, index) => (
                      <tr key={index}>
                        {PREVIEW_COLUMNS.map((column) => (
                          <td key={column} className={column === 'value' ? 'num' : undefined}>
                            {column === 'value' && typeof row[column] === 'number'
                              ? formatValue(row[column] as number, String(row.unit ?? ''), 2)
                              : String(row[column] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
