import json
import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Configure isolated temp DB & token before importing app
_tmp_dir = tempfile.mkdtemp(prefix="outreachforge_test_")
os.environ["OUTREACHFORGE_DATA_DIR"] = _tmp_dir
os.environ["OUTREACHFORGE_DB_PATH"] = str(Path(_tmp_dir) / "test.db")
os.environ["OUTREACHFORGE_TOKEN"] = "test-session-token"
os.environ["OUTREACHFORGE_REQUIRE_AUTH"] = "1"

from app.db import db_session, init_db
from app.main import app
from app.services.renderer import render_template_text
from app.services.scrapers import upsert_lead_dedup

AUTH_HEADERS = {"Authorization": "Bearer test-session-token"}


@pytest.fixture(scope="module")
def client() -> TestClient:
    init_db()
    with TestClient(app) as c:
        yield c


def test_bearer_auth_enforced(client: TestClient) -> None:
    unauth = client.get("/api/leads")
    assert unauth.status_code == 401
    wrong = client.get("/api/leads", headers={"Authorization": "Bearer wrong"})
    assert wrong.status_code == 401
    ok = client.get("/api/leads", headers=AUTH_HEADERS)
    assert ok.status_code == 200


def test_sqlite_wal_and_seed_templates(client: TestClient) -> None:
    with db_session() as conn:
        mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        assert mode.lower() == "wal"
    res = client.get("/api/templates", headers=AUTH_HEADERS)
    assert res.status_code == 200
    templates = res.json()["templates"]
    assert len(templates) >= 4


def test_deduplication_merges_by_handle_and_email() -> None:
    with db_session() as conn:
        first = upsert_lead_dedup(
            conn,
            {
                "service_type": "VIDEO_EDITING",
                "niche": "Doctors",
                "platform": "YOUTUBE",
                "name": "Dr. Alpha",
                "handle_or_url": "https://youtube.com/@dralpha",
                "email": "alpha@clinic.com",
                "audience_count": 12000,
            },
        )
        assert first["deduplicated"] is False

        # Same handle_or_url should deduplicate and enrich website_url
        second = upsert_lead_dedup(
            conn,
            {
                "service_type": "VIDEO_EDITING",
                "niche": "Doctors",
                "platform": "YOUTUBE",
                "name": "Dr. Alpha",
                "handle_or_url": "https://youtube.com/@dralpha",
                "website_url": "https://clinic.com",
                "audience_count": 15000,
            },
        )
        assert second["deduplicated"] is True
        assert second["lead"]["website_url"] == "https://clinic.com"
        assert second["lead"]["audience_count"] == 15000

        # Different platform but identical email should also deduplicate
        third = upsert_lead_dedup(
            conn,
            {
                "service_type": "VIDEO_EDITING",
                "niche": "Doctors",
                "platform": "INSTAGRAM",
                "name": "Dr. Alpha IG",
                "handle_or_url": "https://instagram.com/dralpha",
                "email": "alpha@clinic.com",
                "audience_count": 9000,
            },
        )
        assert third["deduplicated"] is True


def test_template_renderer_and_missing_vars() -> None:
    lead = {
        "name": "Dr. Sarah Jenkins",
        "audience_count": 24500,
        "website_url": "",
        "audit_summary": json.dumps({"primary_issue": "your site isn't mobile-friendly"}),
        "niche": "Doctors",
        "platform": "YOUTUBE",
    }
    rendered, missing = render_template_text(
        "Hi {{first_name}} at {{channel_name}} ({{subscriber_count}}). Site: {{website_url}}. Issue: {{audit_issue}}",
        lead,
    )
    assert "Hi Dr. Sarah at Dr. Sarah Jenkins (24,500)." in rendered
    assert "your site isn't mobile-friendly" in rendered
    assert "website_url" in missing


def test_scrape_job_leads_outreach_and_social_dm_flow(client: TestClient) -> None:
    # 1. Start scrape job with demo fallback
    job_res = client.post(
        "/api/jobs/scrape",
        headers=AUTH_HEADERS,
        json={
            "service_type": "WEB_EDITING",
            "niche": "Dentists",
            "location": "Seattle, WA",
            "platforms": ["WEBSITE", "FACEBOOK"],
            "max_leads": 8,
            "use_demo_fallback": True,
        },
    )
    assert job_res.status_code == 200
    job_id = job_res.json()["job_id"]

    # Listen on WS until completed
    with client.websocket_connect(f"/ws/jobs/{job_id}?token=test-session-token") as ws:
        events = []
        while True:
            ev = ws.receive_json()
            events.append(ev)
            if ev.get("type") in ("completed", "error", "cancelled"):
                break
        assert events[-1]["type"] == "completed"
        assert events[-1]["leads_found"] >= 1

    # 2. Filter leads in CRM
    leads_res = client.get(
        "/api/leads?niche=Dentists&limit=50",
        headers=AUTH_HEADERS,
    )
    assert leads_res.status_code == 200
    leads = leads_res.json()["leads"]
    assert len(leads) >= 4

    # 3. Preview & Launch Social DM Campaign
    fb_leads = [l for l in leads if l["platform"] == "FACEBOOK"]
    target_ids = [fb_leads[0]["id"]] if fb_leads else [leads[0]["id"]]

    preview_res = client.post(
        "/api/outreach/preview",
        headers=AUTH_HEADERS,
        json={"lead_ids": target_ids, "body": "Hi {{first_name}} from {{niche}}!"},
    )
    assert preview_res.status_code == 200
    assert len(preview_res.json()["previews"]) == len(target_ids)

    launch_res = client.post(
        "/api/outreach/launch",
        headers=AUTH_HEADERS,
        json={
            "lead_ids": target_ids,
            "channel": "FACEBOOK_DM",
            "body": "Hi {{first_name}}, saw {{channel_name}}!",
        },
    )
    assert launch_res.status_code == 200
    assert launch_res.json()["queued_count"] == len(target_ids)

    queue_item_id = launch_res.json()["queued"][0]["id"]

    # 4. Mark Sent via Social DM Runner -> Lead becomes CONTACTED
    patch_res = client.patch(
        f"/api/outreach/{queue_item_id}/status",
        headers=AUTH_HEADERS,
        json={"status": "SENT"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["item"]["status"] == "SENT"

    updated_leads = client.get("/api/leads?status=CONTACTED", headers=AUTH_HEADERS).json()["leads"]
    assert any(l["id"] == target_ids[0] for l in updated_leads)

    # 5. CSV Export & Analytics
    csv_res = client.get("/api/leads/export", headers=AUTH_HEADERS)
    assert csv_res.status_code == 200
    assert "handle_or_url" in csv_res.text

    analytics_res = client.get("/api/analytics", headers=AUTH_HEADERS)
    assert analytics_res.status_code == 200
    assert analytics_res.json()["kpis"]["total_sent"] >= 1
