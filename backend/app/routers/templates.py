import uuid
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException

from ..db import db_session, utcnow_iso
from ..models import TemplateCreate, TemplateUpdate
from ..security import verify_bearer_token
from ..services.renderer import SUPPORTED_VARIABLES

router = APIRouter(prefix="/api/templates", tags=["templates"], dependencies=[Depends(verify_bearer_token)])


@router.get("/variables")
def list_variables() -> Dict[str, Any]:
    return {"variables": SUPPORTED_VARIABLES}


@router.get("")
def list_templates() -> Dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM templates ORDER BY created_at DESC").fetchall()
    return {"templates": [dict(r) for r in rows]}


@router.post("")
def create_template(payload: TemplateCreate) -> Dict[str, Any]:
    tpl_id = str(uuid.uuid4())
    subject = payload.subject if payload.channel == "EMAIL" else None
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO templates (id, name, channel, subject, body, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (tpl_id, payload.name.strip(), payload.channel, subject, payload.body, utcnow_iso()),
        )
        row = conn.execute("SELECT * FROM templates WHERE id = ?", (tpl_id,)).fetchone()
    return {"template": dict(row)}


@router.put("/{template_id}")
def update_template(template_id: str, payload: TemplateUpdate) -> Dict[str, Any]:
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM templates WHERE id = ?", (template_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Template not found")
        name = payload.name.strip() if payload.name is not None else existing["name"]
        channel = payload.channel if payload.channel is not None else existing["channel"]
        subject = payload.subject if payload.subject is not None else existing["subject"]
        if channel == "SOCIAL_DM":
            subject = None
        body = payload.body if payload.body is not None else existing["body"]
        conn.execute(
            "UPDATE templates SET name = ?, channel = ?, subject = ?, body = ? WHERE id = ?",
            (name, channel, subject, body, template_id),
        )
        row = conn.execute("SELECT * FROM templates WHERE id = ?", (template_id,)).fetchone()
    return {"template": dict(row)}


@router.delete("/{template_id}")
def delete_template(template_id: str) -> Dict[str, Any]:
    with db_session() as conn:
        cur = conn.execute("DELETE FROM templates WHERE id = ?", (template_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Template not found")
    return {"deleted": template_id}
