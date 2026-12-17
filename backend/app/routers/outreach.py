import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException

from ..db import db_session, get_setting, log_activity, utcnow_iso
from ..models import OutreachLaunchRequest, OutreachPreviewRequest, OutreachStatusPatch
from ..security import verify_bearer_token
from ..services.gmail_worker import gmail_worker
from ..services.renderer import render_template_text

router = APIRouter(prefix="/api/outreach", tags=["outreach"], dependencies=[Depends(verify_bearer_token)])


@router.post("/preview")
def preview_outreach(payload: OutreachPreviewRequest) -> Dict[str, Any]:
    placeholders = ",".join("?" for _ in payload.lead_ids)
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM leads WHERE id IN ({placeholders})",
            payload.lead_ids,
        ).fetchall()

    previews = []
    for row in rows:
        lead = dict(row)
        rendered_subject, missing_subj = (
            render_template_text(payload.subject, lead) if payload.subject else ("", [])
        )
        rendered_body, missing_body = render_template_text(payload.body, lead)
        missing = list(dict.fromkeys([*missing_subj, *missing_body]))
        previews.append(
            {
                "lead_id": lead["id"],
                "lead_name": lead["name"],
                "platform": lead["platform"],
                "email": lead["email"],
                "handle_or_url": lead["handle_or_url"],
                "rendered_subject": rendered_subject,
                "rendered_body": rendered_body,
                "missing_variables": missing,
            }
        )
    return {"previews": previews}


@router.post("/launch")
def launch_outreach(payload: OutreachLaunchRequest) -> Dict[str, Any]:
    placeholders = ",".join("?" for _ in payload.lead_ids)
    queued_items: List[Dict[str, Any]] = []
    skipped_leads: List[Dict[str, Any]] = []

    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM leads WHERE id IN ({placeholders})",
            payload.lead_ids,
        ).fetchall()

        if not rows:
            raise HTTPException(status_code=404, detail="No matching leads found")

        for row in rows:
            lead = dict(row)
            if payload.skip_dnc_and_contacted and lead["status"] in ("DNC", "CONTACTED", "REPLIED"):
                skipped_leads.append({"lead_id": lead["id"], "name": lead["name"], "reason": f"Status is {lead['status']}"})
                continue

            # Prevent duplicate active queue item for same lead & channel
            dup = conn.execute(
                """
                SELECT id FROM outreach_queue
                WHERE lead_id = ? AND channel = ? AND status IN ('PENDING', 'SENDING', 'SENT')
                LIMIT 1
                """,
                (lead["id"], payload.channel),
            ).fetchone()
            if dup:
                skipped_leads.append({"lead_id": lead["id"], "name": lead["name"], "reason": "Already queued or sent on this channel"})
                continue

            if payload.channel == "GMAIL" and not (lead.get("email") or "").strip():
                skipped_leads.append({"lead_id": lead["id"], "name": lead["name"], "reason": "Missing email address"})
                continue

            rendered_subject = None
            if payload.channel == "GMAIL":
                rendered_subject, _ = render_template_text(payload.subject or "Quick idea for {{channel_name}}", lead)
            rendered_body, _ = render_template_text(payload.body, lead)

            q_id = str(uuid.uuid4())
            now = utcnow_iso()
            conn.execute(
                """
                INSERT INTO outreach_queue (
                    id, lead_id, channel, rendered_subject, rendered_body, status, created_at
                ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)
                """,
                (q_id, lead["id"], payload.channel, rendered_subject, rendered_body, now),
            )
            conn.execute("UPDATE leads SET status = 'QUEUED' WHERE id = ?", (lead["id"],))
            queued_items.append({"id": q_id, "lead_id": lead["id"], "name": lead["name"]})

        log_activity(
            conn,
            "INFO",
            "OUTREACH",
            f"Launched {payload.channel} campaign: {len(queued_items)} queued, {len(skipped_leads)} skipped",
            {"channel": payload.channel, "queued_count": len(queued_items)},
        )

    if payload.channel == "GMAIL" and queued_items and gmail_worker.paused:
        gmail_worker.resume()

    return {
        "queued_count": len(queued_items),
        "skipped_count": len(skipped_leads),
        "queued": queued_items,
        "skipped": skipped_leads,
    }


@router.get("/queue")
def get_outreach_queue(
    channel: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 200,
) -> Dict[str, Any]:
    clauses = ["1=1"]
    params: List[Any] = []
    if channel:
        if channel == "SOCIAL_DM":
            clauses.append("q.channel IN ('INSTAGRAM_DM', 'FACEBOOK_DM')")
        else:
            clauses.append("q.channel = ?")
            params.append(channel)
    if status:
        clauses.append("q.status = ?")
        params.append(status)

    where_sql = " AND ".join(clauses)
    with db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT q.*,
                   l.name AS lead_name,
                   l.handle_or_url AS lead_handle_or_url,
                   l.email AS lead_email,
                   l.platform AS lead_platform,
                   l.audience_count AS lead_audience_count,
                   l.niche AS lead_niche,
                   l.website_url AS lead_website_url,
                   l.website_score AS lead_website_score
            FROM outreach_queue q
            JOIN leads l ON l.id = q.lead_id
            WHERE {where_sql}
            ORDER BY
                CASE q.status
                    WHEN 'SENDING' THEN 0
                    WHEN 'PENDING' THEN 1
                    WHEN 'FAILED' THEN 2
                    WHEN 'SENT' THEN 3
                    ELSE 4
                END,
                q.created_at ASC
            LIMIT ?
            """,
            [*params, limit],
        ).fetchall()

        daily_limit = int(get_setting(conn, "daily_send_limit", 40))
        sent_today = conn.execute(
            """
            SELECT COUNT(*) FROM outreach_queue
            WHERE channel = 'GMAIL' AND status = 'SENT'
              AND sent_at >= datetime('now', '-24 hours')
            """
        ).fetchone()[0]

        counts_rows = conn.execute(
            "SELECT status, COUNT(*) AS cnt FROM outreach_queue GROUP BY status"
        ).fetchall()
        counts = {r["status"]: r["cnt"] for r in counts_rows}

    return {
        "items": [dict(r) for r in rows],
        "worker": gmail_worker.get_status(),
        "daily_limit": daily_limit,
        "sent_last_24h": sent_today,
        "counts": counts,
    }


@router.post("/pause")
def pause_gmail_worker() -> Dict[str, Any]:
    gmail_worker.pause()
    with db_session() as conn:
        log_activity(conn, "INFO", "OUTREACH", "Paused Gmail background queue")
    return {"worker": gmail_worker.get_status()}


@router.post("/resume")
def resume_gmail_worker() -> Dict[str, Any]:
    gmail_worker.resume()
    with db_session() as conn:
        log_activity(conn, "INFO", "OUTREACH", "Resumed Gmail background queue")
    return {"worker": gmail_worker.get_status()}


@router.post("/retry-failed")
def retry_failed_items() -> Dict[str, Any]:
    with db_session() as conn:
        cur = conn.execute(
            """
            UPDATE outreach_queue
            SET status = 'PENDING', error_message = NULL
            WHERE status = 'FAILED'
            """
        )
        retried = cur.rowcount
        if retried:
            log_activity(conn, "INFO", "OUTREACH", f"Re-queued {retried} failed outreach items")
    return {"retried": retried}


@router.patch("/{item_id}/status")
def update_outreach_item_status(item_id: str, payload: OutreachStatusPatch) -> Dict[str, Any]:
    now = utcnow_iso()
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM outreach_queue WHERE id = ?", (item_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Queue item not found")

        sent_at = now if payload.status == "SENT" else existing["sent_at"]
        conn.execute(
            """
            UPDATE outreach_queue
            SET status = ?, error_message = ?, sent_at = ?
            WHERE id = ?
            """,
            (payload.status, payload.error_message, sent_at, item_id),
        )

        if payload.status == "SENT":
            conn.execute(
                """
                UPDATE leads
                SET status = 'CONTACTED', last_contacted_at = ?
                WHERE id = ?
                """,
                (now, existing["lead_id"]),
            )
            log_activity(
                conn,
                "INFO",
                existing["channel"],
                f"Marked {existing['channel']} outreach as SENT",
                {"queue_id": item_id, "lead_id": existing["lead_id"]},
            )
        elif payload.status == "SKIPPED":
            conn.execute(
                "UPDATE leads SET status = 'NEW' WHERE id = ? AND status = 'QUEUED'",
                (existing["lead_id"],),
            )

        updated = conn.execute("SELECT * FROM outreach_queue WHERE id = ?", (item_id,)).fetchone()
    return {"item": dict(updated)}
