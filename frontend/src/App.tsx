import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Loading } from './components/Status';
import { ThemeProvider } from './lib/theme-context';
import { ChartErrorBoundary } from './components/ErrorBoundary';
import ExplorePage from './pages/ExplorePage';

const CountryPage = lazy(() => import('./pages/CountryPage'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const SourcesPage = lazy(() => import('./pages/SourcesPage'));
const ContactPage = lazy(() => import('./pages/ContactPage'));

/** Keep the browser tab title meaningful on every route. */
function usePageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const titles: Record<string, string> = {
      '/': "WorldLens \u2014 Explore the world's open data",
      '/compare': 'Compare countries \u00b7 WorldLens',
      '/library': 'Indicator library \u00b7 WorldLens',
      '/sources': 'Data sources \u00b7 WorldLens',
      '/contact': 'Contact \u00b7 WorldLens',
    };
    const country = pathname.match(/^\/country\/(\w+)/);
    document.title = country ? country[1] + ' \u00b7 WorldLens' : titles[pathname] ?? "WorldLens \u2014 Explore the world's open data";
  }, [pathname]);
}

function ExploreRedirect() {
  const { indicatorId } = useParams<{ indicatorId?: string }>();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (indicatorId) params.set('indicator', indicatorId);
  const query = params.toString();
  return <Navigate to={`/${query ? `?${query}` : ''}`} replace />;
}

function NotFound() {
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">404</p>
          <h1>Page not found</h1>
          <p className="lede">The page you asked for does not exist. Try the Explore page or search for a country.</p>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  usePageTitle();
  return (
    <ThemeProvider>
      <Layout>
        <ChartErrorBoundary>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<ExplorePage />} />
            <Route path="/explore" element={<ExploreRedirect />} />
            <Route path="/explore/:indicatorId" element={<ExploreRedirect />} />
            <Route path="/country/:iso3" element={<CountryPage />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/sources" element={<SourcesPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
        </ChartErrorBoundary>
      </Layout>
    </ThemeProvider>
  );
}
