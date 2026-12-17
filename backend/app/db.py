import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, Optional

from .config import DB_PATH
from .security import decrypt_value, encrypt_value, set_runtime_secret

DEFAULT_SETTINGS: Dict[str, Any] = {
    "daily_send_limit": 40,
    "min_delay_seconds": 45,
    "max_delay_seconds": 120,
    "proxy_url": "",
    "demo_mode_fallback": True,
    "default_service_type": "VIDEO_EDITING",
    "google_oauth_redirect_uri": "http://127.0.0.1:8765/auth/google/callback",
}

SEED_TEMPLATES = [
    {
        "id": "tpl-doctor-yt-pitch",
        "name": "Doctor / Expert YouTube Pitch",
        "channel": "EMAIL",
        "subject": "Quick editing idea for {{channel_name}}'s YouTube channel",
        "body": (
            "Hi {{first_name}},\n\n"
            "I've been following {{channel_name}} and noticed you've built a great audience of "
            "{{subscriber_count}} subscribers in the {{niche}} space.\n\n"
            "I specialize in retention-focused video editing and thumbnail packaging for experts. "
            "I put together a quick 45-second sample cut showing how we can tighten your pacing "
            "and repurpose your long-form videos into high-converting Shorts.\n\n"
            "Would you be open to me sending over the sample clip?\n\n"
            "Best,\nOutreachForge Creator Studio"
        ),
    },
    {
        "id": "tpl-slow-clinic-web",
        "name": "Slow / Outdated Website Audit Pitch",
        "channel": "EMAIL",
        "subject": "Noticed an issue on {{website_url}} ({{channel_name}})",
        "body": (
            "Hi {{first_name}},\n\n"
            "I came across {{channel_name}} while researching top {{niche}} businesses and ran a "
            "quick technical check on {{website_url}}.\n\n"
            "One thing stood out right away: {{audit_issue}}.\n\n"
            "I help local businesses modernize their sites for mobile speed and appointment conversions. "
            "I mocked up a clean, mobile-first hero section for {{channel_name}} — happy to send the "
            "preview link if you'd like to take a look.\n\n"
            "Best regards,\nOutreachForge Web Studio"
        ),
    },
    {
        "id": "tpl-ig-reels-dm",
        "name": "Instagram Reels Editing DM",
        "channel": "SOCIAL_DM",
        "subject": None,
        "body": (
            "Hey {{first_name}}! Huge fan of your {{niche}} content on {{channel_name}} "
            "({{subscriber_count}} followers is awesome). I edit short-form Reels with dynamic "
            "captions & retention hooks—would love to edit one video for you on the house so you can "
            "test the style. Want me to send a quick example?"
        ),
    },
    {
        "id": "tpl-fb-web-dm",
        "name": "Facebook Business Website Redesign DM",
        "channel": "SOCIAL_DM",
        "subject": None,
        "body": (
            "Hi {{first_name}}, saw {{channel_name}} here on Facebook! I checked out {{website_url}} "
            "and noticed {{audit_issue}}. I redesign fast, mobile-friendly websites for {{niche}} "
            "businesses—mind if I send over a quick 2-minute video walkthrough with a few easy fixes?"
        ),
    },
]


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def get_connection(db_path: Optional[Path] = None) -> sqlite3.Connection:
    target = str(db_path or DB_PATH)
    conn = sqlite3.connect(target, check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    return conn


@contextmanager
def db_session(db_path: Optional[Path] = None) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Optional[Path] = None) -> None:
    with db_session(db_path) as conn:
        conn.executescript(
            """
            -- 1. Leads Table (Core CRM)
            CREATE TABLE IF NOT EXISTS leads (
                id TEXT PRIMARY KEY,
                service_type TEXT NOT NULL,
                niche TEXT NOT NULL,
                platform TEXT NOT NULL,
                name TEXT NOT NULL,
                handle_or_url TEXT UNIQUE NOT NULL,
                email TEXT,
                phone TEXT,
                website_url TEXT,
                audience_count INTEGER DEFAULT 0,
                website_score INTEGER,
                audit_summary TEXT,
                status TEXT DEFAULT 'NEW',
                last_contacted_at DATETIME,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                location TEXT DEFAULT '',
                extra_json TEXT DEFAULT '{}'
            );

            CREATE INDEX IF NOT EXISTS idx_leads_platform ON leads(platform);
            CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
            CREATE INDEX IF NOT EXISTS idx_leads_service ON leads(service_type);
            CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(email);
            CREATE INDEX IF NOT EXISTS idx_leads_score ON leads(website_score);
            CREATE INDEX IF NOT EXISTS idx_leads_created ON leads(created_at DESC);

            -- 2. Templates Table
            CREATE TABLE IF NOT EXISTS templates (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                channel TEXT NOT NULL,
                subject TEXT,
                body TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- 3. Campaigns & Outreach Queue Table
            CREATE TABLE IF NOT EXISTS outreach_queue (
                id TEXT PRIMARY KEY,
                lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
                channel TEXT NOT NULL,
                rendered_subject TEXT,
                rendered_body TEXT NOT NULL,
                status TEXT DEFAULT 'PENDING',
                error_message TEXT,
                scheduled_for DATETIME,
                sent_at DATETIME,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_queue_status_channel ON outreach_queue(status, channel);
            CREATE INDEX IF NOT EXISTS idx_queue_sent_at ON outreach_queue(sent_at);

            -- 4. Scraping Jobs Table
            CREATE TABLE IF NOT EXISTS scrape_jobs (
                id TEXT PRIMARY KEY,
                niche TEXT NOT NULL,
                platforms TEXT NOT NULL,
                status TEXT DEFAULT 'RUNNING',
                leads_found INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- Supporting Local Tables
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS secrets_vault (
                key TEXT PRIMARY KEY,
                encrypted_value TEXT NOT NULL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS gmail_accounts (
                email TEXT PRIMARY KEY,
                display_name TEXT,
                status TEXT DEFAULT 'CONNECTED',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS activity_logs (
                id TEXT PRIMARY KEY,
                level TEXT NOT NULL,
                category TEXT NOT NULL,
                message TEXT NOT NULL,
                meta_json TEXT DEFAULT '{}',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_logs_created ON activity_logs(created_at DESC);
            """
        )

        # Ensure default settings exist
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)",
                (k, json.dumps(v)),
            )

        # Seed starter templates only if templates table is empty
        existing_tpl_count = conn.execute("SELECT COUNT(*) FROM templates").fetchone()[0]
        if existing_tpl_count == 0:
            for tpl in SEED_TEMPLATES:
                conn.execute(
                    """
                    INSERT INTO templates (id, name, channel, subject, body)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (tpl["id"], tpl["name"], tpl["channel"], tpl["subject"], tpl["body"]),
                )

        # Hydrate encrypted secrets from local vault into runtime memory
        rows = conn.execute("SELECT key, encrypted_value FROM secrets_vault").fetchall()
        for row in rows:
            try:
                set_runtime_secret(row["key"], decrypt_value(row["encrypted_value"]))
            except Exception:
                # Ignore undecryptable entries from a different key context
                pass


def log_activity(
    conn: sqlite3.Connection,
    level: str,
    category: str,
    message: str,
    meta: Optional[Dict[str, Any]] = None,
) -> None:
    conn.execute(
        """
        INSERT INTO activity_logs (id, level, category, message, meta_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            str(uuid.uuid4()),
            level,
            category,
            message,
            json.dumps(meta or {}),
            utcnow_iso(),
        ),
    )


def get_setting(conn: sqlite3.Connection, key: str, default: Any = None) -> Any:
    row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    if not row:
        return default
    try:
        return json.loads(row["value"])
    except json.JSONDecodeError:
        return row["value"]


def set_setting(conn: sqlite3.Connection, key: str, value: Any) -> None:
    conn.execute(
        """
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        """,
        (key, json.dumps(value), utcnow_iso()),
    )


def save_encrypted_secret(conn: sqlite3.Connection, key: str, value: Optional[str]) -> None:
    if value is None or value == "":
        conn.execute("DELETE FROM secrets_vault WHERE key = ?", (key,))
        set_runtime_secret(key, None)
        return
    encrypted = encrypt_value(value)
    conn.execute(
        """
        INSERT INTO secrets_vault (key, encrypted_value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET encrypted_value = excluded.encrypted_value, updated_at = excluded.updated_at
        """,
        (key, encrypted, utcnow_iso()),
    )
    set_runtime_secret(key, value)
