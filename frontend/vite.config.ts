import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// NOTE: Plotly bundles (plotly-geo ~1.34MB, plotly-cartesian ~1.35MB) are
// intentionally NOT preloaded in index.html. Each chart component is
// React.lazy()-loaded by its page, so the browser only downloads the bundle
// it actually renders: the Explore map needs geo only, and cartesian loads
// when a bar/line/scatter chart scrolls into view (useNearViewport).

/**
 * Cloudflare Pages serves 404.html for paths that match no file and no
 * _redirects rule, so the app shows its own "page not found" screen there too.
 * The file is a copy of the built index.html; the scripts use absolute paths.
 */
function pages404(): Plugin {
  let outDir = 'dist';
  return {
    name: 'worldlens-pages-404',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const index = resolve(outDir, 'index.html');
      if (existsSync(index)) copyFileSync(index, resolve(outDir, '404.html'));
    },
  };
}

// Dev server proxies /api to the FastAPI backend on port 8000.
export default defineConfig({
  plugins: [react(), pages404()],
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
