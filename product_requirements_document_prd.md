# Product Requirements Document (PRD)
**Product Name:** OutreachForge Desktop (Working Title)  
**Version:** 1.0.0  
**Platform:** Cross-Platform Desktop Application (Windows, macOS, Linux)  
**Target Users:** Freelance Video Editors, Web Developers/Designers, Creative Agencies  

---

## 1. Executive Summary
OutreachForge Desktop is a standalone, production-grade desktop application designed to streamline client acquisition for **Video Editing** and **Website Editing/Redesign** services. Users select a target niche (e.g., *Doctors*, *Real Estate Agents*, *Fitness Coaches*), and the application aggregates verified leads across YouTube, Instagram, Facebook, and local business websites. It enriches leads with metrics (subscriber/follower counts, website health scores, contact emails, social handles) and executes personalized outreach via **automated Gmail API campaigns** and **ban-safe, semi-automated Social DM workflows**.

---

## 2. Core Objectives & Success Metrics
* **Lead Discovery Speed:** Reduce manual prospecting time by 85% by aggregating multi-platform leads into a single local CRM table.
* **Deliverability & Account Safety:** Achieve $>95\%$ email inbox placement via throttled Gmail API sending and $0\%$ social account bans by enforcing a human-in-the-loop (semi-automated) workflow for Instagram/Facebook DMs.
* **Duplicate Prevention:** Guarantee $0\%$ duplicate outreach to the same lead across campaigns via a local persistent database.

---

## 3. Target User Personas
1. **The Video Editor:** Targets YouTube creators, Instagram Reels creators, and niche professionals (e.g., Doctors, Lawyers) with 1k–100k subscribers/followers who post inconsistently or have unpolished thumbnails/edits.
2. **The Web Developer / Designer:** Targets local businesses and professionals (via Google Maps/Websites) who have slow, non-mobile-friendly, or outdated websites, or no website at all.

---

## 4. Functional Requirements

### 4.1. Lead Discovery Engine (Niche & Service Targeting)
* **Service Mode Selector:** Users toggle between **Video Editing Mode** (prioritizes YouTube, Instagram, Facebook) and **Website Editing Mode** (prioritizes Google Maps/Places, Website Crawlers, Facebook Business Pages).
* **Niche & Location Input:** Preset categories (Doctors, Dentists, Gyms, Real Estate, Coaches, Restaurants) + custom keyword input + optional geographic filter (City/Country).
* **Multi-Platform Aggregation:**
  * **YouTube:** Channel Name, Channel URL, Subscriber Count, Video Count, Last Upload Date, Description, Extracted Business Email.
  * **Instagram & Facebook:** Profile/Page Name, Handle, Follower Count, Bio, External Website Link, Extracted Email (from bio or linked website).
  * **Websites (Google Maps/Search):** Business Name, Website URL, Phone, Extracted Email, **Automated Website Audit Score** (Mobile-friendly check, SSL status, Load speed, CMS detection).

### 4.2. Lead Management & Filtering (Local CRM)
* **Smart Filters:** Filter leads by Platform, Subscriber/Follower Range (e.g., `5,000 – 50,000`), Has Email (`Yes/No`), Website Audit Score (`< 50/100`), and Outreach Status (`New`, `Queued`, `Contacted`, `Replied`, `Do Not Contact`).
* **Deduplication:** Automatically merge or flag leads if the same email, domain, or social handle already exists in the local database.
* **CSV/Excel Export:** Export filtered lead lists for external backup.

### 4.3. Campaign & Message Composer
* **Dynamic Personalization Variables:** Support template tags such as `{{first_name}}`, `{{channel_name}}`, `{{subscriber_count}}`, `{{website_url}}`, and `{{audit_issue}}` (e.g., *"your site isn't mobile-friendly"*).
* **Live Preview:** Render the exact final message for each selected lead before sending, flagging any missing variables.
* **Template Library:** Save, edit, and categorize reusable pitch templates (e.g., *"Doctor YouTube Pitch"*, *"Slow Clinic Website Pitch"*).

### 4.4. Outreach Execution Engine
* **Channel A: Automated Gmail Outreach (OAuth2)**
  * Securely connect one or more Gmail/Google Workspace accounts via official Google OAuth2 (no app passwords stored).
  * **Smart Throttling & Warmup Safeguards:** Configurable daily sending limits (default: 40/day) and randomized jitter delays (e.g., 45–120 seconds between emails) to prevent spam flagging.
  * **Background Queue:** Emails send in the background while the user continues working; supports Pause, Resume, and Retry on failure.
* **Channel B: Ban-Safe Social DM Queue (Instagram / Facebook)**
  * *Policy Compliance:* Automated login/sending via headless browsers violates Meta's Terms of Service and causes rapid account bans.
  * **Semi-Automated "Rapid-Fire" Workflow:** When a user selects leads for Instagram/Facebook DM:
    1. The app opens a dedicated **DM Queue Panel**.
    2. Clicking **"Open & Copy"** copies the personalized message to the system clipboard and opens the lead's exact profile/DM link in the user's default browser (or an embedded authenticated browser view).
    3. The user pastes (`Ctrl+V` / `Cmd+V`), reviews, and hits Enter.
    4. Clicking **"Mark Sent & Next"** logs the timestamp in the DB and immediately loads the next lead.

---

## 5. UI / UX Design & User Flow

### 5.1. Design System & Aesthetic
* **Theme:** Modern, high-density desktop productivity UI (Dark Mode default with Light Mode toggle), inspired by Linear and Notion.
* **Navigation:** Fixed left sidebar with 5 core views:
  1. **Discover (Scraper):** Niche selection, platform toggles, live scraping progress bar.
  2. **Leads (CRM Table):** High-performance virtualized data grid with bulk selection checkboxes, inline status badges, and slide-over Lead Detail Drawer.
  3. **Campaigns (Outreach):** Split-screen composer (Left: Template + Variables; Right: Live Preview per lead) + Gmail Queue / Social DM Rapid-Fire Runner.
  4. **Analytics & Logs:** Daily send limits meter, sent/failed counts, and activity logs.
  5. **Settings:** API Keys (YouTube, Apify, Google Places), Connected Gmail Accounts, Sending Limits, Proxy settings.

### 5.2. End-to-End User Flow
```text
[1. Select Service: Video Editing / Web Editing]
                      │
                      ▼
[2. Enter Niche ("Doctors") + Platforms + Max Leads] ──► [Background Scrape Job Runs]
                      │
                      ▼
[3. Review Leads in CRM Table] ──► [Filter: Subs 5k-50k, Has Email = True]
                      │
                      ▼
[4. Select 25 Leads via Checkboxes] ──► [Click "Start Outreach"]
                      │
          ┌───────────┴───────────┐
          ▼                       ▼
[5A. Gmail Campaign]     [5B. Social DM Queue]
 • Pick Template          • Pick DM Template
 • Preview Variables      • Click "Open & Copy"
 • Set Delay (60s-120s)   • Paste & Send in IG/FB
 • Click "Launch Queue"   • Click "Mark Sent & Next"
          │                       │
          └───────────┬───────────┘
                      ▼
[6. DB Updates Status to "Contacted" + Logs Timestamp]
```

---

## 6. Non-Functional Requirements
* **Security:** All OAuth2 refresh tokens and third-party API keys must be encrypted at rest using the OS native keychain (Windows Credential Manager / macOS Keychain).
* **Offline Resilience:** All scraped leads, templates, and campaign histories are stored locally in SQLite so the app works offline for browsing/drafting and resumes queued jobs when internet reconnects.
* **Performance:** The CRM table must smoothly render and filter $10,000+$ leads without UI lag using virtualized scrolling.
* **Auto-Updates:** Built-in desktop auto-updater to push scraper fixes and new features seamlessly.