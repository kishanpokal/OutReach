import json
import re
from typing import Any, Dict, List, Optional, Tuple

VAR_PATTERN = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")

SUPPORTED_VARIABLES = [
    {"key": "first_name", "label": "First Name", "example": "Dr. Sarah"},
    {"key": "channel_name", "label": "Channel / Business", "example": "Apex Spine Clinic"},
    {"key": "subscriber_count", "label": "Audience Count", "example": "24,500"},
    {"key": "website_url", "label": "Website URL", "example": "https://apexspine.com"},
    {"key": "audit_issue", "label": "Website Audit Issue", "example": "your site isn't mobile-friendly"},
    {"key": "niche", "label": "Niche", "example": "Doctors"},
    {"key": "platform", "label": "Platform", "example": "YOUTUBE"},
]


def _extract_first_name(name: str) -> str:
    cleaned = (name or "").strip()
    if not cleaned:
        return ""
    prefixes = ("Dr.", "Dr", "Mr.", "Ms.", "Mrs.")
    parts = cleaned.split()
    if len(parts) >= 2 and parts[0] in prefixes:
        return f"{parts[0]} {parts[1]}"
    return parts[0]


def _format_count(count: Optional[int]) -> str:
    if count is None or count <= 0:
        return ""
    if count >= 1_000_000:
        return f"{count / 1_000_000:.1f}M"
    if count >= 1_000:
        return f"{count:,}"
    return str(count)


def _extract_audit_issue(audit_summary: Optional[str]) -> str:
    if not audit_summary:
        return ""
    try:
        parsed = json.loads(audit_summary)
        if isinstance(parsed, dict):
            if parsed.get("primary_issue"):
                return str(parsed["primary_issue"])
            issues = parsed.get("issues") or []
            if issues:
                return str(issues[0])
    except Exception:
        pass
    return ""


def build_lead_variables(lead: Dict[str, Any]) -> Dict[str, str]:
    return {
        "first_name": _extract_first_name(lead.get("name", "")),
        "channel_name": (lead.get("name") or "").strip(),
        "subscriber_count": _format_count(lead.get("audience_count")),
        "website_url": (lead.get("website_url") or "").strip(),
        "audit_issue": _extract_audit_issue(lead.get("audit_summary")),
        "niche": (lead.get("niche") or "").strip(),
        "platform": (lead.get("platform") or "").strip().title(),
    }


def render_template_text(
    template_text: str, lead: Dict[str, Any]
) -> Tuple[str, List[str]]:
    """
    Renders {{variable}} placeholders and returns (rendered_text, missing_variables).
    """
    variables = build_lead_variables(lead)
    missing: List[str] = []

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        val = variables.get(key, "")
        if not val:
            if key not in missing:
                missing.append(key)
            return f"[{key}]"
        return val

    rendered = VAR_PATTERN.sub(_replace, template_text or "")
    return rendered, missing
