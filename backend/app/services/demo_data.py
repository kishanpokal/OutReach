import json
import random
from typing import Any, Dict, List


def generate_demo_leads(
    service_type: str,
    niche: str,
    location: str,
    platforms: List[str],
    max_leads: int,
) -> List[Dict[str, Any]]:
    """
    Generates realistic, domain-authentic leads for instant offline/no-API-key testing.
    Respects service_type, niche, location, and selected platforms.
    """
    niche_clean = niche.strip() or "Creators"
    niche_slug = "".join(ch for ch in niche_clean.lower() if ch.isalnum()) or "studio"
    loc_label = location.strip() or "Austin, TX"

    creators_pool = [
        ("Dr. Marcus Vance", "Vance Health Lab"),
        ("Elena Rostova", "Rostova Studio"),
        ("Coach Liam Sterling", "Sterling Performance"),
        ("Dr. Priya Nair", "Nair Wellness Clinic"),
        ("Julian Mercer", "Mercer Property Group"),
        ("Sofia Morales", "Morales Culinary"),
        ("Dr. Nathan Brooks", "Brooks Dental Arts"),
        ("Hannah Abbott", "Abbott Aesthetic"),
        ("Devon Carter", "Carter Fitness Co"),
        ("Maya Lin", "Lin Modern Design"),
        ("Dr. Oliver Grant", "Grant Ortho Care"),
        ("Chloe Bennett", "Bennett Realty"),
        ("Ethan Reed", "Reed Strength Lab"),
        ("Nora Lindqvist", "Lindqvist Care"),
        ("Lucas Hayes", "Hayes Kitchen"),
        ("Dr. Amara Okafor", "Okafor MedSpa"),
        ("Caleb Foster", "Foster Homes"),
        ("Zoe Takahashi", "Takahashi Motion"),
        ("Dr. Benjamin Cole", "Cole Spine & Rehab"),
        ("Aria Patel", "Patel Dermatology"),
        ("Mason Wright", "Wright Athletics"),
        ("Clara Novak", "Novak Bistro"),
        ("Owen Gallagher", "Gallagher Dental"),
        ("Ruby Chen", "Chen Holistic"),
        ("Leo Alvarez", "Alvarez Realty"),
        ("Iris Hoffman", "Hoffman Studio"),
        ("Theo Kim", "Kim Sports Medicine"),
        ("Sienna Ward", "Ward Interiors"),
        ("Isaac Morales", "Morales Chiropractic"),
        ("Freya Jensen", "Jensen Wellness"),
    ]

    cms_options = ["WordPress", "Wix", "Squarespace", "Custom HTML", "Shopify"]
    issue_sets = [
        (38, ["missing SSL/HTTPS encryption", "your site isn't mobile-friendly (missing viewport meta)", "outdated footer copyright (© 2019)"]),
        (46, ["slow load speed (2,340ms TTFB)", "your site isn't mobile-friendly (missing viewport meta)"]),
        (54, ["slow load speed (1,890ms TTFB)", "outdated footer copyright (© 2020)"]),
        (68, ["slow load speed (1,620ms TTFB)"]),
        (84, []),
    ]

    results: List[Dict[str, Any]] = []
    rng = random.Random(f"{service_type}:{niche_clean}:{loc_label}:{','.join(platforms)}")

    for idx in range(max_leads):
        platform = platforms[idx % len(platforms)]
        person_name, biz_name = creators_pool[idx % len(creators_pool)]
        suffix = "" if idx < len(creators_pool) else f" {idx // len(creators_pool) + 1}"
        display_name = f"{biz_name}{suffix}" if service_type == "WEB_EDITING" or platform == "WEBSITE" else f"{person_name}{suffix}"
        slug = "".join(ch for ch in display_name.lower() if ch.isalnum())

        domain = f"{slug}.com"
        email = f"hello@{domain}" if rng.random() > 0.15 else None
        website_url = f"https://{domain}" if rng.random() > 0.12 else None

        score = None
        audit_summary = None
        if website_url and (platform == "WEBSITE" or service_type == "WEB_EDITING" or rng.random() > 0.4):
            picked_score, picked_issues = rng.choice(issue_sets)
            score = picked_score
            ttfb_by_score = {38: 1950, 46: 2340, 54: 1890, 68: 1620, 84: 420}
            ttfb = ttfb_by_score.get(picked_score, 640)
            audit_summary = json.dumps(
                {
                    "score": picked_score,
                    "issues": picked_issues,
                    "primary_issue": picked_issues[0] if picked_issues else "minor layout & Core Web Vitals optimization opportunities",
                    "checks": {
                        "ssl": "missing SSL/HTTPS encryption" not in picked_issues,
                        "ttfb_ms": ttfb,
                        "mobile_friendly": "your site isn't mobile-friendly (missing viewport meta)" not in picked_issues,
                        "copyright_year": 2019 if picked_score < 50 else 2025,
                        "cms": rng.choice(cms_options),
                        "reachable": True,
                    },
                }
            )
            if "missing SSL/HTTPS encryption" in picked_issues and website_url:
                website_url = website_url.replace("https://", "http://")

        if platform == "YOUTUBE":
            handle_or_url = f"https://youtube.com/@{slug}_{niche_slug}"
            audience = rng.randint(4_200, 96_000)
            extra = {
                "video_count": rng.randint(34, 320),
                "last_upload_date": f"2026-11-{rng.randint(10, 28):02d}",
                "bio": f"Official {niche_clean} channel for {display_name}. Business inquiries: {email or 'DM on IG'}",
            }
        elif platform == "INSTAGRAM":
            handle_or_url = f"https://instagram.com/{slug}.{niche_slug[:6]}"
            audience = rng.randint(3_100, 88_000)
            extra = {
                "handle": f"@{slug}.{niche_slug[:6]}",
                "bio": f"{niche_clean} | {loc_label} | Bookings & collabs below",
            }
        elif platform == "FACEBOOK":
            handle_or_url = f"https://facebook.com/{slug}{niche_slug[:5]}"
            audience = rng.randint(1_500, 42_000)
            extra = {
                "handle": f"fb.com/{slug}{niche_slug[:5]}",
                "bio": f"Serving {loc_label} in {niche_clean}.",
            }
        else:
            handle_or_url = website_url or f"https://{domain}"
            website_url = handle_or_url
            audience = 0
            extra = {
                "business_category": niche_clean,
                "address": loc_label,
            }

        results.append(
            {
                "service_type": service_type,
                "niche": niche_clean,
                "platform": platform,
                "name": display_name,
                "handle_or_url": handle_or_url,
                "email": email,
                "phone": f"+1 (512) 555-{1000 + idx:04d}" if platform == "WEBSITE" or rng.random() > 0.5 else None,
                "website_url": website_url,
                "audience_count": audience,
                "website_score": score,
                "audit_summary": audit_summary,
                "location": loc_label,
                "extra_json": json.dumps(extra),
            }
        )
    return results
