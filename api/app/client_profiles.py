from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from .dependencies import current_user
from .schemas import AuthUser
from .services import db as default_db
from .stats_voting import ATTENDED_OUTCOMES

OPERATIONAL_POST_COMPLETION_DAYS = 30
OPERATIONAL_RECENT_WINDOW_DAYS = 90
ACTIVE_BOOKING_STATUSES = frozenset({"confirmed", "disputed"})
EXEMPT_GROUP_CANCELLATION_KINDS = frozenset({"group_min_not_met", "group_reduced_opt_out"})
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


def _is_attended_booking(row: dict[str, Any]) -> bool:
    return (
        row.get("status") == "completed"
        and bool(row.get("outcome_finalized_at"))
        and row.get("outcome_status") in ATTENDED_OUTCOMES
    )


def _is_client_no_show_booking(row: dict[str, Any]) -> bool:
    return row.get("outcome_status") == "client_no_show"


def _booking_event_dt(row: dict[str, Any]) -> datetime | None:
    return (
        _parse_iso(row.get("completed_at"))
        or _parse_iso(row.get("ends_at"))
        or _parse_iso(row.get("starts_at"))
        or _parse_iso(row.get("outcome_finalized_at"))
    )


def _collect_late_cancellation_timestamps(
    client_id: str,
    bookings: list[dict[str, Any]],
    cancellations: list[dict[str, Any]],
) -> list[datetime]:
    bookings_by_id = {b["id"]: b for b in bookings if b.get("id")}
    late_timestamps: list[datetime] = []
    seen_booking_ids: set[str] = set()
    for cancel in cancellations:
        if cancel.get("cancelled_by") != client_id:
            continue
        kind = cancel.get("cancellation_kind") or "standard"
        if kind in EXEMPT_GROUP_CANCELLATION_KINDS:
            continue
        booking_id = cancel.get("booking_id")
        if not booking_id or booking_id in seen_booking_ids:
            continue
        booking = bookings_by_id.get(booking_id)
        if not booking or booking.get("consumer_id") != client_id:
            continue
        cancelled_at = _parse_iso(cancel.get("created_at"))
        starts_at = _parse_iso(booking.get("starts_at"))
        if cancelled_at is None or starts_at is None:
            continue
        if cancelled_at > starts_at - timedelta(hours=24):
            seen_booking_ids.add(booking_id)
            late_timestamps.append(starts_at)
    return late_timestamps


def _build_window_metrics(
    *,
    completed_sessions: int,
    late_cancellations: int,
    no_shows: int,
    summary_reliability: Any = None,
    use_summary_reliability: bool = False,
    revealed_reviews: list[dict[str, Any]],
    summary_unique_reviewers: int = 0,
    summary_review_count: int = 0,
    summary_star_rating: Any = None,
) -> dict[str, Any]:
    completed_sessions = max(0, int(completed_sessions))
    late_cancellations = max(0, int(late_cancellations))
    no_shows = max(0, int(no_shows))
    denom = completed_sessions + late_cancellations + no_shows

    if use_summary_reliability and summary_reliability is not None:
        reliability_percent: float | None = round(float(summary_reliability), 1)
    elif denom > 0:
        reliability_percent = round(100.0 * completed_sessions / denom, 1)
    else:
        reliability_percent = None

    if late_cancellations > 0 or no_shows > 0:
        history_state = "has_incidents"
    elif completed_sessions > 0:
        history_state = "clean"
    else:
        history_state = "no_history"

    raw_review_count = len(revealed_reviews)
    author_ids = {r.get("author_id") for r in revealed_reviews if r.get("author_id")}
    raw_unique_reviewers = len(author_ids) if author_ids else raw_review_count

    unique_reviewers = max(max(0, int(summary_unique_reviewers or 0)), raw_unique_reviewers)
    review_count = max(max(0, int(summary_review_count or 0)), raw_review_count)
    rating_visible = unique_reviewers >= MIN_REVIEWERS_FOR_RATING

    star_rating: float | None = None
    if rating_visible:
        if summary_star_rating is not None and raw_review_count <= summary_review_count:
            star_rating = round(float(summary_star_rating), 2)
        else:
            ratings = [float(r["rating"]) for r in revealed_reviews if r.get("rating") is not None]
            if ratings:
                star_rating = round(sum(ratings) / len(ratings), 2)
            elif summary_star_rating is not None:
                star_rating = round(float(summary_star_rating), 2)

    conduct_dimensions: dict[str, float | None] | None = None
    if rating_visible and revealed_reviews:
        dims: dict[str, float | None] = {}
        for key in ("punctuality", "communication", "respect", "commitment"):
            vals = [float(r[key]) for r in revealed_reviews if r.get(key) is not None]
            dims[key] = round(sum(vals) / len(vals), 1) if vals else None
        if any(v is not None for v in dims.values()):
            conduct_dimensions = dims

    return {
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
    }


def build_operational_profile_payload(
    profile: dict[str, Any],
    summary: dict[str, Any] | None,
    attended_bookings_count: int,
    revealed_reviews: list[dict[str, Any]],
    *,
    bookings: list[dict[str, Any]] | None = None,
    cancellations: list[dict[str, Any]] | None = None,
    access_reason: str | None = None,
    window: Literal["all_time", "90d"] = "all_time",
    now: datetime | None = None,
) -> dict[str, Any]:
    """Assemble strictly authorized operational fields (COA-59).

    Returns both 'last_90_days' and 'all_time' windows so coaches can evaluate
    recent improvements alongside the complete history.
    Excludes friends, groups, challenges, promotional balance, unrelated payments,
    and detailed booking history with other coaches.
    """
    summary = summary or {}
    current_time = now or datetime.now(timezone.utc)
    cutoff_90d = current_time - timedelta(days=OPERATIONAL_RECENT_WINDOW_DAYS)
    all_bookings = bookings or []
    all_cancellations = cancellations or []
    late_timestamps = _collect_late_cancellation_timestamps(profile["id"], all_bookings, all_cancellations)

    raw_all_completed = sum(1 for row in all_bookings if _is_attended_booking(row)) if bookings is not None else attended_bookings_count
    raw_all_no_shows = sum(1 for row in all_bookings if _is_client_no_show_booking(row))
    raw_all_late = len(late_timestamps)

    summary_completed = max(0, int(summary.get("completed_sessions") or 0))
    summary_late = max(0, int(summary.get("late_cancellations") or 0))
    summary_no_shows = max(0, int(summary.get("no_shows") or 0))

    all_completed = max(summary_completed, int(raw_all_completed or 0), int(attended_bookings_count or 0))
    all_late = max(summary_late, raw_all_late)
    all_no_shows = max(summary_no_shows, raw_all_no_shows)

    summary_matches_counts = (
        all_completed == summary_completed
        and all_late == summary_late
        and all_no_shows == summary_no_shows
    )

    all_time_metrics = _build_window_metrics(
        completed_sessions=all_completed,
        late_cancellations=all_late,
        no_shows=all_no_shows,
        summary_reliability=summary.get("reliability_percent"),
        use_summary_reliability=summary_matches_counts,
        revealed_reviews=revealed_reviews,
        summary_unique_reviewers=int(summary.get("unique_reviewers") or 0),
        summary_review_count=int(summary.get("review_count") or 0),
        summary_star_rating=summary.get("star_rating"),
    )

    recent_completed = sum(
        1
        for row in all_bookings
        if _is_attended_booking(row) and (_booking_event_dt(row) or datetime.min.replace(tzinfo=timezone.utc)) >= cutoff_90d
    )
    recent_no_shows = sum(
        1
        for row in all_bookings
        if _is_client_no_show_booking(row) and (_booking_event_dt(row) or datetime.min.replace(tzinfo=timezone.utc)) >= cutoff_90d
    )
    recent_late = sum(1 for ts in late_timestamps if ts >= cutoff_90d)
    recent_reviews = [
        r
        for r in revealed_reviews
        if (_parse_iso(r.get("revealed_at")) or _parse_iso(r.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc)) >= cutoff_90d
    ]

    last_90_days_metrics = _build_window_metrics(
        completed_sessions=recent_completed,
        late_cancellations=recent_late,
        no_shows=recent_no_shows,
        revealed_reviews=recent_reviews,
    )

    selected = last_90_days_metrics if window == "90d" else all_time_metrics

    return {
        "client_id": profile["id"],
        "display_name": profile.get("display_name") or "Cliente CoachConnect",
        "avatar_url": profile.get("avatar_url"),
        "member_since": profile.get("created_at"),
        **selected,
        "window_days": OPERATIONAL_RECENT_WINDOW_DAYS,
        "windows": {
            "last_90_days": last_90_days_metrics,
            "all_time": all_time_metrics,
        },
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
    window: Literal["all_time", "90d"] = "all_time",
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    profiles, summaries, booking_rows, cancellation_rows, review_rows = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url,created_at", id=f"eq.{client_id}", limit="1"),
        db.select(
            "reputation_summaries",
            select="profile_id,completed_sessions,reliability_percent,late_cancellations,no_shows,star_rating,unique_reviewers,review_count",
            profile_id=f"eq.{client_id}",
            limit="1",
        ),
        db.select(
            "bookings",
            select="id,consumer_id,status,outcome_status,outcome_finalized_at,starts_at,ends_at,completed_at",
            consumer_id=f"eq.{client_id}",
        ),
        db.select(
            "cancellations",
            select="id,booking_id,cancelled_by,created_at,cancellation_kind",
            cancelled_by=f"eq.{client_id}",
        ),
        db.select(
            "reviews",
            select="author_id,rating,punctuality,communication,respect,commitment,revealed_at,created_at,moderation_status",
            subject_id=f"eq.{client_id}",
            target_role="eq.consumer",
            revealed_at="not.is.null",
            moderation_status="eq.visible",
        ),
    )
    if not profiles:
        raise HTTPException(404, "Cliente no encontrado")

    attended_count = sum(1 for row in booking_rows if _is_attended_booking(row))
    return build_operational_profile_payload(
        profiles[0],
        summaries[0] if summaries else None,
        attended_count,
        review_rows,
        bookings=booking_rows,
        cancellations=cancellation_rows,
        access_reason=access_reason,
        window=window,
        now=now,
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
    window: Literal["all_time", "90d"] = "all_time",
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    allowed, reason = await check_coach_operational_access(coach_id, client_id, database=db, now=now)
    if not allowed:
        raise HTTPException(
            403,
            "No tienes una solicitud pendiente ni una reserva activa o reciente con este cliente",
        )
    return await _load_operational_profile_data(client_id, access_reason=reason, database=db, window=window, now=now)


async def get_own_operational_profile_preview(
    user_id: str,
    *,
    database: Any = None,
    window: Literal["all_time", "90d"] = "all_time",
    now: datetime | None = None,
) -> dict[str, Any]:
    return await _load_operational_profile_data(user_id, access_reason="self_preview", database=db_or_default(database), window=window, now=now)


def db_or_default(database: Any) -> Any:
    return database or default_db


@router.get("/api/v1/clients/{client_id}/operational-profile")
async def coach_view_client_operational_profile(
    client_id: UUID,
    window: Literal["all_time", "90d"] = Query(default="all_time"),
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await get_coach_client_operational_profile(user.id, str(client_id), database=default_db, window=window)


@router.get("/api/v1/me/operational-profile-preview")
async def my_operational_profile_preview(
    window: Literal["all_time", "90d"] = Query(default="all_time"),
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await get_own_operational_profile_preview(user.id, database=default_db, window=window)
