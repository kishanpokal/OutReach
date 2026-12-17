# Technical Requirements Document (TRD)
**Product Name:** OutreachForge Desktop  
**Version:** 1.0.0  
**Architecture:** Local-First Desktop App (Electron + React/TypeScript + Embedded Python FastAPI Engine)

---

## 1. System Architecture Overview

To achieve production-level reliability, fast UI rendering, and powerful scraping/auditing capabilities, the application uses a **Sidecar Architecture**:

```text
┌──────────────────────────────────────────────────────────────────────┐
│                   ELECTRON DESKTOP SHELL (Main Process)              │
│  • Window Management • OS Keychain (safeStorage) • Auto-Updater      │
│  • Spawns & Manages Local Python Sidecar Process (127.0.0.1:8765)    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ IPC / Localhost HTTP & WebSockets
        ┌───────────────────────┴───────────────────────┐
        ▼                                               ▼
┌────────────────────────────────────┐   ┌────────────────────────────────────┐
│  FRONTEND (Renderer Process)       │   │  BACKEND SIDECAR (Python FastAPI)  │
│  • React 18 + TypeScript + Vite    │   │  • Asyncio Job Queue & Scheduler   │
│  • Tailwind CSS + Shadcn/UI        │   │  • Scrapers (YT API, Apify, Maps)  │
│  • TanStack Table (Virtualized)    │   │  • Website Auditor (SSL/Speed/CMS) │
│  • Zustand (State Management)      │   │  • Gmail API OAuth2 & Sender       │
└────────────────────────────────────┘   └─────────────────┬──────────────────┘
                                                           │
                                                           ▼
                                         ┌────────────────────────────────────┐
                                         │  LOCAL STORAGE (SQLite + WAL Mode) │
                                         │  • Leads, Campaigns, Logs, Jobs    │
                                         └────────────────────────────────────┘
```

### Why This Stack?
* **Electron + React/TS:** Delivers a polished, native-feeling cross-platform desktop UI with direct OS clipboard, browser-launching, and system tray integration.
* **Python (FastAPI) Sidecar:** Python has the strongest ecosystem for data extraction (`httpx`, `BeautifulSoup4`, `google-api-python-client`, `apify-client`). Packaged into a standalone binary using **PyInstaller** or **Nuitka** so end-users do not need Python installed.
* **SQLite (WAL Mode):** Zero-configuration, ultra-fast local relational database that handles concurrent reads (UI) and writes (background scrapers/email sender).

---

## 2. Database Schema (SQLite)

```sql
-- 1. Leads Table (Core CRM)
CREATE TABLE leads (
    id TEXT PRIMARY KEY,                    -- UUID v4
    service_type TEXT NOT NULL,             -- 'VIDEO_EDITING' | 'WEB_EDITING'
    niche TEXT NOT NULL,                    -- e.g., 'Doctors'
    platform TEXT NOT NULL,                 -- 'YOUTUBE' | 'INSTAGRAM' | 'FACEBOOK' | 'WEBSITE'
    name TEXT NOT NULL,                     -- Channel, Profile, or Business Name
    handle_or_url TEXT UNIQUE NOT NULL,     -- Deduplication key
    email TEXT,                             -- Extracted contact email
    phone TEXT,
    website_url TEXT,
    audience_count INTEGER DEFAULT 0,       -- Subscribers or Followers
    website_score INTEGER,                  -- 0-100 (For Web Editing mode)
    audit_summary TEXT,                     -- JSON string of detected website issues
    status TEXT DEFAULT 'NEW',              -- 'NEW' | 'QUEUED' | 'CONTACTED' | 'REPLIED' | 'DNC'
    last_contacted_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Templates Table
CREATE TABLE templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    channel TEXT NOT NULL,                  -- 'EMAIL' | 'SOCIAL_DM'
    subject TEXT,                           -- Null for Social DMs
    body TEXT NOT NULL,                     -- Supports {{variable}} syntax
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. Campaigns & Outreach Queue Table
CREATE TABLE outreach_queue (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,                  -- 'GMAIL' | 'INSTAGRAM_DM' | 'FACEBOOK_DM'
    rendered_subject TEXT,
    rendered_body TEXT NOT NULL,
    status TEXT DEFAULT 'PENDING',          -- 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED'
    error_message TEXT,
    scheduled_for DATETIME,
    sent_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. Scraping Jobs Table
CREATE TABLE scrape_jobs (
    id TEXT PRIMARY KEY,
    niche TEXT NOT NULL,
    platforms TEXT NOT NULL,                -- JSON array
    status TEXT DEFAULT 'RUNNING',          -- 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
    leads_found INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

---

## 3. Core Backend Modules & Business Logic

### 3.1. Lead Discovery & Enrichment Pipeline
1. **YouTube Connector:**
   * Uses `YouTube Data API v3` (`search.list` -> `channels.list`) to fetch channel IDs, subscriber counts, descriptions, and upload frequency.
   * Regex extracts emails from channel descriptions. If missing, falls back to an optional Apify YouTube Email Scraper actor or crawls the linked website in the channel description.
2. **Instagram & Facebook Connector:**
   * Integrates with **Apify API** (e.g., Instagram/Facebook Search & Profile Scrapers) to avoid IP bans and CAPTCHA blocks.
   * Extracts bio, follower count, handle, and external URL. If an external URL exists, triggers the lightweight **Email Crawler** (`httpx` + regex) on the homepage and `/contact` page.
3. **Website Discovery & Auditor (Web Editing Mode):**
   * Queries **Google Places API (New)** for `"{niche} in {location}"` to retrieve business names and websites.
   * **Lightweight Local Auditor:** For each website, runs async checks:
     * SSL validity (`https://` check)
     * Response time (`TTFB > 1.5s` flagged as slow)
     * Viewport meta tag check (missing = not mobile-friendly)
     * Copyright year check in footer (e.g., `© 2019` = outdated)
   * Generates a `website_score` (0–100) and human-readable `audit_summary` to inject into `{{audit_issue}}`.

### 3.2. Gmail API OAuth2 & Throttled Sending Engine
* **Desktop OAuth2 Flow (Loopback IP):**
  1. User clicks "Connect Gmail". Electron opens the system browser to Google's OAuth2 consent screen with scope `https://www.googleapis.com/auth/gmail.send`.
  2. FastAPI spins up a temporary local callback listener on `http://127.0.0.1:8765/auth/google/callback`.
  3. Upon consent, tokens are exchanged and passed to Electron's `safeStorage.encryptString()` before being saved locally.
* **Background Queue Worker (`asyncio`):**
  * Polls `outreach_queue` for `status = 'PENDING'` and `channel = 'GMAIL'`.
  * Enforces **Daily Limit Guard** (checks count of `SENT` emails in the last 24 hours against user's configured max, e.g., 40).
  * Applies **Randomized Jitter Delay**: `sleep(random.uniform(min_delay, max_delay))` between sends.
  * On `429 Too Many Requests` or network error, applies exponential backoff (up to 3 retries) before marking `FAILED`.

### 3.3. Ban-Safe Social DM Runner Logic
* When the user launches a Social DM campaign:
  * Backend renders all `{{variables}}` into `outreach_queue` with `status = 'PENDING'`.
  * Frontend fetches the pending queue one item at a time.
  * Clicking **"Open & Copy"** invokes Electron IPC:
    * `clipboard.writeText(item.rendered_body)`
    * `shell.openExternal(lead.handle_or_url)`
  * Clicking **"Mark Sent & Next"** sends `PATCH /api/outreach/{id}` -> marks queue item `SENT` and updates `leads.status = 'CONTACTED'`.

---

## 4. Internal API Contract (Localhost FastAPI)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/jobs/scrape` | Starts an async background scraping job; returns `job_id`. |
| `WS` | `/ws/jobs/{job_id}` | WebSocket stream pushing real-time scraping progress & newly found leads to UI. |
| `GET` | `/api/leads` | Paginated, filtered, and sorted lead retrieval for TanStack Table. |
| `POST` | `/api/outreach/launch` | Renders templates for selected `lead_ids` and populates `outreach_queue`. |
| `POST` | `/api/outreach/pause` | Pauses the active Gmail background worker. |
| `PATCH` | `/api/outreach/{id}/status` | Updates status (used by Social DM Rapid-Fire Runner). |
| `GET` | `/api/auth/google/start` | Initiates OAuth2 loopback flow for Gmail. |

---

## 5. Security, Packaging & Deployment

### 5.1. Security Architecture
* **Localhost Binding:** FastAPI binds strictly to `127.0.0.1` (never `0.0.0.0`) and requires a randomly generated per-session Bearer token passed from Electron Main to Renderer and Sidecar on startup, preventing other local processes from calling the API.
* **Secret Storage:** API keys (Apify, YouTube, Google Places) and Gmail OAuth tokens are never stored in plaintext SQLite; they are encrypted via Electron `safeStorage` (OS Keychain).

### 5.2. Build & Distribution Pipeline
1. **Backend Packaging:** Compile FastAPI + dependencies into a single executable (`outreach-engine.exe` / `outreach-engine`) using PyInstaller.
2. **Frontend & Electron Packaging:** Use `electron-builder` to bundle the React app + compiled Python binary into:
   * Windows: `.exe` (NSIS installer)
   * macOS: `.dmg` (Code-signed & Notarized)
   * Linux: `.AppImage`
3. **Auto-Updates:** Integrate `electron-updater` with GitHub Releases to deliver silent background updates.