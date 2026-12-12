from __future__ import annotations

import asyncio
import re
import secrets
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .dependencies import current_user
from .referrals import CLIENT_MILESTONE_DEFS
from .schemas import AuthUser
from .services import db as default_db
from .stats_voting import (
    ATTENDED_OUTCOMES,
    SPANISH_MONTHS_SHORT,
    _booking_duration_minutes,
    _compute_weekly_streaks,
    _iso_week_start,
    _month_keys_last_n,
    _parse_iso,
)

FRIEND_CODE_PREFIX = "AMIGO-"
FRIEND_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
FRIEND_CODE_RE = re.compile(r"^AMIGO-[A-Z0-9]{4,16}$")
MAX_CHALLENGE_DAYS = 365
MAX_WRAPPED_DAYS = 366

UNLOCK_CONECTOR = 1     # Shared friend stats, comparisons & creating private groups
UNLOCK_COMPANERO = 3    # Creating group objectives & challenges
UNLOCK_IMPULSOR = 10    # Generating CoachConnect Together Wrapped

DEFAULT_PRIVACY: dict[str, bool] = {
    "share_sessions": True,
    "share_hours": True,
    "share_disciplines": True,
    "share_consistency": True,
    "share_achievements": True,
}

PRIVACY_KEYS = tuple(DEFAULT_PRIVACY.keys())

LOYALTY_TIER_LABELS: dict[str, str] = {
    "bronze": "Nivel Bronce",
    "silver": "Nivel Plata",
    "gold": "Nivel Oro",
    "platinum": "Nivel Platino",
}

REVIEW_MILESTONE_LABELS: tuple[tuple[int, str], ...] = (
    (100, "Leyenda de la comunidad"),
    (75, "Embajador de élite"),
    (50, "Embajador veterano"),
    (25, "Embajador"),
    (15, "Colaborador destacado"),
    (10, "Colaborador activo"),
    (5, "Colaborador"),
    (1, "Primera aportación"),
)

router = APIRouter(prefix="/api/v1/together", tags=["together"])


# --- Pydantic request schemas ---

class TogetherPrivacyUpdate(BaseModel):
    share_sessions: bool | None = None
    share_hours: bool | None = None
    share_disciplines: bool | None = None
    share_consistency: bool | None = None
    share_achievements: bool | None = None


class FriendRequestCreate(BaseModel):
    code_or_link: str | None = Field(default=None, max_length=300)
    target_user_id: UUID | None = None


class FriendRequestRespond(BaseModel):
    action: Literal["accept", "reject", "cancel"]


class TogetherGroupCreate(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    description: str = Field(default="", max_length=240)
    friend_ids: list[UUID] = Field(default_factory=list)


class TogetherGroupInvite(BaseModel):
    friend_ids: list[UUID] = Field(min_length=1, max_length=50)


class TogetherGroupInviteRespond(BaseModel):
    action: Literal["accept", "decline"]


class TogetherChallengeCreate(BaseModel):
    title: str = Field(min_length=2, max_length=80)
    mode: Literal["team", "individual"]
    metric: Literal["sessions", "hours", "streak_weeks"]
    target_value: float = Field(gt=0, le=10000)
    start_date: date
    end_date: date


class TogetherWrappedGenerate(BaseModel):
    period_label: str = Field(min_length=2, max_length=60)
    period_start: date
    period_end: date


# --- Pure helpers ---

def _canonical_pair(user_a: str, user_b: str) -> tuple[str, str]:
    return (user_a, user_b) if user_a < user_b else (user_b, user_a)


def _normalize_privacy(raw: dict[str, Any] | None) -> dict[str, bool]:
    base = dict(DEFAULT_PRIVACY)
    if raw:
        for key in PRIVACY_KEYS:
            if key in raw and raw[key] is not None:
                base[key] = bool(raw[key])
    return base


def extract_friend_code(raw: str | None) -> str:
    """Extract an AMIGO-XXXXXX code from a raw string or CoachConnect share URL."""
    text = (raw or "").strip()
    if not text:
        raise HTTPException(422, "Introduce un código o enlace de amistad")

    candidate = text
    if "://" in text or "/" in text or "?" in text:
        parsed = urlsplit(text if "://" in text else f"https://coachconnect.local/{text.lstrip('/')}")
        qs = parse_qs(parsed.query)
        for param in ("add", "amigo", "friend", "code"):
            if qs.get(param):
                candidate = qs[param][0].strip()
                break
        else:
            segments = [seg for seg in parsed.path.split("/") if seg]
            if segments:
                candidate = segments[-1].strip()

    normalized = candidate.upper().replace(" ", "")
    if not normalized.startswith(FRIEND_CODE_PREFIX) and re.fullmatch(r"[A-Z0-9]{4,16}", normalized):
        normalized = f"{FRIEND_CODE_PREFIX}{normalized}"

    if not FRIEND_CODE_RE.fullmatch(normalized):
        raise HTTPException(422, "El código de amistad debe tener el formato AMIGO-XXXXXX")
    return normalized


def _generate_friend_code_candidate(display_name: str | None = None) -> str:
    clean = unicodedata.normalize("NFKD", (display_name or "").strip()).encode("ascii", "ignore").decode("ascii")
    letters = re.sub(r"[^A-Z0-9]", "", clean.upper())[:4]
    suffix_len = max(4, 8 - len(letters))
    suffix = "".join(secrets.choice(FRIEND_CODE_ALPHABET) for _ in range(suffix_len))
    return f"{FRIEND_CODE_PREFIX}{letters}{suffix}"


def compute_together_unlocks(qualified_client_invites: int) -> dict[str, Any]:
    count = max(0, int(qualified_client_invites or 0))
    return {
        "qualified_invites": count,
        "can_compare_friends": count >= UNLOCK_CONECTOR,
        "can_create_groups": count >= UNLOCK_CONECTOR,
        "can_create_challenges": count >= UNLOCK_COMPANERO,
        "can_generate_wrapped": count >= UNLOCK_IMPULSOR,
        "thresholds": {
            "conector": UNLOCK_CONECTOR,
            "companero": UNLOCK_COMPANERO,
            "impulsor": UNLOCK_IMPULSOR,
        },
    }


def _normalize_attended_bookings(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for item in rows:
        if item.get("status") != "completed":
            continue
        if not item.get("outcome_finalized_at"):
            continue
        if item.get("outcome_status") not in ATTENDED_OUTCOMES:
            continue
        dt = _parse_iso(item.get("starts_at"))
        if not dt:
            continue
        service = item.get("coach_services") or {}
        category = service.get("categories") or {}
        normalized.append({
            "id": item.get("id"),
            "consumer_id": item.get("consumer_id"),
            "dt": dt,
            "day": dt.date(),
            "duration_minutes": _booking_duration_minutes(item),
            "category_name": category.get("name_es") or "Entrenamiento",
            "category_icon": category.get("icon_key") or "dumbbell",
        })
    return normalized


def _compute_range_streak_weeks(session_dates: list[date], start_date: date, end_date: date) -> int:
    in_range = sorted({_iso_week_start(d) for d in session_dates if start_date <= d <= end_date})
    best = 0
    running = 0
    prev: date | None = None
    for wk in in_range:
        if prev is not None and (wk - prev).days == 7:
            running += 1
        else:
            running = 1
        best = max(best, running)
        prev = wk
    return best


def _build_achievements_list(
    *,
    loyalty_tier: str | None,
    review_milestone: int,
    qualified_invites: int,
    attended_sessions: int,
) -> list[dict[str, Any]]:
    """Build non-financial recognitions from existing loyalty, contribution, and invitation tracks."""
    items: list[dict[str, Any]] = []
    if loyalty_tier and loyalty_tier in LOYALTY_TIER_LABELS:
        items.append({
            "kind": "loyalty",
            "code": f"tier-{loyalty_tier}",
            "label": LOYALTY_TIER_LABELS[loyalty_tier],
            "category": "Fidelización",
        })
    for threshold, label in REVIEW_MILESTONE_LABELS:
        if review_milestone >= threshold:
            items.append({
                "kind": "contribution",
                "code": f"reviews-{threshold}",
                "label": label,
                "category": "Contribución",
            })
            break
    reached_ref = [m for m in CLIENT_MILESTONE_DEFS if qualified_invites >= m["threshold"]]
    if reached_ref:
        top = reached_ref[-1]
        items.append({
            "kind": "referrals",
            "code": top["code"],
            "label": top["label"],
            "category": "Invitaciones",
        })
    for milestone in (100, 50, 25, 10):
        if attended_sessions >= milestone:
            items.append({
                "kind": "sessions_milestone",
                "code": f"sessions-{milestone}",
                "label": f"{milestone} sesiones completadas",
                "category": "Hito",
            })
            break
    return items


def build_social_profile_payload(
    *,
    profile: dict[str, Any],
    privacy: dict[str, bool],
    attended_bookings: list[dict[str, Any]],
    loyalty_tier: str | None,
    review_milestone: int,
    qualified_invites: int,
    viewer_can_see_stats: bool,
    connected_at: str | None = None,
    shared_groups: list[dict[str, Any]] | None = None,
    is_self_preview: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Build COA-51 social profile strictly enforcing privacy switches and unlock state.

    Anti-inference guarantees:
      - Never includes financial/operational data (balance_cents, payments, cancellations, no_shows, booking details).
      - If share_sessions is False and share_disciplines is True, discipline breakdown exposes only
        percentage shares (never raw session counts) so sessions cannot be reconstructed.
      - If share_sessions is False and share_consistency is True, weekly_activity exposes only
        active booleans (never per-week session counts).
      - If viewer_can_see_stats is False (0 successful invites viewing a friend), stats are locked
        and omitted completely from the payload.
    """
    current_time = now or datetime.now(timezone.utc)
    today = current_time.date()
    valid = _normalize_attended_bookings(attended_bookings)

    hidden_metrics = [
        metric
        for metric, key in (
            ("sessions", "share_sessions"),
            ("hours", "share_hours"),
            ("disciplines", "share_disciplines"),
            ("consistency", "share_consistency"),
            ("achievements", "share_achievements"),
        )
        if not privacy.get(key, False)
    ]

    if not viewer_can_see_stats and not is_self_preview:
        return {
            "user_id": profile["id"],
            "display_name": profile.get("display_name") or "Cliente CoachConnect",
            "avatar_url": profile.get("avatar_url"),
            "connected_at": connected_at,
            "is_self_preview": False,
            "stats_locked": True,
            "required_invites": UNLOCK_CONECTOR,
            "shared_metrics": {k: bool(privacy.get(k, False)) for k in PRIVACY_KEYS},
            "hidden_metrics": hidden_metrics,
            "sessions": None,
            "hours": None,
            "disciplines": None,
            "consistency": None,
            "achievements": None,
            "activity_series": [],
            "shared_groups": shared_groups or [],
        }

    total_sessions = len(valid)
    total_minutes = sum(b["duration_minutes"] for b in valid)
    total_hours = round(total_minutes / 60.0, 1)

    # Monthly series for the last 6 months (only metrics authorized by privacy!)
    month_buckets = _month_keys_last_n(current_time, 6)
    month_sessions: dict[str, int] = defaultdict(int)
    month_minutes: dict[str, int] = defaultdict(int)
    for b in valid:
        mk = f"{b['dt'].year:04d}-{b['dt'].month:02d}"
        month_sessions[mk] += 1
        month_minutes[mk] += b["duration_minutes"]

    activity_series: list[dict[str, Any]] = []
    if privacy["share_sessions"] or privacy["share_hours"]:
        for yr, _m, mk, label in month_buckets:
            point: dict[str, Any] = {"month_key": mk, "label": label, "year": yr}
            if privacy["share_sessions"]:
                point["sessions"] = month_sessions.get(mk, 0)
            if privacy["share_hours"]:
                point["hours"] = round(month_minutes.get(mk, 0) / 60.0, 1)
            activity_series.append(point)

    sessions_block: dict[str, Any] | None = None
    if privacy["share_sessions"]:
        cutoff_30d = current_time - timedelta(days=30)
        sessions_block = {
            "total": total_sessions,
            "last_30_days": sum(1 for b in valid if b["dt"] >= cutoff_30d),
        }

    hours_block: dict[str, Any] | None = None
    if privacy["share_hours"]:
        avg_minutes = round(total_minutes / total_sessions) if total_sessions else 0
        hours_block = {
            "total": total_hours,
            "avg_session_minutes": avg_minutes if privacy["share_sessions"] else None,
        }

    disciplines_block: list[dict[str, Any]] | None = None
    if privacy["share_disciplines"]:
        disc_counts: dict[str, dict[str, Any]] = {}
        for b in valid:
            entry = disc_counts.setdefault(
                b["category_name"],
                {"name": b["category_name"], "icon_key": b["category_icon"], "sessions": 0, "minutes": 0},
            )
            entry["sessions"] += 1
            entry["minutes"] += b["duration_minutes"]
        disciplines_block = []
        for entry in sorted(disc_counts.values(), key=lambda x: (-x["sessions"], x["name"])):
            share_pct = round((entry["sessions"] / total_sessions) * 100) if total_sessions else 0
            disciplines_block.append({
                "name": entry["name"],
                "icon_key": entry["icon_key"],
                "share_percent": share_pct,
                "sessions": entry["sessions"] if privacy["share_sessions"] else None,
                "hours": round(entry["minutes"] / 60.0, 1) if privacy["share_hours"] else None,
            })

    consistency_block: dict[str, Any] | None = None
    if privacy["share_consistency"]:
        streaks = _compute_weekly_streaks([b["day"] for b in valid], today)
        weekly_strip = [
            {
                "week_start": w["week_start"],
                "week_label": w["week_label"],
                "active": w["active"],
                "sessions": w["sessions"] if privacy["share_sessions"] else None,
            }
            for w in streaks["weekly_activity"]
        ]
        consistency_block = {
            "current_weeks": streaks["current_weeks"],
            "best_weeks": streaks["best_weeks"],
            "active_months_streak": streaks["active_months_streak"],
            "weekly_activity": weekly_strip,
        }

    achievements_block: list[dict[str, Any]] | None = None
    if privacy["share_achievements"]:
        achievements_block = _build_achievements_list(
            loyalty_tier=loyalty_tier,
            review_milestone=review_milestone,
            qualified_invites=qualified_invites,
            attended_sessions=total_sessions if privacy["share_sessions"] else 0,
        )

    result: dict[str, Any] = {
        "user_id": profile["id"],
        "display_name": profile.get("display_name") or "Cliente CoachConnect",
        "avatar_url": profile.get("avatar_url"),
        "connected_at": connected_at,
        "is_self_preview": is_self_preview,
        "stats_locked": False,
        "required_invites": None,
        "shared_metrics": {k: bool(privacy.get(k, False)) for k in PRIVACY_KEYS},
        "hidden_metrics": hidden_metrics,
        "sessions": sessions_block,
        "hours": hours_block,
        "disciplines": disciplines_block,
        "consistency": consistency_block,
        "achievements": achievements_block,
        "activity_series": activity_series,
        "shared_groups": shared_groups or [],
    }

    if is_self_preview:
        cutoff_30d = current_time - timedelta(days=30)
        avg_minutes = round(total_minutes / total_sessions) if total_sessions else 0
        full_series = [
            {
                "month_key": mk,
                "label": label,
                "year": yr,
                "sessions": month_sessions.get(mk, 0),
                "hours": round(month_minutes.get(mk, 0) / 60.0, 1),
            }
            for yr, _m, mk, label in month_buckets
        ]
        full_disc_counts: dict[str, dict[str, Any]] = {}
        for b in valid:
            entry = full_disc_counts.setdefault(
                b["category_name"],
                {"name": b["category_name"], "icon_key": b["category_icon"], "sessions": 0, "minutes": 0},
            )
            entry["sessions"] += 1
            entry["minutes"] += b["duration_minutes"]
        full_disciplines = [
            {
                "name": entry["name"],
                "icon_key": entry["icon_key"],
                "share_percent": round((entry["sessions"] / total_sessions) * 100) if total_sessions else 0,
                "sessions": entry["sessions"],
                "hours": round(entry["minutes"] / 60.0, 1),
            }
            for entry in sorted(full_disc_counts.values(), key=lambda x: (-x["sessions"], x["name"]))
        ]
        full_streaks = _compute_weekly_streaks([b["day"] for b in valid], today)
        result["preview_source"] = {
            "sessions": {
                "total": total_sessions,
                "last_30_days": sum(1 for b in valid if b["dt"] >= cutoff_30d),
            },
            "hours": {
                "total": total_hours,
                "avg_session_minutes": avg_minutes,
            },
            "disciplines": full_disciplines,
            "consistency": {
                "current_weeks": full_streaks["current_weeks"],
                "best_weeks": full_streaks["best_weeks"],
                "active_months_streak": full_streaks["active_months_streak"],
                "weekly_activity": [
                    {
                        "week_start": w["week_start"],
                        "week_label": w["week_label"],
                        "active": w["active"],
                        "sessions": w["sessions"],
                    }
                    for w in full_streaks["weekly_activity"]
                ],
            },
            "achievements_with_sessions": _build_achievements_list(
                loyalty_tier=loyalty_tier,
                review_milestone=review_milestone,
                qualified_invites=qualified_invites,
                attended_sessions=total_sessions,
            ),
            "achievements_without_sessions": _build_achievements_list(
                loyalty_tier=loyalty_tier,
                review_milestone=review_milestone,
                qualified_invites=qualified_invites,
                attended_sessions=0,
            ),
            "activity_series": full_series,
        }

    return result


def compute_comparison_payload(
    *,
    members: list[dict[str, Any]],
    bookings_by_user: dict[str, list[dict[str, Any]]],
    privacy_by_user: dict[str, dict[str, bool]],
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute privacy-safe comparisons where hidden metrics NEVER enter totals or averages."""
    current_time = now or datetime.now(timezone.utc)
    today = current_time.date()
    total_members = len(members)

    session_rows: list[dict[str, Any]] = []
    hours_rows: list[dict[str, Any]] = []
    consistency_rows: list[dict[str, Any]] = []
    discipline_member_presence: Counter[str] = Counter()
    discipline_icons: dict[str, str] = {}
    sharing_sessions = 0
    sharing_hours = 0
    sharing_disciplines = 0
    sharing_consistency = 0

    for member in members:
        uid = member["user_id"]
        priv = _normalize_privacy(privacy_by_user.get(uid))
        valid = _normalize_attended_bookings(bookings_by_user.get(uid, []))

        if priv["share_sessions"]:
            sharing_sessions += 1
            session_rows.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "shared": True,
                "value": len(valid),
            })
        else:
            session_rows.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "shared": False,
                "value": None,
            })

        if priv["share_hours"]:
            sharing_hours += 1
            hrs = round(sum(b["duration_minutes"] for b in valid) / 60.0, 1)
            hours_rows.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "shared": True,
                "value": hrs,
            })
        else:
            hours_rows.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "shared": False,
                "value": None,
            })

        if priv["share_disciplines"]:
            sharing_disciplines += 1
            seen_for_member: set[str] = set()
            for b in valid:
                cat = b["category_name"]
                seen_for_member.add(cat)
                discipline_icons.setdefault(cat, b["category_icon"])
            for cat in seen_for_member:
                discipline_member_presence[cat] += 1

        if priv["share_consistency"]:
            sharing_consistency += 1
            streaks = _compute_weekly_streaks([b["day"] for b in valid], today)
            consistency_rows.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "shared": True,
                "value": streaks["current_weeks"],
                "best_weeks": streaks["best_weeks"],
            })
        else:
            consistency_rows.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "shared": False,
                "value": None,
                "best_weeks": None,
            })

    session_vals = [r["value"] for r in session_rows if r["shared"] and r["value"] is not None]
    hours_vals = [r["value"] for r in hours_rows if r["shared"] and r["value"] is not None]
    consistency_vals = [r["value"] for r in consistency_rows if r["shared"] and r["value"] is not None]

    session_rows.sort(key=lambda r: (0 if r["shared"] else 1, -(r["value"] or 0), r["display_name"]))
    hours_rows.sort(key=lambda r: (0 if r["shared"] else 1, -(r["value"] or 0), r["display_name"]))
    consistency_rows.sort(key=lambda r: (0 if r["shared"] else 1, -(r["value"] or 0), r["display_name"]))

    disciplines_items = [
        {
            "name": name,
            "icon_key": discipline_icons.get(name, "dumbbell"),
            "members_count": count,
            "share_percent": round((count / sharing_disciplines) * 100) if sharing_disciplines else 0,
        }
        for name, count in sorted(discipline_member_presence.items(), key=lambda x: (-x[1], x[0]))
    ]

    return {
        "total_members": total_members,
        "sessions": {
            "sharing_count": sharing_sessions,
            "total": sum(session_vals),
            "average": round(sum(session_vals) / sharing_sessions, 1) if sharing_sessions else None,
            "rows": session_rows,
        },
        "hours": {
            "sharing_count": sharing_hours,
            "total": round(sum(hours_vals), 1),
            "average": round(sum(hours_vals) / sharing_hours, 1) if sharing_hours else None,
            "rows": hours_rows,
        },
        "disciplines": {
            "sharing_count": sharing_disciplines,
            "items": disciplines_items,
        },
        "consistency": {
            "sharing_count": sharing_consistency,
            "best_current_weeks": max(consistency_vals) if consistency_vals else None,
            "rows": consistency_rows,
        },
    }


def compute_challenge_progress(
    *,
    challenge: dict[str, Any],
    members: list[dict[str, Any]],
    bookings_by_user: dict[str, list[dict[str, Any]]],
    privacy_by_user: dict[str, dict[str, bool]],
    today: date | None = None,
) -> dict[str, Any]:
    """Compute team or individual challenge progress respecting privacy & member departures.

    - Privacy: metric='sessions' requires share_sessions; 'hours' requires share_hours;
      'streak_weeks' requires share_consistency. Non-sharing members NEVER enter totals.
    - Departures: members with status in ('left', 'removed') and left_at freeze at left_at.date()
      so sessions after departure do not count while prior progress stays intact.
    """
    current_day = today or datetime.now(timezone.utc).date()
    start_d = date.fromisoformat(str(challenge["start_date"])[:10])
    end_d = date.fromisoformat(str(challenge["end_date"])[:10])
    metric = challenge["metric"]
    mode = challenge["mode"]
    target = float(challenge["target_value"])

    privacy_field = {
        "sessions": "share_sessions",
        "hours": "share_hours",
        "streak_weeks": "share_consistency",
    }[metric]

    participants: list[dict[str, Any]] = []
    sharing_values: list[float] = []

    for member in members:
        status = member.get("status")
        if status not in {"active", "left", "removed"}:
            continue
        left_dt = _parse_iso(member.get("left_at"))
        effective_end = end_d
        if status in {"left", "removed"} and left_dt is not None:
            left_day = left_dt.date()
            if left_day < start_d:
                continue
            effective_end = min(end_d, left_day)

        uid = member["user_id"]
        priv = _normalize_privacy(privacy_by_user.get(uid))
        is_shared = bool(priv.get(privacy_field, False))

        if not is_shared:
            participants.append({
                "user_id": uid,
                "display_name": member["display_name"],
                "avatar_url": member.get("avatar_url"),
                "member_status": status,
                "frozen_at": left_dt.isoformat() if left_dt else None,
                "shared": False,
                "value": None,
                "progress_percent": None,
                "completed": False,
            })
            continue

        valid = [
            b for b in _normalize_attended_bookings(bookings_by_user.get(uid, []))
            if start_d <= b["day"] <= effective_end
        ]

        if metric == "sessions":
            val = float(len(valid))
        elif metric == "hours":
            val = round(sum(b["duration_minutes"] for b in valid) / 60.0, 1)
        else:
            val = float(_compute_range_streak_weeks([b["day"] for b in valid], start_d, effective_end))

        sharing_values.append(val)
        pct = min(100, round((val / target) * 100)) if target > 0 else 0
        participants.append({
            "user_id": uid,
            "display_name": member["display_name"],
            "avatar_url": member.get("avatar_url"),
            "member_status": status,
            "frozen_at": left_dt.isoformat() if left_dt else None,
            "shared": True,
            "value": int(val) if metric != "hours" else val,
            "progress_percent": pct,
            "completed": val >= target,
        })

    participants.sort(key=lambda p: (0 if p["shared"] else 1, -(p["value"] or 0), p["display_name"]))

    if mode == "team":
        if metric == "streak_weeks":
            team_current = max(sharing_values) if sharing_values else 0.0
        else:
            team_current = round(sum(sharing_values), 1)
        team_progress_percent = min(100, round((team_current / target) * 100)) if target > 0 else 0
    else:
        team_current = None
        team_progress_percent = None

    if current_day < start_d:
        timeline_state = "upcoming"
    elif current_day > end_d:
        timeline_state = "ended"
    else:
        timeline_state = "active"

    return {
        "id": challenge["id"],
        "group_id": challenge["group_id"],
        "title": challenge["title"],
        "mode": mode,
        "metric": metric,
        "target_value": int(target) if metric != "hours" and target.is_integer() else target,
        "start_date": start_d.isoformat(),
        "end_date": end_d.isoformat(),
        "timeline_state": timeline_state,
        "created_by": challenge["created_by"],
        "eligible_members_count": len(participants),
        "sharing_members_count": len(sharing_values),
        "team_current": (int(team_current) if metric != "hours" else team_current) if team_current is not None else None,
        "team_progress_percent": team_progress_percent,
        "participants": participants,
    }


def _collective_archetype(
    *,
    total_sessions: int | None,
    total_hours: float | None,
    best_streak: int | None,
    disciplines_count: int,
) -> tuple[str, str]:
    if (best_streak or 0) >= 6:
        return ("Grupo constante", f"Racha destacada de {best_streak} semanas activas.")
    if disciplines_count >= 3:
        return ("Equipo multideporte", f"{disciplines_count} disciplinas distintas en el periodo.")
    if (total_hours or 0) >= 20 or (total_sessions or 0) >= 15:
        return ("Ritmo sólido", f"{total_sessions or 0} sesiones compartidas en este periodo.")
    if (total_sessions or 0) > 0:
        return ("En marcha", "Actividad compartida registrada durante el periodo.")
    return ("Periodo listo", "Sin sesiones compartidas todavía en este rango de fechas.")


def compute_collective_wrapped(
    *,
    edition: dict[str, Any],
    group_name: str,
    members: list[dict[str, Any]],
    bookings_by_user: dict[str, list[dict[str, Any]]],
    privacy_by_user: dict[str, dict[str, bool]],
    generated_by_name: str,
) -> dict[str, Any]:
    """Compute a live, privacy-safe Collective Wrapped for a group period.

    Rules:
      - Every metric block aggregates ONLY active members who currently authorize that metric.
      - A member who authorizes a metric and has 0 sessions in the period counts as 0 inside that
        aggregate (and is included in sharing_count).
      - Hidden metrics are excluded from every total, average, monthly chart, and member row so
        they can never be deduced by subtraction.
    """
    start_d = date.fromisoformat(str(edition["period_start"])[:10])
    end_d = date.fromisoformat(str(edition["period_end"])[:10])
    active_members = [m for m in members if m.get("status") == "active"]
    total_members = len(active_members)

    sharing_sessions = 0
    sharing_hours = 0
    sharing_disciplines = 0
    sharing_consistency = 0

    total_sessions = 0
    total_minutes = 0
    monthly_sessions: dict[str, int] = defaultdict(int)
    discipline_presence: Counter[str] = Counter()
    discipline_icons: dict[str, str] = {}
    best_streak = 0
    active_streaks = 0
    member_rows: list[dict[str, Any]] = []

    for member in active_members:
        uid = member["user_id"]
        priv = _normalize_privacy(privacy_by_user.get(uid))
        valid = [
            b for b in _normalize_attended_bookings(bookings_by_user.get(uid, []))
            if start_d <= b["day"] <= end_d
        ]

        m_sessions: int | None = None
        if priv["share_sessions"]:
            sharing_sessions += 1
            m_sessions = len(valid)
            total_sessions += m_sessions
            for b in valid:
                mk = f"{b['dt'].year:04d}-{b['dt'].month:02d}"
                monthly_sessions[mk] += 1

        m_hours: float | None = None
        if priv["share_hours"]:
            sharing_hours += 1
            mins = sum(b["duration_minutes"] for b in valid)
            total_minutes += mins
            m_hours = round(mins / 60.0, 1)

        m_disciplines_count: int | None = None
        if priv["share_disciplines"]:
            sharing_disciplines += 1
            cats = {b["category_name"] for b in valid}
            m_disciplines_count = len(cats)
            for b in valid:
                discipline_icons.setdefault(b["category_name"], b["category_icon"])
            for cat in cats:
                discipline_presence[cat] += 1

        m_streak: int | None = None
        if priv["share_consistency"]:
            sharing_consistency += 1
            m_streak = _compute_range_streak_weeks([b["day"] for b in valid], start_d, end_d)
            best_streak = max(best_streak, m_streak)
            if m_streak > 0:
                active_streaks += 1

        member_rows.append({
            "user_id": uid,
            "display_name": member["display_name"],
            "avatar_url": member.get("avatar_url"),
            "sessions": m_sessions,
            "hours": m_hours,
            "disciplines_count": m_disciplines_count,
            "best_streak_weeks": m_streak,
        })

    # Monthly series across the period (only if at least one member shares sessions)
    monthly_series: list[dict[str, Any]] = []
    if sharing_sessions > 0:
        cur_y, cur_m = start_d.year, start_d.month
        while (cur_y, cur_m) <= (end_d.year, end_d.month):
            mk = f"{cur_y:04d}-{cur_m:02d}"
            monthly_series.append({
                "month_key": mk,
                "label": SPANISH_MONTHS_SHORT[cur_m - 1],
                "sessions": monthly_sessions.get(mk, 0),
            })
            cur_m += 1
            if cur_m > 12:
                cur_m = 1
                cur_y += 1

    disciplines_list = [
        {
            "name": name,
            "icon_key": discipline_icons.get(name, "dumbbell"),
            "members_count": count,
            "share_percent": round((count / sharing_disciplines) * 100) if sharing_disciplines else 0,
        }
        for name, count in sorted(discipline_presence.items(), key=lambda x: (-x[1], x[0]))
    ]

    total_hours = round(total_minutes / 60.0, 1) if sharing_hours > 0 else None
    archetype_title, archetype_summary = _collective_archetype(
        total_sessions=total_sessions if sharing_sessions > 0 else None,
        total_hours=total_hours,
        best_streak=best_streak if sharing_consistency > 0 else None,
        disciplines_count=len(disciplines_list),
    )

    return {
        "id": edition["id"],
        "group_id": edition["group_id"],
        "group_name": group_name,
        "period_label": edition["period_label"],
        "period_start": start_d.isoformat(),
        "period_end": end_d.isoformat(),
        "created_at": edition.get("created_at"),
        "generated_by": edition.get("generated_by"),
        "generated_by_name": generated_by_name,
        "total_members": total_members,
        "archetype": archetype_title,
        "headline": archetype_summary,
        "sessions_block": {
            "sharing_count": sharing_sessions,
            "total": total_sessions if sharing_sessions > 0 else None,
            "average": round(total_sessions / sharing_sessions, 1) if sharing_sessions > 0 else None,
            "monthly_series": monthly_series,
        },
        "hours_block": {
            "sharing_count": sharing_hours,
            "total": total_hours,
            "average": round(total_hours / sharing_hours, 1) if (sharing_hours > 0 and total_hours is not None) else None,
        },
        "disciplines_block": {
            "sharing_count": sharing_disciplines,
            "top_discipline": disciplines_list[0]["name"] if disciplines_list else None,
            "items": disciplines_list,
        },
        "consistency_block": {
            "sharing_count": sharing_consistency,
            "best_streak_weeks": best_streak if sharing_consistency > 0 else None,
            "active_streaks_count": active_streaks if sharing_consistency > 0 else None,
        },
        "members": member_rows,
    }


# --- DB service helpers ---

async def _count_client_qualified_invites(user_id: str, database: Any = None) -> int:
    db = database or default_db
    rows = await db.select(
        "referral_attributions",
        select="id,referrer_program,status",
        referrer_user_id=f"eq.{user_id}",
        status="eq.qualified",
    )
    return sum(1 for row in rows if (row.get("referrer_program") or "client") == "client")


async def ensure_friend_code(
    user_id: str,
    *,
    display_name: str | None = None,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    existing = await db.select("together_friend_codes", user_id=f"eq.{user_id}", limit="1")
    if existing:
        return existing[0]

    for _ in range(12):
        candidate = _generate_friend_code_candidate(display_name)
        clash = await db.select("together_friend_codes", select="user_id", code=f"eq.{candidate}", limit="1")
        if clash:
            continue
        try:
            return await db.insert("together_friend_codes", {"user_id": user_id, "code": candidate})
        except Exception:
            again = await db.select("together_friend_codes", user_id=f"eq.{user_id}", limit="1")
            if again:
                return again[0]
    raise HTTPException(500, "No se pudo generar tu código de amistad")


async def get_privacy_settings(user_id: str, *, database: Any = None) -> dict[str, bool]:
    db = database or default_db
    rows = await db.select("together_privacy_settings", user_id=f"eq.{user_id}", limit="1")
    return _normalize_privacy(rows[0] if rows else None)


async def update_privacy_settings(
    user_id: str,
    payload: TogetherPrivacyUpdate,
    *,
    database: Any = None,
) -> dict[str, bool]:
    db = database or default_db
    provided = {key: getattr(payload, key, None) for key in PRIVACY_KEYS}
    if all(val is not None for val in provided.values()):
        updated = {key: bool(val) for key, val in provided.items()}
    else:
        current = await get_privacy_settings(user_id, database=db)
        updated = dict(current)
        for key, val in provided.items():
            if val is not None:
                updated[key] = bool(val)
    now_iso = datetime.now(timezone.utc).isoformat()
    saved = await db.upsert(
        "together_privacy_settings",
        {"user_id": user_id, **updated, "updated_at": now_iso},
        "user_id",
    )
    return _normalize_privacy(saved)


async def _fetch_attended_bookings_for_users(
    user_ids: list[str],
    *,
    database: Any = None,
) -> dict[str, list[dict[str, Any]]]:
    db = database or default_db
    unique_ids = sorted({uid for uid in user_ids if uid})
    if not unique_ids:
        return {}
    rows = await db.select(
        "bookings",
        select="id,consumer_id,starts_at,ends_at,status,outcome_status,outcome_finalized_at,coach_services(duration_minutes,categories(name_es,icon_key))",
        consumer_id=f"in.({','.join(unique_ids)})",
        status="eq.completed",
    )
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        uid = row.get("consumer_id")
        if uid:
            grouped[uid].append(row)
    return grouped


async def _fetch_privacy_map(user_ids: list[str], *, database: Any = None) -> dict[str, dict[str, bool]]:
    db = database or default_db
    unique_ids = sorted({uid for uid in user_ids if uid})
    if not unique_ids:
        return {}
    rows = await db.select("together_privacy_settings", user_id=f"in.({','.join(unique_ids)})")
    by_user = {row["user_id"]: _normalize_privacy(row) for row in rows}
    return {uid: by_user.get(uid, dict(DEFAULT_PRIVACY)) for uid in unique_ids}


async def _get_friendship_row(user_a: str, user_b: str, *, database: Any = None) -> dict[str, Any] | None:
    db = database or default_db
    low, high = _canonical_pair(user_a, user_b)
    rows = await db.select(
        "together_friendships",
        user_low_id=f"eq.{low}",
        user_high_id=f"eq.{high}",
        limit="1",
    )
    return rows[0] if rows else None


async def _list_user_friendships(user_id: str, *, database: Any = None) -> list[dict[str, Any]]:
    db = database or default_db
    low_rows, high_rows = await asyncio.gather(
        db.select("together_friendships", user_low_id=f"eq.{user_id}"),
        db.select("together_friendships", user_high_id=f"eq.{user_id}"),
    )
    seen: dict[str, dict[str, Any]] = {}
    for row in (*low_rows, *high_rows):
        seen[row["id"]] = row
    return list(seen.values())


async def get_together_overview(
    user_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    current_time = now or datetime.now(timezone.utc)

    profile_rows, privacy, code_rows, friendships, my_memberships, outbound_refs, inbound_refs = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url", id=f"eq.{user_id}", limit="1"),
        get_privacy_settings(user_id, database=db),
        db.select("together_friend_codes", user_id=f"eq.{user_id}", limit="1"),
        _list_user_friendships(user_id, database=db),
        db.select("together_group_members", user_id=f"eq.{user_id}"),
        db.select("referral_attributions", select="invited_user_id,referrer_program,status,created_at", referrer_user_id=f"eq.{user_id}"),
        db.select("referral_attributions", select="referrer_user_id,status,created_at", invited_user_id=f"eq.{user_id}"),
    )
    my_profile = profile_rows[0] if profile_rows else {"id": user_id, "display_name": "Tú", "avatar_url": None}
    code_row = code_rows[0] if code_rows else await ensure_friend_code(user_id, display_name=my_profile.get("display_name"), database=db)
    qualified_invites = sum(
        1
        for row in outbound_refs
        if row.get("status") == "qualified" and (row.get("referrer_program") or "client") == "client"
    )
    unlocks = compute_together_unlocks(qualified_invites)

    accepted_pairs: list[tuple[dict[str, Any], str]] = []
    incoming_pairs: list[tuple[dict[str, Any], str]] = []
    outgoing_pairs: list[tuple[dict[str, Any], str]] = []
    known_friend_or_pending_ids: set[str] = {user_id}

    for row in friendships:
        other_id = row["user_high_id"] if row["user_low_id"] == user_id else row["user_low_id"]
        status = row.get("status")
        if status == "accepted":
            accepted_pairs.append((row, other_id))
            known_friend_or_pending_ids.add(other_id)
        elif status == "pending":
            known_friend_or_pending_ids.add(other_id)
            if row.get("requester_id") == user_id:
                outgoing_pairs.append((row, other_id))
            else:
                incoming_pairs.append((row, other_id))

    referral_peer_ids = sorted(
        {
            *(row["invited_user_id"] for row in outbound_refs if row.get("invited_user_id")),
            *(row["referrer_user_id"] for row in inbound_refs if row.get("referrer_user_id")),
        }
        - known_friend_or_pending_ids
    )

    active_group_ids = [m["group_id"] for m in my_memberships if m.get("status") == "active"]
    invited_group_rows = [m for m in my_memberships if m.get("status") == "invited"]
    invited_group_ids = [m["group_id"] for m in invited_group_rows]
    all_group_ids = sorted(set(active_group_ids + invited_group_ids))
    inviter_ids = [m["invited_by"] for m in invited_group_rows if m.get("invited_by")]

    friend_ids = [other_id for _, other_id in accepted_pairs]
    all_profile_ids = sorted(
        set(
            friend_ids
            + [other_id for _, other_id in incoming_pairs]
            + [other_id for _, other_id in outgoing_pairs]
            + referral_peer_ids
            + inviter_ids
        )
    )

    cohort_ids = [user_id, *friend_ids] if (unlocks["can_compare_friends"] and friend_ids) else []
    privacy_ids = cohort_ids if cohort_ids else friend_ids

    profiles_list, group_rows, group_member_rows, challenge_rows, wrapped_rows, privacy_map, bookings_by_user = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url", id=f"in.({','.join(all_profile_ids)})")
        if all_profile_ids
        else asyncio.sleep(0, result=[]),
        db.select("together_groups", id=f"in.({','.join(all_group_ids)})")
        if all_group_ids
        else asyncio.sleep(0, result=[]),
        db.select("together_group_members", group_id=f"in.({','.join(active_group_ids)})", status="eq.active")
        if active_group_ids
        else asyncio.sleep(0, result=[]),
        db.select("together_challenges", select="id,group_id,status", group_id=f"in.({','.join(active_group_ids)})", status="eq.active")
        if active_group_ids
        else asyncio.sleep(0, result=[]),
        db.select("together_wrapped_editions", select="id,group_id", group_id=f"in.({','.join(active_group_ids)})")
        if active_group_ids
        else asyncio.sleep(0, result=[]),
        _fetch_privacy_map(privacy_ids, database=db)
        if privacy_ids
        else asyncio.sleep(0, result={}),
        _fetch_attended_bookings_for_users(cohort_ids, database=db)
        if cohort_ids
        else asyncio.sleep(0, result={}),
    )

    profiles_by_id = {p["id"]: p for p in profiles_list}
    profiles_by_id[user_id] = my_profile

    today = current_time.date()
    friends_payload: list[dict[str, Any]] = []
    for row, other_id in accepted_pairs:
        prof = profiles_by_id.get(other_id, {"id": other_id, "display_name": "Amigo CoachConnect", "avatar_url": None})
        f_priv = _normalize_privacy(privacy_map.get(other_id))
        preview: dict[str, Any] = {
            "locked": not unlocks["can_compare_friends"],
            "sessions": None,
            "hours": None,
            "current_streak_weeks": None,
            "top_discipline": None,
            "shared_count": sum(1 for k in PRIVACY_KEYS if f_priv.get(k)),
        }
        if unlocks["can_compare_friends"]:
            valid = _normalize_attended_bookings(bookings_by_user.get(other_id, []))
            if f_priv["share_sessions"]:
                preview["sessions"] = len(valid)
            if f_priv["share_hours"]:
                preview["hours"] = round(sum(b["duration_minutes"] for b in valid) / 60.0, 1)
            if f_priv["share_consistency"]:
                preview["current_streak_weeks"] = _compute_weekly_streaks([b["day"] for b in valid], today)["current_weeks"]
            if f_priv["share_disciplines"] and valid:
                top_cat = Counter(b["category_name"] for b in valid).most_common(1)[0][0]
                preview["top_discipline"] = top_cat

        friends_payload.append({
            "friendship_id": row["id"],
            "user_id": other_id,
            "display_name": prof.get("display_name") or "Amigo CoachConnect",
            "avatar_url": prof.get("avatar_url"),
            "connected_at": row.get("responded_at") or row.get("created_at"),
            "preview": preview,
        })
    friends_payload.sort(key=lambda item: item["display_name"].lower())

    friend_comparison: dict[str, Any] | None = None
    if unlocks["can_compare_friends"] and friends_payload:
        comp_members = [
            {"user_id": user_id, "display_name": my_profile.get("display_name") or "Tú", "avatar_url": my_profile.get("avatar_url")},
            *[
                {"user_id": f["user_id"], "display_name": f["display_name"], "avatar_url": f["avatar_url"]}
                for f in friends_payload
            ],
        ]
        friend_comparison = compute_comparison_payload(
            members=comp_members,
            bookings_by_user=bookings_by_user,
            privacy_by_user=privacy_map,
            now=current_time,
        )

    incoming_payload = [
        {
            "friendship_id": row["id"],
            "user_id": other_id,
            "display_name": profiles_by_id.get(other_id, {}).get("display_name") or "Usuario CoachConnect",
            "avatar_url": profiles_by_id.get(other_id, {}).get("avatar_url"),
            "created_at": row.get("created_at"),
        }
        for row, other_id in incoming_pairs
    ]

    outgoing_payload = [
        {
            "friendship_id": row["id"],
            "user_id": other_id,
            "display_name": profiles_by_id.get(other_id, {}).get("display_name") or "Usuario CoachConnect",
            "avatar_url": profiles_by_id.get(other_id, {}).get("avatar_url"),
            "created_at": row.get("created_at"),
        }
        for row, other_id in outgoing_pairs
    ]

    invited_suggestions = [
        {
            "user_id": peer_id,
            "display_name": profiles_by_id.get(peer_id, {}).get("display_name") or "Persona invitada",
            "avatar_url": profiles_by_id.get(peer_id, {}).get("avatar_url"),
        }
        for peer_id in referral_peer_ids
        if peer_id in profiles_by_id
    ]

    groups_by_id = {g["id"]: g for g in group_rows}
    membership_by_group = {m["group_id"]: m for m in my_memberships}
    member_counts = Counter(m["group_id"] for m in group_member_rows)
    challenge_counts = Counter(c["group_id"] for c in challenge_rows)
    wrapped_counts = Counter(w["group_id"] for w in wrapped_rows)

    groups_payload = [
        {
            "id": gid,
            "name": groups_by_id[gid]["name"],
            "description": groups_by_id[gid].get("description") or "",
            "role": membership_by_group[gid].get("role", "member"),
            "member_count": member_counts.get(gid, 1),
            "active_challenges_count": challenge_counts.get(gid, 0),
            "wrapped_count": wrapped_counts.get(gid, 0),
            "created_at": groups_by_id[gid].get("created_at"),
        }
        for gid in active_group_ids
        if gid in groups_by_id
    ]
    groups_payload.sort(key=lambda g: g["name"].lower())

    group_invitations_payload = [
        {
            "group_id": m["group_id"],
            "group_name": groups_by_id.get(m["group_id"], {}).get("name") or "Grupo privado",
            "description": groups_by_id.get(m["group_id"], {}).get("description") or "",
            "invited_by_name": profiles_by_id.get(m.get("invited_by") or "", {}).get("display_name") or "Un amigo",
            "created_at": m.get("created_at"),
        }
        for m in invited_group_rows
        if m["group_id"] in groups_by_id
    ]

    return {
        "friend_code": code_row["code"],
        "unlocks": unlocks,
        "privacy": privacy,
        "friends": friends_payload,
        "incoming_requests": incoming_payload,
        "outgoing_requests": outgoing_payload,
        "invited_suggestions": invited_suggestions,
        "friend_comparison": friend_comparison,
        "groups": groups_payload,
        "group_invitations": group_invitations_payload,
    }


async def send_friend_request(
    user_id: str,
    payload: FriendRequestCreate,
    *,
    database: Any = None,
) -> dict[str, Any]:
    """Send a private friend request by code/link or to a referral peer.

    Never creates or modifies referral attributions, rewards, or counters.
    """
    db = database or default_db
    target_id: str | None = None

    if payload.code_or_link and payload.code_or_link.strip():
        code = extract_friend_code(payload.code_or_link)
        rows = await db.select("together_friend_codes", select="user_id,code", code=f"eq.{code}", limit="1")
        if not rows:
            raise HTTPException(404, "No encontramos ningún código de amistad con ese valor")
        target_id = rows[0]["user_id"]
    elif payload.target_user_id is not None:
        candidate = str(payload.target_user_id)
        # Allow direct target_user_id only for people already linked via invitations (no public directory!)
        out_ref, in_ref = await asyncio.gather(
            db.select("referral_attributions", select="id", referrer_user_id=f"eq.{user_id}", invited_user_id=f"eq.{candidate}", limit="1"),
            db.select("referral_attributions", select="id", referrer_user_id=f"eq.{candidate}", invited_user_id=f"eq.{user_id}", limit="1"),
        )
        if not out_ref and not in_ref:
            raise HTTPException(403, "Usa el código o enlace de amistad de esa persona para conectar")
        target_id = candidate
    else:
        raise HTTPException(422, "Indica un código o enlace de amistad")

    if target_id == user_id:
        raise HTTPException(409, "No puedes enviarte una solicitud de amistad a ti mismo")

    existing = await _get_friendship_row(user_id, target_id, database=db)
    now_iso = datetime.now(timezone.utc).isoformat()
    low, high = _canonical_pair(user_id, target_id)

    if existing:
        status = existing.get("status")
        if status == "accepted":
            raise HTTPException(409, "Ya sois amigos en Together")
        if status == "pending":
            if existing.get("requester_id") == user_id:
                raise HTTPException(409, "Ya enviaste una solicitud pendiente a esta persona")
            # Crossed request: auto-accept? Better: keep explicit acceptance so both parties accept intentionally.
            raise HTTPException(409, "Esta persona ya te ha enviado una solicitud. Acéptala desde tus solicitudes pendientes.")
        updated = await db.update(
            "together_friendships",
            {
                "requester_id": user_id,
                "status": "pending",
                "responded_at": None,
                "updated_at": now_iso,
            },
            id=f"eq.{existing['id']}",
        )
        return updated[0] if updated else existing

    return await db.insert(
        "together_friendships",
        {
            "user_low_id": low,
            "user_high_id": high,
            "requester_id": user_id,
            "status": "pending",
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    )


async def respond_friend_request(
    user_id: str,
    friendship_id: str,
    action: Literal["accept", "reject", "cancel"],
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    rows = await db.select("together_friendships", id=f"eq.{friendship_id}", limit="1")
    if not rows:
        raise HTTPException(404, "Solicitud de amistad no encontrada")
    row = rows[0]
    if user_id not in {row["user_low_id"], row["user_high_id"]}:
        raise HTTPException(403, "No puedes gestionar esta solicitud")
    if row.get("status") != "pending":
        raise HTTPException(409, "Esta solicitud ya no está pendiente")

    now_iso = datetime.now(timezone.utc).isoformat()
    if action == "cancel":
        if row.get("requester_id") != user_id:
            raise HTTPException(403, "Solo quien envió la solicitud puede cancelarla")
        next_status = "revoked"
    else:
        if row.get("requester_id") == user_id:
            raise HTTPException(403, "La otra persona debe aceptar o rechazar la solicitud")
        next_status = "accepted" if action == "accept" else "rejected"

    updated = await db.update(
        "together_friendships",
        {"status": next_status, "responded_at": now_iso, "updated_at": now_iso},
        id=f"eq.{friendship_id}",
    )
    return updated[0] if updated else {**row, "status": next_status}


async def revoke_friendship(
    user_id: str,
    friendship_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    rows = await db.select("together_friendships", id=f"eq.{friendship_id}", limit="1")
    if not rows:
        raise HTTPException(404, "Conexión no encontrada")
    row = rows[0]
    if user_id not in {row["user_low_id"], row["user_high_id"]}:
        raise HTTPException(403, "No puedes eliminar esta conexión")
    if row.get("status") != "accepted":
        raise HTTPException(409, "Esta conexión ya no está activa")

    now_iso = datetime.now(timezone.utc).isoformat()
    updated = await db.update(
        "together_friendships",
        {"status": "revoked", "updated_at": now_iso},
        id=f"eq.{friendship_id}",
    )
    return updated[0] if updated else {**row, "status": "revoked"}


async def get_social_profile(
    viewer_id: str,
    target_user_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Open a friend's social profile (or self preview).

    Enforces:
      - Accepted friendship required when viewer_id != target_user_id.
        Sharing a group without accepted friendship returns 403.
      - Respects target's privacy switches and viewer's COA-10 unlock (Conector >= 1).
      - Excludes all operational/financial data.
    """
    db = database or default_db
    is_self = viewer_id == target_user_id
    connected_at: str | None = None

    if not is_self:
        friendship = await _get_friendship_row(viewer_id, target_user_id, database=db)
        if not friendship or friendship.get("status") != "accepted":
            raise HTTPException(403, "Solo los amigos con una conexión aceptada pueden abrir este perfil social")
        connected_at = friendship.get("responded_at") or friendship.get("created_at")

    profiles, privacy, viewer_invites, target_invites, reward_rows, bookings_map = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url", id=f"eq.{target_user_id}", limit="1"),
        get_privacy_settings(target_user_id, database=db),
        _count_client_qualified_invites(viewer_id, database=db) if not is_self else asyncio.sleep(0, result=UNLOCK_CONECTOR),
        _count_client_qualified_invites(target_user_id, database=db),
        db.select("client_rewards", select="tier,qualifying_review_count,attended_sessions", consumer_id=f"eq.{target_user_id}", limit="1"),
        _fetch_attended_bookings_for_users([target_user_id], database=db),
    )
    if not profiles:
        raise HTTPException(404, "Perfil no encontrado")

    shared_groups: list[dict[str, Any]] = []
    if not is_self:
        my_m, friend_m = await asyncio.gather(
            db.select("together_group_members", select="group_id", user_id=f"eq.{viewer_id}", status="eq.active"),
            db.select("together_group_members", select="group_id", user_id=f"eq.{target_user_id}", status="eq.active"),
        )
        common_ids = sorted({m["group_id"] for m in my_m} & {m["group_id"] for m in friend_m})
        if common_ids:
            g_rows, c_rows, w_rows = await asyncio.gather(
                db.select("together_groups", select="id,name", id=f"in.({','.join(common_ids)})"),
                db.select("together_challenges", select="id,group_id,title,status", group_id=f"in.({','.join(common_ids)})", status="eq.active"),
                db.select("together_wrapped_editions", select="id,group_id,period_label", group_id=f"in.({','.join(common_ids)})"),
            )
            challenges_by_group: dict[str, list[str]] = defaultdict(list)
            for c in c_rows:
                challenges_by_group[c["group_id"]].append(c["title"])
            wrappeds_by_group: dict[str, list[str]] = defaultdict(list)
            for w in w_rows:
                wrappeds_by_group[w["group_id"]].append(w["period_label"])
            shared_groups = [
                {
                    "id": g["id"],
                    "name": g["name"],
                    "active_challenges": challenges_by_group.get(g["id"], []),
                    "wrapped_labels": wrappeds_by_group.get(g["id"], []),
                }
                for g in g_rows
            ]

    reward = reward_rows[0] if reward_rows else {}
    return build_social_profile_payload(
        profile=profiles[0],
        privacy=privacy,
        attended_bookings=bookings_map.get(target_user_id, []),
        loyalty_tier=reward.get("tier"),
        review_milestone=int(reward.get("qualifying_review_count") or 0),
        qualified_invites=target_invites,
        viewer_can_see_stats=is_self or (viewer_invites >= UNLOCK_CONECTOR),
        connected_at=connected_at,
        shared_groups=shared_groups,
        is_self_preview=is_self,
        now=now,
    )


# --- Groups, Challenges & Collective Wrapped services ---

async def _require_active_group_member(
    user_id: str,
    group_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    rows = await db.select(
        "together_group_members",
        group_id=f"eq.{group_id}",
        user_id=f"eq.{user_id}",
        status="eq.active",
        limit="1",
    )
    if not rows:
        raise HTTPException(403, "No perteneces a este grupo privado")
    return rows[0]


async def _accepted_friend_ids(user_id: str, *, database: Any = None) -> set[str]:
    rows = await _list_user_friendships(user_id, database=database)
    ids: set[str] = set()
    for row in rows:
        if row.get("status") != "accepted":
            continue
        ids.add(row["user_high_id"] if row["user_low_id"] == user_id else row["user_low_id"])
    return ids


async def create_together_group(
    user_id: str,
    payload: TogetherGroupCreate,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "El nombre del grupo debe tener al menos 2 caracteres")

    requested_friend_ids = list(dict.fromkeys(str(fid) for fid in payload.friend_ids if str(fid) != user_id))
    qualified_invites, my_friends = await asyncio.gather(
        _count_client_qualified_invites(user_id, database=db),
        _accepted_friend_ids(user_id, database=db) if requested_friend_ids else asyncio.sleep(0, result=set()),
    )
    if qualified_invites < UNLOCK_CONECTOR:
        raise HTTPException(
            403,
            "Necesitas alcanzar el nivel Conector (1 invitación completada) para crear grupos privados",
        )
    if requested_friend_ids:
        invalid = [fid for fid in requested_friend_ids if fid not in my_friends]
        if invalid:
            raise HTTPException(403, "Solo puedes invitar a personas que ya sean tus amigas en Together")

    now_iso = datetime.now(timezone.utc).isoformat()
    group = await db.insert(
        "together_groups",
        {
            "name": name,
            "description": payload.description.strip(),
            "created_by": user_id,
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    )
    member_inserts = [
        db.insert(
            "together_group_members",
            {
                "group_id": group["id"],
                "user_id": user_id,
                "invited_by": user_id,
                "role": "owner",
                "status": "active",
                "joined_at": now_iso,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        ),
        *[
            db.insert(
                "together_group_members",
                {
                    "group_id": group["id"],
                    "user_id": fid,
                    "invited_by": user_id,
                    "role": "member",
                    "status": "invited",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            for fid in requested_friend_ids
        ],
    ]
    await asyncio.gather(*member_inserts)
    detail = await get_together_group_detail(user_id, group["id"], database=db)
    return {**group, "detail": detail}


async def invite_group_friends(
    user_id: str,
    group_id: str,
    payload: TogetherGroupInvite,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    await _require_active_group_member(user_id, group_id, database=db)
    my_friends = await _accepted_friend_ids(user_id, database=db)
    friend_ids = list(dict.fromkeys(str(fid) for fid in payload.friend_ids if str(fid) != user_id))
    if not friend_ids:
        raise HTTPException(422, "Selecciona al menos un amigo para invitar")
    if any(fid not in my_friends for fid in friend_ids):
        raise HTTPException(403, "Solo puedes invitar a amigos con una conexión aceptada")

    existing_rows = await db.select("together_group_members", group_id=f"eq.{group_id}")
    existing_by_user = {row["user_id"]: row for row in existing_rows}
    now_iso = datetime.now(timezone.utc).isoformat()
    invited_count = 0

    for fid in friend_ids:
        existing = existing_by_user.get(fid)
        if existing:
            if existing.get("status") in {"active", "invited"}:
                continue
            await db.update(
                "together_group_members",
                {"status": "invited", "invited_by": user_id, "left_at": None, "updated_at": now_iso},
                id=f"eq.{existing['id']}",
            )
            invited_count += 1
        else:
            await db.insert(
                "together_group_members",
                {
                    "group_id": group_id,
                    "user_id": fid,
                    "invited_by": user_id,
                    "role": "member",
                    "status": "invited",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            invited_count += 1
    return {"invited_count": invited_count}


async def respond_group_invitation(
    user_id: str,
    group_id: str,
    action: Literal["accept", "decline"],
    *,
    database: Any = None,
) -> dict[str, Any]:
    """Allow any user (including 0 successful invites) to accept or decline a private group invite."""
    db = database or default_db
    rows = await db.select(
        "together_group_members",
        group_id=f"eq.{group_id}",
        user_id=f"eq.{user_id}",
        limit="1",
    )
    if not rows or rows[0].get("status") != "invited":
        raise HTTPException(404, "No tienes una invitación pendiente para este grupo")
    now_iso = datetime.now(timezone.utc).isoformat()
    patch = (
        {"status": "active", "joined_at": now_iso, "left_at": None, "updated_at": now_iso}
        if action == "accept"
        else {"status": "declined", "updated_at": now_iso}
    )
    updated = await db.update("together_group_members", patch, id=f"eq.{rows[0]['id']}")
    return updated[0] if updated else {**rows[0], **patch}


async def leave_together_group(
    user_id: str,
    group_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    """Leave a group, freezing challenge participation at left_at without deleting history."""
    db = database or default_db
    membership = await _require_active_group_member(user_id, group_id, database=db)
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.update(
        "together_group_members",
        {"status": "left", "left_at": now_iso, "updated_at": now_iso},
        id=f"eq.{membership['id']}",
    )
    if membership.get("role") == "owner":
        others = await db.select(
            "together_group_members",
            group_id=f"eq.{group_id}",
            status="eq.active",
            order="joined_at.asc",
            limit="1",
        )
        if others:
            await db.update(
                "together_group_members",
                {"role": "owner", "updated_at": now_iso},
                id=f"eq.{others[0]['id']}",
            )
    return {"left": True, "group_id": group_id}


async def get_together_group_detail(
    user_id: str,
    group_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    current_time = now or datetime.now(timezone.utc)

    groups, all_members, challenges, wrapped_editions, my_friend_ids, qualified_invites = await asyncio.gather(
        db.select("together_groups", id=f"eq.{group_id}", limit="1"),
        db.select("together_group_members", group_id=f"eq.{group_id}"),
        db.select("together_challenges", group_id=f"eq.{group_id}", status="eq.active", order="created_at.desc"),
        db.select("together_wrapped_editions", group_id=f"eq.{group_id}", order="created_at.desc"),
        _accepted_friend_ids(user_id, database=db),
        _count_client_qualified_invites(user_id, database=db),
    )
    my_membership = next(
        (m for m in all_members if m.get("user_id") == user_id and m.get("status") == "active"),
        None,
    )
    if not my_membership:
        raise HTTPException(403, "No perteneces a este grupo privado")
    if not groups:
        raise HTTPException(404, "Grupo no encontrado")
    group = groups[0]

    member_user_ids = sorted({m["user_id"] for m in all_members if m.get("status") in {"active", "invited", "left", "removed"}})
    generator_ids = [w["generated_by"] for w in wrapped_editions if w.get("generated_by")]
    invitable_friend_ids = sorted(
        my_friend_ids - {m["user_id"] for m in all_members if m.get("status") in {"active", "invited"}}
    )
    all_profile_ids = sorted(set(member_user_ids + generator_ids + invitable_friend_ids))

    profiles, privacy_map, bookings_by_user = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url", id=f"in.({','.join(all_profile_ids)})")
        if all_profile_ids
        else asyncio.sleep(0, result=[]),
        _fetch_privacy_map(member_user_ids, database=db),
        _fetch_attended_bookings_for_users(member_user_ids, database=db),
    )
    profiles_by_id = {p["id"]: p for p in profiles}

    enriched_members: list[dict[str, Any]] = []
    for m in all_members:
        uid = m["user_id"]
        prof = profiles_by_id.get(uid, {"id": uid, "display_name": "Miembro", "avatar_url": None})
        priv = _normalize_privacy(privacy_map.get(uid))
        enriched_members.append({
            "user_id": uid,
            "display_name": prof.get("display_name") or "Miembro",
            "avatar_url": prof.get("avatar_url"),
            "role": m.get("role", "member"),
            "status": m.get("status"),
            "joined_at": m.get("joined_at"),
            "left_at": m.get("left_at"),
            "is_me": uid == user_id,
            "is_friend": uid in my_friend_ids,
            "shared_metrics": priv,
        })

    active_members = [m for m in enriched_members if m["status"] == "active"]
    invited_members = [m for m in enriched_members if m["status"] == "invited"]

    comparison = compute_comparison_payload(
        members=active_members,
        bookings_by_user=bookings_by_user,
        privacy_by_user=privacy_map,
        now=current_time,
    )

    challenges_payload = [
        compute_challenge_progress(
            challenge=ch,
            members=enriched_members,
            bookings_by_user=bookings_by_user,
            privacy_by_user=privacy_map,
            today=current_time.date(),
        )
        for ch in challenges
    ]

    wrappeds_payload = [
        compute_collective_wrapped(
            edition=ed,
            group_name=group["name"],
            members=active_members,
            bookings_by_user=bookings_by_user,
            privacy_by_user=privacy_map,
            generated_by_name=profiles_by_id.get(ed.get("generated_by") or "", {}).get("display_name") or "Miembro",
        )
        for ed in wrapped_editions
    ]

    invitable_friends = [
        {
            "user_id": fid,
            "display_name": profiles_by_id.get(fid, {}).get("display_name") or "Amigo",
            "avatar_url": profiles_by_id.get(fid, {}).get("avatar_url"),
        }
        for fid in invitable_friend_ids
        if fid in profiles_by_id
    ]

    return {
        "group": {
            "id": group["id"],
            "name": group["name"],
            "description": group.get("description") or "",
            "created_by": group["created_by"],
            "created_at": group.get("created_at"),
            "my_role": my_membership.get("role", "member"),
        },
        "unlocks": compute_together_unlocks(qualified_invites),
        "members": active_members,
        "invited_members": invited_members,
        "invitable_friends": invitable_friends,
        "comparison": comparison,
        "challenges": challenges_payload,
        "wrapped_editions": wrappeds_payload,
    }


async def create_together_challenge(
    user_id: str,
    group_id: str,
    payload: TogetherChallengeCreate,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    await _require_active_group_member(user_id, group_id, database=db)
    qualified_invites = await _count_client_qualified_invites(user_id, database=db)
    if qualified_invites < UNLOCK_COMPANERO:
        raise HTTPException(
            403,
            "Necesitas alcanzar el nivel Compañero (3 invitaciones completadas) para crear objetivos o retos",
        )
    if payload.end_date < payload.start_date:
        raise HTTPException(422, "La fecha de fin debe ser igual o posterior a la de inicio")
    if (payload.end_date - payload.start_date).days > MAX_CHALLENGE_DAYS:
        raise HTTPException(422, f"La duración máxima de un objetivo o reto es de {MAX_CHALLENGE_DAYS} días")

    now_iso = datetime.now(timezone.utc).isoformat()
    return await db.insert(
        "together_challenges",
        {
            "group_id": group_id,
            "created_by": user_id,
            "title": payload.title.strip(),
            "mode": payload.mode,
            "metric": payload.metric,
            "target_value": round(float(payload.target_value), 1),
            "start_date": payload.start_date.isoformat(),
            "end_date": payload.end_date.isoformat(),
            "status": "active",
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    )


async def archive_together_challenge(
    user_id: str,
    group_id: str,
    challenge_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    membership = await _require_active_group_member(user_id, group_id, database=db)
    rows = await db.select("together_challenges", id=f"eq.{challenge_id}", group_id=f"eq.{group_id}", limit="1")
    if not rows:
        raise HTTPException(404, "Reto no encontrado")
    ch = rows[0]
    if ch["created_by"] != user_id and membership.get("role") != "owner":
        raise HTTPException(403, "Solo quien creó el reto o quien administra el grupo puede archivarlo")
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.update("together_challenges", {"status": "archived", "updated_at": now_iso}, id=f"eq.{challenge_id}")
    return {"archived": True, "id": challenge_id}


async def generate_group_wrapped(
    user_id: str,
    group_id: str,
    payload: TogetherWrappedGenerate,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    await _require_active_group_member(user_id, group_id, database=db)
    qualified_invites = await _count_client_qualified_invites(user_id, database=db)
    if qualified_invites < UNLOCK_IMPULSOR:
        raise HTTPException(
            403,
            "Necesitas alcanzar el nivel Impulsor (10 invitaciones completadas) para generar el Wrapped colectivo",
        )
    if payload.period_end < payload.period_start:
        raise HTTPException(422, "La fecha de fin debe ser igual o posterior a la de inicio")
    if (payload.period_end - payload.period_start).days > MAX_WRAPPED_DAYS:
        raise HTTPException(422, "El periodo del Wrapped colectivo no puede superar 1 año")

    now_iso = datetime.now(timezone.utc).isoformat()
    edition = await db.insert(
        "together_wrapped_editions",
        {
            "group_id": group_id,
            "generated_by": user_id,
            "period_label": payload.period_label.strip(),
            "period_start": payload.period_start.isoformat(),
            "period_end": payload.period_end.isoformat(),
            "created_at": now_iso,
        },
    )
    detail = await get_together_group_detail(user_id, group_id, database=db)
    matched = next((w for w in detail["wrapped_editions"] if w["id"] == edition["id"]), None)
    return matched or edition


# --- FastAPI routes ---

@router.get("/overview")
async def together_overview_route(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await get_together_overview(user.id, database=default_db)


@router.get("/privacy")
async def together_privacy_get_route(user: AuthUser = Depends(current_user)) -> dict[str, bool]:
    return await get_privacy_settings(user.id, database=default_db)


@router.put("/privacy")
async def together_privacy_put_route(
    payload: TogetherPrivacyUpdate,
    user: AuthUser = Depends(current_user),
) -> dict[str, bool]:
    return await update_privacy_settings(user.id, payload, database=default_db)


@router.get("/me/social-preview")
async def together_self_social_preview_route(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await get_social_profile(user.id, user.id, database=default_db)


@router.post("/friend-requests")
async def together_send_friend_request_route(
    payload: FriendRequestCreate,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await send_friend_request(user.id, payload, database=default_db)


@router.post("/friend-requests/{friendship_id}/respond")
async def together_respond_friend_request_route(
    friendship_id: UUID,
    payload: FriendRequestRespond,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await respond_friend_request(user.id, str(friendship_id), payload.action, database=default_db)


@router.delete("/friends/{friendship_id}")
async def together_revoke_friendship_route(
    friendship_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await revoke_friendship(user.id, str(friendship_id), database=default_db)


@router.get("/friends/{friend_user_id}/profile")
async def together_friend_profile_route(
    friend_user_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await get_social_profile(user.id, str(friend_user_id), database=default_db)


@router.post("/groups")
async def together_create_group_route(
    payload: TogetherGroupCreate,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await create_together_group(user.id, payload, database=default_db)


@router.get("/groups/{group_id}")
async def together_group_detail_route(
    group_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await get_together_group_detail(user.id, str(group_id), database=default_db)


@router.post("/groups/{group_id}/invite")
async def together_group_invite_route(
    group_id: UUID,
    payload: TogetherGroupInvite,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await invite_group_friends(user.id, str(group_id), payload, database=default_db)


@router.post("/groups/{group_id}/invitation/respond")
async def together_group_invite_respond_route(
    group_id: UUID,
    payload: TogetherGroupInviteRespond,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await respond_group_invitation(user.id, str(group_id), payload.action, database=default_db)


@router.post("/groups/{group_id}/leave")
async def together_group_leave_route(
    group_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await leave_together_group(user.id, str(group_id), database=default_db)


@router.post("/groups/{group_id}/challenges")
async def together_create_challenge_route(
    group_id: UUID,
    payload: TogetherChallengeCreate,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await create_together_challenge(user.id, str(group_id), payload, database=default_db)


@router.delete("/groups/{group_id}/challenges/{challenge_id}")
async def together_archive_challenge_route(
    group_id: UUID,
    challenge_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await archive_together_challenge(user.id, str(group_id), str(challenge_id), database=default_db)


@router.post("/groups/{group_id}/wrapped")
async def together_generate_wrapped_route(
    group_id: UUID,
    payload: TogetherWrappedGenerate,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await generate_group_wrapped(user.id, str(group_id), payload, database=default_db)
