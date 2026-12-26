import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet, type SourcesResponse } from '../api/client';
import { ErrorBox, Loading } from '../components/Status';

export default function SourcesPage() {
  const sourcesQuery = useQuery({
    queryKey: ['sources'],
    queryFn: () => apiGet<SourcesResponse>('/catalog/sources'),
    staleTime: 5 * 60_000,
  });
  if (sourcesQuery.isLoading) return <Loading label="Loading sources…" />;
  if (sourcesQuery.isError || !sourcesQuery.data) {
    return <ErrorBox message={sourcesQuery.error?.message ?? 'Unknown error'} onRetry={() => sourcesQuery.refetch()} />;
  }

  const sources = sourcesQuery.data.sources;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Sources &amp; about</p>
          <h1>Where the numbers come from</h1>
          <p className="lede">
            Orbichron is a read-only explorer of open economic, trade, energy, and climate data. Every value comes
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
                    <a href={source.homepage} target="_blank" rel="noopener noreferrer">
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
                      <a href={source.data_url} target="_blank" rel="noopener noreferrer">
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
                      <a href={source.terms_url} target="_blank" rel="noopener noreferrer">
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
              <strong>Trade balance is derived</strong> by Orbichron as exports minus imports of goods and services.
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

      </div>

      <section className="card" aria-label="Attribution notice">
        <h2>How to cite Orbichron</h2>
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
