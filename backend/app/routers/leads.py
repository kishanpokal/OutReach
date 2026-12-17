import csv
import io
import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from ..db import db_session, get_setting, log_activity
from ..models import BulkLeadStatusRequest, LeadAuditRequest, LeadUpdate
from ..security import verify_bearer_token
from ..services.website_auditor import audit_website

router = APIRouter(prefix="/api/leads", tags=["leads"], dependencies=[Depends(verify_bearer_token)])


def _build_leads_where(
    service_type: Optional[str],
    platform: Optional[str],
    status: Optional[str],
    has_email: Optional[bool],
    min_audience: Optional[int],
    max_audience: Optional[int],
    max_website_score: Optional[int],
    niche: Optional[str],
    search: Optional[str],
) -> tuple[str, List[Any]]:
    clauses: List[str] = ["1=1"]
    params: List[Any] = []

    if service_type:
        clauses.append("service_type = ?")
        params.append(service_type)
    if platform:
        platforms = [p.strip().upper() for p in platform.split(",") if p.strip()]
        if platforms:
            placeholders = ",".join("?" for _ in platforms)
            clauses.append(f"platform IN ({placeholders})")
            params.extend(platforms)
    if status:
        statuses = [s.strip().upper() for s in status.split(",") if s.strip()]
        if statuses:
            placeholders = ",".join("?" for _ in statuses)
            clauses.append(f"status IN ({placeholders})")
            params.extend(statuses)
    if has_email is True:
        clauses.append("email IS NOT NULL AND TRIM(email) != ''")
    elif has_email is False:
        clauses.append("(email IS NULL OR TRIM(email) = '')")
    if min_audience is not None:
        clauses.append("audience_count >= ?")
        params.append(min_audience)
    if max_audience is not None:
        clauses.append("audience_count <= ?")
        params.append(max_audience)
    if max_website_score is not None:
        clauses.append("website_score IS NOT NULL AND website_score <= ?")
        params.append(max_website_score)
    if niche:
        clauses.append("LOWER(niche) LIKE ?")
        params.append(f"%{niche.lower().strip()}%")
    if search:
        q = f"%{search.lower().strip()}%"
        clauses.append(
            "(LOWER(name) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ? "
            "OR LOWER(handle_or_url) LIKE ? OR LOWER(niche) LIKE ?)"
        )
        params.extend([q, q, q, q])

    return " AND ".join(clauses), params


ALLOWED_SORT_COLUMNS = {
    "created_at": "created_at",
    "name": "name",
    "audience_count": "audience_count",
    "website_score": "website_score",
    "status": "status",
    "platform": "platform",
    "last_contacted_at": "last_contacted_at",
}


@router.get("")
def list_leads(
    service_type: Optional[str] = None,
    platform: Optional[str] = None,
    status: Optional[str] = None,
    has_email: Optional[bool] = None,
    min_audience: Optional[int] = None,
    max_audience: Optional[int] = None,
    max_website_score: Optional[int] = None,
    niche: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: str = Query(default="created_at"),
    sort_dir: str = Query(default="desc"),
    limit: int = Query(default=250, ge=1, le=20000),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    where_sql, params = _build_leads_where(
        service_type,
        platform,
        status,
        has_email,
        min_audience,
        max_audience,
        max_website_score,
        niche,
        search,
    )
    sort_col = ALLOWED_SORT_COLUMNS.get(sort_by, "created_at")
    order_dir = "ASC" if sort_dir.lower() == "asc" else "DESC"

    with db_session() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM leads WHERE {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT * FROM leads
            WHERE {where_sql}
            ORDER BY {sort_col} {order_dir}, rowid DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

        status_counts_rows = conn.execute(
            "SELECT status, COUNT(*) as cnt FROM leads GROUP BY status"
        ).fetchall()
        status_counts = {r["status"]: r["cnt"] for r in status_counts_rows}

    return {
        "leads": [dict(r) for r in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
        "status_counts": status_counts,
    }


@router.get("/export")
def export_leads_csv(
    service_type: Optional[str] = None,
    platform: Optional[str] = None,
    status: Optional[str] = None,
    has_email: Optional[bool] = None,
    min_audience: Optional[int] = None,
    max_audience: Optional[int] = None,
    max_website_score: Optional[int] = None,
    niche: Optional[str] = None,
    search: Optional[str] = None,
) -> StreamingResponse:
    where_sql, params = _build_leads_where(
        service_type,
        platform,
        status,
        has_email,
        min_audience,
        max_audience,
        max_website_score,
        niche,
        search,
    )
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM leads WHERE {where_sql} ORDER BY created_at DESC",
            params,
        ).fetchall()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "id",
            "service_type",
            "niche",
            "platform",
            "name",
            "handle_or_url",
            "email",
            "phone",
            "website_url",
            "audience_count",
            "website_score",
            "status",
            "location",
            "last_contacted_at",
            "created_at",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                r["id"],
                r["service_type"],
                r["niche"],
                r["platform"],
                r["name"],
                r["handle_or_url"],
                r["email"] or "",
                r["phone"] or "",
                r["website_url"] or "",
                r["audience_count"],
                r["website_score"] if r["website_score"] is not None else "",
                r["status"],
                r["location"] or "",
                r["last_contacted_at"] or "",
                r["created_at"],
            ]
        )
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="outreachforge_leads.csv"'},
    )


@router.post("/audit")
async def run_website_audit(payload: LeadAuditRequest) -> Dict[str, Any]:
    target_url = payload.url
    lead_row = None

    with db_session() as conn:
        proxy_url = get_setting(conn, "proxy_url", "") or None
        if payload.lead_id:
            lead_row = conn.execute("SELECT * FROM leads WHERE id = ?", (payload.lead_id,)).fetchone()
            if not lead_row:
                raise HTTPException(status_code=404, detail="Lead not found")
            target_url = target_url or lead_row["website_url"] or (
                lead_row["handle_or_url"] if lead_row["platform"] == "WEBSITE" else None
            )

    if not target_url:
        raise HTTPException(status_code=400, detail="No website URL available to audit")

    audit_res = await audit_website(target_url, proxy_url=proxy_url)

    if payload.lead_id:
        with db_session() as conn:
            discovered_email = audit_res["emails"][0] if audit_res["emails"] else None
            conn.execute(
                """
                UPDATE leads
                SET website_score = ?,
                    audit_summary = ?,
                    email = COALESCE(NULLIF(TRIM(email), ''), ?)
                WHERE id = ?
                """,
                (
                    audit_res["score"],
                    audit_res["audit_summary"],
                    discovered_email,
                    payload.lead_id,
                ),
            )
            log_activity(
                conn,
                "INFO",
                "AUDITOR",
                f"Audited {target_url} (Score: {audit_res['score']}/100)",
                {"lead_id": payload.lead_id, "score": audit_res["score"]},
            )
            updated = conn.execute("SELECT * FROM leads WHERE id = ?", (payload.lead_id,)).fetchone()
            return {"audit": audit_res, "lead": dict(updated)}

    return {"audit": audit_res}


@router.post("/bulk-status")
def bulk_update_status(payload: BulkLeadStatusRequest) -> Dict[str, Any]:
    placeholders = ",".join("?" for _ in payload.lead_ids)
    with db_session() as conn:
        conn.execute(
            f"UPDATE leads SET status = ? WHERE id IN ({placeholders})",
            [payload.status, *payload.lead_ids],
        )
        log_activity(
            conn,
            "INFO",
            "CRM",
            f"Updated {len(payload.lead_ids)} leads to {payload.status}",
        )
    return {"updated": len(payload.lead_ids), "status": payload.status}


@router.patch("/{lead_id}")
def update_lead(lead_id: str, payload: LeadUpdate) -> Dict[str, Any]:
    updates: List[str] = []
    params: List[Any] = []
    for field in ("status", "email", "phone", "website_url", "name"):
        val = getattr(payload, field)
        if val is not None:
            updates.append(f"{field} = ?")
            params.append(val)

    if not updates:
        raise HTTPException(status_code=400, detail="No fields supplied to update")

    with db_session() as conn:
        existing = conn.execute("SELECT id FROM leads WHERE id = ?", (lead_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Lead not found")
        conn.execute(f"UPDATE leads SET {', '.join(updates)} WHERE id = ?", [*params, lead_id])
        updated = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    return {"lead": dict(updated)}


@router.delete("/{lead_id}")
def delete_lead(lead_id: str) -> Dict[str, Any]:
    with db_session() as conn:
        cur = conn.execute("DELETE FROM leads WHERE id = ?", (lead_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Lead not found")
    return {"deleted": lead_id}
