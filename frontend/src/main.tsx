import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiGet, type CatalogResponse, type Country, type MapResponse } from './api/client';
import App from './App';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const DEFAULT_INDICATOR = 'gdp_per_capita_usd';
const FIRST_SCREEN_STALE_MS = 5 * 60_000;

/**
 * Start the Explore page data requests before React renders. The catalogue,
 * country list and map then load in parallel instead of one after another.
 * Query keys match the ones used in ExplorePage, so the page reuses the result.
 */
function prefetchExploreFirstScreen() {
  const { pathname, search } = window.location;
  if (pathname !== '/' && !pathname.startsWith('/explore')) return;
  const params = new URLSearchParams(search);
  const indicatorId = params.get('indicator') || DEFAULT_INDICATOR;
  const yearRaw = params.get('year');
  const year = yearRaw ? Number(yearRaw) : undefined;

  void queryClient.prefetchQuery({
    queryKey: ['catalog'],
    queryFn: () => apiGet<CatalogResponse>('/catalog/indicators'),
    staleTime: FIRST_SCREEN_STALE_MS,
  });
  void queryClient.prefetchQuery({
    queryKey: ['countries'],
    queryFn: () => apiGet<{ countries: Country[] }>('/catalog/countries'),
    staleTime: FIRST_SCREEN_STALE_MS,
  });
  void queryClient.prefetchQuery({
    queryKey: ['map', indicatorId, year ?? null],
    queryFn: () => apiGet<MapResponse>(`/map/${indicatorId}`, { year }),
    staleTime: FIRST_SCREEN_STALE_MS,
  });
}

prefetchExploreFirstScreen();

// Warm the map geometry in idle time (Explore only) so the map paints
// immediately when it mounts, instead of after a 1.4 MB fetch + parse.
if (window.location.pathname === '/' || window.location.pathname.startsWith('/explore')) {
  const idleApi = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  const warm = () => { void import('./components/MapChart').then((mod) => mod.preloadGeometry()).catch(() => undefined); };
  if (typeof idleApi.requestIdleCallback === 'function') idleApi.requestIdleCallback(warm, { timeout: 2500 });
  else window.setTimeout(warm, 1200);
}

// Offline-friendly API cache: repeat visits paint instantly from the
// service-worker cache and refresh data in the background.
// Stale-bundle recovery: if a cached old build fails to load a chunk
// (common after deploys with long-lived caches), reload once, cache-free.
let __wlReloaded = false;
window.addEventListener('error', (event) => {
  const target = event.target as HTMLElement | null;
  const isAsset = target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK');
  const msg = String((event as ErrorEvent).message || '');
  if (__wlReloaded) return;
  if (isAsset || /dynamically imported module|ChunkLoadError|Loading chunk|Failed to fetch/i.test(msg)) {
    __wlReloaded = true;
    try { sessionStorage.setItem('wl-reloaded-at', String(Date.now())); } catch { /* ignore */ }
    window.location.reload();
  }
}, true);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').then((reg) => {
    // wl-sw-check: pick up a new service worker promptly on return visits.
    const check = () => { reg.update().catch(() => undefined); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    check();
  }).catch(() => undefined);
  });
}

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
