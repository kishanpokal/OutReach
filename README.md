# OutreachForge Desktop

Local-first desktop application for **Video Editing** and **Website Editing/Redesign** client acquisition, featuring multi-platform lead discovery, automated website auditing, virtualized CRM management, throttled Gmail OAuth2 outreach, and a ban-safe Social DM Rapid-Fire runner.

## Architecture

- **Desktop Shell:** Electron Main + Preload IPC (`electron/`) with OS Keychain encryption (`safeStorage`) and `electron-updater`.
- **Backend Sidecar:** Python 3.13 + FastAPI (`backend/`) bound strictly to `127.0.0.1:8765` with per-session Bearer token auth and SQLite (`WAL` mode).
- **Frontend UI:** React 18 + TypeScript + Vite + Tailwind CSS + TanStack Table & Virtual + Zustand (`frontend/`).

## Quick Start (Development)

```powershell
# 1. Backend Sidecar
python -m venv backend\.venv
.\backend\.venv\Scripts\pip install -r backend\requirements.txt
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765

# 2. Frontend
npm --prefix frontend install
npm --prefix frontend run dev

# 3. Electron Shell (optional)
npm install
npm run dev:electron
```

## Building Windows `.exe`

```powershell
# Compile standalone Python sidecar binary (backend/dist/outreach-engine.exe)
Push-Location backend; .\.venv\Scripts\pyinstaller.exe outreach_engine.spec --noconfirm; Pop-Location

# Build frontend and package Portable + NSIS Installer (.exe)
npm run build:frontend
npx electron-builder --config electron/electron-builder.yml --win
```

## Testing

```powershell
.\backend\.venv\Scripts\pytest.exe -c backend\pytest.ini backend\tests -v
```
