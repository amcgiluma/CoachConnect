from __future__ import annotations

import asyncio
import logging
import math
import re
import secrets
import unicodedata
from collections import defaultdict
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
REFERRAL_SUFFIX_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{0,18}[A-Z0-9]$")
CLIENT_CODE_PREFIX = "CLI-"
COACH_CODE_PREFIX = "COA-"
PROGRAM_CODE_PREFIX: dict[str, str] = {
    "client": CLIENT_CODE_PREFIX,
    "coach": COACH_CODE_PREFIX,
}
ATTENDED_OUTCOMES: frozenset[str] = frozenset({"attended", "attended_with_issues", "assumed_attended"})
VALID_PAID_STATUSES: frozenset[str] = frozenset({"paid", "partially_refunded"})
CONSUMED_PAYMENT_STATUSES: frozenset[str] = frozenset({"pending", "authorized", "paid", "partially_refunded"})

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
ReferralProgram = Literal["client", "coach"]

DEFAULT_REFERRAL_SETTINGS: dict[str, Any] = {
    "id": 1,
    "client_to_client_referrer_cents": 500,
    "client_to_client_invited_cents": 500,
    "client_to_coach_referrer_cents": 1000,
    "client_to_coach_invited_cents": 1000,
    "coach_to_client_referrer_cents": 500,
    "coach_to_client_invited_cents": 500,
    "coach_to_coach_referrer_cents": 1000,
    "coach_to_coach_invited_cents": 1000,
    "client_milestone_5_cents": 1000,
    "client_milestone_25_cents": 2500,
    "client_milestone_50_cents": 5000,
    "coach_milestone_5_cents": 1500,
    "coach_milestone_10_cents": 2500,
    "coach_milestone_10_label": "",
    "coach_milestone_25_cents": 5000,
    "coach_milestone_50_cents": 10000,
    "coach_milestone_50_label": "",
    "coach_qualifying_min_sessions": 1,
    "coach_qualifying_min_clients": 1,
}

CLIENT_MILESTONE_DEFS: tuple[dict[str, Any], ...] = (
    {
        "threshold": 1,
        "code": "client-conector",
        "label": "Conector",
        "icon_key": "handshake",
        "credit_key": None,
        "benefit": "Estadísticas compartidas con amigos",
        "permanent": False,
    },
    {
        "threshold": 3,
        "code": "client-companero",
        "label": "Compañero",
        "icon_key": "group",
        "credit_key": None,
        "benefit": "Objetivos y retos privados entre amigos",
        "permanent": False,
    },
    {
        "threshold": 5,
        "code": "client-promotor",
        "label": "Promotor",
        "icon_key": "gift",
        "credit_key": "client_milestone_5_cents",
        "benefit": None,
        "permanent": False,
    },
    {
        "threshold": 10,
        "code": "client-impulsor",
        "label": "Impulsor",
        "icon_key": "sparkles",
        "credit_key": None,
        "benefit": "CoachConnect Together Wrapped",
        "permanent": False,
    },
    {
        "threshold": 25,
        "code": "client-conector-elite",
        "label": "Conector de élite",
        "icon_key": "gem",
        "credit_key": "client_milestone_25_cents",
        "benefit": None,
        "permanent": False,
    },
    {
        "threshold": 50,
        "code": "client-referente",
        "label": "Referente",
        "icon_key": "crown",
        "credit_key": "client_milestone_50_cents",
        "benefit": "Reconocimiento permanente",
        "permanent": True,
    },
)

COACH_MILESTONE_DEFS: tuple[dict[str, Any], ...] = (
    {
        "threshold": 1,
        "code": "coach-conector-profesional",
        "label": "Conector profesional",
        "icon_key": "handshake",
        "credit_key": None,
        "label_key": None,
        "benefit": "Crédito ordinario en comisiones",
        "permanent": False,
    },
    {
        "threshold": 3,
        "code": "coach-promotor-profesional",
        "label": "Promotor profesional",
        "icon_key": "sparkles",
        "credit_key": None,
        "label_key": None,
        "benefit": "Kit de promoción avanzado",
        "permanent": False,
    },
    {
        "threshold": 5,
        "code": "coach-impulsor-profesional",
        "label": "Impulsor profesional",
        "icon_key": "gift",
        "credit_key": "coach_milestone_5_cents",
        "label_key": None,
        "benefit": None,
        "permanent": False,
    },
    {
        "threshold": 10,
        "code": "coach-catalizador",
        "label": "Catalizador",
        "icon_key": "award",
        "credit_key": "coach_milestone_10_cents",
        "label_key": "coach_milestone_10_label",
        "benefit": None,
        "permanent": False,
    },
    {
        "threshold": 25,
        "code": "coach-constructor-comunidad",
        "label": "Constructor de comunidad",
        "icon_key": "medal",
        "credit_key": "coach_milestone_25_cents",
        "label_key": None,
        "benefit": None,
        "permanent": False,
    },
    {
        "threshold": 50,
        "code": "coach-referente-crecimiento",
        "label": "Referente de crecimiento",
        "icon_key": "crown",
        "credit_key": "coach_milestone_50_cents",
        "label_key": "coach_milestone_50_label",
        "benefit": "Reconocimiento permanente",
        "permanent": True,
    },
)


def _format_euros(cents: int) -> str:
    euros = cents / 100
    if cents % 100 == 0:
        return f"{int(euros)} €"
    return f"{euros:.2f}".replace(".", ",") + " €"


def _normalize_referral_settings(raw: dict[str, Any] | None) -> dict[str, Any]:
    merged = {**DEFAULT_REFERRAL_SETTINGS, **(raw or {})}
    int_keys = (
        "client_to_client_referrer_cents",
        "client_to_client_invited_cents",
        "client_to_coach_referrer_cents",
        "client_to_coach_invited_cents",
        "coach_to_client_referrer_cents",
        "coach_to_client_invited_cents",
        "coach_to_coach_referrer_cents",
        "coach_to_coach_invited_cents",
        "client_milestone_5_cents",
        "client_milestone_25_cents",
        "client_milestone_50_cents",
        "coach_milestone_5_cents",
        "coach_milestone_10_cents",
        "coach_milestone_25_cents",
        "coach_milestone_50_cents",
        "coach_qualifying_min_sessions",
        "coach_qualifying_min_clients",
    )
    for key in int_keys:
        merged[key] = max(0, int(merged.get(key) or 0))
    merged["coach_qualifying_min_sessions"] = max(1, merged["coach_qualifying_min_sessions"])
    merged["coach_qualifying_min_clients"] = max(1, merged["coach_qualifying_min_clients"])
    merged["coach_milestone_10_label"] = str(merged.get("coach_milestone_10_label") or "").strip()[:160]
    merged["coach_milestone_50_label"] = str(merged.get("coach_milestone_50_label") or "").strip()[:160]
    return merged


_SETTINGS_CACHE_TTL_SECONDS = 30.0
_settings_cache: tuple[float, dict[str, Any]] | None = None


async def get_referral_settings(database: Any = None) -> dict[str, Any]:
    global _settings_cache
    db = database or default_db
    use_cache = database is None or database is default_db
    now_mono = asyncio.get_running_loop().time()
    if use_cache and _settings_cache is not None and _settings_cache[0] > now_mono:
        return dict(_settings_cache[1])
    try:
        rows = await db.select("referral_settings", id="eq.1", limit="1")
    except Exception:
        rows = []
    normalized = _normalize_referral_settings(rows[0] if rows else None)
    if use_cache:
        _settings_cache = (now_mono + _SETTINGS_CACHE_TTL_SECONDS, normalized)
    return dict(normalized)


async def update_referral_settings(
    payload: dict[str, Any],
    actor_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    global _settings_cache
    db = database or default_db
    cleaned = _normalize_referral_settings(payload)
    now_iso = datetime.now(timezone.utc).isoformat()
    row_payload = {
        "id": 1,
        **{k: cleaned[k] for k in DEFAULT_REFERRAL_SETTINGS if k != "id"},
        "updated_by": actor_id,
        "updated_at": now_iso,
    }
    saved = await db.upsert("referral_settings", row_payload, "id")
    _settings_cache = None
    try:
        await db.insert(
            "audit_logs",
            {
                "actor_id": actor_id,
                "action": "referral_settings.updated",
                "entity_type": "referral_settings",
                "entity_id": "1",
                "metadata": {k: cleaned[k] for k in DEFAULT_REFERRAL_SETTINGS if k != "id"},
            },
        )
    except Exception:
        logger.debug("No se pudo registrar audit_log de referral_settings", exc_info=True)
    return _normalize_referral_settings(saved)


def compute_partial_refund_credit_restoration(
    *,
    amount_cents: int,
    refunded_amount_cents: int,
    promo_credit_cents: int,
    coach_commission_credit_cents: int,
    full_refund: bool,
) -> dict[str, int]:
    """Compute cumulative refunded credits idempotently for full or partial refunds.

    Full refunds release 100% of consumed credits. Partial refunds release a proportional
    share based on the cumulative refunded charge ratio so retries never duplicate credits.
    """
    safe_amount = max(0, int(amount_cents))
    safe_promo = max(0, int(promo_credit_cents))
    safe_coach = max(0, int(coach_commission_credit_cents))
    if full_refund or (safe_amount > 0 and refunded_amount_cents >= safe_amount):
        return {
            "refunded_amount_cents": safe_amount if safe_amount > 0 else max(0, int(refunded_amount_cents)),
            "promo_credit_refunded_cents": safe_promo,
            "coach_commission_credit_refunded_cents": safe_coach,
        }
    safe_refunded = max(0, min(safe_amount, int(refunded_amount_cents)))
    if safe_amount <= 0 or safe_refunded <= 0:
        return {
            "refunded_amount_cents": safe_refunded,
            "promo_credit_refunded_cents": 0,
            "coach_commission_credit_refunded_cents": 0,
        }
    ratio = safe_refunded / safe_amount
    return {
        "refunded_amount_cents": safe_refunded,
        "promo_credit_refunded_cents": min(safe_promo, round(safe_promo * ratio)),
        "coach_commission_credit_refunded_cents": min(safe_coach, round(safe_coach * ratio)),
    }


def compute_combined_credit_allocation(
    *,
    amount_cents: int,
    platform_fee_cents: int,
    min_fee_floor_bps: int,
    requested_client_credit_cents: int,
    client_balance_cents: int,
    coach_balance_cents: int,
    coach_credit_enabled: bool,
) -> dict[str, int]:
    """Mirror of public.prepare_loyalty_payment joint margin math.

    Priority 1: Client promo credit requested in checkout.
    Priority 2: Coach commission credit (when enabled) using remaining margin above the floor.
    """
    floor_cents = math.ceil(amount_cents * min_fee_floor_bps / 10000)
    max_total_credit = max(0, platform_fee_cents - floor_cents)
    client_credit = 0
    if requested_client_credit_cents > 0:
        client_credit = max(
            0,
            min(requested_client_credit_cents, max(0, client_balance_cents), max_total_credit),
        )
    margin_remaining = max(0, (platform_fee_cents - client_credit) - floor_cents)
    coach_credit = 0
    if coach_credit_enabled and margin_remaining > 0:
        coach_credit = max(0, min(max(0, coach_balance_cents), margin_remaining))
    return {
        "floor_cents": floor_cents,
        "client_credit_cents": client_credit,
        "coach_credit_cents": coach_credit,
        "charged_amount_cents": amount_cents - client_credit,
        "final_platform_fee_cents": platform_fee_cents - client_credit - coach_credit,
    }


def normalize_referral_code(raw: str) -> str:
    cleaned = raw.strip().upper()
    if not REFERRAL_CODE_RE.match(cleaned):
        raise ValueError("El código debe tener entre 4 y 24 caracteres (letras, números, guion o guion bajo).")
    if cleaned in RESERVED_REFERRAL_CODES:
        raise ValueError("Ese código está reservado. Elige otro distinto.")
    return cleaned


def infer_program_from_code(code: str | None) -> ReferralProgram | None:
    if not code:
        return None
    upper = code.strip().upper()
    if upper.startswith(COACH_CODE_PREFIX):
        return "coach"
    if upper.startswith(CLIENT_CODE_PREFIX):
        return "client"
    return None


def normalize_referral_code_for_program(raw: str, program: ReferralProgram = "client") -> str:
    cleaned = raw.strip().upper()
    prefix = PROGRAM_CODE_PREFIX[program]
    other_prefix = COACH_CODE_PREFIX if program == "client" else CLIENT_CODE_PREFIX

    if cleaned.startswith(other_prefix):
        role_name = "cliente" if program == "client" else "entrenador"
        raise ValueError(f"Los códigos de {role_name} deben empezar por {prefix}.")

    suffix = cleaned[len(prefix):] if cleaned.startswith(prefix) else cleaned
    if not REFERRAL_SUFFIX_RE.match(suffix):
        raise ValueError(
            f"Tras {prefix}, usa entre 2 y 20 caracteres (letras, números, guion o guion bajo)."
        )
    if suffix in RESERVED_REFERRAL_CODES:
        raise ValueError("Ese código está reservado. Elige otro distinto.")
    return f"{prefix}{suffix}"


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


def generate_default_referral_code(
    display_name: str | None = None,
    program: ReferralProgram = "client",
) -> str:
    prefix = PROGRAM_CODE_PREFIX.get(program, CLIENT_CODE_PREFIX)
    decomposed = unicodedata.normalize("NFKD", (display_name or "").upper())
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    name_part = re.sub(r"[^A-Z0-9]+", "", ascii_only)[:8]
    if len(name_part) < 2:
        name_part = "USER" if program == "client" else "PRO"
    suffix = "".join(secrets.choice(REFERRAL_ALPHABET) for _ in range(4))
    return f"{prefix}{name_part}-{suffix}"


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
    program: ReferralProgram = "client",
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    existing_all = await db.select("referral_codes", user_id=f"eq.{user_id}")
    existing = [row for row in existing_all if (row.get("program") or "client") == program]
    if existing:
        return existing[0]

    if display_name is None:
        profiles = await db.select("profiles", select="display_name", id=f"eq.{user_id}", limit="1")
        display_name = profiles[0].get("display_name") if profiles else None

    for _ in range(6):
        candidate = generate_default_referral_code(display_name, program=program)
        collisions = await db.select("referral_codes", select="user_id", code=f"ilike.{candidate}", limit="1")
        if collisions:
            continue
        try:
            return await db.insert(
                "referral_codes",
                {"user_id": user_id, "program": program, "code": candidate, "is_custom": False},
            )
        except HTTPException as exc:
            if exc.status_code == 409:
                retry_all = await db.select("referral_codes", user_id=f"eq.{user_id}")
                retry_existing = [row for row in retry_all if (row.get("program") or "client") == program]
                if retry_existing:
                    return retry_existing[0]
                continue
            raise
    raise HTTPException(500, "No se pudo generar un código de invitación único.")


async def update_user_referral_code(
    user_id: str,
    raw_code: str,
    *,
    program: ReferralProgram = "client",
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    if program == "coach":
        coaches = await db.select("coach_profiles", select="user_id", user_id=f"eq.{user_id}", limit="1")
        if not coaches:
            raise HTTPException(404, "Necesitas un perfil profesional para tener un código de entrenador.")

    try:
        code = normalize_referral_code_for_program(raw_code, program)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    collisions = await db.select("referral_codes", select="user_id,program,code", code=f"ilike.{code}", limit="1")
    if collisions and (
        collisions[0]["user_id"] != user_id
        or (collisions[0].get("program") or "client") != program
    ):
        raise HTTPException(409, "Ese código ya está en uso. Prueba con otro.")

    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        return await db.upsert(
            "referral_codes",
            {"user_id": user_id, "program": program, "code": code, "is_custom": True, "updated_at": now_iso},
            "user_id,program",
        )
    except HTTPException as exc:
        if exc.status_code == 409:
            raise HTTPException(409, "Ese código ya está en uso. Prueba con otro.") from exc
        raise


async def update_coach_commission_credit_preference(
    user_id: str,
    apply_commission_credit: bool,
    *,
    database: Any = None,
) -> dict[str, bool]:
    db = database or default_db
    coaches = await db.select("coach_profiles", select="user_id", user_id=f"eq.{user_id}", limit="1")
    if not coaches:
        raise HTTPException(404, "Perfil profesional no encontrado.")
    await db.update(
        "coach_profiles",
        {"apply_commission_credit": bool(apply_commission_credit)},
        user_id=f"eq.{user_id}",
    )
    return {"apply_commission_credit": bool(apply_commission_credit)}


def _pair_reward_amounts(
    referrer_program: str,
    invited_role: str,
    cfg: dict[str, Any],
) -> tuple[int, str, int, str]:
    """Return (referrer_cents, referrer_wallet, invited_cents, invited_wallet)."""
    if referrer_program == "coach":
        if invited_role == "coach":
            return (
                cfg["coach_to_coach_referrer_cents"],
                "coach_commission",
                cfg["coach_to_coach_invited_cents"],
                "coach_commission",
            )
        return (
            cfg["coach_to_client_referrer_cents"],
            "coach_commission",
            cfg["coach_to_client_invited_cents"],
            "client_promo",
        )
    if invited_role == "coach":
        return (
            cfg["client_to_coach_referrer_cents"],
            "client_promo",
            cfg["client_to_coach_invited_cents"],
            "coach_commission",
        )
    return (
        cfg["client_to_client_referrer_cents"],
        "client_promo",
        cfg["client_to_client_invited_cents"],
        "client_promo",
    )


async def _insert_ledger_entry_idempotent(
    *,
    database: Any,
    user_id: str,
    wallet_type: Literal["client_promo", "coach_commission"],
    entry_kind: Literal["referral_referrer", "referral_invited", "client_milestone", "coach_milestone"],
    program: ReferralProgram,
    amount_cents: int,
    attribution_id: str | None = None,
    milestone: int | None = None,
) -> dict[str, Any] | None:
    if amount_cents < 0:
        return None
    filters: dict[str, str] = {
        "user_id": f"eq.{user_id}",
        "entry_kind": f"eq.{entry_kind}",
    }
    if attribution_id is not None:
        filters["attribution_id"] = f"eq.{attribution_id}"
    if milestone is not None:
        filters["program"] = f"eq.{program}"
        filters["milestone"] = f"eq.{milestone}"

    try:
        existing = await database.select("referral_reward_ledger", **filters, limit="1")
    except Exception:
        return None
    if existing:
        return None

    payload = {
        "user_id": user_id,
        "wallet_type": wallet_type,
        "entry_kind": entry_kind,
        "program": program,
        "attribution_id": attribution_id,
        "milestone": milestone,
        "amount_cents": amount_cents,
        "status": "active",
    }
    try:
        return await database.insert("referral_reward_ledger", payload)
    except HTTPException as exc:
        if exc.status_code == 409:
            return None
        raise
    except KeyError:
        return None


async def award_referral_and_milestones(
    attribution: dict[str, Any],
    *,
    database: Any = None,
) -> dict[str, Any]:
    """Credit referrer + invited rewards and any newly reached referrer milestones idempotently."""
    db = database or default_db
    if attribution.get("status") != "qualified":
        return {"awarded": []}

    cfg = await get_referral_settings(db)
    referrer_id = attribution["referrer_user_id"]
    invited_id = attribution["invited_user_id"]
    referrer_program: ReferralProgram = "coach" if attribution.get("referrer_program") == "coach" else "client"
    invited_role: ReferralProgram = "coach" if attribution.get("invited_role") == "coach" else "client"

    ref_cents, ref_wallet, inv_cents, inv_wallet = _pair_reward_amounts(referrer_program, invited_role, cfg)
    awarded: list[dict[str, Any]] = []

    if ref_cents > 0:
        entry = await _insert_ledger_entry_idempotent(
            database=db,
            user_id=referrer_id,
            wallet_type=ref_wallet,
            entry_kind="referral_referrer",
            program=referrer_program,
            attribution_id=attribution["id"],
            amount_cents=ref_cents,
        )
        if entry:
            awarded.append(entry)
            if not attribution.get("reward_ledger_ref"):
                await db.update(
                    "referral_attributions",
                    {"reward_ledger_ref": entry["id"]},
                    id=f"eq.{attribution['id']}",
                )
            dest_label = "crédito en comisiones" if ref_wallet == "coach_commission" else "saldo promocional"
            action_url = "/profesional?tab=referrals" if referrer_program == "coach" else "/cuenta/recompensas"
            try:
                await db.insert(
                    "notifications",
                    {
                        "user_id": referrer_id,
                        "kind": "referral_reward_earned",
                        "title": f"Invitación completada: +{_format_euros(ref_cents)}",
                        "body": f"Has sumado {_format_euros(ref_cents)} en {dest_label}.",
                        "action_url": action_url,
                    },
                )
            except Exception:
                logger.debug("No se pudo crear notificación para referrer %s", referrer_id, exc_info=True)

    if inv_cents > 0:
        inv_entry = await _insert_ledger_entry_idempotent(
            database=db,
            user_id=invited_id,
            wallet_type=inv_wallet,
            entry_kind="referral_invited",
            program=invited_role,
            attribution_id=attribution["id"],
            amount_cents=inv_cents,
        )
        if inv_entry:
            awarded.append(inv_entry)
            dest_label = "crédito en comisiones" if inv_wallet == "coach_commission" else "saldo promocional"
            action_url = "/profesional?tab=referrals" if invited_role == "coach" else "/cuenta/recompensas"
            try:
                await db.insert(
                    "notifications",
                    {
                        "user_id": invited_id,
                        "kind": "referral_reward_earned",
                        "title": f"Recompensa de bienvenida: +{_format_euros(inv_cents)}",
                        "body": f"Tienes {_format_euros(inv_cents)} disponibles en {dest_label}.",
                        "action_url": action_url,
                    },
                )
            except Exception:
                logger.debug("No se pudo crear notificación para invitado %s", invited_id, exc_info=True)

    # Evaluate milestone ladder for referrer's program (total qualified = clients + coaches).
    qualified_rows = await db.select(
        "referral_attributions",
        select="id",
        referrer_user_id=f"eq.{referrer_id}",
        referrer_program=f"eq.{referrer_program}",
        status="eq.qualified",
    )
    total_qualified = len(qualified_rows)

    defs = COACH_MILESTONE_DEFS if referrer_program == "coach" else CLIENT_MILESTONE_DEFS
    entry_kind: Literal["client_milestone", "coach_milestone"] = (
        "coach_milestone" if referrer_program == "coach" else "client_milestone"
    )
    wallet_type: Literal["client_promo", "coach_commission"] = (
        "coach_commission" if referrer_program == "coach" else "client_promo"
    )
    action_url = "/profesional?tab=referrals" if referrer_program == "coach" else "/cuenta/recompensas"

    for item in defs:
        threshold = item["threshold"]
        if total_qualified < threshold:
            continue
        credit_key = item.get("credit_key")
        milestone_cents = int(cfg.get(credit_key) or 0) if credit_key else 0
        milestone_entry = await _insert_ledger_entry_idempotent(
            database=db,
            user_id=referrer_id,
            wallet_type=wallet_type,
            entry_kind=entry_kind,
            program=referrer_program,
            milestone=threshold,
            amount_cents=milestone_cents,
        )
        if milestone_entry:
            awarded.append(milestone_entry)
            body = (
                f"Has desbloqueado {item['label']} y sumado {_format_euros(milestone_cents)}."
                if milestone_cents > 0
                else f"Has alcanzado {item['label']} con {threshold} {'invitación' if threshold == 1 else 'invitaciones'}."
            )
            try:
                await db.insert(
                    "notifications",
                    {
                        "user_id": referrer_id,
                        "kind": "referral_milestone",
                        "title": f"Nuevo nivel: {item['label']}",
                        "body": body,
                        "action_url": action_url,
                    },
                )
            except Exception:
                logger.debug("No se pudo crear notificación de hito para %s", referrer_id, exc_info=True)

    return {"awarded": awarded}


async def count_coach_qualifying_activity(
    coach_id: str,
    *,
    database: Any = None,
) -> dict[str, Any]:
    """Count verified status, completed paid & attended individual sessions (single or package;
    group sessions count once per group_session_id), and distinct clients for an invited coach."""
    db = database or default_db
    coaches, bookings, payments = await asyncio.gather(
        db.select("coach_profiles", select="user_id,verification_status", user_id=f"eq.{coach_id}", limit="1"),
        db.select(
            "bookings",
            select="id,consumer_id,package_id,status,outcome_status,outcome_finalized_at,completed_at",
            coach_id=f"eq.{coach_id}",
            status="eq.completed",
        ),
        db.select(
            "payments",
            select="id,booking_id,package_id,status",
            coach_id=f"eq.{coach_id}",
        ),
    )
    verified = bool(coaches and coaches[0].get("verification_status") == "verified")
    valid_booking_payments: dict[str, str] = {}
    valid_package_payments: dict[str, str] = {}
    for pay in payments:
        if pay.get("status") not in VALID_PAID_STATUSES:
            continue
        if pay.get("booking_id"):
            valid_booking_payments[pay["booking_id"]] = pay["id"]
        if pay.get("package_id"):
            valid_package_payments[pay["package_id"]] = pay["id"]

    counted_session_keys: set[str] = set()
    distinct_clients: set[str] = set()
    last_booking_id: str | None = None
    last_payment_id: str | None = None

    for booking in bookings:
        if booking.get("status") != "completed":
            continue
        if not booking.get("outcome_finalized_at"):
            continue
        if booking.get("outcome_status") not in ATTENDED_OUTCOMES:
            continue
        payment_id = valid_booking_payments.get(booking["id"])
        if not payment_id and booking.get("package_id"):
            payment_id = valid_package_payments.get(booking["package_id"])
        if not payment_id:
            continue

        # Future COA-55 compatibility: group sessions count once per group session imparted.
        session_key = str(booking.get("group_session_id") or booking["id"])
        counted_session_keys.add(session_key)
        if booking.get("consumer_id"):
            distinct_clients.add(booking["consumer_id"])
        last_booking_id = booking["id"]
        last_payment_id = payment_id

    return {
        "verified": verified,
        "valid_sessions": len(counted_session_keys),
        "distinct_clients": len(distinct_clients),
        "qualifying_booking_id": last_booking_id,
        "qualifying_payment_id": last_payment_id,
    }


async def evaluate_invited_coach_referral(
    coach_id: str,
    *,
    database: Any = None,
) -> dict[str, Any] | None:
    """Qualify an invited coach once verified with >= min_sessions across >= min_clients."""
    db = database or default_db
    attributions = await db.select("referral_attributions", invited_user_id=f"eq.{coach_id}", limit="1")
    if not attributions:
        return None
    attribution = attributions[0]
    if attribution.get("status") != "attributed":
        return attribution

    cfg, activity = await asyncio.gather(
        get_referral_settings(db),
        count_coach_qualifying_activity(coach_id, database=db),
    )
    if not (
        activity["verified"]
        and activity["valid_sessions"] >= cfg["coach_qualifying_min_sessions"]
        and activity["distinct_clients"] >= cfg["coach_qualifying_min_clients"]
    ):
        return attribution

    now_iso = datetime.now(timezone.utc).isoformat()
    updated = await db.update(
        "referral_attributions",
        {
            "invited_role": "coach",
            "status": "qualified",
            "qualified_at": now_iso,
            "qualifying_booking_id": activity["qualifying_booking_id"],
            "qualifying_payment_id": activity["qualifying_payment_id"],
            "updated_at": now_iso,
        },
        id=f"eq.{attribution['id']}",
        status="eq.attributed",
    )
    if not updated:
        return attribution
    qualified_row = updated[0]
    await award_referral_and_milestones(qualified_row, database=db)
    return qualified_row


async def sync_pending_referral_qualifications(
    *,
    user_id: str | None = None,
    database: Any = None,
) -> int:
    """Idempotently qualify pending attributions whose sessions finalized via lifecycle or verification."""
    db = database or default_db
    if user_id:
        inbound, outbound = await asyncio.gather(
            db.select("referral_attributions", invited_user_id=f"eq.{user_id}", status="eq.attributed"),
            db.select("referral_attributions", referrer_user_id=f"eq.{user_id}", status="eq.attributed"),
        )
        seen: set[str] = set()
        pending = []
        for row in [*inbound, *outbound]:
            if row["id"] not in seen:
                seen.add(row["id"])
                pending.append(row)
    else:
        pending = await db.select("referral_attributions", status="eq.attributed", limit="100")

    qualified_now = 0
    for attr in pending:
        invited_id = attr["invited_user_id"]
        # 1. Check client completion (first paid, finalized & attended session).
        client_bookings = await db.select(
            "bookings",
            select="id,package_id,status,outcome_status,outcome_finalized_at",
            consumer_id=f"eq.{invited_id}",
            status="eq.completed",
        )
        client_qualified = False
        for booking in client_bookings:
            if not booking.get("outcome_finalized_at") or booking.get("outcome_status") not in ATTENDED_OUTCOMES:
                continue
            paid_rows = await db.select("payments", booking_id=f"eq.{booking['id']}", status="in.(paid,partially_refunded)", limit="1")
            if not paid_rows and booking.get("package_id"):
                paid_rows = await db.select("payments", package_id=f"eq.{booking['package_id']}", status="in.(paid,partially_refunded)", limit="1")
            if paid_rows:
                res = await evaluate_referral_for_payment(
                    consumer_id=invited_id,
                    payment_id=paid_rows[0]["id"],
                    booking_id=booking["id"],
                    card_fingerprint=paid_rows[0].get("card_fingerprint"),
                    booking_completed=True,
                    database=db,
                )
                if res and res.get("status") == "qualified":
                    qualified_now += 1
                    client_qualified = True
                break
        if client_qualified:
            continue

        # 2. Check invited coach qualification (verified + 3 paid sessions with 2 distinct clients).
        coach_res = await evaluate_invited_coach_referral(invited_id, database=db)
        if coach_res and coach_res.get("status") == "qualified":
            qualified_now += 1

    return qualified_now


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


def _short_person_label(display_name: str | None, role: str) -> str:
    clean = (display_name or "").strip()
    if not clean:
        return "Entrenador invitado" if role == "coach" else "Cliente invitado"
    parts = clean.split()
    if len(parts) == 1:
        return parts[0][:24]
    return f"{parts[0]} {parts[1][0].upper()}."[:28]


def _build_program_milestones(
    *,
    program: ReferralProgram,
    total_qualified: int,
    cfg: dict[str, Any],
    ledger_milestones: dict[int, int],
) -> list[dict[str, Any]]:
    defs = COACH_MILESTONE_DEFS if program == "coach" else CLIENT_MILESTONE_DEFS
    result: list[dict[str, Any]] = []
    for item in defs:
        threshold = item["threshold"]
        credit_key = item.get("credit_key")
        configured_cents = int(cfg.get(credit_key) or 0) if credit_key else 0
        earned_cents = ledger_milestones.get(threshold)
        reached = total_qualified >= threshold or earned_cents is not None
        label_key = item.get("label_key")
        custom_benefit = str(cfg.get(label_key) or "").strip() if label_key else ""
        if threshold == 1 and program == "client":
            benefit = (
                f"Bonificación por invitación (+{_format_euros(cfg['client_to_client_referrer_cents'])} amigo / "
                f"+{_format_euros(cfg['client_to_coach_referrer_cents'])} entrenador) y estadísticas compartidas con amigos"
            )
        elif threshold == 1 and program == "coach":
            benefit = (
                f"Crédito en comisiones por invitación (+{_format_euros(cfg['coach_to_client_referrer_cents'])} cliente / "
                f"+{_format_euros(cfg['coach_to_coach_referrer_cents'])} entrenador)"
            )
        else:
            benefit = custom_benefit or item.get("benefit")
        result.append({
            "threshold": threshold,
            "code": item["code"],
            "label": item["label"],
            "icon_key": item["icon_key"],
            "reached": reached,
            "credit_cents": earned_cents if reached and earned_cents is not None else configured_cents,
            "configured_credit_cents": configured_cents,
            "benefit": benefit,
            "permanent": bool(item.get("permanent")),
        })
    return result


def _current_milestone_label(milestones: list[dict[str, Any]]) -> dict[str, Any] | None:
    reached = [item for item in milestones if item["reached"]]
    if not reached:
        return None
    top = reached[-1]
    return {
        "threshold": top["threshold"],
        "code": top["code"],
        "label": top["label"],
        "icon_key": top["icon_key"],
    }


def _compute_coach_credit_totals(
    ledger_rows: list[dict[str, Any]],
    coach_payments: list[dict[str, Any]],
) -> tuple[int, int, int]:
    earned = sum(
        int(row.get("amount_cents") or 0)
        for row in ledger_rows
        if row.get("wallet_type") == "coach_commission" and row.get("status") == "active"
    )
    consumed_active = 0
    used_paid = 0
    for pay in coach_payments:
        credit = int(pay.get("coach_commission_credit_cents") or 0)
        if credit <= 0:
            continue
        status = pay.get("status")
        if status not in CONSUMED_PAYMENT_STATUSES:
            continue
        refunded = int(pay.get("coach_commission_credit_refunded_cents") or 0) if status == "partially_refunded" else 0
        net = max(0, credit - refunded)
        consumed_active += net
        if status in VALID_PAID_STATUSES:
            used_paid += net
    return max(0, earned - consumed_active), earned, used_paid


async def get_my_referral_state(
    user_id: str,
    *,
    database: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    db = database or default_db
    current_time = now or datetime.now(timezone.utc)

    # Batch 1: fetch all core user state in a single parallel roundtrip.
    (
        code_rows,
        profile_rows,
        inbound_rows,
        outbound_rows,
        cfg,
        coach_rows,
        ledger_rows,
        coach_payments,
    ) = await asyncio.gather(
        db.select("referral_codes", user_id=f"eq.{user_id}"),
        db.select("profiles", select="display_name,created_at", id=f"eq.{user_id}", limit="1"),
        db.select("referral_attributions", invited_user_id=f"eq.{user_id}", limit="1"),
        db.select(
            "referral_attributions",
            select="id,invited_user_id,referral_code_used,referrer_program,invited_role,status,blocked_reason,blocked_notice,revoked_reason,qualified_at,created_at",
            referrer_user_id=f"eq.{user_id}",
            order="created_at.desc",
        ),
        get_referral_settings(db),
        db.select("coach_profiles", select="user_id,verification_status,apply_commission_credit", user_id=f"eq.{user_id}", limit="1"),
        db.select("referral_reward_ledger", user_id=f"eq.{user_id}"),
        db.select(
            "payments",
            select="id,booking_id,package_id,amount_cents,platform_fee_cents,coach_commission_credit_cents,coach_commission_credit_refunded_cents,status,created_at",
            coach_id=f"eq.{user_id}",
            coach_commission_credit_cents="gt.0",
            order="created_at.desc",
            limit="50",
        ),
    )

    profile = profile_rows[0] if profile_rows else {}
    existing_client_code = next(
        (row for row in code_rows if (row.get("program") or "client") == "client"),
        None,
    )
    existing_coach_code = next(
        (row for row in code_rows if row.get("program") == "coach"),
        None,
    )

    async def _resolve_client_code() -> dict[str, Any]:
        if existing_client_code:
            return existing_client_code
        return await ensure_user_referral_code(
            user_id,
            display_name=profile.get("display_name"),
            program="client",
            database=db,
        )

    async def _resolve_coach_code() -> dict[str, Any] | None:
        if not coach_rows:
            return None
        if existing_coach_code:
            return existing_coach_code
        return await ensure_user_referral_code(
            user_id,
            display_name=profile.get("display_name"),
            program="coach",
            database=db,
        )

    code_row, coach_code_row = await asyncio.gather(_resolve_client_code(), _resolve_coach_code())
    inbound = inbound_rows[0] if inbound_rows else None

    # Only check post-signup manual code eligibility if unattributed AND within the 24h window.
    within_manual_window = False
    if inbound is None:
        created_raw = profile.get("created_at")
        if created_raw:
            created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
            within_manual_window = current_time - created_at <= timedelta(hours=MANUAL_POST_SIGNUP_WINDOW_HOURS)
        else:
            within_manual_window = True

    invited_ids = sorted({row["invited_user_id"] for row in outbound_rows if row.get("invited_user_id")})

    # Batch 2 (only if needed): run optional lookups in parallel instead of sequentially.
    async def _check_no_bookings() -> bool:
        if not within_manual_window:
            return False
        b_rows, p_rows = await asyncio.gather(
            db.select("bookings", select="id", consumer_id=f"eq.{user_id}", limit="1"),
            db.select("booking_packages", select="id", consumer_id=f"eq.{user_id}", limit="1"),
        )
        return not b_rows and not p_rows

    async def _load_invited_meta() -> tuple[dict[str, str], set[str]]:
        if not invited_ids:
            return {}, set()
        id_filter = f"in.({','.join(invited_ids)})"
        prof_rows, inv_coaches = await asyncio.gather(
            db.select("profiles", select="id,display_name", id=id_filter),
            db.select("coach_profiles", select="user_id,verification_status", user_id=id_filter),
        )
        return (
            {row["id"]: row.get("display_name") or "" for row in prof_rows},
            {row["user_id"] for row in inv_coaches},
        )

    can_apply_manual, (invited_profiles, invited_coach_ids) = await asyncio.gather(
        _check_no_bookings(),
        _load_invited_meta(),
    )

    # Build lookup of active referrer rewards by attribution_id and milestones by (program, milestone).
    reward_by_attr: dict[str, int] = {}
    client_milestones_earned: dict[int, int] = {}
    coach_milestones_earned: dict[int, int] = {}
    client_earned_cents = 0

    for entry in ledger_rows:
        if entry.get("status") != "active":
            continue
        cents = int(entry.get("amount_cents") or 0)
        if entry.get("wallet_type") == "client_promo":
            client_earned_cents += cents
        if entry.get("entry_kind") == "referral_referrer" and entry.get("attribution_id"):
            reward_by_attr[entry["attribution_id"]] = cents
        elif entry.get("entry_kind") == "client_milestone" and entry.get("milestone") is not None:
            client_milestones_earned[int(entry["milestone"])] = cents
        elif entry.get("entry_kind") == "coach_milestone" and entry.get("milestone") is not None:
            coach_milestones_earned[int(entry["milestone"])] = cents

    # Pre-fetch coach progress only for pending invited coaches (up to 15 most recent).
    pending_coach_progress: dict[str, dict[str, Any]] = {}
    pending_invited_coaches = [
        row["invited_user_id"]
        for row in outbound_rows
        if row.get("status") == "attributed"
        and (row.get("invited_role") == "coach" or row["invited_user_id"] in invited_coach_ids)
    ][:15]
    if pending_invited_coaches:
        progress_results = await asyncio.gather(
            *(count_coach_qualifying_activity(cid, database=db) for cid in pending_invited_coaches)
        )
        for cid, prog in zip(pending_invited_coaches, progress_results):
            pending_coach_progress[cid] = {
                "verified": prog["verified"],
                "valid_sessions": prog["valid_sessions"],
                "min_sessions": cfg["coach_qualifying_min_sessions"],
                "distinct_clients": prog["distinct_clients"],
                "min_clients": cfg["coach_qualifying_min_clients"],
            }

    def build_program_block(program: ReferralProgram) -> dict[str, Any]:
        rows = [row for row in outbound_rows if (row.get("referrer_program") or "client") == program]
        qualified = [row for row in rows if row.get("status") == "qualified"]
        clients_invited = sum(1 for row in qualified if row.get("invited_role") != "coach")
        coaches_invited = sum(1 for row in qualified if row.get("invited_role") == "coach")
        total_qualified = len(qualified)
        pending_count = sum(1 for row in rows if row.get("status") == "attributed")
        blocked_or_revoked = sum(1 for row in rows if row.get("status") in {"reward_blocked", "revoked"})

        earned_map = coach_milestones_earned if program == "coach" else client_milestones_earned
        milestones = _build_program_milestones(
            program=program,
            total_qualified=total_qualified,
            cfg=cfg,
            ledger_milestones=earned_map,
        )
        invitations = []
        for row in rows[:25]:
            inv_uid = row["invited_user_id"]
            eff_role = "coach" if (row.get("invited_role") == "coach" or inv_uid in invited_coach_ids) else "client"
            expected_ref_cents, _, _, _ = _pair_reward_amounts(program, eff_role, cfg)
            invitations.append({
                "id": row["id"],
                "label": _short_person_label(invited_profiles.get(inv_uid), eff_role),
                "invited_role": eff_role,
                "status": row.get("status") or "attributed",
                "reward_cents": reward_by_attr.get(row["id"], expected_ref_cents if row.get("status") == "qualified" else 0),
                "expected_reward_cents": expected_ref_cents,
                "blocked_notice": row.get("blocked_notice"),
                "revoked_reason": row.get("revoked_reason"),
                "qualified_at": row.get("qualified_at"),
                "created_at": row.get("created_at"),
                "coach_progress": pending_coach_progress.get(inv_uid) if row.get("status") == "attributed" and eff_role == "coach" else None,
            })

        return {
            "total_invited": len(rows),
            "clients_invited": clients_invited,
            "coaches_invited": coaches_invited,
            "total_qualified": total_qualified,
            "pending_count": pending_count,
            "blocked_or_revoked_count": blocked_or_revoked,
            "current_level": _current_milestone_label(milestones),
            "milestones": milestones,
            "invitations": invitations,
        }

    client_block = build_program_block("client")
    client_total = client_block["total_qualified"]
    client_program = {
        **client_block,
        "code": code_row["code"],
        "is_custom": bool(code_row.get("is_custom")),
        "earned_cents": client_earned_cents,
        "entitlements": {
            "shared_stats": client_total >= 1,
            "private_challenges": client_total >= 3,
            "together_wrapped": client_total >= 10,
            "permanent_referente": client_total >= 50,
        },
    }

    coach_program: dict[str, Any] | None = None
    if coach_rows:
        coach_profile = coach_rows[0]
        balance_cents, earned_cents, used_cents = _compute_coach_credit_totals(ledger_rows, coach_payments)
        coach_block = build_program_block("coach")
        coach_total = coach_block["total_qualified"]
        recent_uses = [
            {
                "payment_id": pay["id"],
                "booking_id": pay.get("booking_id"),
                "package_id": pay.get("package_id"),
                "credit_cents": max(
                    0,
                    int(pay.get("coach_commission_credit_cents") or 0)
                    - (int(pay.get("coach_commission_credit_refunded_cents") or 0) if pay.get("status") == "partially_refunded" else 0),
                ),
                "status": pay.get("status"),
                "created_at": pay.get("created_at"),
            }
            for pay in coach_payments
            if pay.get("status") in VALID_PAID_STATUSES
        ][:10]
        coach_program = {
            **coach_block,
            "code": coach_code_row["code"] if coach_code_row else code_row["code"],
            "is_custom": bool(coach_code_row.get("is_custom")) if coach_code_row else False,
            "commission_credit_balance_cents": balance_cents,
            "commission_credit_earned_cents": earned_cents,
            "commission_credit_used_cents": used_cents,
            "apply_commission_credit": bool(coach_profile.get("apply_commission_credit", True)),
            "advanced_promo_kit_unlocked": coach_total >= 3,
            "recent_credit_uses": recent_uses,
        }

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
        "config": {
            "client_to_client_referrer_cents": cfg["client_to_client_referrer_cents"],
            "client_to_client_invited_cents": cfg["client_to_client_invited_cents"],
            "client_to_coach_referrer_cents": cfg["client_to_coach_referrer_cents"],
            "client_to_coach_invited_cents": cfg["client_to_coach_invited_cents"],
            "coach_to_client_referrer_cents": cfg["coach_to_client_referrer_cents"],
            "coach_to_client_invited_cents": cfg["coach_to_client_invited_cents"],
            "coach_to_coach_referrer_cents": cfg["coach_to_coach_referrer_cents"],
            "coach_to_coach_invited_cents": cfg["coach_to_coach_invited_cents"],
            "coach_qualifying_min_sessions": cfg["coach_qualifying_min_sessions"],
            "coach_qualifying_min_clients": cfg["coach_qualifying_min_clients"],
        },
        "client_program": client_program,
        "coach_program": coach_program,
    }


async def get_public_coach_referral_recognitions(
    coach_ids: list[str],
    *,
    database: Any = None,
) -> dict[str, list[dict[str, Any]]]:
    """Return earned coach referral recognitions for public profiles, kept separate from
    professional reputation and never used in matching."""
    db = database or default_db
    if not coach_ids:
        return {}
    ids_filter = f"in.({','.join(sorted(set(coach_ids)))})"
    try:
        rows = await db.select(
            "referral_attributions",
            select="referrer_user_id,qualified_at",
            referrer_user_id=ids_filter,
            referrer_program="eq.coach",
            status="eq.qualified",
        )
    except Exception:
        return {}

    by_coach: dict[str, list[str | None]] = defaultdict(list)
    for row in rows:
        by_coach[row["referrer_user_id"]].append(row.get("qualified_at"))

    result: dict[str, list[dict[str, Any]]] = {}
    for cid in coach_ids:
        qualified_dates = sorted((d for d in by_coach.get(cid, []) if d))
        count = len(by_coach.get(cid, []))
        badges: list[dict[str, Any]] = []
        for item in COACH_MILESTONE_DEFS:
            threshold = item["threshold"]
            if count >= threshold:
                badges.append({
                    "code": item["code"],
                    "label": item["label"],
                    "icon_key": item["icon_key"],
                    "threshold": threshold,
                    "permanent": bool(item.get("permanent")),
                    "achieved_at": qualified_dates[threshold - 1] if len(qualified_dates) >= threshold else None,
                })
        result[cid] = badges
    return result


async def get_admin_referrals_overview(
    *,
    database: Any = None,
) -> dict[str, Any]:
    db = database or default_db
    cfg, rec_rows, attributions, ledger_rows, promo_payments, coach_payments = await asyncio.gather(
        get_referral_settings(db),
        db.select("coach_recognition_settings", select="min_fee_floor_bps", id="eq.1", limit="1"),
        db.select("referral_attributions", select="id,referrer_program,invited_role,status"),
        db.select("referral_reward_ledger", select="wallet_type,entry_kind,amount_cents,status"),
        db.select(
            "payments",
            select="promo_credit_cents,promo_credit_refunded_cents,status",
            promo_credit_cents="gt.0",
        ),
        db.select(
            "payments",
            select="coach_commission_credit_cents,coach_commission_credit_refunded_cents,status",
            coach_commission_credit_cents="gt.0",
        ),
    )
    min_fee_floor_bps = int(rec_rows[0]["min_fee_floor_bps"]) if rec_rows else 800

    total_attributions = len(attributions)
    qualified_count = sum(1 for row in attributions if row.get("status") == "qualified")
    pending_count = sum(1 for row in attributions if row.get("status") == "attributed")
    blocked_count = sum(1 for row in attributions if row.get("status") == "reward_blocked")
    revoked_count = sum(1 for row in attributions if row.get("status") == "revoked")

    client_promo_issued_cents = sum(
        int(row.get("amount_cents") or 0)
        for row in ledger_rows
        if row.get("wallet_type") == "client_promo" and row.get("status") == "active"
    )
    coach_credit_issued_cents = sum(
        int(row.get("amount_cents") or 0)
        for row in ledger_rows
        if row.get("wallet_type") == "coach_commission" and row.get("status") == "active"
    )
    revoked_rewards_cents = sum(
        int(row.get("amount_cents") or 0)
        for row in ledger_rows
        if row.get("status") == "revoked"
    )

    client_promo_redeemed_cents = sum(
        max(
            0,
            int(pay.get("promo_credit_cents") or 0)
            - (int(pay.get("promo_credit_refunded_cents") or 0) if pay.get("status") == "partially_refunded" else 0),
        )
        for pay in promo_payments
        if pay.get("status") in VALID_PAID_STATUSES
    )
    coach_credit_used_cents = sum(
        max(
            0,
            int(pay.get("coach_commission_credit_cents") or 0)
            - (int(pay.get("coach_commission_credit_refunded_cents") or 0) if pay.get("status") == "partially_refunded" else 0),
        )
        for pay in coach_payments
        if pay.get("status") in VALID_PAID_STATUSES
    )

    total_active_cost_cents = client_promo_issued_cents + coach_credit_issued_cents
    avg_cost_per_qualified_cents = round(total_active_cost_cents / qualified_count) if qualified_count > 0 else 0

    return {
        "settings": cfg,
        "min_fee_floor_bps": min_fee_floor_bps,
        "metrics": {
            "total_attributions": total_attributions,
            "qualified_count": qualified_count,
            "pending_count": pending_count,
            "blocked_count": blocked_count,
            "revoked_count": revoked_count,
            "client_promo_issued_cents": client_promo_issued_cents,
            "client_promo_redeemed_cents": client_promo_redeemed_cents,
            "coach_credit_issued_cents": coach_credit_issued_cents,
            "coach_credit_used_cents": coach_credit_used_cents,
            "revoked_rewards_cents": revoked_rewards_cents,
            "total_active_cost_cents": total_active_cost_cents,
            "avg_cost_per_qualified_cents": avg_cost_per_qualified_cents,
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

    code_rows = await db.select("referral_codes", select="user_id,code,program", code=f"ilike.{code}", limit="1")
    if not code_rows:
        raise HTTPException(404, "No encontramos ese código de invitación.")

    referrer_user_id = code_rows[0]["user_id"]
    code_program_raw = code_rows[0].get("program")
    inferred_code_program: ReferralProgram | None = (
        code_program_raw
        if code_program_raw in {"client", "coach"}
        else infer_program_from_code(code_rows[0].get("code"))
    )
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

    resolved_program = inferred_code_program or referrer_program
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
    If the qualifying booking is completed & paid without fraud, marks it qualified
    and credits both parties + any reached milestones idempotently.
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
        patch["invited_role"] = "client"
        patch["qualified_at"] = now_iso

    if len(patch) == 1:
        return attribution

    updated = await db.update(
        "referral_attributions",
        patch,
        id=f"eq.{attribution['id']}",
        status="eq.attributed",
    )
    if not updated:
        return attribution
    result = updated[0]
    if booking_completed and result.get("status") == "qualified":
        await award_referral_and_milestones(result, database=db)
    return result


async def revoke_referral_for_booking_or_payment(
    *,
    booking_id: str | None = None,
    payment_id: str | None = None,
    coach_id: str | None = None,
    reason: Literal["booking_cancelled", "payment_refunded"],
    database: Any = None,
) -> list[dict[str, Any]]:
    """Revoke referral attributions and their ledger reward entries when a qualifying
    session is cancelled or fully refunded."""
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

    # If a refunded/cancelled session belonged to an invited coach who had qualified,
    # check if they still meet the minimum sessions & distinct clients threshold.
    if coach_id:
        coach_attrs = await db.select(
            "referral_attributions",
            invited_user_id=f"eq.{coach_id}",
            invited_role="eq.coach",
            status="eq.qualified",
            limit="1",
        )
        if coach_attrs:
            attr = coach_attrs[0]
            cfg, activity = await asyncio.gather(
                get_referral_settings(db),
                count_coach_qualifying_activity(coach_id, database=db),
            )
            still_valid = (
                activity["verified"]
                and activity["valid_sessions"] >= cfg["coach_qualifying_min_sessions"]
                and activity["distinct_clients"] >= cfg["coach_qualifying_min_clients"]
            )
            if not still_valid and all(row["id"] != attr["id"] for row in targets):
                targets.append(attr)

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
        if updated:
            revoked.extend(updated)
            try:
                await db.update(
                    "referral_reward_ledger",
                    {
                        "status": "revoked",
                        "revoked_at": now_iso,
                        "revoked_reason": reason,
                    },
                    attribution_id=f"eq.{row['id']}",
                    status="eq.active",
                )
            except Exception:
                logger.debug("No se pudieron revocar entradas del ledger para %s", row["id"], exc_info=True)
    return revoked
