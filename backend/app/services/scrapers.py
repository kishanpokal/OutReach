import asyncio
import json
import re
import uuid
from typing import Any, Awaitable, Callable, Dict, List, Optional
from urllib.parse import urlparse

import httpx

from ..db import db_session, get_setting, log_activity, utcnow_iso
from ..security import get_runtime_secret
from .demo_data import generate_demo_leads
from .website_auditor import audit_website, extract_emails_from_text

URL_REGEX = re.compile(r"https?://[^\s<>\"')]+")

ProgressCallback = Callable[[Dict[str, Any]], Awaitable[None]]


def _extract_domain(url: Optional[str]) -> str:
    if not url:
        return ""
    try:
        parsed = urlparse(url if "://" in url else f"https://{url}")
        return parsed.netloc.lower().removeprefix("www.")
    except Exception:
        return ""


def upsert_lead_dedup(conn: Any, lead: Dict[str, Any]) -> Dict[str, Any]:
    """
    Inserts a new lead or merges/flags if duplicate handle_or_url, email, or website domain exists.
    Returns dict with {lead_row, deduplicated: bool}.
    """
    handle_or_url = (lead.get("handle_or_url") or "").strip()
    email = (lead.get("email") or "").strip().lower() or None
    website_url = (lead.get("website_url") or "").strip() or None
    domain = _extract_domain(website_url)

    existing = conn.execute(
        "SELECT * FROM leads WHERE handle_or_url = ?",
        (handle_or_url,),
    ).fetchone()

    if not existing and email:
        existing = conn.execute(
            "SELECT * FROM leads WHERE LOWER(email) = ?",
            (email,),
        ).fetchone()

    if not existing and domain and lead.get("platform") == "WEBSITE":
        candidates = conn.execute(
            "SELECT * FROM leads WHERE website_url IS NOT NULL AND website_url != ''"
        ).fetchall()
        for row in candidates:
            if _extract_domain(row["website_url"]) == domain:
                existing = row
                break

    if existing:
        # Enrich existing lead with newly discovered email / website / score if missing
        merged_email = existing["email"] or email
        merged_phone = existing["phone"] or lead.get("phone")
        merged_website = existing["website_url"] or website_url
        merged_score = (
            lead.get("website_score")
            if lead.get("website_score") is not None
            else existing["website_score"]
        )
        merged_audit = lead.get("audit_summary") or existing["audit_summary"]
        merged_audience = max(existing["audience_count"] or 0, lead.get("audience_count") or 0)

        conn.execute(
            """
            UPDATE leads
            SET email = ?, phone = ?, website_url = ?, audience_count = ?,
                website_score = ?, audit_summary = ?
            WHERE id = ?
            """,
            (
                merged_email,
                merged_phone,
                merged_website,
                merged_audience,
                merged_score,
                merged_audit,
                existing["id"],
            ),
        )
        updated = conn.execute("SELECT * FROM leads WHERE id = ?", (existing["id"],)).fetchone()
        return {"lead": dict(updated), "deduplicated": True}

    lead_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO leads (
            id, service_type, niche, platform, name, handle_or_url,
            email, phone, website_url, audience_count, website_score,
            audit_summary, status, created_at, location, extra_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?)
        """,
        (
            lead_id,
            lead["service_type"],
            lead["niche"],
            lead["platform"],
            lead["name"],
            handle_or_url,
            email,
            lead.get("phone"),
            website_url,
            int(lead.get("audience_count") or 0),
            lead.get("website_score"),
            lead.get("audit_summary"),
            utcnow_iso(),
            lead.get("location") or "",
            lead.get("extra_json") or "{}",
        ),
    )
    inserted = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    return {"lead": dict(inserted), "deduplicated": False}


async def scrape_youtube_live(
    api_key: str,
    service_type: str,
    niche: str,
    location: str,
    limit: int,
    proxy_url: Optional[str] = None,
) -> List[Dict[str, Any]]:
    query = f"{niche} {location}".strip()
    client_kwargs: Dict[str, Any] = {"timeout": 15.0}
    if proxy_url:
        client_kwargs["proxy"] = proxy_url

    leads: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(**client_kwargs) as client:
        search_resp = await client.get(
            "https://www.googleapis.com/youtube/v3/search",
            params={
                "part": "snippet",
                "q": query,
                "type": "channel",
                "maxResults": min(limit, 50),
                "key": api_key,
            },
        )
        search_resp.raise_for_status()
        items = search_resp.json().get("items", [])
        channel_ids = [
            item.get("snippet", {}).get("channelId") or item.get("id", {}).get("channelId")
            for item in items
        ]
        channel_ids = [cid for cid in channel_ids if cid]
        if not channel_ids:
            return []

        ch_resp = await client.get(
            "https://www.googleapis.com/youtube/v3/channels",
            params={
                "part": "snippet,statistics",
                "id": ",".join(channel_ids[:50]),
                "key": api_key,
            },
        )
        ch_resp.raise_for_status()
        for ch in ch_resp.json().get("items", []):
            snippet = ch.get("snippet", {})
            stats = ch.get("statistics", {})
            desc = snippet.get("description", "") or ""
            custom_url = snippet.get("customUrl")
            handle_or_url = (
                f"https://youtube.com/{custom_url}"
                if custom_url
                else f"https://youtube.com/channel/{ch['id']}"
            )
            emails = extract_emails_from_text(desc)
            urls = [u for u in URL_REGEX.findall(desc) if "youtube.com" not in u.lower()]
            website_url = urls[0] if urls else None
            audit_data = None
            if website_url and not emails:
                audit_res = await audit_website(website_url, proxy_url=proxy_url)
                if audit_res["emails"]:
                    emails = audit_res["emails"]
                audit_data = audit_res

            leads.append(
                {
                    "service_type": service_type,
                    "niche": niche,
                    "platform": "YOUTUBE",
                    "name": snippet.get("title") or "YouTube Channel",
                    "handle_or_url": handle_or_url,
                    "email": emails[0] if emails else None,
                    "phone": None,
                    "website_url": website_url,
                    "audience_count": int(stats.get("subscriberCount") or 0),
                    "website_score": audit_data["score"] if audit_data else None,
                    "audit_summary": audit_data["audit_summary"] if audit_data else None,
                    "location": location,
                    "extra_json": json.dumps(
                        {
                            "video_count": int(stats.get("videoCount") or 0),
                            "bio": desc[:280],
                        }
                    ),
                }
            )
    return leads


async def scrape_google_places_live(
    api_key: str,
    service_type: str,
    niche: str,
    location: str,
    limit: int,
    proxy_url: Optional[str] = None,
) -> List[Dict[str, Any]]:
    query = f"{niche} in {location}".strip() if location else niche
    client_kwargs: Dict[str, Any] = {"timeout": 15.0}
    if proxy_url:
        client_kwargs["proxy"] = proxy_url

    leads: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(**client_kwargs) as client:
        resp = await client.post(
            "https://places.googleapis.com/v1/places:searchText",
            headers={
                "X-Goog-Api-Key": api_key,
                "X-Goog-FieldMask": (
                    "places.displayName,places.formattedAddress,"
                    "places.nationalPhoneNumber,places.websiteUri"
                ),
            },
            json={"textQuery": query, "maxResultCount": min(limit, 20)},
        )
        resp.raise_for_status()
        places = resp.json().get("places", [])

    async def _audit_place(place: Dict[str, Any]) -> Dict[str, Any]:
        website = place.get("websiteUri")
        name = place.get("displayName", {}).get("text") or "Local Business"
        phone = place.get("nationalPhoneNumber")
        address = place.get("formattedAddress") or location
        audit_res = await audit_website(website, proxy_url=proxy_url) if website else None
        return {
            "service_type": service_type,
            "niche": niche,
            "platform": "WEBSITE",
            "name": name,
            "handle_or_url": website or f"places://{name.lower().replace(' ', '-')}",
            "email": audit_res["emails"][0] if (audit_res and audit_res["emails"]) else None,
            "phone": phone,
            "website_url": website,
            "audience_count": 0,
            "website_score": audit_res["score"] if audit_res else 15,
            "audit_summary": (
                audit_res["audit_summary"]
                if audit_res
                else json.dumps(
                    {
                        "score": 15,
                        "issues": ["no website listed on Google Business profile"],
                        "primary_issue": "no website listed on Google Business profile",
                        "checks": {"ssl": False, "reachable": False, "cms": "None"},
                    }
                )
            ),
            "location": address,
            "extra_json": json.dumps({"address": address, "business_category": niche}),
        }

    audited = await asyncio.gather(*[_audit_place(p) for p in places[:limit]])
    leads.extend(audited)
    return leads


async def scrape_apify_social_live(
    apify_token: str,
    platform: str,
    service_type: str,
    niche: str,
    location: str,
    limit: int,
    proxy_url: Optional[str] = None,
) -> List[Dict[str, Any]]:
    actor_id = (
        "apify~instagram-search-scraper"
        if platform == "INSTAGRAM"
        else "apify~facebook-pages-scraper"
    )
    query = f"{niche} {location}".strip()
    client_kwargs: Dict[str, Any] = {"timeout": 60.0}
    if proxy_url:
        client_kwargs["proxy"] = proxy_url

    leads: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(**client_kwargs) as client:
        resp = await client.post(
            f"https://api.apify.com/v2/acts/{actor_id}/run-sync-get-dataset-items",
            params={"token": apify_token},
            json={"search": query, "resultsLimit": min(limit, 30)},
        )
        resp.raise_for_status()
        items = resp.json() if isinstance(resp.json(), list) else []

    for item in items[:limit]:
        handle = item.get("username") or item.get("pageName") or item.get("name") or "profile"
        url = (
            item.get("url")
            or (f"https://instagram.com/{handle}" if platform == "INSTAGRAM" else f"https://facebook.com/{handle}")
        )
        bio = item.get("biography") or item.get("about") or ""
        ext_url = item.get("externalUrl") or item.get("website")
        emails = extract_emails_from_text(bio)
        audit_res = None
        if ext_url and not emails:
            audit_res = await audit_website(ext_url, proxy_url=proxy_url)
            emails = audit_res["emails"]

        leads.append(
            {
                "service_type": service_type,
                "niche": niche,
                "platform": platform,
                "name": item.get("fullName") or item.get("title") or handle,
                "handle_or_url": url,
                "email": emails[0] if emails else item.get("email"),
                "phone": item.get("phone"),
                "website_url": ext_url,
                "audience_count": int(
                    item.get("followersCount") or item.get("likes") or item.get("followers") or 0
                ),
                "website_score": audit_res["score"] if audit_res else None,
                "audit_summary": audit_res["audit_summary"] if audit_res else None,
                "location": location,
                "extra_json": json.dumps({"handle": f"@{handle}", "bio": bio[:280]}),
            }
        )
    return leads


class ScrapeJobManager:
    def __init__(self) -> None:
        self.active_tasks: Dict[str, asyncio.Task[None]] = {}
        self.cancelled_jobs: set[str] = set()
        self.subscribers: Dict[str, List[asyncio.Queue[Dict[str, Any]]]] = {}
        self.event_history: Dict[str, List[Dict[str, Any]]] = {}

    def subscribe(self, job_id: str) -> asyncio.Queue[Dict[str, Any]]:
        q: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()
        for past_event in self.event_history.get(job_id, []):
            q.put_nowait(past_event)
        self.subscribers.setdefault(job_id, []).append(q)
        return q

    def unsubscribe(self, job_id: str, q: asyncio.Queue[Dict[str, Any]]) -> None:
        queues = self.subscribers.get(job_id, [])
        if q in queues:
            queues.remove(q)

    async def broadcast(self, job_id: str, payload: Dict[str, Any]) -> None:
        history = self.event_history.setdefault(job_id, [])
        history.append(payload)
        if len(history) > 400:
            del history[:-400]
        for q in list(self.subscribers.get(job_id, [])):
            await q.put(payload)

    def cancel_job(self, job_id: str) -> None:
        self.cancelled_jobs.add(job_id)
        task = self.active_tasks.get(job_id)
        if task and not task.done():
            task.cancel()

    def start_job(
        self,
        job_id: str,
        service_type: str,
        niche: str,
        location: str,
        platforms: List[str],
        max_leads: int,
        use_demo_fallback: bool,
    ) -> None:
        task = asyncio.create_task(
            self._run_job(
                job_id=job_id,
                service_type=service_type,
                niche=niche,
                location=location,
                platforms=platforms,
                max_leads=max_leads,
                use_demo_fallback=use_demo_fallback,
            )
        )
        self.active_tasks[job_id] = task

    async def _run_job(
        self,
        job_id: str,
        service_type: str,
        niche: str,
        location: str,
        platforms: List[str],
        max_leads: int,
        use_demo_fallback: bool,
    ) -> None:
        total_inserted = 0
        deduplicated_count = 0
        mode_used = "LIVE_API"

        try:
            with db_session() as conn:
                proxy_url = get_setting(conn, "proxy_url", "") or None

            yt_key = get_runtime_secret("youtube_api_key")
            apify_token = get_runtime_secret("apify_api_token")
            places_key = get_runtime_secret("google_places_api_key")

            per_platform = max(1, max_leads // len(platforms))
            collected: List[Dict[str, Any]] = []
            missing_keys_platforms: List[str] = []

            for idx, platform in enumerate(platforms):
                if job_id in self.cancelled_jobs:
                    raise asyncio.CancelledError()

                await self.broadcast(
                    job_id,
                    {
                        "type": "progress",
                        "job_id": job_id,
                        "stage": f"Scanning {platform} for {niche}...",
                        "progress": int((idx / max(1, len(platforms))) * 35),
                        "leads_found": total_inserted,
                    },
                )

                try:
                    if platform == "YOUTUBE" and yt_key:
                        collected.extend(
                            await scrape_youtube_live(
                                yt_key, service_type, niche, location, per_platform, proxy_url
                            )
                        )
                    elif platform == "WEBSITE" and places_key:
                        collected.extend(
                            await scrape_google_places_live(
                                places_key, service_type, niche, location, per_platform, proxy_url
                            )
                        )
                    elif platform in ("INSTAGRAM", "FACEBOOK") and apify_token:
                        collected.extend(
                            await scrape_apify_social_live(
                                apify_token,
                                platform,
                                service_type,
                                niche,
                                location,
                                per_platform,
                                proxy_url,
                            )
                        )
                    else:
                        missing_keys_platforms.append(platform)
                except Exception as exc:
                    with db_session() as conn:
                        log_activity(
                            conn,
                            "WARN",
                            "SCRAPER",
                            f"{platform} live connector error: {exc}",
                            {"job_id": job_id, "platform": platform},
                        )
                    if use_demo_fallback:
                        missing_keys_platforms.append(platform)

            if missing_keys_platforms:
                if use_demo_fallback:
                    mode_used = "SIMULATED_DEMO" if len(missing_keys_platforms) == len(platforms) else "HYBRID"
                    demo_rows = generate_demo_leads(
                        service_type=service_type,
                        niche=niche,
                        location=location,
                        platforms=missing_keys_platforms,
                        max_leads=max(1, min(max_leads - len(collected), per_platform * len(missing_keys_platforms) + (max_leads % len(platforms)))),
                    )
                    collected.extend(demo_rows)
                elif not collected:
                    raise RuntimeError(
                        f"Missing API keys for {', '.join(missing_keys_platforms)}. Configure keys in Settings or enable Demo Fallback."
                    )

            total_candidates = max(1, len(collected[:max_leads]))
            for idx, raw_lead in enumerate(collected[:max_leads]):
                if job_id in self.cancelled_jobs:
                    raise asyncio.CancelledError()

                with db_session() as conn:
                    res = upsert_lead_dedup(conn, raw_lead)
                    if res["deduplicated"]:
                        deduplicated_count += 1
                    else:
                        total_inserted += 1
                    conn.execute(
                        "UPDATE scrape_jobs SET leads_found = ? WHERE id = ?",
                        (total_inserted, job_id),
                    )

                progress_pct = 35 + int(((idx + 1) / total_candidates) * 65)
                await self.broadcast(
                    job_id,
                    {
                        "type": "lead",
                        "job_id": job_id,
                        "lead": res["lead"],
                        "deduplicated": res["deduplicated"],
                        "progress": min(99, progress_pct),
                        "leads_found": total_inserted,
                        "deduplicated_count": deduplicated_count,
                        "mode": mode_used,
                        "stage": f"Enriched {res['lead']['name']} ({res['lead']['platform']})",
                    },
                )
                if mode_used != "LIVE_API":
                    await asyncio.sleep(0.14)

            with db_session() as conn:
                conn.execute(
                    "UPDATE scrape_jobs SET status = 'COMPLETED', leads_found = ? WHERE id = ?",
                    (total_inserted, job_id),
                )
                log_activity(
                    conn,
                    "INFO",
                    "SCRAPER",
                    f"Scrape completed for '{niche}' ({mode_used}): {total_inserted} new, {deduplicated_count} merged",
                    {"job_id": job_id, "platforms": platforms, "mode": mode_used},
                )

            await self.broadcast(
                job_id,
                {
                    "type": "completed",
                    "job_id": job_id,
                    "status": "COMPLETED",
                    "progress": 100,
                    "leads_found": total_inserted,
                    "deduplicated_count": deduplicated_count,
                    "mode": mode_used,
                    "stage": "Discovery & enrichment complete",
                },
            )

        except asyncio.CancelledError:
            with db_session() as conn:
                conn.execute(
                    "UPDATE scrape_jobs SET status = 'CANCELLED', leads_found = ? WHERE id = ?",
                    (total_inserted, job_id),
                )
                log_activity(conn, "INFO", "SCRAPER", f"Scrape job {job_id} cancelled", {"job_id": job_id})
            await self.broadcast(
                job_id,
                {
                    "type": "cancelled",
                    "job_id": job_id,
                    "status": "CANCELLED",
                    "leads_found": total_inserted,
                    "stage": "Job cancelled by user",
                },
            )
        except Exception as exc:
            with db_session() as conn:
                conn.execute(
                    "UPDATE scrape_jobs SET status = 'FAILED', leads_found = ? WHERE id = ?",
                    (total_inserted, job_id),
                )
                log_activity(conn, "ERROR", "SCRAPER", f"Scrape job failed: {exc}", {"job_id": job_id})
            await self.broadcast(
                job_id,
                {
                    "type": "error",
                    "job_id": job_id,
                    "status": "FAILED",
                    "error": str(exc),
                    "leads_found": total_inserted,
                },
            )
        finally:
            self.active_tasks.pop(job_id, None)
            self.cancelled_jobs.discard(job_id)


scrape_manager = ScrapeJobManager()
