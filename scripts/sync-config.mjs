// Single source of truth for public URLs: site.config.json (repo root).
// This script writes the files that Workers need from that one file:
//   api-proxy/wrangler.jsonc  (API origin, CORS allow-list, keep-alive cron)
// The frontend reads site.config.json directly in frontend/vite.config.ts, and
// the backend reads it in backend/app/main.py for CORS.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = JSON.parse(readFileSync(resolve(root, 'site.config.json'), 'utf8'));

const trim = (value) => String(value || '').replace(/\/+$/, '');
const siteUrl = trim(site.site_url);
const backupUrl = trim(site.backup_site_url);
const apiOrigin = trim(site.api_origin);
const apiProxy = trim(site.api_proxy_origin);

for (const [key, value] of Object.entries({ site_url: siteUrl, backup_site_url: backupUrl, api_origin: apiOrigin, api_proxy_origin: apiProxy })) {
  if (!/^https?:\/\/[^\s/]+$/.test(value)) {
    throw new Error(`site.config.json: "${key}" must be an origin URL, got "${value}"`);
  }
}

const siteHost = new URL(siteUrl).host;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const corsOrigins = [siteUrl, backupUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'].join(',');

const proxyConfig = {
  name: new URL(apiProxy).hostname.split('.')[0],
  main: 'worker.js',
  compatibility_date: '2026-12-17',
  workers_dev: true,
  vars: {
    API_ORIGIN: apiOrigin,
    CORS_ORIGINS: corsOrigins,
    CORS_ORIGIN_REGEX: '^https://([a-z0-9-]+\\.)?' + escapeRegex(siteHost) + '$',
  },
  // Every 5 minutes: keeps the Render free API awake so it does not sleep and
  // re-download the warehouse from B2 on the next visitor's request.
  triggers: { crons: ['*/5 * * * *'] },
};

const out = resolve(root, 'api-proxy/wrangler.jsonc');
const body = JSON.stringify(proxyConfig, null, 2) + '\n';
writeFileSync(out, body);
console.log('[sync-config] wrote ' + out);
console.log('[sync-config] site=' + siteUrl + ' api=' + apiProxy + ' origin=' + apiOrigin);
