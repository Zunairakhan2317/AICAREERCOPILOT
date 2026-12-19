"""
Arbeitnow Public Job Feed Service

Fetches public tech/remote listings from Arbeitnow's free JSON API,
caches responses in memory to stay polite to the API, strips HTML from
job descriptions, and computes a lightweight keyword skill-match score
against the user's stored skills (no LLM calls per card).
"""

from __future__ import annotations

import html
import re
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from database import supabase

ARBEITNOW_API_URL = "https://www.arbeitnow.com/api/job-board-api"
CACHE_TTL_SECONDS = 2 * 60 * 60  # 2 hours

_cache: dict[int, tuple[float, list[dict[str, Any]]]] = {}


def _strip_html(raw: str | None) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</p\s*>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</li\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<li[^>]*>", "- ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _format_posted_at(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(value, tz=timezone.utc).isoformat()
        except Exception:
            return None
    return str(value)


def _normalize_job(item: dict[str, Any]) -> dict[str, Any]:
    description_text = _strip_html(item.get("description"))
    return {
        "external_id": str(item.get("slug") or ""),
        "source": "arbeitnow",
        "company_name": (item.get("company_name") or "Unknown Company").strip(),
        "job_title": (item.get("title") or "Untitled Role").strip(),
        "job_url": item.get("url") or "",
        "location": (item.get("location") or ("Remote" if item.get("remote") else "")).strip(),
        "remote": bool(item.get("remote")),
        "tags": [str(t).strip() for t in (item.get("tags") or []) if str(t).strip()],
        "job_types": [str(t).strip() for t in (item.get("job_types") or []) if str(t).strip()],
        "job_description": description_text,
        "description_preview": description_text[:260] + ("..." if len(description_text) > 260 else ""),
        "posted_at": _format_posted_at(item.get("created_at")),
    }


def _fetch_page(page: int = 1) -> list[dict[str, Any]]:
    now = time.time()
    cached = _cache.get(page)
    if cached and (now - cached[0]) < CACHE_TTL_SECONDS:
        return cached[1]

    response = httpx.get(
        ARBEITNOW_API_URL,
        params={"page": page},
        timeout=15.0,
        headers={"User-Agent": "AI-Career-Copilot/1.0"},
    )
    response.raise_for_status()
    payload = response.json()
    raw_jobs = payload.get("data") or []
    normalized = [_normalize_job(item) for item in raw_jobs if item.get("slug")]
    _cache[page] = (now, normalized)
    return normalized


def _get_user_skills(user_id: str | None) -> list[str]:
    if not user_id:
        return []
    try:
        res = supabase.table("skills").select("skill_name").eq("user_id", user_id).execute()
        seen: set[str] = set()
        skills: list[str] = []
        for row in res.data or []:
            name = (row.get("skill_name") or "").strip()
            lowered = name.lower()
            if name and len(name) >= 2 and lowered not in seen:
                seen.add(lowered)
                skills.append(name)
        return skills
    except Exception:
        return []


def _compute_skill_match(job: dict[str, Any], user_skills: list[str]) -> tuple[int | None, list[str]]:
    if not user_skills:
        return None, []
    haystack = " ".join([
        job.get("job_title") or "",
        " ".join(job.get("tags") or []),
        job.get("job_description") or "",
    ]).lower()

    matched: list[str] = []
    for skill in user_skills:
        s = skill.lower()
        if len(s) <= 2:
            pattern = rf"(?<![a-z0-9]){re.escape(s)}(?![a-z0-9])"
            if re.search(pattern, haystack):
                matched.append(skill)
        elif s in haystack:
            matched.append(skill)

    # Normalize gently against a practical cap so candidates with 40+ skills
    # don't always see tiny percentages on relevant jobs.
    denom = min(len(user_skills), 10)
    score = min(100, round((len(matched) / denom) * 100)) if denom > 0 else None
    return score, matched[:6]


def discover_public_jobs(
    user_id: str | None = None,
    query: str = "",
    location: str = "",
    remote_only: bool = False,
    page: int = 1,
    limit: int = 24,
) -> dict[str, Any]:
    page = max(1, page)
    limit = max(1, min(limit, 60))

    jobs = _fetch_page(page)
    user_skills = _get_user_skills(user_id)

    q = query.strip().lower()
    loc = location.strip().lower()

    filtered: list[dict[str, Any]] = []
    for job in jobs:
        if remote_only and not job["remote"]:
            continue
        if loc and loc not in (job["location"] or "").lower():
            continue
        if q:
            searchable = " ".join([
                job["job_title"],
                job["company_name"],
                " ".join(job["tags"]),
                job["job_description"],
            ]).lower()
            if not all(term in searchable for term in q.split()):
                continue

        score, matched_skills = _compute_skill_match(job, user_skills)
        enriched = dict(job)
        enriched["match_score"] = score
        enriched["matched_skills"] = matched_skills
        filtered.append(enriched)

    if user_skills:
        filtered.sort(
            key=lambda j: (j["match_score"] if j["match_score"] is not None else -1),
            reverse=True,
        )

    return {
        "source": "arbeitnow",
        "source_url": "https://www.arbeitnow.com",
        "page": page,
        "total": len(filtered),
        "jobs": filtered[:limit],
        "has_user_skills": bool(user_skills),
    }
