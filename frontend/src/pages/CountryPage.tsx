import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiUrl, type CatalogResponse, type CountryProfile, type CountryIndicator } from '../api/client';
import { formatPctChange, formatValue, topicLabel } from '../lib/format';
import { Attribution } from '../components/Attribution';
import { Sparkline } from '../components/Sparkline';
import { ErrorBox, Loading } from '../components/Status';

const TOPIC_ORDER = ['gdp', 'inflation', 'trade', 'energy', 'context', 'health', 'poverty', 'jobs_education'] as const;

function KpiCard({ item, iso3 }: { item: CountryIndicator; iso3: string }) {
  const latest = item.latest;
  const title = item.short_name ?? item.name;
  if (!latest) {
    return (
      <article className="kpi-card kpi-empty">
        <h3>{title}</h3>
        <p className="muted">No data for this economy.</p>
        <Link className="text-link small" to={`/?indicator=${item.id}`}>
          See global data →
        </Link>
      </article>
    );
  }
  const changePositive = (latest.change ?? 0) >= 0;
  return (
    <article className="kpi-card">
      <header>
        <h3>
          <Link to={`/?indicator=${item.id}&year=${latest.year}`}>{title}</Link>
        </h3>
        <span className="pill pill-small">{latest.year}</span>
      </header>
      <p className="kpi-value">{formatValue(latest.value, item.unit, item.decimals)}</p>
      <p className="kpi-unit muted small">{item.unit}</p>
      <div className="kpi-meta">
        <span>
          Rank <strong>#{latest.rank_desc}</strong> of {latest.peers}
        </span>
        {latest.change_pct !== null && latest.change_pct !== undefined ? (
          <span className={changePositive ? 'delta up' : 'delta down'}>
            {changePositive ? '▲' : '▼'} {formatPctChange(latest.change_pct)} vs {latest.previous_year}
          </span>
        ) : null}
      </div>
      <div className="kpi-foot">
        <span className="spark-wrap" aria-hidden="true">
          <Sparkline points={item.points} label={`${title} trend for ${iso3}`} />
        </span>
        <Link className="text-link small" to={`/?indicator=${item.id}&year=${latest.year}`}>
          Map →
        </Link>
      </div>
    </article>
  );
}

export default function CountryPage() {
  const params = useParams<{ iso3: string }>();
  const navigate = useNavigate();
  const iso3 = (params.iso3 ?? '').toUpperCase();

  const profileQuery = useQuery({
    queryKey: ['country', iso3],
    queryFn: () => apiGet<CountryProfile>(`/countries/${iso3}`),
    enabled: iso3.length === 3,
    retry: false,
  });
  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => apiGet<CatalogResponse>('/catalog/indicators'),
    staleTime: 5 * 60_000,
  });

  const allIndicatorIds = useMemo(
    () => (catalogQuery.data?.indicators ?? []).map((indicator) => indicator.id).join(','),
    [catalogQuery.data],
  );

  if (iso3.length !== 3) {
    return <ErrorBox message="The country code must be a three-letter ISO3 code (for example DEU)." />;
  }
  if (profileQuery.isLoading) {
    return <Loading label="Loading country profile…" />;
  }
  if (profileQuery.isError || !profileQuery.data) {
    const notFound = profileQuery.error && 'status' in profileQuery.error && profileQuery.error.status === 404;
    return (
      <div className="page">
        <ErrorBox
          message={
            notFound
              ? `No economy with the code “${iso3}”. Search for a country by name in the top bar.`
              : (profileQuery.error?.message ?? 'Unknown error')
          }
          onRetry={notFound ? undefined : () => profileQuery.refetch()}
        />
        <button type="button" className="btn" onClick={() => navigate('/')}>
          Back to Explore
        </button>
      </div>
    );
  }

  const { country, indicators } = profileQuery.data;
  const withData = indicators.filter((item) => item.latest !== null).length;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Country profile</p>
          <h1>{country.name}</h1>
          <p className="lede">
            {[country.iso3, country.region, country.income_level, country.capital].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="head-actions">
          {allIndicatorIds ? (
            <a
              className="btn"
              href={apiUrl('/download', { indicators: allIndicatorIds, countries: country.iso3, format: 'csv' })}
            >
              Download this country (CSV)
            </a>
          ) : null}
          <Link className="btn btn-ghost" to={`/?indicator=gdp_per_capita_usd&countries=${country.iso3}`}>
            View on the map
          </Link>
        </div>
      </div>

      <p className="muted">
        {withData} of {indicators.length} indicators have data for {country.name}. Each card shows that indicator's
        own latest year. Values are from the World Bank WDI and Our World in Data; see{' '}
        <Link to="/sources">sources</Link>.
      </p>

      {TOPIC_ORDER.map((topic) => {
        const items = indicators.filter((item) => item.topic === topic);
        if (items.length === 0) return null;
        return (
          <section key={topic} className="topic-section" aria-label={topicLabel(topic)}>
            <h2 className="section-title">{topicLabel(topic)}</h2>
            <div className="kpi-grid">
              {items.map((item) => (
                <KpiCard key={item.id} item={item} iso3={country.iso3} />
              ))}
            </div>
          </section>
        );
      })}

      <section className="card">
        <h2>Attribution for the data on this page</h2>
        {Array.from(new Map(indicators.map((item) => [item.source.id, item.source])).values()).map((source) => (
          <Attribution key={source.id} source={source} />
        ))}
      </section>
    </div>
  );
}
