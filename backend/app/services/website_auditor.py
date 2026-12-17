import json
import re
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

EMAIL_REGEX = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,24}")
COPYRIGHT_REGEX = re.compile(r"(?:©|&copy;|copyright)\s*(20\d{2})", re.IGNORECASE)

IGNORED_EMAIL_DOMAINS = {
    "example.com",
    "sentry.io",
    "wixpress.com",
    "w3.org",
    "schema.org",
    "googleapis.com",
}


def extract_emails_from_text(text: str) -> List[str]:
    if not text:
        return []
    found = []
    for match in EMAIL_REGEX.findall(text):
        lowered = match.lower().strip(".")
        domain = lowered.split("@")[-1]
        if domain in IGNORED_EMAIL_DOMAINS:
            continue
        if lowered.endswith((".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif", ".css", ".js")):
            continue
        if lowered not in found:
            found.append(lowered)
    return found


def detect_cms(html: str, headers: Dict[str, str]) -> str:
    lower = html.lower()
    powered = headers.get("x-powered-by", "").lower()
    if "wp-content" in lower or "wp-includes" in lower:
        return "WordPress"
    if "cdn.shopify.com" in lower or "shopify" in powered:
        return "Shopify"
    if "static.wixstatic.com" in lower or "wix.com" in lower:
        return "Wix"
    if "squarespace.com" in lower or "static1.squarespace" in lower:
        return "Squarespace"
    if "webflow.com" in lower or "w-nav" in lower:
        return "Webflow"
    if "__next" in lower or "_next/static" in lower:
        return "Next.js"
    return "Custom HTML"


def normalize_url(url: str) -> str:
    cleaned = url.strip()
    if not cleaned:
        return ""
    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"
    return cleaned


async def audit_website(url: str, proxy_url: Optional[str] = None) -> Dict[str, Any]:
    """
    Lightweight local website auditor (TRD §3.1):
    Checks SSL validity, TTFB (>1.5s flagged), viewport meta tag, copyright year, CMS detection,
    and extracts contact emails from homepage + /contact.
    """
    target_url = normalize_url(url)
    parsed = urlparse(target_url)
    is_https = parsed.scheme == "https"
    score = 100
    issues: List[str] = []
    checks: Dict[str, Any] = {
        "ssl": is_https,
        "ttfb_ms": None,
        "mobile_friendly": None,
        "copyright_year": None,
        "cms": "Unknown",
        "reachable": False,
    }
    extracted_emails: List[str] = []

    if not is_https:
        score -= 25
        issues.append("missing SSL/HTTPS encryption")

    client_kwargs: Dict[str, Any] = {
        "timeout": httpx.Timeout(8.0, connect=4.0),
        "follow_redirects": True,
        "headers": {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            )
        },
    }
    if proxy_url:
        client_kwargs["proxy"] = proxy_url

    try:
        async with httpx.AsyncClient(**client_kwargs) as client:
            start = time.perf_counter()
            resp = await client.get(target_url)
            ttfb_ms = round((time.perf_counter() - start) * 1000)
            checks["ttfb_ms"] = ttfb_ms
            checks["reachable"] = resp.status_code < 400
            checks["ssl"] = str(resp.url).startswith("https://")
            if not checks["ssl"] and "missing SSL/HTTPS encryption" not in issues:
                score -= 25
                issues.append("redirected to insecure HTTP")

            if ttfb_ms > 1500:
                score -= 20
                issues.append(f"slow load speed ({ttfb_ms}ms TTFB)")

            html = resp.text or ""
            headers_lower = {k.lower(): v for k, v in resp.headers.items()}
            checks["cms"] = detect_cms(html, headers_lower)

            soup = BeautifulSoup(html, "html.parser")
            viewport = soup.find("meta", attrs={"name": re.compile(r"^viewport$", re.I)})
            mobile_ok = bool(viewport and viewport.get("content"))
            checks["mobile_friendly"] = mobile_ok
            if not mobile_ok:
                score -= 25
                issues.append("your site isn't mobile-friendly (missing viewport meta)")

            # Check copyright year
            current_year = datetime.now().year
            years = [int(y) for y in COPYRIGHT_REGEX.findall(html)]
            if years:
                latest_year = max(years)
                checks["copyright_year"] = latest_year
                if latest_year <= current_year - 3:
                    score -= 15
                    issues.append(f"outdated footer copyright (© {latest_year})")

            # Extract mailto + text emails
            for a in soup.select('a[href^="mailto:"]'):
                href = a.get("href", "")
                addr = href.replace("mailto:", "").split("?")[0].strip()
                extracted_emails.extend(extract_emails_from_text(addr))
            extracted_emails.extend(extract_emails_from_text(soup.get_text(" ", strip=True)))

            # Try /contact if no email found yet
            if not extracted_emails:
                for path in ("/contact", "/contact-us"):
                    try:
                        c_resp = await client.get(urljoin(str(resp.url), path))
                        if c_resp.status_code < 400:
                            c_soup = BeautifulSoup(c_resp.text, "html.parser")
                            for a in c_soup.select('a[href^="mailto:"]'):
                                addr = a.get("href", "").replace("mailto:", "").split("?")[0].strip()
                                extracted_emails.extend(extract_emails_from_text(addr))
                            extracted_emails.extend(
                                extract_emails_from_text(c_soup.get_text(" ", strip=True))
                            )
                            if extracted_emails:
                                break
                    except Exception:
                        pass
    except Exception as exc:
        score = max(15, score - 35)
        issues.append(f"site unreachable or timed out ({type(exc).__name__})")

    score = max(0, min(100, score))
    primary_issue = issues[0] if issues else "minor layout & Core Web Vitals optimization opportunities"

    summary_payload = {
        "score": score,
        "issues": issues,
        "primary_issue": primary_issue,
        "checks": checks,
    }
    return {
        "score": score,
        "audit_summary": json.dumps(summary_payload),
        "primary_issue": primary_issue,
        "emails": list(dict.fromkeys(extracted_emails)),
        "checks": checks,
    }
