# Deploy WorldLens for FREE (no VPS)

Plan: **Frontend -> Cloudflare Pages** (free) · **Backend (FastAPI + DuckDB) -> Render Free** (sleeps when idle, wakes in ~30-60s) · **Warehouse file (91 MB) -> Cloudflare R2 free bucket** (downloaded by the backend on startup). Total cost: $0.

## 0. Before you start
- Commit & push this repo to GitHub (nothing is pushed yet). The warehouse file is git-ignored on purpose (= step 2).
- Make sure the last 10 indicators are synced if you care about them.

## 1. Backend on Render (free)
1. render.com -> New -> Web Service -> connect this repo. Render reads `render.yaml` automatically:
   - build: `pip install --no-cache-dir -r requirements.txt` (from `backend/`)
   - start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - root directory: `backend`, plan: Free, health check `/api/health`
2. Wait for the first deploy to fail/503 on warehouse (expected until step 2), then add env vars in the dashboard:
   - `WORLDLENS_WAREHOUSE_URL` = the R2 public URL from step 2
   - `WORLDLENS_CORS_ORIGINS` = your Pages origin from step 3, e.g. `https://worldlens.pages.dev`
3. Note your backend URL, e.g. `https://worldlens-api.onrender.com`.

## 2. Warehouse on Cloudflare R2 (free)
1. Cloudflare dashboard -> R2 -> create bucket `worldlens-data` (free tier includes 10 GB).
2. Upload `data/warehouse/worldlens.duckdb` (~91 MB) as object `worldlens.duckdb`.
3. Make the object publicly readable: bucket Settings -> Custom Domains, **or** just use the r2.dev public URL: `https://pub-<hash>.r2.dev/worldlens.duckdb`.
4. Paste that URL into Render's `WORLDLENS_WAREHOUSE_URL`. Redeploy -> logs show `[bootstrap] warehouse ready`.
   - Refresh later: re-upload the file to R2; Render re-downloads only when its local copy is gone (every restart on free tier) - so a new upload takes effect on next wake.

## 3. Frontend on Cloudflare Pages (free)
1. Cloudflare dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git -> this repo.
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
- Data updates: run the pipeline locally, re-upload `worldlens.duckdb` to R2; the backend picks it up on next wake. Never commit the .duckdb to Git.
- Local dev unchanged: empty `VITE_API_BASE_URL` = same origin (Vite proxy / single-server Docker).
