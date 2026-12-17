import asyncio
import base64
import json
import random
from email.message import EmailMessage
from typing import Any, Dict, Optional

import httpx

from ..db import db_session, get_setting, log_activity, save_encrypted_secret, utcnow_iso
from ..security import get_runtime_json_secret


class GmailWorker:
    """
    Asyncio background Gmail sender (TRD §3.2):
    - Polls outreach_queue for status='PENDING' and channel='GMAIL'
    - Enforces 24h daily sending limit
    - Applies randomized jitter delay between sends
    - Exponential backoff up to 3 retries on 429 or transient errors
    """

    def __init__(self) -> None:
        self.paused: bool = False
        self.running: bool = False
        self.next_send_eta_seconds: Optional[int] = None
        self.current_item_id: Optional[str] = None
        self.limit_reached: bool = False
        self._task: Optional[asyncio.Task[None]] = None
        self._stop_event = asyncio.Event()

    def start(self) -> None:
        if self._task and not self._task.done():
            return
        self._stop_event.clear()
        self.running = True
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        self._stop_event.set()
        self.running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    def pause(self) -> None:
        self.paused = True
        self.next_send_eta_seconds = None

    def resume(self) -> None:
        self.paused = False

    def get_status(self) -> Dict[str, Any]:
        return {
            "running": self.running,
            "paused": self.paused,
            "limit_reached": self.limit_reached,
            "next_send_eta_seconds": self.next_send_eta_seconds,
            "current_item_id": self.current_item_id,
        }

    async def _refresh_google_token(self, token_bundle: Dict[str, Any]) -> Optional[str]:
        refresh_token = token_bundle.get("refresh_token")
        client_id = token_bundle.get("client_id")
        client_secret = token_bundle.get("client_secret")
        if not (refresh_token and client_id and client_secret):
            return token_bundle.get("access_token")

        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
            )
            if resp.status_code == 200:
                data = resp.json()
                token_bundle["access_token"] = data["access_token"]
                with db_session() as conn:
                    save_encrypted_secret(
                        conn,
                        f"gmail_token:{token_bundle['email']}",
                        json.dumps(token_bundle),
                    )
                return data["access_token"]
        return token_bundle.get("access_token")

    async def _send_via_gmail_api(
        self,
        to_email: str,
        subject: str,
        body: str,
        sender_email: Optional[str],
    ) -> None:
        # Look up connected Gmail account
        target_account = sender_email
        if not target_account:
            with db_session() as conn:
                row = conn.execute(
                    "SELECT email FROM gmail_accounts WHERE status = 'CONNECTED' ORDER BY created_at DESC LIMIT 1"
                ).fetchone()
                if row:
                    target_account = row["email"]

        if not target_account:
            raise RuntimeError("No connected Gmail account. Connect Gmail in Settings.")

        # Sandbox account allows full queue simulation without external email dispatch
        if target_account.endswith("@outreachforge.local"):
            await asyncio.sleep(0.25)
            return

        token_bundle = get_runtime_json_secret(f"gmail_token:{target_account}")
        if not token_bundle or not token_bundle.get("access_token"):
            raise RuntimeError(f"Missing OAuth token for {target_account}. Reconnect Gmail in Settings.")

        msg = EmailMessage()
        msg["To"] = to_email
        msg["From"] = target_account
        msg["Subject"] = subject or "Quick note"
        msg.set_content(body)
        raw_message = base64.urlsafe_b64encode(msg.as_bytes()).decode("utf-8")

        access_token = token_bundle["access_token"]
        for attempt in range(4):
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                    headers={"Authorization": f"Bearer {access_token}"},
                    json={"raw": raw_message},
                )
            if resp.status_code in (200, 202):
                return
            if resp.status_code == 401 and attempt == 0:
                refreshed = await self._refresh_google_token(token_bundle)
                if refreshed:
                    access_token = refreshed
                    continue
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < 3:
                backoff = (2 ** attempt) * 2 + random.uniform(0.5, 2.0)
                await asyncio.sleep(backoff)
                continue
            raise RuntimeError(f"Gmail API HTTP {resp.status_code}: {resp.text[:180]}")

    async def _loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                if self.paused:
                    await asyncio.sleep(1.0)
                    continue

                with db_session() as conn:
                    daily_limit = int(get_setting(conn, "daily_send_limit", 40))
                    min_delay = int(get_setting(conn, "min_delay_seconds", 45))
                    max_delay = int(get_setting(conn, "max_delay_seconds", 120))
                    if max_delay < min_delay:
                        max_delay = min_delay

                    sent_24h = conn.execute(
                        """
                        SELECT COUNT(*) FROM outreach_queue
                        WHERE channel = 'GMAIL'
                          AND status = 'SENT'
                          AND sent_at >= datetime('now', '-24 hours')
                        """
                    ).fetchone()[0]

                    if sent_24h >= daily_limit:
                        self.limit_reached = True
                        self.next_send_eta_seconds = None
                        pending_row = None
                    else:
                        self.limit_reached = False
                        pending_row = conn.execute(
                            """
                            SELECT q.*, l.email AS lead_email, l.name AS lead_name
                            FROM outreach_queue q
                            JOIN leads l ON l.id = q.lead_id
                            WHERE q.status = 'PENDING' AND q.channel = 'GMAIL'
                            ORDER BY q.created_at ASC
                            LIMIT 1
                            """
                        ).fetchone()

                    sender_row = conn.execute(
                        "SELECT email FROM gmail_accounts WHERE status = 'CONNECTED' ORDER BY created_at DESC LIMIT 1"
                    ).fetchone()
                    default_sender = sender_row["email"] if sender_row else None

                if not pending_row:
                    self.current_item_id = None
                    self.next_send_eta_seconds = None
                    await asyncio.sleep(1.5)
                    continue

                item_id = pending_row["id"]
                to_email = pending_row["lead_email"]
                self.current_item_id = item_id

                if not to_email:
                    with db_session() as conn:
                        conn.execute(
                            """
                            UPDATE outreach_queue
                            SET status = 'FAILED', error_message = 'Lead has no email address'
                            WHERE id = ?
                            """,
                            (item_id,),
                        )
                    self.current_item_id = None
                    continue

                with db_session() as conn:
                    conn.execute(
                        "UPDATE outreach_queue SET status = 'SENDING' WHERE id = ?",
                        (item_id,),
                    )

                try:
                    await self._send_via_gmail_api(
                        to_email=to_email,
                        subject=pending_row["rendered_subject"] or "",
                        body=pending_row["rendered_body"],
                        sender_email=default_sender,
                    )
                    now = utcnow_iso()
                    with db_session() as conn:
                        conn.execute(
                            """
                            UPDATE outreach_queue
                            SET status = 'SENT', sent_at = ?, error_message = NULL
                            WHERE id = ?
                            """,
                            (now, item_id),
                        )
                        conn.execute(
                            """
                            UPDATE leads
                            SET status = 'CONTACTED', last_contacted_at = ?
                            WHERE id = ?
                            """,
                            (now, pending_row["lead_id"]),
                        )
                        log_activity(
                            conn,
                            "INFO",
                            "GMAIL",
                            f"Sent email to {pending_row['lead_name']} ({to_email})",
                            {"queue_id": item_id, "lead_id": pending_row["lead_id"]},
                        )
                except Exception as exc:
                    with db_session() as conn:
                        conn.execute(
                            """
                            UPDATE outreach_queue
                            SET status = 'FAILED', error_message = ?
                            WHERE id = ?
                            """,
                            (str(exc)[:300], item_id),
                        )
                        log_activity(
                            conn,
                            "ERROR",
                            "GMAIL",
                            f"Failed email to {pending_row['lead_name']}: {exc}",
                            {"queue_id": item_id},
                        )

                self.current_item_id = None

                # Check if more pending items exist before sleeping for jitter delay
                with db_session() as conn:
                    more = conn.execute(
                        "SELECT COUNT(*) FROM outreach_queue WHERE status = 'PENDING' AND channel = 'GMAIL'"
                    ).fetchone()[0]
                if more > 0 and not self.paused:
                    delay = int(random.uniform(min_delay, max_delay))
                    for remaining in range(delay, 0, -1):
                        if self._stop_event.is_set() or self.paused:
                            break
                        self.next_send_eta_seconds = remaining
                        await asyncio.sleep(1.0)
                    self.next_send_eta_seconds = None
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(2.0)


gmail_worker = GmailWorker()
