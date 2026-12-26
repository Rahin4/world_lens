# Deploy WorldLens for FREE (no VPS)

Plan: **Frontend -> Cloudflare Pages** (free; the Workers static-assets project stays as a backup) · **API edge cache -> Cloudflare Worker** (`api-proxy/`) · **Backend (FastAPI + DuckDB) -> Render Free** · **Warehouse file -> Backblaze B2 bucket** (raw or gzip, downloaded by the backend on startup). Total cost: $0.

Live: **site** <https://worldlens-37m.pages.dev/> (Pages project `worldlens`; the clean name `worldlens.pages.dev` belongs to another account, so Cloudflare added `-37m`) · **backup site** <https://world-lens.neede.workers.dev/> · **API edge cache** <https://world-lens-api.neede.workers.dev> · **origin API** <https://world-lens.onrender.com> (`/api/health`).

All public URLs live in one file: **`site.config.json`** at the repo root. The frontend (Vite), the backend CORS list and the API Worker config are built from it. Change a URL there, run `node scripts/sync-config.mjs`, rebuild and redeploy; do not edit URLs in separate files.

The Worker in `api-proxy/` caches read-only `/api/v1` answers at the Cloudflare edge (fresh for 1 hour, stale copy served while it refreshes) and pings `/api/health` every 5 minutes. That keeps the Render free API awake (no 30-60 s cold start). Deploy it once with `node scripts/sync-config.mjs && npx wrangler deploy --config api-proxy/wrangler.jsonc`. The old `keepalive/` Worker is retired.

Warehouse download: Render first downloads the **gzip-compressed warehouse from the GitHub release** (`warehouse_url` in `site.config.json`: <https://github.com/Rahin4/world_lens/releases/download/warehouse/worldlens.duckdb.gz>, ~12 MB, no egress cap). Only if that fails does it fall back to `WORLDLENS_WAREHOUSE_URL` on Backblaze B2. This keeps all normal restarts off the B2 free download cap (B2 returns `403 download_cap_exceeded` once the daily cap is used up).

To publish new data: rebuild the warehouse, gzip it, then update the release asset:
`gh release upload warehouse worldlens.duckdb.gz --clobber --repo Rahin4/world_lens` (keep the same release tag `warehouse` and file name).

## 0. Before you start
- Repo is pushed: https://github.com/Rahin4/world_lens — Render and Cloudflare Workers build from it on every push to `main`.
- The warehouse file is git-ignored on purpose (= step 2).

## 1. Warehouse on Backblaze B2 (free)
Your bucket: **s3.us-east-005.backblazeb2.com** (endpoint) · private · keep-all-versions.

1. B2 console -> App Keys -> **Add a New Application Key**:
   - Name: worldlens-render (anything)
   - Access: **Read and Write** (you need write to upload; the backend only reads)
   - Bucket: select your bucket (or All)
   - Copy **keyID** and **applicationKey** (shown once — save them).
2. Upload the database: B2 console -> bucket -> Upload -> `data/warehouse/worldlens.duckdb` as `worldlens.duckdb`.
   - Any backend from this repo also accepts a **gzip-compressed** file at the same name (`python -c "import gzip,shutil; gzip.open('worldlens.duckdb.gz','wb',9).write(open('data/warehouse/worldlens.duckdb','rb').read())"` then `b2 file upload worldlens worldlens.duckdb.gz worldlens.duckdb`). The file shrinks from ~99 MB to ~12 MB, about 8x less B2 download traffic; `bootstrap.py` detects the gzip header and unpacks it.
   - Command-line alternative: `pip install b2` then `b2 account authorize <keyID> <applicationKey>`, `b2 file upload <bucketName> data/warehouse/worldlens.duckdb worldlens.duckdb`.
3. Make a **presigned URL** for the backend to download from (bucket stays private):
   - B2 console -> bucket -> Browse Files -> `worldlens.duckdb` -> **Share File** -> copy the URL (set a long expiry, e.g. 10 years — the backend only downloads on startup).
   - Or with the CLI: `b2 get-download-authorization --bucket <bucketName> --prefix worldlens.duckdb --duration 315360000` and build the URL, or simply use a **public-read** file URL if you prefer: `https://f005.backblazeb2.com/file/<bucketName>/worldlens.duckdb` with the file set to Public (B2 console -> bucket -> File settings -> Make Public).

## 2. Backend on Render (free)
1. render.com -> New -> Web Service -> connect `Rahin4/world_lens`. Render reads `render.yaml`:
   - build: `pip install --no-cache-dir -r requirements.txt` (from `backend/`)
   - start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - root directory: `backend`, plan: Free, health check `/api/health`
2. Env vars in the Render dashboard:
   - `WORLDLENS_WAREHOUSE_URL` = the B2 presigned/public URL from step 1 (backup only; the primary source is `warehouse_url` in `site.config.json`)
   - `WORLDLENS_CORS_ORIGINS` = your Worker origin from step 3, e.g. `https://worldlens-37m.pages.dev`
3. First deploy may start with 503s until the warehouse downloads — logs should show `[bootstrap] warehouse ready`. Note your backend URL, e.g. `https://world-lens.onrender.com`.

## 3. Frontend on Cloudflare Workers (free)
1. Cloudflare dashboard -> Workers & Pages -> Create -> Workers -> Connect to Git -> `Rahin4/world_lens`.
2. Build settings:
   - Root directory: repo root
   - Build command: `npm run build:cf` (installs `frontend/` dependencies, typechecks and builds)
   - Deploy command: `npx wrangler deploy` (uses `wrangler.jsonc`: static assets from `frontend/dist` with SPA fallback)
3. The production API base is `api_proxy_origin` from `site.config.json`, injected into the bundle by `frontend/vite.config.ts`; `robots.txt`, `sitemap.xml` and the OG/Twitter URLs are generated from that same file at build time. Do not add URL copies to other files.
4. Deploy. SPA refresh works through `not_found_handling: "single-page-application"` in `wrangler.jsonc`; long-lived asset caching comes from `frontend/public/_headers`.
5. Deploy the API cache Worker: `node scripts/sync-config.mjs && npx wrangler deploy --config api-proxy/wrangler.jsonc`. Check `https://world-lens-api.neede.workers.dev/api/v1/catalog/indicators` twice: the second answer should show `X-Edge-Cache: HIT` or `STALE`.
6. Render CORS reads `site_url` and `backup_site_url` from `site.config.json`; `WORLDLENS_CORS_ORIGINS` is only for extra origins.

## 4. Verify
- `https://worldlens-37m.pages.dev` loads, map renders, no CORS errors in the browser console.
- `https://world-lens.onrender.com/api/health` -> `{"status":"ok"}`
- `https://world-lens-api.neede.workers.dev/api/v1/catalog/indicators` answers from the edge cache (see `X-Edge-Cache`).
- The Worker cron (`*/5 * * * *`) is listed under the Worker's Triggers in the Cloudflare dashboard.

## Notes / free-tier limits
- Render free sleeps after ~15 min idle, but the API Worker cron pings it every 5 minutes, so it stays awake.
- Data updates: run the pipeline locally, gzip `worldlens.duckdb` and upload it to the GitHub release `warehouse` with `gh release upload warehouse worldlens.duckdb.gz --clobber`; the backend picks it up on its next start. The B2 object is now only a backup (it holds the gzip file, 12.4 MB). Never commit the .duckdb to Git.
- B2 free download cap: the backend now downloads the 12 MB gzip warehouse from the GitHub release first, so B2 traffic is only a backup. If a B2 URL is the only source, the free download cap can block restarts with `403 download_cap_exceeded`; switch to the GitHub release or Cloudflare R2 (free tier, no egress fee).
- Local dev unchanged: Vite proxies `/api` to the local FastAPI server.
