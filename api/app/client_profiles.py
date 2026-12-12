from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from .dependencies import current_user
from .schemas import AuthUser
from .services import db as default_db
from .stats_voting import ATTENDED_OUTCOMES

OPERATIONAL_POST_COMPLETION_DAYS = 30
ACTIVE_BOOKING_STATUSES = frozenset({"confirmed", "disputed"})
MIN_REVIEWERS_FOR_RATING = 3

router = APIRouter(tags=["client-profiles"])


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def evaluate_operational_access(
    coach_id: str,
    client_id: str,
    *,
    coach_profiles: list[dict[str, Any]],
    booking_requests: list[dict[str, Any]],
    bookings: list[dict[str, Any]],
    now: datetime | None = None,
) -> tuple[bool, str | None]:
    """Check whether a coach has legitimate operational access to a client's profile (COA-59).

    Access is granted only if the coach exists in coach_profiles AND at least one holds:
      - Active pending request (status='awaiting_coach' and not expired)
      - Active/upcoming booking (status in {'confirmed', 'disputed'})
      - Completed booking finished within the last 30 days
    Access is denied after rejection, expiration, cancellation prior to start, or once 30 days pass.
    """
    if not coach_id or not client_id:
        return False, None
    if not any(row.get("user_id") == coach_id for row in coach_profiles):
        return False, None

    current_time = now or datetime.now(timezone.utc)

    for req in booking_requests:
        if req.get("coach_id") != coach_id or req.get("consumer_id") != client_id:
            continue
        if req.get("status") != "awaiting_coach":
            continue
        expires_at = _parse_iso(req.get("expires_at"))
        if expires_at is None or expires_at > current_time:
            return True, "pending_request"

    for booking in bookings:
        if booking.get("coach_id") != coach_id or booking.get("consumer_id") != client_id:
            continue
        status = booking.get("status")
        if status in ACTIVE_BOOKING_STATUSES:
            return True, "active_booking"

    cutoff = current_time - timedelta(days=OPERATIONAL_POST_COMPLETION_DAYS)
    for booking in bookings:
        if booking.get("coach_id") != coach_id or booking.get("consumer_id") != client_id:
            continue
        if booking.get("status") != "completed":
            continue
        finished_at = _parse_iso(booking.get("completed_at")) or _parse_iso(booking.get("ends_at"))
        if finished_at is not None and finished_at >= cutoff:
            return True, "recent_completed_booking"

    return False, None


def build_operational_profile_payload(
    profile: dict[str, Any],
    summary: dict[str, Any] | None,
    attended_bookings_count: int,
    revealed_reviews: list[dict[str, Any]],
    *,
    access_reason: str | None = None,
) -> dict[str, Any]:
    """Assemble strictly authorized operational fields (COA-59).

    Excludes friends, groups, challenges, promotional balance, unrelated payments,
    and detailed booking history with other coaches.
    """
    summary = summary or {}
    completed_sessions = max(int(summary.get("completed_sessions") or 0), int(attended_bookings_count or 0))
    late_cancellations = max(0, int(summary.get("late_cancellations") or 0))
    no_shows = max(0, int(summary.get("no_shows") or 0))
    raw_reliability = summary.get("reliability_percent")
    reliability_percent = round(float(raw_reliability), 1) if raw_reliability is not None else None

    if late_cancellations > 0 or no_shows > 0:
        history_state = "has_incidents"
    elif completed_sessions > 0:
        history_state = "clean"
    else:
        history_state = "no_history"

    unique_reviewers = max(0, int(summary.get("unique_reviewers") or 0))
    review_count = max(0, int(summary.get("review_count") or 0))
    rating_visible = unique_reviewers >= MIN_REVIEWERS_FOR_RATING
    raw_star = summary.get("star_rating")
    star_rating = round(float(raw_star), 2) if (rating_visible and raw_star is not None) else None

    conduct_dimensions: dict[str, float | None] | None = None
    if rating_visible and revealed_reviews:
        dims: dict[str, float | None] = {}
        for key in ("punctuality", "communication", "respect", "commitment"):
            vals = [float(r[key]) for r in revealed_reviews if r.get(key) is not None]
            dims[key] = round(sum(vals) / len(vals), 1) if vals else None
        if any(v is not None for v in dims.values()):
            conduct_dimensions = dims

    return {
        "client_id": profile["id"],
        "display_name": profile.get("display_name") or "Cliente CoachConnect",
        "avatar_url": profile.get("avatar_url"),
        "member_since": profile.get("created_at"),
        "history_state": history_state,
        "completed_sessions": completed_sessions,
        "reliability_percent": reliability_percent,
        "late_cancellations": late_cancellations,
        "no_shows": no_shows,
        "rating_visible": rating_visible,
        "star_rating": star_rating,
        "unique_reviewers": unique_reviewers,
        "review_count": review_count,
        "conduct_dimensions": conduct_dimensions,
        "access_policy": {
            "reason": access_reason,
            "post_completion_days": OPERATIONAL_POST_COMPLETION_DAYS,
        },
    }


async def _load_operational_profile_data(
    client_id: str,
    *,
    access_reason: str | None,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    profiles, summaries, attended_rows, review_rows = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url,created_at", id=f"eq.{client_id}", limit="1"),
        db.select(
            "reputation_summaries",
            select="profile_id,completed_sessions,reliability_percent,late_cancellations,no_shows,star_rating,unique_reviewers,review_count",
            profile_id=f"eq.{client_id}",
            limit="1",
        ),
        db.select(
            "bookings",
            select="id,status,outcome_status,outcome_finalized_at",
            consumer_id=f"eq.{client_id}",
            status="eq.completed",
        ),
        db.select(
            "reviews",
            select="punctuality,communication,respect,commitment,revealed_at,moderation_status",
            subject_id=f"eq.{client_id}",
            target_role="eq.consumer",
            revealed_at="not.is.null",
            moderation_status="eq.visible",
        ),
    )
    if not profiles:
        raise HTTPException(404, "Cliente no encontrado")

    attended_count = sum(
        1
        for row in attended_rows
        if row.get("status") == "completed"
        and row.get("outcome_finalized_at")
        and row.get("outcome_status") in ATTENDED_OUTCOMES
    )
    return build_operational_profile_payload(
        profiles[0],
        summaries[0] if summaries else None,
        attended_count,
        review_rows,
        access_reason=access_reason,
    )


async def check_coach_operational_access(
    coach_id: str,
    client_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> tuple[bool, str | None]:
    db = database or default_db
    coach_profiles, requests, bookings = await asyncio.gather(
        db.select("coach_profiles", select="user_id", user_id=f"eq.{coach_id}", limit="1"),
        db.select(
            "booking_requests",
            select="id,coach_id,consumer_id,status,expires_at",
            coach_id=f"eq.{coach_id}",
            consumer_id=f"eq.{client_id}",
        ),
        db.select(
            "bookings",
            select="id,coach_id,consumer_id,status,completed_at,ends_at",
            coach_id=f"eq.{coach_id}",
            consumer_id=f"eq.{client_id}",
        ),
    )
    return evaluate_operational_access(
        coach_id,
        client_id,
        coach_profiles=coach_profiles,
        booking_requests=requests,
        bookings=bookings,
        now=now,
    )


async def get_coach_client_operational_profile(
    coach_id: str,
    client_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    allowed, reason = await check_coach_operational_access(coach_id, client_id, database=db, now=now)
    if not allowed:
        raise HTTPException(
            403,
            "No tienes una solicitud pendiente ni una reserva activa o reciente con este cliente",
        )
    return await _load_operational_profile_data(client_id, access_reason=reason, database=db)


async def get_own_operational_profile_preview(
    user_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    return await _load_operational_profile_data(user_id, access_reason="self_preview", database=database)


@router.get("/api/v1/clients/{client_id}/operational-profile")
async def coach_view_client_operational_profile(
    client_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await get_coach_client_operational_profile(user.id, str(client_id), database=default_db)


@router.get("/api/v1/me/operational-profile-preview")
async def my_operational_profile_preview(
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await get_own_operational_profile_preview(user.id, database=default_db)
