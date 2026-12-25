# Deploy WorldLens for FREE (no VPS)

Plan: **Frontend -> Cloudflare Pages** (free) · **Backend (FastAPI + DuckDB) -> Render Free** (sleeps when idle, wakes in ~30-60s) · **Warehouse file (~91 MB) -> Backblaze B2 bucket** (downloaded by the backend on startup). Total cost: $0.

## 0. Before you start
- Repo is pushed: https://github.com/Rahin4/world_lens — Render and Pages deploy from it.
- The warehouse file is git-ignored on purpose (= step 2).

## 1. Warehouse on Backblaze B2 (free)
Your bucket: **s3.us-east-005.backblazeb2.com** (endpoint) · private · keep-all-versions.

1. B2 console -> App Keys -> **Add a New Application Key**:
   - Name: worldlens-render (anything)
   - Access: **Read and Write** (you need write to upload; the backend only reads)
   - Bucket: select your bucket (or All)
   - Copy **keyID** and **applicationKey** (shown once — save them).
2. Upload the database: B2 console -> bucket -> Upload -> `data/warehouse/worldlens.duckdb` (~91 MB) as `worldlens.duckdb`.
   - Command-line alternative: `pip install b2` then `b2 authorize-account <keyID> <applicationKey>`, `b2 upload-file <bucketName> data/warehouse/worldlens.duckdb worldlens.duckdb`.
3. Make a **presigned URL** for the backend to download from (bucket stays private):
   - B2 console -> bucket -> Browse Files -> `worldlens.duckdb` -> **Share File** -> copy the URL (set a long expiry, e.g. 10 years — the backend only downloads on startup).
   - Or with the CLI: `b2 get-download-authorization --bucket <bucketName> --prefix worldlens.duckdb --duration 315360000` and build the URL, or simply use a **public-read** file URL if you prefer: `https://f005.backblazeb2.com/file/<bucketName>/worldlens.duckdb` with the file set to Public (B2 console -> bucket -> File settings -> Make Public).

## 2. Backend on Render (free)
1. render.com -> New -> Web Service -> connect `Rahin4/world_lens`. Render reads `render.yaml`:
   - build: `pip install --no-cache-dir -r requirements.txt` (from `backend/`)
   - start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - root directory: `backend`, plan: Free, health check `/api/health`
2. Env vars in the Render dashboard:
   - `WORLDLENS_WAREHOUSE_URL` = the B2 presigned/public URL from step 1 (ends with `worldlens.duckdb`)
   - `WORLDLENS_CORS_ORIGINS` = your Pages origin from step 3, e.g. `https://worldlens.pages.dev`
3. First deploy may start with 503s until the warehouse downloads — logs should show `[bootstrap] warehouse ready`. Note your backend URL, e.g. `https://worldlens-api.onrender.com`.

## 3. Frontend on Cloudflare Pages (free)
1. Cloudflare dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git -> `Rahin4/world_lens`.
2. Build settings:
   - Root directory: `frontend`
   - Build command: `npm run build`
   - Output directory: `dist`
3. Environment variable (Production): `VITE_API_BASE_URL=https://worldlens-api.onrender.com` (no trailing slash).
4. Deploy. SPA fallback (`frontend/public/_redirects`) makes /compare, /library etc. work on refresh.
5. Copy your Pages URL (e.g. `https://worldlens.pages.dev`) into Render's `WORLDLENS_CORS_ORIGINS` and redeploy the backend once.

## 4. Verify
- `https://<your-pages>.pages.dev` loads, map renders (first load may take ~1 min while Render wakes).
- `https://worldlens-api.onrender.com/api/health` -> `{"status":"ok"}`
- Browser console: no CORS errors.

## Notes / free-tier limits
- Render free sleeps after ~15 min idle; first visit after sleep is slow (~30-60s). Normal for free.
- Data updates: run the pipeline locally, re-upload `worldlens.duckdb` to B2 (Overwrite); the backend picks it up on next wake. Never commit the .duckdb to Git.
- Local dev unchanged: empty `VITE_API_BASE_URL` = same origin (Vite proxy / single-server Docker).
