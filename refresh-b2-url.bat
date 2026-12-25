@echo off
REM WorldLens - refresh the B2 download URL for Render (run weekly)
REM Double-click, copy the printed URL, then paste it into:
REM   Render dashboard -> worldlens-api -> Environment -> WORLDLENS_WAREHOUSE_URL -> Save (redeploys)
REM No keys are stored in this file. If sign-in is missing, it asks for them in this window only.
setlocal
cd /d "%~dp0"
where b2 >nul 2>&1 || (
  echo b2 CLI not found. Install it once with:  pip install b2
  pause
  exit /b 1
)
set "TOKEN="
for /f "delims=" %%T in ('b2 bucket get-download-auth --prefix worldlens.duckdb --duration 604800 worldlens 2^>nul') do set "TOKEN=%%T"
if defined TOKEN goto got_token
echo.
echo B2 is not signed in yet on this PC. Sign in once - your keys are used only in this window, never saved in this file.
set /p "B2_APPLICATION_KEY_ID=Enter your B2 Application Key ID: "
set /p "B2_APPLICATION_KEY=Enter your B2 Application Key: "
if "%B2_APPLICATION_KEY_ID%"=="" goto missing_keys
if "%B2_APPLICATION_KEY%"=="" goto missing_keys
b2 account authorize "%B2_APPLICATION_KEY_ID%" "%B2_APPLICATION_KEY%" >nul 2>&1
set "TOKEN="
for /f "delims=" %%T in ('b2 bucket get-download-auth --prefix worldlens.duckdb --duration 604800 worldlens 2^>nul') do set "TOKEN=%%T"
if not defined TOKEN goto failed
:got_token
echo.
echo NEW URL ^(copy all of it^):
echo https://f005.backblazeb2.com/file/worldlens/worldlens.duckdb?Authorization=%TOKEN%
echo.
echo Paste it into Render env var WORLDLENS_WAREHOUSE_URL and Save.
pause
exit /b 0
:missing_keys
echo No key entered - nothing was changed. Run this file again and paste both values when asked.
pause
exit /b 1
:failed
echo Sign-in failed. Check the Key ID and Application Key and try again.
pause
exit /b 1
