import json
import uuid
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect

from ..db import db_session, log_activity, utcnow_iso
from ..models import ScrapeJobCreate
from ..security import verify_bearer_token, verify_ws_token
from ..services.scrapers import scrape_manager

router = APIRouter(tags=["jobs"])


@router.post("/api/jobs/scrape", dependencies=[Depends(verify_bearer_token)])
async def start_scrape_job(payload: ScrapeJobCreate) -> Dict[str, Any]:
    job_id = str(uuid.uuid4())
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO scrape_jobs (id, niche, platforms, status, leads_found, created_at)
            VALUES (?, ?, ?, 'RUNNING', 0, ?)
            """,
            (job_id, payload.niche.strip(), json.dumps(payload.platforms), utcnow_iso()),
        )
        log_activity(
            conn,
            "INFO",
            "SCRAPER",
            f"Started scrape job for '{payload.niche}' across {', '.join(payload.platforms)}",
            {"job_id": job_id, "service_type": payload.service_type},
        )

    scrape_manager.start_job(
        job_id=job_id,
        service_type=payload.service_type,
        niche=payload.niche.strip(),
        location=payload.location.strip(),
        platforms=list(payload.platforms),
        max_leads=payload.max_leads,
        use_demo_fallback=payload.use_demo_fallback,
    )
    return {"job_id": job_id, "status": "RUNNING"}


@router.get("/api/jobs", dependencies=[Depends(verify_bearer_token)])
def list_scrape_jobs(limit: int = 20) -> Dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM scrape_jobs ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    jobs = []
    for row in rows:
        item = dict(row)
        try:
            item["platforms"] = json.loads(item["platforms"])
        except Exception:
            item["platforms"] = []
        jobs.append(item)
    return {"jobs": jobs}


@router.post("/api/jobs/{job_id}/cancel", dependencies=[Depends(verify_bearer_token)])
def cancel_scrape_job(job_id: str) -> Dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT id, status FROM scrape_jobs WHERE id = ?", (job_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Scrape job not found")
    scrape_manager.cancel_job(job_id)
    return {"job_id": job_id, "status": "CANCELLING"}


@router.websocket("/ws/jobs/{job_id}")
async def scrape_job_ws(websocket: WebSocket, job_id: str) -> None:
    token = websocket.query_params.get("token")
    if not verify_ws_token(token):
        await websocket.close(code=1008)
        return

    await websocket.accept()
    queue = scrape_manager.subscribe(job_id)
    try:
        # Send immediate snapshot if job already completed/exists
        with db_session() as conn:
            job_row = conn.execute("SELECT * FROM scrape_jobs WHERE id = ?", (job_id,)).fetchone()
        if job_row and job_row["status"] != "RUNNING":
            await websocket.send_json(
                {
                    "type": job_row["status"].lower(),
                    "job_id": job_id,
                    "status": job_row["status"],
                    "leads_found": job_row["leads_found"],
                    "progress": 100 if job_row["status"] == "COMPLETED" else 0,
                }
            )
            return

        while True:
            event = await queue.get()
            await websocket.send_json(event)
            if event.get("type") in ("completed", "cancelled", "error"):
                break
    except WebSocketDisconnect:
        pass
    finally:
        scrape_manager.unsubscribe(job_id, queue)
