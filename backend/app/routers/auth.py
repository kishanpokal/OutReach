import json
import secrets
from typing import Any, Dict
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse

from ..config import PORT
from ..db import db_session, log_activity, save_encrypted_secret, utcnow_iso
from ..security import get_runtime_secret, verify_bearer_token

router = APIRouter(tags=["auth"])

# Short-lived CSRF states for Google OAuth2 loopback flow
_oauth_states: set[str] = set()


@router.get("/api/auth/google/start", dependencies=[Depends(verify_bearer_token)])
def start_google_oauth() -> Dict[str, Any]:
    client_id = get_runtime_secret("google_oauth_client_id")
    client_secret = get_runtime_secret("google_oauth_client_secret")
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=400,
            detail="Google OAuth Client ID and Client Secret must be configured in Settings first.",
        )

    state = secrets.token_urlsafe(24)
    _oauth_states.add(state)
    redirect_uri = f"http://127.0.0.1:{PORT}/auth/google/callback"
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email",
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
    }
    auth_url = f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"
    return {"auth_url": auth_url, "redirect_uri": redirect_uri}


@router.get("/auth/google/callback", response_class=HTMLResponse)
async def google_oauth_callback(
    code: str = Query(default=""),
    state: str = Query(default=""),
    error: str = Query(default=""),
) -> HTMLResponse:
    if error:
        return HTMLResponse(
            f"<html><body style='font-family:sans-serif;background:#0b0d11;color:#f8fafc;padding:40px;'>"
            f"<h2>Google OAuth Cancelled</h2><p>{error}</p>"
            f"<p>You may close this tab and return to OutreachForge Desktop.</p></body></html>",
            status_code=400,
        )

    if not code or state not in _oauth_states:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;background:#0b0d11;color:#f8fafc;padding:40px;'>"
            "<h2>Invalid OAuth State</h2><p>Please restart the connection from OutreachForge Settings.</p></body></html>",
            status_code=400,
        )
    _oauth_states.discard(state)

    client_id = get_runtime_secret("google_oauth_client_id")
    client_secret = get_runtime_secret("google_oauth_client_secret")
    redirect_uri = f"http://127.0.0.1:{PORT}/auth/google/callback"

    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            return HTMLResponse(
                f"<html><body style='font-family:sans-serif;background:#0b0d11;color:#f8fafc;padding:40px;'>"
                f"<h2>Token Exchange Failed</h2><pre>{token_resp.text}</pre></body></html>",
                status_code=400,
            )
        tokens = token_resp.json()
        access_token = tokens.get("access_token")
        user_resp = await client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        email = user_resp.json().get("email") if user_resp.status_code == 200 else None

    if not email:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;background:#0b0d11;color:#f8fafc;padding:40px;'>"
            "<h2>Unable to resolve Gmail address</h2></body></html>",
            status_code=400,
        )

    bundle = {
        "email": email,
        "access_token": access_token,
        "refresh_token": tokens.get("refresh_token"),
        "client_id": client_id,
        "client_secret": client_secret,
    }
    with db_session() as conn:
        save_encrypted_secret(conn, f"gmail_token:{email}", json.dumps(bundle))
        conn.execute(
            """
            INSERT INTO gmail_accounts (email, display_name, status, created_at)
            VALUES (?, ?, 'CONNECTED', ?)
            ON CONFLICT(email) DO UPDATE SET status = 'CONNECTED'
            """,
            (email, email.split("@")[0], utcnow_iso()),
        )
        log_activity(conn, "INFO", "AUTH", f"Connected Gmail account {email}")

    return HTMLResponse(
        f"""
        <html>
          <body style="font-family:Inter,system-ui,sans-serif;background:#0b0d11;color:#f8fafc;
                       display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
            <div style="background:#12151c;border:1px solid rgba(255,255,255,0.1);border-radius:12px;
                        padding:32px;max-width:420px;text-align:center;">
              <div style="color:#10b981;font-weight:600;margin-bottom:8px;">Gmail Connected</div>
              <h2 style="margin:0 0 8px 0;font-size:18px;">{email}</h2>
              <p style="color:#94a3b8;font-size:14px;line-height:1.5;">
                Your OAuth2 tokens have been encrypted locally. You can close this browser tab and
                return to OutreachForge Desktop.
              </p>
            </div>
          </body>
        </html>
        """
    )


@router.post("/api/auth/google/sandbox", dependencies=[Depends(verify_bearer_token)])
def connect_sandbox_gmail() -> Dict[str, Any]:
    """Connects a local sandbox sender account for safe end-to-end queue testing."""
    email = "studio-sandbox@outreachforge.local"
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO gmail_accounts (email, display_name, status, created_at)
            VALUES (?, 'OutreachForge Sandbox', 'CONNECTED', ?)
            ON CONFLICT(email) DO UPDATE SET status = 'CONNECTED'
            """,
            (email, utcnow_iso()),
        )
        log_activity(conn, "INFO", "AUTH", f"Connected local sandbox sender {email}")
    return {"email": email, "status": "CONNECTED"}


@router.get("/api/auth/google/accounts", dependencies=[Depends(verify_bearer_token)])
def list_gmail_accounts() -> Dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM gmail_accounts ORDER BY created_at DESC").fetchall()
    return {"accounts": [dict(r) for r in rows]}


@router.delete("/api/auth/google/accounts/{email}", dependencies=[Depends(verify_bearer_token)])
def disconnect_gmail_account(email: str) -> Dict[str, Any]:
    with db_session() as conn:
        save_encrypted_secret(conn, f"gmail_token:{email}", None)
        conn.execute("DELETE FROM gmail_accounts WHERE email = ?", (email,))
        log_activity(conn, "INFO", "AUTH", f"Disconnected Gmail account {email}")
    return {"disconnected": email}
