from typing import Any, Dict

from fastapi import APIRouter, Depends

from ..db import (
    DEFAULT_SETTINGS,
    db_session,
    get_setting,
    log_activity,
    save_encrypted_secret,
    set_setting,
)
from ..models import SecretSyncRequest, SettingsUpdate
from ..security import get_runtime_secret, mask_secret, set_runtime_secret, verify_bearer_token

router = APIRouter(tags=["settings", "analytics"], dependencies=[Depends(verify_bearer_token)])

SECRET_KEYS = (
    "youtube_api_key",
    "apify_api_token",
    "google_places_api_key",
    "google_oauth_client_id",
    "google_oauth_client_secret",
)


@router.get("/api/settings")
def get_settings() -> Dict[str, Any]:
    with db_session() as conn:
        cfg = {k: get_setting(conn, k, default) for k, default in DEFAULT_SETTINGS.items()}
        accounts = [
            dict(r)
            for r in conn.execute("SELECT * FROM gmail_accounts ORDER BY created_at DESC").fetchall()
        ]

    secrets_status = {}
    for key in SECRET_KEYS:
        val = get_runtime_secret(key)
        secrets_status[key] = {
            "configured": bool(val),
            "masked": mask_secret(val),
        }

    return {
        "settings": cfg,
        "secrets": secrets_status,
        "gmail_accounts": accounts,
    }


@router.put("/api/settings")
def update_settings(payload: SettingsUpdate) -> Dict[str, Any]:
    with db_session() as conn:
        for key in (
            "daily_send_limit",
            "min_delay_seconds",
            "max_delay_seconds",
            "proxy_url",
            "demo_mode_fallback",
            "default_service_type",
        ):
            val = getattr(payload, key)
            if val is not None:
                set_setting(conn, key, val)

        for secret_key in SECRET_KEYS:
            val = getattr(payload, secret_key)
            if val is not None:
                save_encrypted_secret(conn, secret_key, val.strip() or None)

        log_activity(conn, "INFO", "SETTINGS", "Updated application settings")

    return get_settings()


@router.post("/api/secrets/sync")
def sync_runtime_secrets(payload: SecretSyncRequest) -> Dict[str, Any]:
    """Hydrates decrypted secrets from Electron safeStorage into sidecar memory."""
    updated = 0
    for k, v in payload.secrets.items():
        set_runtime_secret(k, v)
        updated += 1
    return {"synced": updated}


@router.get("/api/analytics")
def get_analytics() -> Dict[str, Any]:
    with db_session() as conn:
        daily_limit = int(get_setting(conn, "daily_send_limit", 40))

        total_leads = conn.execute("SELECT COUNT(*) FROM leads").fetchone()[0]
        leads_with_email = conn.execute(
            "SELECT COUNT(*) FROM leads WHERE email IS NOT NULL AND TRIM(email) != ''"
        ).fetchone()[0]
        contacted_leads = conn.execute(
            "SELECT COUNT(*) FROM leads WHERE status IN ('CONTACTED', 'REPLIED')"
        ).fetchone()[0]
        replied_leads = conn.execute(
            "SELECT COUNT(*) FROM leads WHERE status = 'REPLIED'"
        ).fetchone()[0]

        sent_today = conn.execute(
            """
            SELECT COUNT(*) FROM outreach_queue
            WHERE channel = 'GMAIL' AND status = 'SENT'
              AND sent_at >= datetime('now', '-24 hours')
            """
        ).fetchone()[0]

        total_sent = conn.execute(
            "SELECT COUNT(*) FROM outreach_queue WHERE status = 'SENT'"
        ).fetchone()[0]
        total_failed = conn.execute(
            "SELECT COUNT(*) FROM outreach_queue WHERE status = 'FAILED'"
        ).fetchone()[0]
        total_pending = conn.execute(
            "SELECT COUNT(*) FROM outreach_queue WHERE status = 'PENDING'"
        ).fetchone()[0]

        platform_rows = conn.execute(
            "SELECT platform, COUNT(*) AS count FROM leads GROUP BY platform"
        ).fetchall()
        channel_rows = conn.execute(
            """
            SELECT channel, status, COUNT(*) AS count
            FROM outreach_queue
            GROUP BY channel, status
            """
        ).fetchall()

        daily_series_rows = conn.execute(
            """
            SELECT DATE(sent_at) AS day,
                   SUM(CASE WHEN channel = 'GMAIL' THEN 1 ELSE 0 END) AS gmail_sent,
                   SUM(CASE WHEN channel IN ('INSTAGRAM_DM', 'FACEBOOK_DM') THEN 1 ELSE 0 END) AS dm_sent
            FROM outreach_queue
            WHERE status = 'SENT' AND sent_at >= datetime('now', '-7 days')
            GROUP BY DATE(sent_at)
            ORDER BY day ASC
            """
        ).fetchall()

        logs = conn.execute(
            "SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 80"
        ).fetchall()

    return {
        "kpis": {
            "total_leads": total_leads,
            "leads_with_email": leads_with_email,
            "contacted_leads": contacted_leads,
            "replied_leads": replied_leads,
            "reply_rate": round((replied_leads / contacted_leads) * 100, 1) if contacted_leads else 0.0,
            "sent_today": sent_today,
            "daily_limit": daily_limit,
            "total_sent": total_sent,
            "total_failed": total_failed,
            "total_pending": total_pending,
        },
        "platforms": [dict(r) for r in platform_rows],
        "channels": [dict(r) for r in channel_rows],
        "daily_series": [dict(r) for r in daily_series_rows],
        "logs": [dict(r) for r in logs],
    }
