import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// One config file for every public URL (site + API). See site.config.json.
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const siteConfig = JSON.parse(readFileSync(resolve(rootDir, 'site.config.json'), 'utf8')) as {
  site_url: string;
  api_proxy_origin: string;
};
const SITE_URL = String(siteConfig.site_url).replace(/\/+$/, '');
const API_BASE = String(siteConfig.api_proxy_origin).replace(/\/+$/, '');

// NOTE: Plotly bundles (plotly-geo ~1.34MB, plotly-cartesian ~1.35MB) are
// intentionally NOT preloaded in index.html. Each chart component is
// React.lazy()-loaded by its page, so the browser only downloads the bundle
// it actually renders: the Explore map needs geo only, and cartesian loads
// when a bar/line/scatter chart scrolls into view (useNearViewport).

/** Fill the public site URL and API origin from site.config.json into index.html,
 *  and emit robots.txt + sitemap.xml from the same values (no copied duplicates). */
function siteMeta(): Plugin {
  const routes: [string, string][] = [
    ['', 'weekly', '1.0'],
    ['compare', 'weekly', '0.8'],
    ['library', 'weekly', '0.7'],
    ['sources', 'monthly', '0.6'],
    ['contact', 'yearly', '0.4'],
  ];
  return {
    name: 'worldlens-site-meta',
    transformIndexHtml(html) {
      return html.replaceAll('%SITE_URL%', SITE_URL).replaceAll('%API_ORIGIN%', API_BASE);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
      });
      const urls = routes
        .map(([path, freq, priority]) => {
          const loc = path ? `${SITE_URL}/${path}` : `${SITE_URL}/`;
          return `  <url><loc>${loc}</loc><changefreq>${freq}</changefreq><priority>${priority}</priority></url>`;
        })
        .join('\n');
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
    },
  };
}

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
  plugins: [react(), siteMeta(), pages404()],
  define: {
    __API_BASE__: JSON.stringify(API_BASE),
  },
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
