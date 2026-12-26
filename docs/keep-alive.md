# Keep the Render backend awake (free)

Render's free web service sleeps after ~15 minutes without HTTP traffic. The
first request then waits 30-60 s while it wakes, and a sleeping free instance
also downloads the warehouse from Backblaze B2 again on wake.

## How WorldLens handles it

The Cloudflare Worker in `api-proxy/` has a cron trigger (`*/5 * * * *`). Every
5 minutes it calls `https://world-lens.onrender.com/api/health`, so the Render
service stays awake. It is deployed with the API cache Worker:

```bash
node scripts/sync-config.mjs
npx wrangler deploy --config api-proxy/wrangler.jsonc
```

The old separate `keepalive/` Worker is retired; its job is now part of the
`api-proxy` Worker, so there is one Worker to deploy and one config file
(`site.config.json`) for all URLs.

## B2 bandwidth

- Each Render restart downloads the warehouse from B2 (99 MB raw, 11.8 MB
  gzip). Keep-alive stops the sleep/wake downloads.
- The object in B2 may be gzip-compressed. `backend/app/bootstrap.py` detects
  the gzip header and unpacks it, so the same `worldlens.duckdb` URL works.
- For zero egress cost, the same file can be stored in Cloudflare R2 (free
  tier, no egress fee) and `WORLDLENS_WAREHOUSE_URL` pointed at it.

## Paid option

Render's cheapest always-on instance (~$7/mo) never sleeps. Only worth it if
traffic grows.

## Backend wake behaviour in the frontend

React Query retries once and the service worker serves cached API data
instantly on repeat visits, so a cold start only affects a first-ever visit
after a long idle gap.
