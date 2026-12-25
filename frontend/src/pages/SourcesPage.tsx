import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet, type HealthResponse, type SourcesResponse } from '../api/client';
import { formatDateTime } from '../lib/format';
import { ErrorBox, Loading } from '../components/Status';

export default function SourcesPage() {
  const sourcesQuery = useQuery({
    queryKey: ['sources'],
    queryFn: () => apiGet<SourcesResponse>('/catalog/sources'),
    staleTime: 5 * 60_000,
  });
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: () => apiGet<HealthResponse>('/health'),
    staleTime: 60_000,
  });

  if (sourcesQuery.isLoading) return <Loading label="Loading sources…" />;
  if (sourcesQuery.isError || !sourcesQuery.data) {
    return <ErrorBox message={sourcesQuery.error?.message ?? 'Unknown error'} onRetry={() => sourcesQuery.refetch()} />;
  }

  const sources = sourcesQuery.data.sources;
  const health = healthQuery.data;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Sources &amp; about</p>
          <h1>Where the numbers come from</h1>
          <p className="lede">
            WorldLens is a read-only explorer of open economic, trade, energy, and climate data. Every value comes
            from a free, keyless open source. Nothing is edited by hand.
          </p>
        </div>
      </div>

      <section className="card" aria-label="Sources">
        <h2>Data sources and licenses</h2>
        <div className="source-list">
          {sources.map((source) => (
            <article key={source.id} className="source-card">
              <header>
                <h3>
                  {source.homepage ? (
                    <a href={source.homepage} target="_blank" rel="noreferrer">
                      {source.name}
                    </a>
                  ) : (
                    source.name
                  )}
                </h3>
                <span className="pill">{source.license}</span>
              </header>
              <p>{source.attribution_text}</p>
              <dl className="facts">
                <div>
                  <dt>Data</dt>
                  <dd>
                    {source.data_url ? (
                      <a href={source.data_url} target="_blank" rel="noreferrer">
                        {source.data_url}
                      </a>
                    ) : (
                      'API: api.worldbank.org/v2'
                    )}
                  </dd>
                </div>
                {source.terms_url ? (
                  <div>
                    <dt>License terms</dt>
                    <dd>
                      <a href={source.terms_url} target="_blank" rel="noreferrer">
                        {source.terms_url}
                      </a>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </article>
          ))}
        </div>
      </section>

      <div className="two-col">
        <section className="card" aria-label="Method">
          <h2>Method and limits</h2>
          <ul className="plain-list">
            <li>
              <strong>One row per indicator, economy, and year.</strong> Indicators use canonical ids from the
              catalogue; each maps to one World Bank code or Our World in Data column.
            </li>
            <li>
              <strong>Countries come from the World Bank master list.</strong> Aggregates such as World, EU, or
              income groups are flagged and never stored as observations.
            </li>
            <li>
              <strong>Trade balance is derived</strong> by WorldLens as exports minus imports of goods and services.
            </li>
            <li>
              <strong>Data is annual and lags.</strong> Most series end in 2024 or 2025, and some report with a lag
              of up to 3 years. Every view states the year of each value.
            </li>
            <li>
              <strong>Coverage varies.</strong> Government debt covers about 35 economies in recent years; energy
              data covers about 200. Missing data is never shown as zero.
            </li>
            <li>
              <strong>Validation runs on every sync.</strong> The pipeline checks that every indicator has rows,
              fresh years, plausible value ranges, no duplicate keys, and that the nine electricity fuel shares add
              up to about 100%.
            </li>
            <li>
              <strong>Raw snapshots are cached first.</strong> Upstream responses are stored under{' '}
              <code>data/raw</code> before parsing, so a failed refresh cannot wipe out good data.
            </li>
          </ul>
        </section>

        <section className="card" aria-label="Data status">
          <h2>Data status</h2>
          {healthQuery.isLoading ? (
            <Loading label="Loading status…" />
          ) : healthQuery.isError || !health ? (
            <ErrorBox message={healthQuery.error?.message ?? 'Unknown error'} onRetry={() => healthQuery.refetch()} />
          ) : (
            <>
              <dl className="facts">
                <div>
                  <dt>Database size</dt>
                  <dd>{health.warehouse.size_mb} MB</dd>
                </div>
                <div>
                  <dt>Observations</dt>
                  <dd>{health.counts.observations.toLocaleString('en')}</dd>
                </div>
                <div>
                  <dt>Economies</dt>
                  <dd>{health.counts.economies.toLocaleString('en')}</dd>
                </div>
                <div>
                  <dt>Indicators</dt>
                  <dd>{health.counts.indicators}</dd>
                </div>
                <div>
                  <dt>Last validation</dt>
                  <dd>
                    {health.validation
                      ? `${health.validation.ok ? 'Passed' : 'Failed'} at ${formatDateTime(health.validation.generated_at)} (${health.validation.summary.passed} passed, ${health.validation.summary.warnings} warnings, ${health.validation.summary.failures} failures)`
                      : 'No report yet'}
                  </dd>
                </div>
              </dl>
              {health.last_ingest.length > 0 ? (
                <div className="table-scroll">
                  <table className="data-table">
                    <caption className="sr-only">Recent sync runs</caption>
                    <thead>
                      <tr>
                        <th scope="col">Source</th>
                        <th scope="col" className="num">
                          Items ok
                        </th>
                        <th scope="col">Finished (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {health.last_ingest.map((run) => (
                        <tr key={`${run.run_id}-${run.source_id}`}>
                          <td>{run.source_id}</td>
                          <td className="num">
                            {run.ok_items}/{run.items}
                          </td>
                          <td>{formatDateTime(run.finished_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <p className="muted small">
                Refresh: <code>python -m app.pipeline sync</code>, then <code>npm run build</code> in{' '}
                <code>frontend</code>. The sync exits non-zero if validation fails. API reference:{' '}
                <a href="/docs" target="_blank" rel="noreferrer">
                  /docs
                </a>
                .
              </p>
            </>
          )}
        </section>
      </div>

      <section className="card" aria-label="Attribution notice">
        <h2>How to cite WorldLens</h2>
        <p>
          When you reuse a value or a download, keep the source name, the attribution text, and the license from the
          download file. Each chart in the app carries the attribution of its source, and each download includes{' '}
          <code>source_name</code>, <code>license</code>, and <code>attribution_text</code> columns.
        </p>
        <p className="muted">
          Back to <Link to="/">Explore</Link> or open the <Link to="/library">data library</Link> to download a
          slice.
        </p>
      </section>
    </div>
  );
}
