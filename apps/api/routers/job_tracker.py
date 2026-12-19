from fastapi import APIRouter, HTTPException, Query
from typing import Optional

from schemas import JobApplicationCreate, JobApplicationUpdate
from services.job_feed_service import discover_public_jobs
from services.job_tracker_service import (
    list_applications,
    get_tracked_external_map,
    create_application,
    update_application,
    delete_application,
)

router = APIRouter(prefix="/jobs", tags=["Job Tracker"])


# NOTE: Keep /discover BEFORE /{user_id} so FastAPI doesn't match "discover" as a user_id.
@router.get("/discover")
def discover_jobs(
    user_id: Optional[str] = Query(default=None),
    q: str = Query(default=""),
    location: str = Query(default=""),
    remote: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=24, ge=1, le=60),
):
    try:
        feed = discover_public_jobs(
            user_id=user_id,
            query=q,
            location=location,
            remote_only=remote,
            page=page,
            limit=limit,
        )
        tracked_map = get_tracked_external_map(user_id, "arbeitnow") if user_id else {}
        for job in feed["jobs"]:
            match = tracked_map.get(job["external_id"])
            job["already_tracked"] = bool(match)
            job["tracked_id"] = match["id"] if match else None
            job["tracked_status"] = match["status"] if match else None
        return {"status": "success", **feed}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to load public jobs: {str(e)}")


@router.get("/{user_id}")
def get_user_jobs(user_id: str, status: Optional[str] = Query(default=None)):
    try:
        data = list_applications(user_id, status=status)
        return {"status": "success", "user_id": user_id, "applications": data}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("")
def add_job(payload: JobApplicationCreate):
    try:
        row, created = create_application(payload.model_dump())
        return {"status": "success", "created": created, "application": row}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.patch("/{job_id}")
def edit_job(job_id: str, payload: JobApplicationUpdate):
    try:
        updates = payload.model_dump(exclude_unset=True)
        updated = update_application(job_id, payload.user_id, updates)
        if not updated:
            raise HTTPException(status_code=404, detail="Job application not found.")
        return {"status": "success", "application": updated}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{job_id}")
def remove_job(job_id: str, user_id: str = Query(...)):
    try:
        deleted = delete_application(job_id, user_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Job application not found.")
        return {"status": "success", "deleted_id": job_id}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
