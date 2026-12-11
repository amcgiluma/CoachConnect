from __future__ import annotations

import asyncio
import logging
import re
import secrets
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import stripe
from fastapi import HTTPException

from .config import settings
from .services import db as default_db

logger = logging.getLogger(__name__)

REFERRAL_LINK_WINDOW_DAYS = 30
MANUAL_POST_SIGNUP_WINDOW_HOURS = 24
REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
REFERRAL_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,22}[A-Z0-9]$")
RESERVED_REFERRAL_CODES: frozenset[str] = frozenset({
    "ADMIN",
    "AYUDA",
    "COACH",
    "COACHCONNECT",
    "HELP",
    "LOGIN",
    "NONE",
    "NULL",
    "PROMO",
    "REGISTER",
    "SIGNUP",
    "SOPORTE",
    "SUPPORT",
})

SHARED_CARD_NOTICE = (
    "No se ha concedido la recompensa por invitación porque esta tarjeta de pago ya se utilizó en otra cuenta vinculada."
)

LandingKind = Literal["coach_profile", "training", "group_training", "search", "discipline", "generic"]


def normalize_referral_code(raw: str) -> str:
    cleaned = raw.strip().upper()
    if not REFERRAL_CODE_RE.match(cleaned):
        raise ValueError("El código debe tener entre 4 y 24 caracteres (letras, números, guion o guion bajo).")
    if cleaned in RESERVED_REFERRAL_CODES:
        raise ValueError("Ese código está reservado. Elige otro distinto.")
    return cleaned


def canonicalize_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    local, domain = email.strip().lower().split("@", 1)
    if domain == "googlemail.com":
        domain = "gmail.com"
    if "+" in local:
        local = local.split("+", 1)[0]
    if domain == "gmail.com":
        local = local.replace(".", "")
    return f"{local}@{domain}"


def generate_default_referral_code(display_name: str | None = None) -> str:
    decomposed = unicodedata.normalize("NFKD", (display_name or "").upper())
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    prefix = re.sub(r"[^A-Z0-9]+", "", ascii_only)[:8]
    if len(prefix) < 2:
        prefix = "CC"
    suffix = "".join(secrets.choice(REFERRAL_ALPHABET) for _ in range(4))
    return f"{prefix}-{suffix}"


def _parse_uuid_or_none(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return str(UUID(value))
    except ValueError:
        return None


def classify_landing_path(
    landing_path: str | None,
    landing_kind_hint: str | None = None,
) -> tuple[str, LandingKind, str | None, str | None]:
    raw = (landing_path or "").strip()[:500]
    if not raw:
        kind: LandingKind = landing_kind_hint if landing_kind_hint in {
            "coach_profile", "training", "group_training", "search", "discipline", "generic",
        } else "generic"
        return "", kind, None, None

    parsed = urlsplit(raw)
    path = parsed.path or ""
    query = parse_qs(parsed.query)
    coach_id: str | None = None
    service_id: str | None = None
    inferred_kind: LandingKind = "generic"

    coach_match = re.match(r"^/entrenadores/([^/]+)", path)
    if coach_match:
        coach_id = _parse_uuid_or_none(coach_match.group(1))
        training_values = query.get("training") or []
        service_id = _parse_uuid_or_none(training_values[0]) if training_values else None
        if service_id or training_values:
            inferred_kind = "group_training" if landing_kind_hint == "group_training" else "training"
        else:
            inferred_kind = "coach_profile"
    elif path.startswith("/buscar"):
        inferred_kind = "discipline" if (query.get("subcategory") or query.get("category")) else "search"

    if landing_kind_hint in {"coach_profile", "training", "group_training", "search", "discipline", "generic"}:
        if landing_kind_hint == "group_training" or inferred_kind == "generic":
            inferred_kind = landing_kind_hint  # type: ignore[assignment]

    clean_path = f"{path}?{parsed.query}" if parsed.query else path
    return clean_path[:500], inferred_kind, coach_id, service_id


def stripe_card_fingerprint(payment_intent_id: str | None) -> str | None:
    if not payment_intent_id or not settings.stripe_secret_key:
        return None
    stripe.api_key = settings.stripe_secret_key
    try:
        intent = stripe.PaymentIntent.retrieve(payment_intent_id, expand=["latest_charge"])
        charge = intent.get("latest_charge")
        if not isinstance(charge, dict):
            return None
        details = charge.get("payment_method_details") or {}
        card = details.get("card") or {}
        fingerprint = card.get("fingerprint")
        return str(fingerprint) if fingerprint else None
    except stripe.StripeError as exc:
        logger.warning("No se pudo obtener la huella de tarjeta de %s: %s", payment_intent_id, exc)
        return None


async def validate_referral_code(
    raw_code: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    try:
        code = normalize_referral_code(raw_code)
    except ValueError:
        return {"valid": False, "code": None}

    rows = await db.select("referral_codes", select="code", code=f"eq.{code}", limit="1")
    if not rows:
        return {"valid": False, "code": code}
    return {"valid": True, "code": rows[0]["code"]}


async def ensure_user_referral_code(
    user_id: str,
    display_name: str | None = None,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    existing = await db.select("referral_codes", user_id=f"eq.{user_id}", limit="1")
    if existing:
        return existing[0]

    if display_name is None:
        profiles = await db.select("profiles", select="display_name", id=f"eq.{user_id}", limit="1")
        display_name = profiles[0].get("display_name") if profiles else None

    for _ in range(6):
        candidate = generate_default_referral_code(display_name)
        collisions = await db.select("referral_codes", select="user_id", code=f"ilike.{candidate}", limit="1")
        if collisions:
            continue
        try:
            return await db.insert(
                "referral_codes",
                {"user_id": user_id, "code": candidate, "is_custom": False},
            )
        except HTTPException as exc:
            if exc.status_code == 409:
                retry_existing = await db.select("referral_codes", user_id=f"eq.{user_id}", limit="1")
                if retry_existing:
                    return retry_existing[0]
                continue
            raise
    raise HTTPException(500, "No se pudo generar un código de invitación único.")


async def update_user_referral_code(
    user_id: str,
    raw_code: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    try:
        code = normalize_referral_code(raw_code)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    collisions = await db.select("referral_codes", select="user_id,code", code=f"ilike.{code}", limit="1")
    if collisions and collisions[0]["user_id"] != user_id:
        raise HTTPException(409, "Ese código ya está en uso. Prueba con otro.")

    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        return await db.upsert(
            "referral_codes",
            {"user_id": user_id, "code": code, "is_custom": True, "updated_at": now_iso},
            "user_id",
        )
    except HTTPException as exc:
        if exc.status_code == 409:
            raise HTTPException(409, "Ese código ya está en uso. Prueba con otro.") from exc
        raise


async def _can_apply_manual_code_after_signup(
    user_id: str,
    *,
    now: datetime,
    database: Any,
) -> tuple[bool, str | None]:
    profiles, bookings, packages = await asyncio.gather(
        database.select("profiles", select="created_at", id=f"eq.{user_id}", limit="1"),
        database.select("bookings", select="id", consumer_id=f"eq.{user_id}", limit="1"),
        database.select("booking_packages", select="id", consumer_id=f"eq.{user_id}", limit="1"),
    )
    if profiles and profiles[0].get("created_at"):
        created_at = datetime.fromisoformat(profiles[0]["created_at"].replace("Z", "+00:00"))
        if now - created_at > timedelta(hours=MANUAL_POST_SIGNUP_WINDOW_HOURS):
            return False, "Solo puedes introducir un código durante las primeras 24 horas tras crear tu cuenta."
    if bookings or packages:
        return False, "Solo puedes añadir un código antes de hacer tu primera reserva."
    return True, None


async def get_my_referral_state(
    user_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    current_time = now or datetime.now(timezone.utc)
    code_row, inbound_rows, outbound_rows = await asyncio.gather(
        ensure_user_referral_code(user_id, database=db),
        db.select("referral_attributions", invited_user_id=f"eq.{user_id}", limit="1"),
        db.select("referral_attributions", select="id,status,invited_role", referrer_user_id=f"eq.{user_id}"),
    )
    inbound = inbound_rows[0] if inbound_rows else None

    can_apply_manual = False
    if inbound is None:
        can_apply_manual, _ = await _can_apply_manual_code_after_signup(user_id, now=current_time, database=db)

    return {
        "code": code_row["code"],
        "is_custom": bool(code_row.get("is_custom")),
        "attribution": inbound,
        "can_apply_manual_code": can_apply_manual,
        "summary": {
            "total_invited": len(outbound_rows),
            "qualified_count": sum(1 for row in outbound_rows if row.get("status") == "qualified"),
            "pending_count": sum(1 for row in outbound_rows if row.get("status") == "attributed"),
            "blocked_or_revoked_count": sum(1 for row in outbound_rows if row.get("status") in {"reward_blocked", "revoked"}),
        },
    }


async def claim_referral_attribution(
    *,
    invited_user_id: str,
    invited_email: str | None,
    raw_code: str,
    source: Literal["manual", "link", "metadata"],
    landing_path: str = "",
    landing_kind: str | None = None,
    referrer_program: Literal["client", "coach"] | None = None,
    captured_at: datetime | None = None,
    post_signup_manual: bool = False,
    referrer_email_lookup: Any = None,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    current_time = now or datetime.now(timezone.utc)

    existing = await db.select("referral_attributions", invited_user_id=f"eq.{invited_user_id}", limit="1")
    if existing:
        return {"claimed": False, "already_attributed": True, "attribution": existing[0]}

    try:
        code = normalize_referral_code(raw_code)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    if source == "link" and captured_at is not None:
        normalized_captured = captured_at if captured_at.tzinfo else captured_at.replace(tzinfo=timezone.utc)
        if current_time - normalized_captured > timedelta(days=REFERRAL_LINK_WINDOW_DAYS):
            raise HTTPException(410, "Este enlace de invitación ha caducado.")

    if post_signup_manual:
        allowed, reason = await _can_apply_manual_code_after_signup(invited_user_id, now=current_time, database=db)
        if not allowed:
            raise HTTPException(409, reason or "Ya no es posible aplicar un código de invitación en esta cuenta.")

    code_rows = await db.select("referral_codes", select="user_id,code", code=f"ilike.{code}", limit="1")
    if not code_rows:
        raise HTTPException(404, "No encontramos ese código de invitación.")

    referrer_user_id = code_rows[0]["user_id"]
    if referrer_user_id == invited_user_id:
        raise HTTPException(409, "No puedes usar tu propio código de invitación.")

    if invited_email and referrer_email_lookup is not None:
        referrer_email = await referrer_email_lookup(referrer_user_id)
        if referrer_email and canonicalize_email(referrer_email) == canonicalize_email(invited_email):
            raise HTTPException(409, "No puedes usar un código de invitación de tu propia cuenta.")

    clean_path, resolved_kind, landing_coach_id, landing_service_id = classify_landing_path(landing_path, landing_kind)

    # Validate optional foreign keys exist so stale/demo IDs never abort valid attribution.
    if landing_coach_id:
        coaches = await db.select("coach_profiles", select="user_id", user_id=f"eq.{landing_coach_id}", limit="1")
        if not coaches:
            landing_coach_id = None
    if landing_service_id:
        services = await db.select("coach_services", select="id", id=f"eq.{landing_service_id}", limit="1")
        if not services:
            landing_service_id = None

    resolved_program = referrer_program
    if resolved_program is None:
        ref_coach = await db.select("coach_profiles", select="user_id", user_id=f"eq.{referrer_user_id}", limit="1")
        resolved_program = "coach" if (ref_coach and resolved_kind in {"coach_profile", "training", "group_training"} and landing_coach_id == referrer_user_id) else "client"

    invited_coach = await db.select("coach_profiles", select="user_id", user_id=f"eq.{invited_user_id}", limit="1")
    invited_role = "coach" if invited_coach else "client"

    try:
        row = await db.insert(
            "referral_attributions",
            {
                "referrer_user_id": referrer_user_id,
                "invited_user_id": invited_user_id,
                "referral_code_used": code_rows[0]["code"],
                "attribution_source": source,
                "referrer_program": resolved_program,
                "invited_role": invited_role,
                "landing_path": clean_path,
                "landing_kind": resolved_kind,
                "landing_coach_id": landing_coach_id,
                "landing_service_id": landing_service_id,
                "status": "attributed",
            },
        )
        return {"claimed": True, "already_attributed": False, "attribution": row}
    except HTTPException as exc:
        if exc.status_code == 409:
            raced = await db.select("referral_attributions", invited_user_id=f"eq.{invited_user_id}", limit="1")
            if raced:
                return {"claimed": False, "already_attributed": True, "attribution": raced[0]}
        raise


async def evaluate_referral_for_payment(
    *,
    consumer_id: str,
    payment_id: str | None,
    booking_id: str | None = None,
    card_fingerprint: str | None = None,
    booking_completed: bool = False,
    database: Any = None,
) -> dict[str, Any] | None:
    """Record card fingerprint antifraud check without blocking booking checkout.

    If the card fingerprint matches the referrer or another attributed account,
    marks the referral attribution as reward_blocked and notifies the user.
    If the qualifying booking is completed & paid without fraud, marks it qualified.
    """
    db = database or default_db
    if payment_id and card_fingerprint:
        await db.update("payments", {"card_fingerprint": card_fingerprint}, id=f"eq.{payment_id}")

    attributions = await db.select("referral_attributions", invited_user_id=f"eq.{consumer_id}", limit="1")
    if not attributions:
        return None
    attribution = attributions[0]
    if attribution["status"] != "attributed":
        return attribution

    now_iso = datetime.now(timezone.utc).isoformat()
    effective_fingerprint = card_fingerprint
    if not effective_fingerprint and payment_id:
        payments = await db.select("payments", select="card_fingerprint", id=f"eq.{payment_id}", limit="1")
        if payments:
            effective_fingerprint = payments[0].get("card_fingerprint")

    if effective_fingerprint:
        matching_payments = await db.select(
            "payments",
            select="consumer_id",
            card_fingerprint=f"eq.{effective_fingerprint}",
            consumer_id=f"neq.{consumer_id}",
        )
        other_users = {row["consumer_id"] for row in matching_payments if row.get("consumer_id")}
        shared_with_referrer = attribution["referrer_user_id"] in other_users
        shared_with_other_invited = False
        if not shared_with_referrer and other_users:
            other_attrs = await db.select(
                "referral_attributions",
                select="id,status",
                invited_user_id=f"in.({','.join(sorted(other_users))})",
            )
            shared_with_other_invited = any(row.get("status") != "revoked" for row in other_attrs)

        if shared_with_referrer or shared_with_other_invited:
            updated = await db.update(
                "referral_attributions",
                {
                    "status": "reward_blocked",
                    "blocked_reason": "shared_payment_card",
                    "blocked_notice": SHARED_CARD_NOTICE,
                    "qualifying_payment_id": payment_id or attribution.get("qualifying_payment_id"),
                    "qualifying_booking_id": booking_id or attribution.get("qualifying_booking_id"),
                    "updated_at": now_iso,
                },
                id=f"eq.{attribution['id']}",
                status="eq.attributed",
            )
            if updated:
                await db.insert(
                    "notifications",
                    {
                        "user_id": consumer_id,
                        "kind": "referral_reward_blocked",
                        "title": "Recompensa por invitación no aplicada",
                        "body": SHARED_CARD_NOTICE,
                        "action_url": "/cuenta/recompensas",
                    },
                )
                return updated[0]
            return attribution

    patch: dict[str, Any] = {"updated_at": now_iso}
    if payment_id and not attribution.get("qualifying_payment_id"):
        patch["qualifying_payment_id"] = payment_id
    if booking_id and not attribution.get("qualifying_booking_id"):
        patch["qualifying_booking_id"] = booking_id

    if booking_completed:
        patch["status"] = "qualified"
        patch["qualified_at"] = now_iso

    if len(patch) == 1:
        return attribution

    updated = await db.update(
        "referral_attributions",
        patch,
        id=f"eq.{attribution['id']}",
        status="eq.attributed",
    )
    return updated[0] if updated else attribution


async def revoke_referral_for_booking_or_payment(
    *,
    booking_id: str | None = None,
    payment_id: str | None = None,
    reason: Literal["booking_cancelled", "payment_refunded"],
    database: Any = None,
) -> list[dict[str, Any]]:
    db = database or default_db
    targets: list[dict[str, Any]] = []
    if booking_id:
        targets.extend(
            await db.select(
                "referral_attributions",
                qualifying_booking_id=f"eq.{booking_id}",
                status="in.(attributed,qualified)",
            )
        )
    if payment_id:
        found_by_payment = await db.select(
            "referral_attributions",
            qualifying_payment_id=f"eq.{payment_id}",
            status="in.(attributed,qualified)",
        )
        seen = {row["id"] for row in targets}
        targets.extend(row for row in found_by_payment if row["id"] not in seen)

    if not targets:
        return []

    now_iso = datetime.now(timezone.utc).isoformat()
    revoked: list[dict[str, Any]] = []
    for row in targets:
        updated = await db.update(
            "referral_attributions",
            {
                "status": "revoked",
                "revoked_at": now_iso,
                "revoked_reason": reason,
                "updated_at": now_iso,
            },
            id=f"eq.{row['id']}",
            status="in.(attributed,qualified)",
        )
        revoked.extend(updated)
    return revoked
