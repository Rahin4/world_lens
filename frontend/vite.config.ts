import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Add a modulepreload link for the Plotly map bundle to index.html. The browser
 * then downloads it together with the app code on the first visit instead of
 * after the map data arrives. The file name has a content hash, so the plugin
 * reads it from the build bundle.
 */
function preloadMapBundle(): Plugin {
  return {
    name: 'worldlens-preload-map-bundle',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const chunk = ctx.bundle
          ? Object.values(ctx.bundle).find((item) => item.type === 'chunk' && item.name === 'plotly-geo.min')
          : undefined;
        if (!chunk || chunk.type !== 'chunk') return html;
        return {
          html,
          tags: [
            {
              tag: 'link',
              attrs: { rel: 'modulepreload', crossorigin: '', href: `/${chunk.fileName}` },
              injectTo: 'head',
            },
          ],
        };
      },
    },
  };
}

// Dev server proxies /api to the FastAPI backend on port 8000.
export default defineConfig({
  plugins: [react(), preloadMapBundle()],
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
