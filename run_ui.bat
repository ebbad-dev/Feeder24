@echo off
REM FEEDER-24 MVP console: builds the React UI (first time only) and serves UI + API on http://localhost:8000
cd /d %~dp0
if not exist ui\dist\index.html (
  pushd ui
  call npm install --no-audit --no-fund
  call npm run build
  popd
)
start "" http://localhost:8000/workspace
..\.venv\Scripts\python.exe -m uvicorn app.api:app --port 8000
