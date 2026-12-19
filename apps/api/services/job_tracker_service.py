"""
Job Tracker Service

CRUD helpers for the Supabase `job_applications` table.
Supports both manually entered jobs (`source='manual'`) and jobs saved
or applied from the Arbeitnow public feed (`source='arbeitnow'`).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from database import supabase


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def list_applications(user_id: str, status: str | None = None) -> list[dict[str, Any]]:
    query = (
        supabase.table("job_applications")
        .select("*")
        .eq("user_id", user_id)
    )
    if status and status != "all":
        query = query.eq("status", status)
    response = query.order("updated_at", desc=True).order("created_at", desc=True).execute()
    return response.data or []


def get_tracked_external_map(user_id: str, source: str = "arbeitnow") -> dict[str, dict[str, Any]]:
    """Map external_id -> {id, status} so Discover cards show tracked state."""
    response = (
        supabase.table("job_applications")
        .select("id, external_id, status")
        .eq("user_id", user_id)
        .eq("source", source)
        .execute()
    )
    mapping: dict[str, dict[str, Any]] = {}
    for row in response.data or []:
        ext_id = row.get("external_id")
        if ext_id:
            mapping[str(ext_id)] = {"id": row["id"], "status": row.get("status") or "saved"}
    return mapping


def find_by_external(user_id: str, source: str, external_id: str) -> dict[str, Any] | None:
    response = (
        supabase.table("job_applications")
        .select("*")
        .eq("user_id", user_id)
        .eq("source", source)
        .eq("external_id", external_id)
        .limit(1)
        .execute()
    )
    return response.data[0] if response.data else None


def create_application(payload: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Insert a job application. Returns (row, created)."""
    source = payload.get("source") or "manual"
    external_id = payload.get("external_id")
    user_id = payload["user_id"]

    if external_id:
        existing = find_by_external(user_id, source, external_id)
        if existing:
            return existing, False

    row = dict(payload)
    row["source"] = source
    row["status"] = (row.get("status") or "saved").lower()
    row["updated_at"] = _now_iso()

    # Clean empty strings on optional date/uuid fields so Postgres accepts them
    for field in ("resume_id", "applied_date", "follow_up_date", "external_id"):
        if row.get(field) == "":
            row[field] = None

    response = supabase.table("job_applications").insert(row).execute()
    return response.data[0], True


def update_application(job_id: str, user_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    clean = {k: v for k, v in updates.items() if k != "user_id"}
    for field in ("resume_id", "applied_date", "follow_up_date"):
        if field in clean and clean[field] == "":
            clean[field] = None
    if "status" in clean and clean["status"]:
        clean["status"] = str(clean["status"]).lower()
    clean["updated_at"] = _now_iso()

    response = (
        supabase.table("job_applications")
        .update(clean)
        .eq("id", job_id)
        .eq("user_id", user_id)
        .execute()
    )
    return response.data[0] if response.data else None


def delete_application(job_id: str, user_id: str) -> bool:
    response = (
        supabase.table("job_applications")
        .delete()
        .eq("id", job_id)
        .eq("user_id", user_id)
        .execute()
    )
    return bool(response.data)
