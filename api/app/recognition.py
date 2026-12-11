from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import logging
from statistics import median
from typing import Any

from fastapi import HTTPException

from .communications import publish_event
from .services import db

logger = logging.getLogger(__name__)

TIER_ORDER: tuple[str, ...] = ("verified", "destacado_s", "destacado_ss", "destacado_sss")
TIER_INDEX: dict[str, int] = {tier: idx for idx, tier in enumerate(TIER_ORDER)}
TIER_LABELS: dict[str, str] = {
    "verified": "Verificado",
    "destacado_s": "Destacado S",
    "destacado_ss": "Destacado SS",
    "destacado_sss": "Destacado SSS",
}
ATTENDED_OUTCOMES = {"attended", "attended_with_issues", "assumed_attended"}
GOOD_OUTCOMES = {"attended", "assumed_attended"}
SESSION_MILESTONES: tuple[tuple[int, str, str], ...] = (
    (10, "10 sesiones", "award"),
    (25, "25 sesiones", "medal"),
    (50, "50 sesiones", "trophy"),
    (100, "100 sesiones", "crown"),
)
SENIORITY_MILESTONES: tuple[tuple[int, str, str], ...] = (
    (180, "6 meses", "calendar"),
    (365, "1 año", "ribbon"),
    (730, "2 años", "gem"),
    (1095, "3 años", "crown"),
)
COMMUNITY_MILESTONES: tuple[tuple[str, str, str, str], ...] = (
    ("first-review", "Primera reseña", "star", "Primera valoración publicada por un cliente."),
    ("reviewers-5", "5 clientes", "sparkles", "5 clientes distintos han valorado tus sesiones."),
    ("reviewers-25", "25 clientes", "graduation-cap", "25 clientes distintos han valorado tus sesiones."),
    ("loyal-clients-3", "Clientes fieles", "handshake", "Al menos 3 clientes han repetido sesión contigo."),
)

DEFAULT_RECOGNITION_SETTINGS: dict[str, Any] = {
    "id": 1,
    "base_fee_bps": 1500,
    "destacado_s_fee_bps": 1300,
    "destacado_ss_fee_bps": 1200,
    "destacado_sss_fee_bps": 1000,
    "min_fee_floor_bps": 800,
    "evaluation_window_days": 90,
    "grace_period_days": 30,
    "ss_consecutive_months": 3,
    "sss_consecutive_months": 6,
    "min_sessions_90d": 8,
    "min_rating_90d": 4.70,
    "min_unique_reviewers_90d": 3,
    "min_reliability_percent": 95.0,
    "max_median_response_minutes": 720,
    "rising_star_window_days": 60,
    "rising_star_max_sessions": 10,
    "rising_star_min_good_sessions": 2,
    "rising_star_min_rating": 4.50,
    "featured_badge_icon": "award",
    "rising_star_icon": "sprout",
    "pioneer_icon": "compass",
    "rank_s_icon": "rank-s",
    "rank_ss_icon": "rank-ss",
    "rank_sss_icon": "rank-sss",
}

DEFAULT_DISTINCTION_TYPES: tuple[dict[str, Any], ...] = (
    {
        "code": "pionero",
        "label": "Pionero",
        "description": "Primeros entrenadores invitados a lanzar CoachConnect.",
        "icon_key": "compass",
        "custom_fees_enabled": True,
        "base_fee_bps": 1200,
        "destacado_s_fee_bps": 1100,
        "destacado_ss_fee_bps": 1000,
        "destacado_sss_fee_bps": 900,
        "custom_progression_enabled": True,
        "ss_consecutive_months": 2,
        "sss_consecutive_months": 4,
        "active": True,
        "sort_order": 10,
    },
    {
        "code": "embajador",
        "label": "Embajador",
        "description": "Referente activo de la comunidad de entrenadores.",
        "icon_key": "handshake",
        "custom_fees_enabled": False,
        "base_fee_bps": None,
        "destacado_s_fee_bps": None,
        "destacado_ss_fee_bps": None,
        "destacado_sss_fee_bps": None,
        "custom_progression_enabled": False,
        "ss_consecutive_months": None,
        "sss_consecutive_months": None,
        "active": True,
        "sort_order": 20,
    },
    {
        "code": "mentor",
        "label": "Mentor",
        "description": "Colabora en la mejora de la calidad en la plataforma.",
        "icon_key": "lightbulb",
        "custom_fees_enabled": False,
        "base_fee_bps": None,
        "destacado_s_fee_bps": None,
        "destacado_ss_fee_bps": None,
        "destacado_sss_fee_bps": None,
        "custom_progression_enabled": False,
        "ss_consecutive_months": None,
        "sss_consecutive_months": None,
        "active": True,
        "sort_order": 30,
    },
)


def _parse_dt(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value.strip():
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def _float_or_none(value: Any) -> float | None:
    if value is None:
        return None
    return round(float(value), 2)


def _normalize_settings(raw: dict[str, Any] | None) -> dict[str, Any]:
    merged = {**DEFAULT_RECOGNITION_SETTINGS, **(raw or {})}
    for key in (
        "base_fee_bps",
        "destacado_s_fee_bps",
        "destacado_ss_fee_bps",
        "destacado_sss_fee_bps",
        "min_fee_floor_bps",
        "evaluation_window_days",
        "grace_period_days",
        "ss_consecutive_months",
        "sss_consecutive_months",
        "min_sessions_90d",
        "min_unique_reviewers_90d",
        "max_median_response_minutes",
        "rising_star_window_days",
        "rising_star_max_sessions",
        "rising_star_min_good_sessions",
    ):
        merged[key] = int(merged[key])
    for key in ("min_rating_90d", "min_reliability_percent", "rising_star_min_rating"):
        merged[key] = round(float(merged[key]), 2)
    return merged


def tier_fee_bps(tier: str, settings_row: dict[str, Any]) -> int:
    cfg = _normalize_settings(settings_row)
    mapping = {
        "verified": cfg["base_fee_bps"],
        "destacado_s": cfg["destacado_s_fee_bps"],
        "destacado_ss": cfg["destacado_ss_fee_bps"],
        "destacado_sss": cfg["destacado_sss_fee_bps"],
    }
    return max(cfg["min_fee_floor_bps"], mapping.get(tier, cfg["base_fee_bps"]))


def resolve_effective_coach_settings(
    global_settings: dict[str, Any] | None,
    active_distinction_types: list[dict[str, Any]] | None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Apply active distinction overrides (custom fee ladder and/or custom progression months)
    on top of global settings without stacking discounts and while enforcing the global floor."""
    cfg = _normalize_settings(global_settings)
    floor_bps = cfg["min_fee_floor_bps"]
    fee_keys = (
        "base_fee_bps",
        "destacado_s_fee_bps",
        "destacado_ss_fee_bps",
        "destacado_sss_fee_bps",
    )

    fee_labels: list[str] = []
    progression_labels: list[str] = []

    for dtype in active_distinction_types or []:
        if not dtype.get("active", True):
            continue
        label = str(dtype.get("label") or dtype.get("code") or "").strip()

        if dtype.get("custom_fees_enabled"):
            applied_fee = False
            for key in fee_keys:
                raw_val = dtype.get(key)
                if raw_val is None:
                    continue
                candidate = max(floor_bps, int(raw_val))
                if candidate < cfg[key]:
                    cfg[key] = candidate
                    applied_fee = True
            if applied_fee and label and label not in fee_labels:
                fee_labels.append(label)

        if dtype.get("custom_progression_enabled"):
            applied_prog = False
            raw_ss = dtype.get("ss_consecutive_months")
            raw_sss = dtype.get("sss_consecutive_months")
            if raw_ss is not None:
                cand_ss = max(1, int(raw_ss))
                if cand_ss < cfg["ss_consecutive_months"]:
                    cfg["ss_consecutive_months"] = cand_ss
                    applied_prog = True
            if raw_sss is not None:
                cand_sss = max(2, int(raw_sss))
                if cand_sss < cfg["sss_consecutive_months"]:
                    cfg["sss_consecutive_months"] = cand_sss
                    applied_prog = True
            if applied_prog and label and label not in progression_labels:
                progression_labels.append(label)

    # Preserve monotonic order and floor invariant after merging multiple distinctions
    cfg["base_fee_bps"] = max(floor_bps, cfg["base_fee_bps"])
    cfg["destacado_s_fee_bps"] = max(floor_bps, min(cfg["destacado_s_fee_bps"], cfg["base_fee_bps"]))
    cfg["destacado_ss_fee_bps"] = max(floor_bps, min(cfg["destacado_ss_fee_bps"], cfg["destacado_s_fee_bps"]))
    cfg["destacado_sss_fee_bps"] = max(floor_bps, min(cfg["destacado_sss_fee_bps"], cfg["destacado_ss_fee_bps"]))
    cfg["sss_consecutive_months"] = max(cfg["ss_consecutive_months"] + 1, cfg["sss_consecutive_months"])

    all_labels: list[str] = []
    for lbl in [*fee_labels, *progression_labels]:
        if lbl not in all_labels:
            all_labels.append(lbl)

    program_info = {
        "has_custom_terms": bool(fee_labels or progression_labels),
        "custom_fees_applied": bool(fee_labels),
        "custom_progression_applied": bool(progression_labels),
        "label": " · ".join(all_labels) if all_labels else None,
        "fee_program_label": " · ".join(fee_labels) if fee_labels else None,
        "progression_program_label": " · ".join(progression_labels) if progression_labels else None,
    }
    return cfg, program_info


def compute_effective_platform_fee(
    amount_cents: int,
    *,
    coach_tier: str = "verified",
    client_discount_bps: int = 0,
    settings_row: dict[str, Any] | None = None,
    effective_settings_row: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute effective platform commission without stacking platform-funded discounts
    and while enforcing the configurable commission floor (default 8%)."""
    global_cfg = _normalize_settings(settings_row)
    effective_cfg = _normalize_settings(effective_settings_row) if effective_settings_row else global_cfg
    normalized_tier = coach_tier if coach_tier in TIER_INDEX else "verified"
    base_rate_bps = global_cfg["base_fee_bps"]
    floor_bps = global_cfg["min_fee_floor_bps"]
    coach_rate_bps = max(floor_bps, tier_fee_bps(normalized_tier, effective_cfg))
    coach_discount_bps = max(0, base_rate_bps - coach_rate_bps)
    safe_client_discount_bps = max(0, int(client_discount_bps))

    # Platform-funded incentives (coach recognition/distinction vs client loyalty discount) do NOT stack.
    best_platform_discount_bps = max(coach_discount_bps, safe_client_discount_bps)
    effective_rate_bps = max(floor_bps, base_rate_bps - best_platform_discount_bps)

    if coach_discount_bps > 0 and coach_discount_bps >= safe_client_discount_bps:
        funding_source = "coach_recognition"
    elif safe_client_discount_bps > 0:
        funding_source = "client_reward"
    else:
        funding_source = "standard"

    base_fee_cents = round(amount_cents * base_rate_bps / 10000)
    fee_cents = round(amount_cents * effective_rate_bps / 10000)
    savings_cents = max(0, base_fee_cents - fee_cents)

    return {
        "coach_recognition_tier": normalized_tier,
        "base_platform_fee_rate_bps": base_rate_bps,
        "min_fee_floor_bps": floor_bps,
        "coach_discount_bps": coach_discount_bps,
        "client_discount_bps": safe_client_discount_bps,
        "platform_fee_rate_bps": effective_rate_bps,
        "platform_fee_cents": fee_cents,
        "base_fee_cents": base_fee_cents,
        "coach_fee_savings_cents": savings_cents,
        "fee_funding_source": funding_source,
    }


def compute_coach_window_metrics(
    *,
    bookings: list[dict[str, Any]],
    cancellations: list[dict[str, Any]],
    reviews: list[dict[str, Any]],
    response_samples: list[dict[str, Any]] | None = None,
    booking_requests: list[dict[str, Any]] | None = None,
    coach_id: str,
    window_days: int = 90,
    now: datetime | None = None,
) -> dict[str, Any]:
    now_dt = now or datetime.now(timezone.utc)
    window_start = now_dt - timedelta(days=window_days)

    cancellations_by_booking: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in cancellations:
        bid = row.get("booking_id")
        if bid:
            cancellations_by_booking[bid].append(row)

    completed_total_keys: set[str] = set()
    good_sessions_total_keys: set[str] = set()
    sessions_window_keys: set[str] = set()
    no_shows_window_keys: set[str] = set()
    late_cancels_window_keys: set[str] = set()
    no_shows_total_keys: set[str] = set()
    late_cancels_total_keys: set[str] = set()
    client_session_counts_window: dict[str, int] = defaultdict(int)
    client_session_counts_total: dict[str, int] = defaultdict(int)
    seen_client_session_total: set[tuple[str, str]] = set()
    seen_client_session_window: set[tuple[str, str]] = set()

    for booking in bookings:
        status = booking.get("status")
        outcome = booking.get("outcome_status")
        starts_at = _parse_dt(booking.get("starts_at"))
        in_window = bool(starts_at and starts_at >= window_start)
        session_key = str(booking.get("group_session_id") or booking.get("id") or "")

        is_completed_attended = status == "completed" and outcome in ATTENDED_OUTCOMES
        if is_completed_attended:
            completed_total_keys.add(session_key)
            consumer_id = booking.get("consumer_id")
            if consumer_id and (consumer_id, session_key) not in seen_client_session_total:
                seen_client_session_total.add((consumer_id, session_key))
                client_session_counts_total[consumer_id] += 1
            if outcome in GOOD_OUTCOMES:
                good_sessions_total_keys.add(session_key)
            if in_window:
                sessions_window_keys.add(session_key)
                if consumer_id and (consumer_id, session_key) not in seen_client_session_window:
                    seen_client_session_window.add((consumer_id, session_key))
                    client_session_counts_window[consumer_id] += 1

        if outcome == "coach_no_show":
            no_shows_total_keys.add(session_key)
            if in_window:
                no_shows_window_keys.add(session_key)

        for cancel in cancellations_by_booking.get(booking.get("id", ""), []):
            if cancel.get("cancellation_kind") in {"group_min_not_met", "group_reduced_opt_out"}:
                continue
            cancelled_at = _parse_dt(cancel.get("created_at"))
            if (
                cancel.get("cancelled_by") == coach_id
                and starts_at is not None
                and cancelled_at is not None
                and cancelled_at > starts_at - timedelta(hours=24)
            ):
                late_cancels_total_keys.add(session_key)
                if in_window:
                    late_cancels_window_keys.add(session_key)
                break

    completed_total = len(completed_total_keys)
    good_sessions_total = len(good_sessions_total_keys)
    sessions_window = len(sessions_window_keys)
    no_shows_window = len(no_shows_window_keys)
    late_cancels_window = len(late_cancels_window_keys)
    no_shows_total = len(no_shows_total_keys)
    late_cancels_total = len(late_cancels_total_keys)

    reliability_denom = sessions_window + late_cancels_window + no_shows_window
    reliability_window = (
        round(100.0 * sessions_window / reliability_denom, 2) if reliability_denom > 0 else None
    )

    per_author_ratings: dict[str, list[float]] = defaultdict(list)
    unique_reviewers_total_set: set[str] = set()
    for review in reviews:
        if (
            review.get("target_role") != "coach"
            or not review.get("published", True)
            or review.get("moderation_status", "visible") != "visible"
            or not review.get("revealed_at")
        ):
            continue
        author_id = review.get("author_id")
        if author_id:
            unique_reviewers_total_set.add(author_id)
        review_date = _parse_dt(review.get("created_at")) or _parse_dt(review.get("revealed_at"))
        if review_date and review_date >= window_start:
            rating_val = review.get("rating")
            if author_id and rating_val is not None:
                per_author_ratings[author_id].append(float(rating_val))

    unique_reviewers_window = len(per_author_ratings)
    if unique_reviewers_window > 0:
        author_avgs = [sum(vals) / len(vals) for vals in per_author_ratings.values()]
        rating_window: float | None = round(sum(author_avgs) / len(author_avgs), 2)
    else:
        rating_window = None

    # Measure only paid/authorized booking requests (never free chat messages)
    # to prevent spam or gaming of commission tiers.
    response_values: list[int] = []
    for req in booking_requests or []:
        req_status = req.get("status")
        if req_status not in {"accepted", "rejected", "expired"}:
            continue
        created_at = _parse_dt(req.get("created_at"))
        resolved_at = _parse_dt(req.get("decided_at")) if req_status in {"accepted", "rejected"} else _parse_dt(req.get("expires_at"))
        if created_at and resolved_at and resolved_at >= window_start:
            req_minutes = max(0, round((resolved_at - created_at).total_seconds() / 60))
            response_values.append(int(req_minutes))
    median_response_window = int(round(median(response_values))) if response_values else None

    unique_clients_window = len(client_session_counts_window)
    repeat_clients_window = sum(1 for count in client_session_counts_window.values() if count >= 2)
    repeat_clients_total = sum(1 for count in client_session_counts_total.values() if count >= 2)
    repeat_rate_window = (
        round(100.0 * repeat_clients_window / unique_clients_window, 1)
        if unique_clients_window > 0
        else None
    )

    return {
        "sessions_90d": sessions_window,
        "rating_90d": rating_window,
        "unique_reviewers_90d": unique_reviewers_window,
        "unique_reviewers_total": len(unique_reviewers_total_set),
        "reliability_90d": reliability_window,
        "median_response_minutes_90d": median_response_window,
        "response_samples_count_90d": len(response_values),
        "late_cancellations_90d": late_cancels_window,
        "no_shows_90d": no_shows_window,
        "unique_clients_90d": unique_clients_window,
        "repeat_clients_90d": repeat_clients_window,
        "repeat_clients_total": repeat_clients_total,
        "repeat_rate_90d": repeat_rate_window,
        "completed_sessions_total": completed_total,
        "good_sessions_total": good_sessions_total,
        "incident_free_total": no_shows_total == 0 and late_cancels_total == 0,
    }


def evaluate_requirements(metrics: dict[str, Any], settings_row: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    cfg = _normalize_settings(settings_row)
    sessions = int(metrics.get("sessions_90d") or 0)
    reviewers = int(metrics.get("unique_reviewers_90d") or 0)
    rating = _float_or_none(metrics.get("rating_90d"))
    reliability = _float_or_none(metrics.get("reliability_90d"))
    response_minutes = metrics.get("median_response_minutes_90d")

    checks = [
        {
            "metric": "sessions_90d",
            "label": f"Sesiones completadas ({cfg['evaluation_window_days']} días)",
            "current": sessions,
            "required": cfg["min_sessions_90d"],
            "unit": "sesiones",
            "met": sessions >= cfg["min_sessions_90d"],
            "tip": f"Completa al menos {cfg['min_sessions_90d']} sesiones confirmadas en los últimos {cfg['evaluation_window_days']} días.",
        },
        {
            "metric": "unique_reviewers_90d",
            "label": "Clientes con valoración reciente",
            "current": reviewers,
            "required": cfg["min_unique_reviewers_90d"],
            "unit": "clientes",
            "met": reviewers >= cfg["min_unique_reviewers_90d"],
            "tip": f"Necesitas reseñas publicadas de al menos {cfg['min_unique_reviewers_90d']} clientes distintos en la ventana actual.",
        },
        {
            "metric": "rating_90d",
            "label": f"Valoración media ({cfg['evaluation_window_days']} días)",
            "current": rating,
            "required": cfg["min_rating_90d"],
            "unit": "estrellas",
            "met": rating is not None and rating >= cfg["min_rating_90d"],
            "tip": f"Mantén una media igual o superior a {cfg['min_rating_90d']:.2f} sobre 5 en tus reseñas recientes.",
        },
        {
            "metric": "reliability_90d",
            "label": f"Fiabilidad ({cfg['evaluation_window_days']} días)",
            "current": reliability,
            "required": cfg["min_reliability_percent"],
            "unit": "%",
            "met": reliability is not None and reliability >= cfg["min_reliability_percent"],
            "tip": f"Evita cancelaciones con menos de 24 h y ausencias para mantener la fiabilidad en al menos un {cfg['min_reliability_percent']:.0f} %.",
        },
        {
            "metric": "median_response_minutes_90d",
            "label": "Gestión de solicitudes de reserva",
            "description": "Tiempo mediano al aceptar o rechazar solicitudes pagadas o autorizadas.",
            "current": response_minutes,
            "required": cfg["max_median_response_minutes"],
            "unit": "min",
            "met": response_minutes is not None and int(response_minutes) <= cfg["max_median_response_minutes"],
            "tip": (
                ""
                if response_minutes is None
                else f"Gestiona las solicitudes en menos de {cfg['max_median_response_minutes']} min."
            ),
        },
    ]
    missing = [item for item in checks if not item["met"]]
    return checks, missing


def _target_tier_for_months(consecutive_months: int, cfg: dict[str, Any]) -> str:
    if consecutive_months >= cfg["sss_consecutive_months"]:
        return "destacado_sss"
    if consecutive_months >= cfg["ss_consecutive_months"]:
        return "destacado_ss"
    if consecutive_months >= 1:
        return "destacado_s"
    return "verified"


def _step_down_tier(tier: str, cfg: dict[str, Any]) -> tuple[str, int]:
    if tier == "destacado_sss":
        return "destacado_ss", cfg["ss_consecutive_months"]
    if tier == "destacado_ss":
        return "destacado_s", 1
    return "verified", 0


def evaluate_coach_recognition_state(
    *,
    current_state: dict[str, Any] | None,
    metrics: dict[str, Any],
    settings_row: dict[str, Any] | None,
    is_verified: bool,
    has_severe_sanction: bool,
    verified_since: datetime | None,
    now: datetime | None = None,
    is_monthly_review: bool = False,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Deterministic state transition for Verificado -> S -> SS -> SSS with 30-day grace
    and single-step demotion per failed review."""
    now_dt = now or datetime.now(timezone.utc)
    cfg = _normalize_settings(settings_row)
    prev = current_state or {}
    prev_tier = prev.get("tier") if prev.get("tier") in TIER_INDEX else "verified"
    prev_months = int(prev.get("consecutive_months") or 0)
    grace_started = _parse_dt(prev.get("grace_started_at"))
    grace_ends = _parse_dt(prev.get("grace_ends_at"))
    next_review = _parse_dt(prev.get("next_review_at"))
    revoked_at = _parse_dt(prev.get("revoked_by_sanction_at"))
    resolved_verified_since = verified_since or _parse_dt(prev.get("verified_since")) or (now_dt if is_verified else None)

    checks, missing = evaluate_requirements(metrics, cfg)
    qualifies = is_verified and not has_severe_sanction and len(missing) == 0

    # Rising star (Nueva promesa): early-career signal, independent from Destacado.
    days_since_verified = (now_dt - resolved_verified_since).days if resolved_verified_since else 9999
    rating_ok = metrics.get("rating_90d") is None or float(metrics["rating_90d"]) >= cfg["rising_star_min_rating"]
    rising_star_active = bool(
        is_verified
        and not has_severe_sanction
        and days_since_verified <= cfg["rising_star_window_days"]
        and int(metrics.get("completed_sessions_total") or 0) <= cfg["rising_star_max_sessions"]
        and int(metrics.get("good_sessions_total") or 0) >= cfg["rising_star_min_good_sessions"]
        and bool(metrics.get("incident_free_total", True))
        and rating_ok
    )

    event: dict[str, Any] | None = None
    new_tier = prev_tier
    new_months = prev_months
    new_grace_started = grace_started
    new_grace_ends = grace_ends
    new_grace_reasons: list[dict[str, Any]] = list(prev.get("grace_reasons") or [])
    new_next_review = next_review or (now_dt + timedelta(days=30))
    new_revoked_at = revoked_at

    if has_severe_sanction or not is_verified:
        new_tier = "verified"
        new_months = 0
        new_grace_started = None
        new_grace_ends = None
        new_grace_reasons = []
        new_next_review = now_dt + timedelta(days=30)
        if has_severe_sanction:
            new_revoked_at = now_dt
        if prev_tier != "verified":
            event = {
                "event_type": "sanction_revoked",
                "previous_tier": prev_tier,
                "new_tier": "verified",
                "reason": "Reconocimiento retirado de inmediato por sanción grave o suspensión de verificación.",
            }
    elif qualifies:
        recovered_from_grace = grace_started is not None
        new_grace_started = None
        new_grace_ends = None
        new_grace_reasons = []
        review_due = is_monthly_review or (next_review is not None and now_dt >= next_review)

        if prev_tier == "verified":
            new_months = 1
            new_tier = _target_tier_for_months(new_months, cfg)
            new_next_review = now_dt + timedelta(days=30)
            event = {
                "event_type": "promoted",
                "previous_tier": prev_tier,
                "new_tier": new_tier,
                "reason": f"Cumple todos los requisitos de los últimos {cfg['evaluation_window_days']} días y entra en {TIER_LABELS[new_tier]}.",
            }
        elif review_due:
            new_months = max(1, prev_months) + 1
            new_tier = _target_tier_for_months(new_months, cfg)
            new_next_review = now_dt + timedelta(days=30)
            if TIER_INDEX[new_tier] > TIER_INDEX[prev_tier]:
                event = {
                    "event_type": "promoted",
                    "previous_tier": prev_tier,
                    "new_tier": new_tier,
                    "reason": f"Mantiene los requisitos durante {new_months} meses consecutivos y asciende a {TIER_LABELS[new_tier]}.",
                }
            elif recovered_from_grace:
                event = {
                    "event_type": "grace_recovered",
                    "previous_tier": prev_tier,
                    "new_tier": new_tier,
                    "reason": f"Indicadores recuperados dentro del periodo de gracia. Conserva {TIER_LABELS[new_tier]}.",
                }
            else:
                event = {
                    "event_type": "maintained",
                    "previous_tier": prev_tier,
                    "new_tier": new_tier,
                    "reason": f"Revisión mensual superada ({new_months} meses consecutivos en {TIER_LABELS[new_tier]}).",
                }
        else:
            new_months = max(1, prev_months)
            new_tier = _target_tier_for_months(new_months, cfg)
            if recovered_from_grace:
                event = {
                    "event_type": "grace_recovered",
                    "previous_tier": prev_tier,
                    "new_tier": new_tier,
                    "reason": f"Has vuelto a cumplir los indicadores antes de vencer la gracia. Conservas {TIER_LABELS[new_tier]}.",
                }
    else:
        # Requirements not met
        if prev_tier == "verified":
            new_tier = "verified"
            new_months = 0
            new_grace_started = None
            new_grace_ends = None
            new_grace_reasons = []
            if is_monthly_review or (next_review is not None and now_dt >= next_review):
                new_next_review = now_dt + timedelta(days=30)
        else:
            review_due = is_monthly_review or (next_review is not None and now_dt >= next_review)
            if grace_started is None or grace_ends is None:
                if review_due or prev.get("last_evaluated_at") is None:
                    new_grace_started = now_dt
                    new_grace_ends = now_dt + timedelta(days=cfg["grace_period_days"])
                    new_grace_reasons = missing
                    new_next_review = new_grace_ends
                    event = {
                        "event_type": "grace_started",
                        "previous_tier": prev_tier,
                        "new_tier": prev_tier,
                        "reason": (
                            f"Aviso de {cfg['grace_period_days']} días de gracia en {TIER_LABELS[prev_tier]}: "
                            + ", ".join(item["label"] for item in missing)
                        ),
                    }
            elif now_dt < grace_ends:
                new_grace_reasons = missing
            else:
                # Grace expired and requirements are still missed -> drop exactly one subrank
                new_tier, new_months = _step_down_tier(prev_tier, cfg)
                new_grace_started = None
                new_grace_ends = None
                new_grace_reasons = []
                new_next_review = now_dt + timedelta(days=30)
                event = {
                    "event_type": "demoted",
                    "previous_tier": prev_tier,
                    "new_tier": new_tier,
                    "reason": (
                        f"Fin del periodo de gracia sin recuperar requisitos. Desciende un subrango: "
                        f"{TIER_LABELS[prev_tier]} → {TIER_LABELS[new_tier]}."
                    ),
                }

    next_state = {
        "tier": new_tier,
        "consecutive_months": new_months,
        "effective_fee_bps": tier_fee_bps(new_tier, cfg),
        "grace_started_at": new_grace_started.isoformat() if new_grace_started else None,
        "grace_ends_at": new_grace_ends.isoformat() if new_grace_ends else None,
        "grace_reasons": new_grace_reasons,
        "rising_star_active": rising_star_active,
        "verified_since": resolved_verified_since.isoformat() if resolved_verified_since else None,
        "last_evaluated_at": now_dt.isoformat(),
        "next_review_at": new_next_review.isoformat() if new_next_review else None,
        "revoked_by_sanction_at": new_revoked_at.isoformat() if new_revoked_at else None,
        "sessions_90d": int(metrics.get("sessions_90d") or 0),
        "rating_90d": _float_or_none(metrics.get("rating_90d")),
        "unique_reviewers_90d": int(metrics.get("unique_reviewers_90d") or 0),
        "reliability_90d": _float_or_none(metrics.get("reliability_90d")),
        "median_response_minutes_90d": metrics.get("median_response_minutes_90d"),
        "repeat_clients_90d": int(metrics.get("repeat_clients_90d") or 0),
        "unique_clients_90d": int(metrics.get("unique_clients_90d") or 0),
        "repeat_rate_90d": _float_or_none(metrics.get("repeat_rate_90d")),
        "completed_sessions_total": int(metrics.get("completed_sessions_total") or 0),
        "updated_at": now_dt.isoformat(),
    }
    if event is not None:
        event["metrics_snapshot"] = {
            "sessions_90d": next_state["sessions_90d"],
            "rating_90d": next_state["rating_90d"],
            "unique_reviewers_90d": next_state["unique_reviewers_90d"],
            "reliability_90d": next_state["reliability_90d"],
            "median_response_minutes_90d": next_state["median_response_minutes_90d"],
            "repeat_rate_90d": next_state["repeat_rate_90d"],
            "checks_met": sum(1 for c in checks if c["met"]),
            "checks_total": len(checks),
        }
    return next_state, event


def compute_permanent_milestones(
    *,
    completed_sessions_total: int,
    verified_since: datetime | None,
    distinctions: list[dict[str, Any]],
    unique_reviewers_total: int = 0,
    repeat_clients_total: int = 0,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    now_dt = now or datetime.now(timezone.utc)
    items: list[dict[str, Any]] = []

    for distinction in distinctions:
        if distinction.get("revoked_at"):
            continue
        items.append({
            "id": distinction.get("id") or distinction.get("code"),
            "code": distinction["code"],
            "label": distinction["label"],
            "description": distinction.get("description") or "Distinción otorgada por CoachConnect",
            "icon_key": distinction.get("icon_key") or "compass",
            "kind": "manual",
            "achieved_at": distinction.get("granted_at"),
        })

    for threshold, label, icon_key in SESSION_MILESTONES:
        if completed_sessions_total >= threshold:
            items.append({
                "id": f"sessions-{threshold}",
                "code": f"sessions-{threshold}",
                "label": label,
                "description": f"Hito permanente por impartir {threshold} sesiones completadas.",
                "icon_key": icon_key,
                "kind": "sessions",
                "achieved_at": None,
            })

    if verified_since is not None:
        age_days = max(0, (now_dt - verified_since).days)
        for min_days, label, icon_key in SENIORITY_MILESTONES:
            if age_days >= min_days:
                items.append({
                    "id": f"seniority-{min_days}",
                    "code": f"seniority-{min_days}",
                    "label": f"{label} en CoachConnect",
                    "description": "Antigüedad verificada en la plataforma.",
                    "icon_key": icon_key,
                    "kind": "seniority",
                    "achieved_at": verified_since.isoformat(),
                })

    community_unlocked = {
        "first-review": unique_reviewers_total >= 1,
        "reviewers-5": unique_reviewers_total >= 5,
        "reviewers-25": unique_reviewers_total >= 25,
        "loyal-clients-3": repeat_clients_total >= 3,
    }
    for code, label, icon_key, description in COMMUNITY_MILESTONES:
        if community_unlocked.get(code):
            items.append({
                "id": code,
                "code": code,
                "label": label,
                "description": description,
                "icon_key": icon_key,
                "kind": "community",
                "achieved_at": None,
            })

    return items


def build_next_tier_progress(
    tier: str,
    consecutive_months: int,
    checks: list[dict[str, Any]],
    cfg: dict[str, Any],
) -> dict[str, Any]:
    met_count = sum(1 for item in checks if item["met"])
    total_checks = max(1, len(checks))
    if tier == "verified":
        return {
            "target_tier": "destacado_s",
            "target_label": "Destacado S",
            "target_fee_bps": cfg["destacado_s_fee_bps"],
            "months_completed": 0,
            "months_required": 1,
            "months_remaining": 1,
            "progress_percent": round(100 * met_count / total_checks),
            "summary": f"{met_count} de {total_checks} requisitos de los últimos {cfg['evaluation_window_days']} días cumplidos.",
        }
    if tier == "destacado_s":
        req = cfg["ss_consecutive_months"]
        done = min(consecutive_months, req)
        rem = max(0, req - done)
        return {
            "target_tier": "destacado_ss",
            "target_label": "Destacado SS",
            "target_fee_bps": cfg["destacado_ss_fee_bps"],
            "months_completed": done,
            "months_required": req,
            "months_remaining": rem,
            "progress_percent": round(100 * done / max(1, req)),
            "summary": f"{done} de {req} meses consecutivos manteniendo los requisitos.",
        }
    if tier == "destacado_ss":
        req = cfg["sss_consecutive_months"]
        done = min(consecutive_months, req)
        rem = max(0, req - done)
        return {
            "target_tier": "destacado_sss",
            "target_label": "Destacado SSS",
            "target_fee_bps": cfg["destacado_sss_fee_bps"],
            "months_completed": done,
            "months_required": req,
            "months_remaining": rem,
            "progress_percent": round(100 * done / max(1, req)),
            "summary": f"{done} de {req} meses consecutivos manteniendo los requisitos.",
        }
    return {
        "target_tier": None,
        "target_label": None,
        "target_fee_bps": cfg["destacado_sss_fee_bps"],
        "months_completed": consecutive_months,
        "months_required": cfg["sss_consecutive_months"],
        "months_remaining": 0,
        "progress_percent": 100,
        "summary": f"Has alcanzado el subrango máximo ({consecutive_months} meses consecutivos de calidad sostenida).",
    }


def build_tier_ladder(cfg: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "tier": "verified",
            "label": "Verificado",
            "fee_bps": cfg["base_fee_bps"],
            "fee_percent": round(cfg["base_fee_bps"] / 100, 2),
            "months_required": 0,
            "icon_key": "rank-verified",
            "requirement": "Comisión estándar con perfil verificado.",
        },
        {
            "tier": "destacado_s",
            "label": "Destacado S",
            "fee_bps": cfg["destacado_s_fee_bps"],
            "fee_percent": round(cfg["destacado_s_fee_bps"] / 100, 2),
            "months_required": 1,
            "icon_key": cfg["rank_s_icon"],
            "requirement": f"Cumplir los requisitos en la evaluación de {cfg['evaluation_window_days']} días.",
        },
        {
            "tier": "destacado_ss",
            "label": "Destacado SS",
            "fee_bps": cfg["destacado_ss_fee_bps"],
            "fee_percent": round(cfg["destacado_ss_fee_bps"] / 100, 2),
            "months_required": cfg["ss_consecutive_months"],
            "icon_key": cfg["rank_ss_icon"],
            "requirement": f"Mantener los requisitos {cfg['ss_consecutive_months']} meses consecutivos.",
        },
        {
            "tier": "destacado_sss",
            "label": "Destacado SSS",
            "fee_bps": cfg["destacado_sss_fee_bps"],
            "fee_percent": round(cfg["destacado_sss_fee_bps"] / 100, 2),
            "months_required": cfg["sss_consecutive_months"],
            "icon_key": cfg["rank_sss_icon"],
            "requirement": f"Mantener los requisitos {cfg['sss_consecutive_months']} meses consecutivos.",
        },
    ]


def public_recognition_summary(
    state: dict[str, Any] | None,
    distinctions: list[dict[str, Any]],
    settings_row: dict[str, Any] | None,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Client-facing recognition data: S, SS, and SSS collapse to a single 'featured' flag."""
    cfg = _normalize_settings(settings_row)
    tier = (state or {}).get("tier") or "verified"
    is_featured = tier in {"destacado_s", "destacado_ss", "destacado_sss"}
    rising_star = bool((state or {}).get("rising_star_active"))
    milestones = compute_permanent_milestones(
        completed_sessions_total=int((state or {}).get("completed_sessions_total") or 0),
        verified_since=_parse_dt((state or {}).get("verified_since")),
        distinctions=distinctions,
        now=now,
    )
    # The automatic tracks are generated in ascending threshold order.
    highest = {item["kind"]: item for item in milestones if item["kind"] in {"sessions", "seniority"}}
    return {
        "featured": is_featured,
        "featured_icon": cfg["featured_badge_icon"],
        "rising_star": rising_star,
        "rising_star_icon": cfg["rising_star_icon"],
        "public_milestones": [item for item in milestones if highest.get(item["kind"], item) is item],
    }


async def get_recognition_settings(database: Any | None = None) -> dict[str, Any]:
    active_db = database or db
    if not getattr(active_db, "ready", False):
        return dict(DEFAULT_RECOGNITION_SETTINGS)
    try:
        rows = await active_db.select("coach_recognition_settings", id="eq.1", limit="1")
    except Exception:
        return dict(DEFAULT_RECOGNITION_SETTINGS)
    return _normalize_settings(rows[0] if rows else None)


async def get_distinction_types(
    *,
    include_inactive: bool = True,
    database: Any | None = None,
) -> list[dict[str, Any]]:
    active_db = database or db
    if not getattr(active_db, "ready", False):
        rows = [dict(item) for item in DEFAULT_DISTINCTION_TYPES]
        return rows if include_inactive else [row for row in rows if row.get("active", True)]
    params: dict[str, str] = {"order": "sort_order.asc,label.asc"}
    if not include_inactive:
        params["active"] = "eq.true"
    try:
        rows = await active_db.select("coach_distinction_types", **params)
        return rows
    except Exception:
        rows = [dict(item) for item in DEFAULT_DISTINCTION_TYPES]
        return rows if include_inactive else [row for row in rows if row.get("active", True)]


async def get_coach_active_distinction_types(
    coach_id: str,
    *,
    database: Any | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (active_coach_distinctions, matching_active_distinction_types)."""
    active_db = database or db
    if not getattr(active_db, "ready", False):
        return [], []
    try:
        distinctions, dtypes = await asyncio.gather(
            active_db.select(
                "coach_distinctions",
                coach_id=f"eq.{coach_id}",
                revoked_at="is.null",
                order="granted_at.desc",
            ),
            get_distinction_types(include_inactive=False, database=active_db),
        )
    except Exception:
        return [], []
    dtype_by_code = {row["code"]: row for row in dtypes}
    matched = [dtype_by_code[d["code"]] for d in distinctions if d.get("code") in dtype_by_code]
    return distinctions, matched


async def get_coach_fee_tier(coach_id: str) -> str:
    if not db.ready:
        return "verified"
    try:
        rows = await db.select("coach_recognition_states", select="tier", coach_id=f"eq.{coach_id}", limit="1")
    except HTTPException:
        return "verified"
    tier = rows[0].get("tier") if rows else "verified"
    return tier if tier in TIER_INDEX else "verified"


async def effective_platform_fee_terms(consumer_id: str, coach_id: str, amount_cents: int) -> dict[str, Any]:
    """Resolve client reward + coach recognition + distinction programs + configurable floor for checkout."""
    global_cfg = await get_recognition_settings()
    if not db.ready:
        terms = compute_effective_platform_fee(amount_cents, coach_tier="verified", client_discount_bps=0, settings_row=global_cfg)
        return {**terms, "client_reward_tier": "standard", "qualifying_review_count": 0}
    reward_rows, coach_tier, (_, coach_dtypes) = await asyncio.gather(
        db.select("client_rewards", select="qualifying_review_count,tier", consumer_id=f"eq.{consumer_id}", limit="1"),
        get_coach_fee_tier(coach_id),
        get_coach_active_distinction_types(coach_id),
    )
    effective_cfg, _ = resolve_effective_coach_settings(global_cfg, coach_dtypes)
    reward = reward_rows[0] if reward_rows else {}
    terms = compute_effective_platform_fee(
        amount_cents,
        coach_tier=coach_tier,
        client_discount_bps=0,
        settings_row=global_cfg,
        effective_settings_row=effective_cfg,
    )
    return {
        **terms,
        "client_reward_tier": reward.get("tier") or "standard",
        "qualifying_review_count": int(reward.get("qualifying_review_count") or 0),
    }


async def _coach_lifetime_savings_cents(coach_id: str) -> int:
    try:
        rows = await db.select(
            "payments",
            select="coach_fee_savings_cents,amount_cents,platform_fee_cents,base_platform_fee_rate_bps",
            coach_id=f"eq.{coach_id}",
            status="eq.paid",
        )
    except HTTPException:
        return 0
    total = 0
    for row in rows:
        saved = row.get("coach_fee_savings_cents")
        if saved is not None:
            total += max(0, int(saved))
    return total


async def _has_active_severe_sanction(coach_id: str, now_dt: datetime) -> bool:
    try:
        rows = await db.select(
            "moderation_sanctions",
            select="id,kind",
            user_id=f"eq.{coach_id}",
            starts_at=f"lte.{now_dt.isoformat()}",
            expires_at=f"gt.{now_dt.isoformat()}",
            revoked_at="is.null",
            limit="1",
        )
        return bool(rows)
    except HTTPException:
        return False


async def evaluate_and_persist_coach(
    coach_id: str,
    *,
    is_monthly_review: bool = False,
    now: datetime | None = None,
    notify: bool = True,
) -> dict[str, Any]:
    now_dt = now or datetime.now(timezone.utc)
    global_cfg = await get_recognition_settings()
    coach_rows, state_rows, bookings, reviews, booking_requests, has_sanction, savings_cents, (_, coach_dtypes) = await asyncio.gather(
        db.select("coach_profiles", select="user_id,verification_status,created_at,updated_at", user_id=f"eq.{coach_id}", limit="1"),
        db.select("coach_recognition_states", coach_id=f"eq.{coach_id}", limit="1"),
        db.select("bookings", select="id,consumer_id,group_session_id,status,outcome_status,starts_at", coach_id=f"eq.{coach_id}"),
        db.select(
            "reviews",
            select="id,author_id,rating,target_role,published,moderation_status,revealed_at,created_at",
            subject_id=f"eq.{coach_id}",
            target_role="eq.coach",
        ),
        db.select("booking_requests", select="status,created_at,decided_at,expires_at", coach_id=f"eq.{coach_id}"),
        _has_active_severe_sanction(coach_id, now_dt),
        _coach_lifetime_savings_cents(coach_id),
        get_coach_active_distinction_types(coach_id),
    )
    if not coach_rows:
        raise HTTPException(404, "Entrenador no encontrado")
    cfg, _ = resolve_effective_coach_settings(global_cfg, coach_dtypes)
    coach = coach_rows[0]
    booking_ids = [item["id"] for item in bookings if item.get("id")]
    cancellations = (
        await db.select("cancellations", select="booking_id,cancelled_by,created_at,cancellation_kind", booking_id=f"in.({','.join(booking_ids)})")
        if booking_ids
        else []
    )
    metrics = compute_coach_window_metrics(
        bookings=bookings,
        cancellations=cancellations,
        reviews=reviews,
        booking_requests=booking_requests,
        coach_id=coach_id,
        window_days=cfg["evaluation_window_days"],
        now=now_dt,
    )
    existing_state = state_rows[0] if state_rows else None
    is_verified = coach.get("verification_status") == "verified"
    verified_since = _parse_dt((existing_state or {}).get("verified_since")) or (
        _parse_dt(coach.get("created_at")) if is_verified else None
    )
    next_state, event = evaluate_coach_recognition_state(
        current_state=existing_state,
        metrics=metrics,
        settings_row=cfg,
        is_verified=is_verified,
        has_severe_sanction=has_sanction,
        verified_since=verified_since,
        now=now_dt,
        is_monthly_review=is_monthly_review,
    )
    next_state["coach_id"] = coach_id
    next_state["lifetime_fee_savings_cents"] = savings_cents
    saved = await db.upsert("coach_recognition_states", next_state, "coach_id")

    if event is not None:
        await db.insert(
            "coach_recognition_events",
            {
                "coach_id": coach_id,
                **event,
            },
        )
        if notify and event["event_type"] in {"promoted", "grace_started", "grace_recovered", "demoted", "sanction_revoked"}:
            await _notify_recognition_event(coach_id, event, saved, cfg)

    return saved


async def _notify_recognition_event(
    coach_id: str,
    event: dict[str, Any],
    state: dict[str, Any],
    cfg: dict[str, Any],
) -> None:
    kind = event["event_type"]
    new_tier = event["new_tier"]
    fee_pct = round(tier_fee_bps(new_tier, cfg) / 100, 2)
    if kind == "grace_started":
        reasons = state.get("grace_reasons") or []
        summary = "; ".join(f"{item['label']} ({item.get('tip', '')})" for item in reasons[:3])
        body = (
            f"En la revisión de los últimos {cfg['evaluation_window_days']} días ha bajado algún indicador de tu nivel "
            f"{TIER_LABELS.get(new_tier, new_tier)}. Tienes {cfg['grace_period_days']} días de gracia manteniendo tu comisión del {fee_pct:g} % "
            f"para recuperarlo: {summary}"
        )
    elif kind == "promoted":
        body = f"Has alcanzado el subrango {TIER_LABELS.get(new_tier, new_tier)} por tu calidad sostenida. Tu comisión pasa al {fee_pct:g} %."
    elif kind == "grace_recovered":
        body = f"Has recuperado los indicadores dentro del periodo de gracia y conservas {TIER_LABELS.get(new_tier, new_tier)} ({fee_pct:g} % de comisión)."
    elif kind == "demoted":
        body = (
            f"Al cerrar el periodo de gracia sin recuperar todos los requisitos, tu nivel baja un subrango a "
            f"{TIER_LABELS.get(new_tier, new_tier)} ({fee_pct:g} % de comisión). Puedes volver a subir en la próxima revisión mensual."
        )
    else:
        body = "Tu reconocimiento de Entrenador Destacado se ha retirado de inmediato tras una sanción grave y la comisión vuelve al tramo estándar."

    try:
        await publish_event(
            "coach.recognition",
            "coach",
            coach_id,
            f"coach.recognition:{coach_id}:{kind}:{state.get('updated_at')}",
            payload={
                "recipient_ids": [coach_id],
                "body": body,
                "action_url": "/profesional?tab=recognition",
            },
        )
    except Exception:
        logger.warning("No se pudo publicar el aviso de reconocimiento para %s", coach_id)


async def revoke_coach_recognition_for_sanction(coach_id: str, reason: str, actor_id: str) -> None:
    if not db.ready:
        return
    try:
        rows = await db.select("coach_recognition_states", coach_id=f"eq.{coach_id}", limit="1")
    except HTTPException:
        return
    if not rows:
        return
    current = rows[0]
    prev_tier = current.get("tier") or "verified"
    global_cfg = await get_recognition_settings()
    _, coach_dtypes = await get_coach_active_distinction_types(coach_id)
    cfg, _ = resolve_effective_coach_settings(global_cfg, coach_dtypes)
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.update(
        "coach_recognition_states",
        {
            "tier": "verified",
            "consecutive_months": 0,
            "effective_fee_bps": cfg["base_fee_bps"],
            "grace_started_at": None,
            "grace_ends_at": None,
            "grace_reasons": [],
            "rising_star_active": False,
            "revoked_by_sanction_at": now_iso,
            "updated_at": now_iso,
        },
        coach_id=f"eq.{coach_id}",
    )
    if prev_tier != "verified":
        await db.insert(
            "coach_recognition_events",
            {
                "coach_id": coach_id,
                "event_type": "sanction_revoked",
                "previous_tier": prev_tier,
                "new_tier": "verified",
                "reason": f"Retirada inmediata por sanción grave: {reason[:300]}",
                "metrics_snapshot": {"actor_id": actor_id},
            },
        )


async def evaluate_due_coaches(*, force_monthly_cycle: bool = False, coach_id: str | None = None) -> dict[str, Any]:
    if not db.ready:
        return {"evaluated": 0, "promoted": 0, "grace_started": 0, "demoted": 0}
    now_dt = datetime.now(timezone.utc)
    if coach_id:
        coach_ids = [coach_id]
    else:
        coaches = await db.select("coach_profiles", select="user_id,verification_status")
        coach_ids = [row["user_id"] for row in coaches]

    evaluated = 0
    for cid in coach_ids:
        try:
            await evaluate_and_persist_coach(cid, is_monthly_review=force_monthly_cycle, now=now_dt)
            evaluated += 1
        except HTTPException:
            continue
    return {"evaluated": evaluated}


async def reevaluate_coaches_with_distinction(code: str) -> int:
    if not db.ready:
        return 0
    try:
        rows = await db.select(
            "coach_distinctions",
            select="coach_id",
            code=f"eq.{code}",
            revoked_at="is.null",
        )
    except HTTPException:
        return 0
    coach_ids = sorted({row["coach_id"] for row in rows if row.get("coach_id")})
    now_dt = datetime.now(timezone.utc)
    updated = 0
    for cid in coach_ids:
        try:
            await evaluate_and_persist_coach(cid, is_monthly_review=False, now=now_dt, notify=False)
            updated += 1
        except HTTPException:
            continue
    return updated


async def get_coach_recognition_dashboard(coach_id: str) -> dict[str, Any]:
    global_cfg = await get_recognition_settings()
    now_dt = datetime.now(timezone.utc)
    if not db.ready:
        effective_cfg = dict(global_cfg)
        active_program = {
            "has_custom_terms": False,
            "custom_fees_applied": False,
            "custom_progression_applied": False,
            "label": None,
            "fee_program_label": None,
            "progression_program_label": None,
        }
        state = {
            "tier": "verified",
            "consecutive_months": 0,
            "effective_fee_bps": effective_cfg["base_fee_bps"],
            "grace_started_at": None,
            "grace_ends_at": None,
            "grace_reasons": [],
            "rising_star_active": False,
            "verified_since": now_dt.isoformat(),
            "last_evaluated_at": now_dt.isoformat(),
            "next_review_at": (now_dt + timedelta(days=30)).isoformat(),
            "sessions_90d": 0,
            "rating_90d": None,
            "unique_reviewers_90d": 0,
            "reliability_90d": None,
            "median_response_minutes_90d": None,
            "repeat_clients_90d": 0,
            "unique_clients_90d": 0,
            "repeat_rate_90d": None,
            "completed_sessions_total": 0,
            "lifetime_fee_savings_cents": 0,
        }
        distinctions: list[dict[str, Any]] = []
        events: list[dict[str, Any]] = []
        good_sessions = 0
    else:
        state = await evaluate_and_persist_coach(coach_id, is_monthly_review=False, now=now_dt, notify=False)
        (distinctions, coach_dtypes), events = await asyncio.gather(
            get_coach_active_distinction_types(coach_id),
            db.select("coach_recognition_events", coach_id=f"eq.{coach_id}", order="created_at.desc", limit="10"),
        )
        effective_cfg, active_program = resolve_effective_coach_settings(global_cfg, coach_dtypes)
        good_sessions = int(state.get("completed_sessions_total") or 0)

    metrics = {
        "sessions_90d": int(state.get("sessions_90d") or 0),
        "rating_90d": _float_or_none(state.get("rating_90d")),
        "unique_reviewers_90d": int(state.get("unique_reviewers_90d") or 0),
        "reliability_90d": _float_or_none(state.get("reliability_90d")),
        "median_response_minutes_90d": state.get("median_response_minutes_90d"),
        "repeat_clients_90d": int(state.get("repeat_clients_90d") or 0),
        "unique_clients_90d": int(state.get("unique_clients_90d") or 0),
        "repeat_rate_90d": _float_or_none(state.get("repeat_rate_90d")),
    }
    checks, _ = evaluate_requirements(metrics, effective_cfg)
    tier = state.get("tier") or "verified"
    consecutive_months = int(state.get("consecutive_months") or 0)
    grace_ends = _parse_dt(state.get("grace_ends_at"))
    grace_active = bool(state.get("grace_started_at") and grace_ends and grace_ends > now_dt)
    days_remaining = max(0, (grace_ends - now_dt).days + 1) if grace_active and grace_ends else 0

    milestones = compute_permanent_milestones(
        completed_sessions_total=int(state.get("completed_sessions_total") or 0),
        verified_since=_parse_dt(state.get("verified_since")),
        distinctions=distinctions,
        unique_reviewers_total=int(state.get("unique_reviewers_90d") or 0),
        repeat_clients_total=int(state.get("repeat_clients_90d") or 0),
        now=now_dt,
    )

    resolved_fee_bps = int(state.get("effective_fee_bps") or tier_fee_bps(tier, effective_cfg))

    return {
        "tier": tier,
        "tier_label": TIER_LABELS.get(tier, "Verificado"),
        "is_featured": tier in {"destacado_s", "destacado_ss", "destacado_sss"},
        "consecutive_months": consecutive_months,
        "effective_fee_bps": resolved_fee_bps,
        "effective_fee_percent": round(resolved_fee_bps / 100, 2),
        "base_fee_bps": effective_cfg["base_fee_bps"],
        "base_fee_percent": round(effective_cfg["base_fee_bps"] / 100, 2),
        "min_fee_floor_bps": effective_cfg["min_fee_floor_bps"],
        "min_fee_floor_percent": round(effective_cfg["min_fee_floor_bps"] / 100, 2),
        "active_program": active_program,
        "lifetime_fee_savings_cents": int(state.get("lifetime_fee_savings_cents") or 0),
        "evaluation_window_days": effective_cfg["evaluation_window_days"],
        "grace_period_days": effective_cfg["grace_period_days"],
        "last_evaluated_at": state.get("last_evaluated_at"),
        "next_review_at": state.get("next_review_at"),
        "next_tier": build_next_tier_progress(tier, consecutive_months, checks, effective_cfg),
        "metrics_90d": metrics,
        "requirements": checks,
        "grace": {
            "active": grace_active,
            "started_at": state.get("grace_started_at"),
            "ends_at": state.get("grace_ends_at"),
            "days_remaining": days_remaining,
            "reasons": state.get("grace_reasons") or [],
        },
        "rising_star": {
            "active": bool(state.get("rising_star_active")),
            "icon_key": effective_cfg["rising_star_icon"],
            "good_sessions": good_sessions,
            "min_good_sessions": effective_cfg["rising_star_min_good_sessions"],
            "window_days": effective_cfg["rising_star_window_days"],
            "max_sessions": effective_cfg["rising_star_max_sessions"],
        },
        "public_badge": {
            "featured": tier in {"destacado_s", "destacado_ss", "destacado_sss"},
            "featured_icon": effective_cfg["featured_badge_icon"],
            "note": "Los clientes ven siempre la insignia unificada de Destacado, sin diferenciar S, SS o SSS ni alterar el encaje de búsqueda.",
        },
        "milestones": milestones,
        "tier_ladder": build_tier_ladder(effective_cfg),
        "recent_events": events,
    }


async def get_public_recognition_map(coach_ids: list[str], database: Any | None = None) -> dict[str, dict[str, Any]]:
    active_db = database or db
    if not coach_ids or not getattr(active_db, "ready", False):
        return {}
    cfg = await get_recognition_settings(active_db)
    ids_filter = f"in.({','.join(sorted(set(coach_ids)))})"
    try:
        states, distinctions = await asyncio.gather(
            active_db.select(
                "coach_recognition_states",
                select="coach_id,tier,rising_star_active,completed_sessions_total,verified_since",
                coach_id=ids_filter,
            ),
            active_db.select(
                "coach_distinctions",
                select="id,coach_id,code,label,description,icon_key,granted_at,revoked_at",
                coach_id=ids_filter,
                revoked_at="is.null",
                order="granted_at.desc",
            ),
        )
    except Exception:
        return {}

    states_by_coach = {row["coach_id"]: row for row in states}
    distinctions_by_coach: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in distinctions:
        distinctions_by_coach[row["coach_id"]].append(row)

    now_dt = datetime.now(timezone.utc)
    return {
        cid: public_recognition_summary(
            states_by_coach.get(cid),
            distinctions_by_coach.get(cid, []),
            cfg,
            now=now_dt,
        )
        for cid in coach_ids
    }


async def get_admin_recognition_overview() -> dict[str, Any]:
    cfg = await get_recognition_settings()
    coaches, states, distinctions, distinction_types = await asyncio.gather(
        db.select(
            "coach_profiles",
            select="user_id,headline,city,verification_status,rating,review_count,profiles(display_name,avatar_url)",
            order="created_at.desc",
        ),
        db.select("coach_recognition_states"),
        db.select("coach_distinctions", revoked_at="is.null", order="granted_at.desc"),
        get_distinction_types(include_inactive=True),
    )
    states_by_coach = {row["coach_id"]: row for row in states}
    active_dtype_by_code = {row["code"]: row for row in distinction_types if row.get("active", True)}
    distinctions_by_coach: dict[str, list[dict[str, Any]]] = defaultdict(list)
    holders_by_code: dict[str, int] = defaultdict(int)
    for row in distinctions:
        distinctions_by_coach[row["coach_id"]].append(row)
        holders_by_code[row["code"]] += 1

    tier_counts = {tier: 0 for tier in TIER_ORDER}
    grace_count = 0
    rising_count = 0
    items: list[dict[str, Any]] = []
    now_dt = datetime.now(timezone.utc)

    for coach in coaches:
        cid = coach["user_id"]
        st = states_by_coach.get(cid) or {}
        tier = st.get("tier") if st.get("tier") in TIER_INDEX else "verified"
        if coach.get("verification_status") == "verified":
            tier_counts[tier] += 1
        grace_ends = _parse_dt(st.get("grace_ends_at"))
        in_grace = bool(st.get("grace_started_at") and grace_ends and grace_ends > now_dt)
        if in_grace:
            grace_count += 1
        if st.get("rising_star_active"):
            rising_count += 1
        coach_dists = distinctions_by_coach.get(cid, [])
        coach_dtypes = [active_dtype_by_code[d["code"]] for d in coach_dists if d.get("code") in active_dtype_by_code]
        effective_cfg, active_program = resolve_effective_coach_settings(cfg, coach_dtypes)
        effective_fee_bps = tier_fee_bps(tier, effective_cfg)
        items.append({
            "coach_id": cid,
            "display_name": (coach.get("profiles") or {}).get("display_name") or "Entrenador",
            "city": coach.get("city") or "",
            "headline": coach.get("headline") or "",
            "verification_status": coach.get("verification_status") or "draft",
            "tier": tier,
            "tier_label": TIER_LABELS[tier],
            "consecutive_months": int(st.get("consecutive_months") or 0),
            "effective_fee_bps": effective_fee_bps,
            "active_program_label": active_program["label"],
            "in_grace": in_grace,
            "grace_ends_at": st.get("grace_ends_at"),
            "grace_reasons": st.get("grace_reasons") or [],
            "rising_star_active": bool(st.get("rising_star_active")),
            "sessions_90d": int(st.get("sessions_90d") or 0),
            "rating_90d": _float_or_none(st.get("rating_90d")),
            "unique_reviewers_90d": int(st.get("unique_reviewers_90d") or 0),
            "reliability_90d": _float_or_none(st.get("reliability_90d")),
            "repeat_rate_90d": _float_or_none(st.get("repeat_rate_90d")),
            "completed_sessions_total": int(st.get("completed_sessions_total") or 0),
            "lifetime_fee_savings_cents": int(st.get("lifetime_fee_savings_cents") or 0),
            "next_review_at": st.get("next_review_at"),
            "distinctions": coach_dists,
        })

    enriched_types = [
        {**dtype, "holders_count": holders_by_code.get(dtype["code"], 0)}
        for dtype in distinction_types
    ]

    return {
        "settings": cfg,
        "summary": {
            "total_coaches": len(items),
            "tier_counts": tier_counts,
            "in_grace_count": grace_count,
            "rising_star_count": rising_count,
            "active_distinctions_count": len(distinctions),
            "distinction_types_count": sum(1 for row in distinction_types if row.get("active", True)),
        },
        "distinction_types": enriched_types,
        "coaches": items,
    }
