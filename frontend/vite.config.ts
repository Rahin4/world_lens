import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// NOTE: Plotly bundles (plotly-geo ~1.34MB, plotly-cartesian ~1.35MB) are
// intentionally NOT preloaded in index.html. Each chart component is
// React.lazy()-loaded by its page, so the browser only downloads the bundle
// it actually renders: the Explore map needs geo only, and cartesian loads
// when a bar/line/scatter chart scrolls into view (useNearViewport).

// Dev server proxies /api to the FastAPI backend on port 8000.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
});
