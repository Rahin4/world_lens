@echo off
REM WorldLens - refresh the B2 download URL for Render (run weekly)
REM Uses your already-authorized b2 CLI session. No keys are stored in this file.
REM Double-click, copy the printed URL, then paste it into:
REM   Render dashboard -> worldlens-api -> Environment -> WORLDLENS_WAREHOUSE_URL -> Save (redeploys)
setlocal
cd /d "%~dp0"
where b2 >nul 2>&1 || (
  echo b2 CLI not found. Install it once with:  pip install b2
  echo Then sign in once with:  b2 account authorize
  pause
  exit /b 1
)
echo Refreshing B2 download URL for bucket "worldlens" (valid 7 days)...
for /f "delims=" %%T in ('b2 bucket get-download-auth --prefix worldlens.duckdb --duration 604800 worldlens') do set "TOKEN=%%T"
if "%TOKEN%"=="" (
  echo Could not get a token. Run: b2 account authorize   ^(sign in once^)
  pause
  exit /b 1
)
echo.
echo NEW URL ^(copy all of it^):
echo https://f005.backblazeb2.com/file/worldlens/worldlens.duckdb?Authorization=%TOKEN%
echo.
echo Paste it into Render env var WORLDLENS_WAREHOUSE_URL and Save.
pause
