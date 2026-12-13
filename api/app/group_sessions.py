from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import date, datetime, time as datetime_time, timedelta, timezone
import logging
import time
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import HTTPException
import stripe

from .communications import publish_event
from .config import settings
from .referrals import (
    evaluate_referral_for_payment,
    revoke_referral_for_booking_or_payment,
    stripe_card_fingerprint,
)
from .schemas import (
    AdminGroupSessionSettingsRequest,
    GroupScheduleBatchCreateRequest,
    GroupScheduleCreateRequest,
    GroupSeatCheckoutRequest,
    GroupSessionCreateRequest,
    GroupSessionDecisionRequest,
)
from .services import (
    accepts_booking_date,
    group_bookings_by_session,
    assert_user_capability,
    db,
    notify_user,
    prepare_checkout_payment,
    provision_meeting,
    require_ready_stripe_account,
    snapshot_service_location,
    stripe_receipt_url,
)

logger = logging.getLogger(__name__)

ACTIVE_GROUP_STATUSES = ("open", "awaiting_coach_decision", "confirmed", "confirmed_reduced")
SEAT_HOLDING_BOOKING_STATUSES = ("pending_payment", "confirmed")
MIN_FINAL_CONFIRM_HOURS_FLOOR = 12

DEFAULT_GROUP_SETTINGS: dict[str, Any] = {
    "id": 1,
    "default_min_check_hours": 24,
    "default_final_confirm_hours": 12,
    "min_allowed_min_check_hours": 12,
    "max_allowed_min_check_hours": 72,
    "min_allowed_final_confirm_hours": 12,
    "max_allowed_final_confirm_hours": 48,
    "stripe_fee_percent_bps": 150,
    "stripe_fee_fixed_cents": 25,
}


def _parse_dt(value: Any) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _normalize_dt(value: datetime) -> datetime:
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)


def _format_local_when(value: datetime | str | None, timezone_name: str = "Europe/Madrid") -> str:
    dt = _parse_dt(value)
    if not dt:
        return ""
    try:
        local_dt = dt.astimezone(ZoneInfo(timezone_name))
    except Exception:
        local_dt = dt
    return local_dt.strftime("%d/%m a las %H:%M")


def _normalize_settings(raw: dict[str, Any] | None) -> dict[str, Any]:
    merged = {**DEFAULT_GROUP_SETTINGS, **(raw or {})}
    return {
        "id": 1,
        "default_min_check_hours": int(merged["default_min_check_hours"]),
        "default_final_confirm_hours": int(merged["default_final_confirm_hours"]),
        "min_allowed_min_check_hours": int(merged["min_allowed_min_check_hours"]),
        "max_allowed_min_check_hours": int(merged["max_allowed_min_check_hours"]),
        "min_allowed_final_confirm_hours": max(MIN_FINAL_CONFIRM_HOURS_FLOOR, int(merged["min_allowed_final_confirm_hours"])),
        "max_allowed_final_confirm_hours": int(merged["max_allowed_final_confirm_hours"]),
        "stripe_fee_percent_bps": int(merged["stripe_fee_percent_bps"]),
        "stripe_fee_fixed_cents": int(merged["stripe_fee_fixed_cents"]),
        "updated_at": merged.get("updated_at"),
    }


async def get_group_session_settings(database: Any | None = None) -> dict[str, Any]:
    target = database or db
    if not getattr(target, "ready", False):
        return _normalize_settings(None)
    rows = await target.select("group_session_settings", id="eq.1", limit="1")
    return _normalize_settings(rows[0] if rows else None)


async def update_group_session_settings(
    admin_id: str,
    payload: AdminGroupSessionSettingsRequest,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    updated = await target.upsert(
        "group_session_settings",
        {
            "id": 1,
            **payload.model_dump(),
            "updated_by": admin_id,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        "id",
    )
    return _normalize_settings(updated)


def validate_coach_group_cutoffs(
    min_check_hours: int | None,
    final_confirm_hours: int | None,
    cfg: dict[str, Any],
) -> tuple[int, int]:
    effective_min = cfg["default_min_check_hours"] if min_check_hours is None else int(min_check_hours)
    effective_final = cfg["default_final_confirm_hours"] if final_confirm_hours is None else int(final_confirm_hours)

    if effective_final < max(MIN_FINAL_CONFIRM_HOURS_FLOOR, cfg["min_allowed_final_confirm_hours"]):
        raise HTTPException(
            422,
            f"La confirmación definitiva debe ser al menos {max(MIN_FINAL_CONFIRM_HOURS_FLOOR, cfg['min_allowed_final_confirm_hours'])} horas antes de la sesión",
        )
    if effective_final > cfg["max_allowed_final_confirm_hours"]:
        raise HTTPException(
            422,
            f"La confirmación definitiva no puede superar {cfg['max_allowed_final_confirm_hours']} horas antes de la sesión",
        )
    if effective_min < cfg["min_allowed_min_check_hours"] or effective_min > cfg["max_allowed_min_check_hours"]:
        raise HTTPException(
            422,
            f"La comprobación del mínimo debe quedar entre {cfg['min_allowed_min_check_hours']} y {cfg['max_allowed_min_check_hours']} horas antes",
        )
    if effective_min < effective_final:
        raise HTTPException(
            422,
            "La comprobación del mínimo debe ocurrir antes o a la vez que la confirmación definitiva",
        )
    return effective_min, effective_final


def compute_session_deadlines(
    starts_at: datetime,
    service: dict[str, Any],
    cfg: dict[str, Any],
    *,
    override_min_check_hours: int | None = None,
    override_final_confirm_hours: int | None = None,
    now: datetime | None = None,
) -> tuple[datetime, datetime]:
    now_dt = now or datetime.now(timezone.utc)
    start_utc = _normalize_dt(starts_at)
    min_hours, final_hours = validate_coach_group_cutoffs(
        override_min_check_hours if override_min_check_hours is not None else service.get("group_min_check_hours"),
        override_final_confirm_hours if override_final_confirm_hours is not None else service.get("group_final_confirm_hours"),
        cfg,
    )
    min_check_at = start_utc - timedelta(hours=min_hours)
    final_confirm_at = start_utc - timedelta(hours=final_hours)
    if final_confirm_at <= now_dt:
        raise HTTPException(
            422,
            f"La sesión debe programarse con más de {final_hours} horas de antelación para respetar el plazo de confirmación",
        )
    return min_check_at, final_confirm_at


def estimate_stripe_fee_cents(amount_cents: int, cfg: dict[str, Any]) -> int:
    if amount_cents <= 0:
        return 0
    return round(amount_cents * int(cfg["stripe_fee_percent_bps"]) / 10000) + int(cfg["stripe_fee_fixed_cents"])


def resolve_stripe_charge_fee_cents(
    payment_intent_id: str | None,
    amount_cents: int,
    cfg: dict[str, Any],
) -> int:
    """Read actual Stripe processing fee from balance_transaction when available; estimate otherwise."""
    if amount_cents <= 0:
        return 0
    if payment_intent_id and settings.stripe_secret_key:
        stripe.api_key = settings.stripe_secret_key
        try:
            intent = stripe.PaymentIntent.retrieve(
                payment_intent_id,
                expand=["latest_charge.balance_transaction"],
            )
            charge = intent.get("latest_charge")
            bt = charge.get("balance_transaction") if isinstance(charge, dict) else None
            if isinstance(bt, dict) and bt.get("fee") is not None:
                return max(0, int(bt["fee"]))
        except stripe.StripeError as exc:
            logger.warning("No se pudo leer la comisión real de Stripe para %s: %s", payment_intent_id, exc)
    return estimate_stripe_fee_cents(amount_cents, cfg)


def refund_group_stripe_payment(
    payment: dict[str, Any],
    payment_intent_id: str,
    idempotency_key: str,
) -> dict[str, Any]:
    if not settings.stripe_secret_key:
        if settings.demo_mode and settings.environment in {"development", "test", "testing"}:
            return {"id": f"demo-refund-{payment_intent_id}", "status": "succeeded"}
        raise HTTPException(503, "Stripe no está configurado")
    stripe.api_key = settings.stripe_secret_key
    try:
        intent = stripe.PaymentIntent.retrieve(payment_intent_id)
        latest_charge = intent.get("latest_charge")
        if not latest_charge:
            raise HTTPException(409, "El pago todavía no tiene un cargo reembolsable")
        settlement_mode = payment.get("settlement_mode") or "destination"
        transfer_status = payment.get("transfer_status") or "immediate"
        if settlement_mode == "separate_transfer":
            if transfer_status == "transferred" and payment.get("stripe_transfer_id"):
                stripe.Transfer.create_reversal(
                    payment["stripe_transfer_id"],
                    idempotency_key=f"{idempotency_key}:rev",
                )
            return stripe.Refund.create(
                charge=latest_charge,
                idempotency_key=idempotency_key,
            )
        return stripe.Refund.create(
            charge=latest_charge,
            reverse_transfer=True,
            refund_application_fee=True,
            idempotency_key=idempotency_key,
        )
    except HTTPException:
        raise
    except stripe.StripeError as exc:
        raise HTTPException(502, "Stripe no pudo procesar el reembolso") from exc


async def refund_and_cancel_group_booking(
    booking: dict[str, Any],
    *,
    cancelled_by: str,
    reason: str,
    cancellation_kind: str,
    refund_reason: str,
    cfg: dict[str, Any],
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    booking_id = booking["id"]
    now_iso = datetime.now(timezone.utc).isoformat()
    payments = await target.select("payments", booking_id=f"eq.{booking_id}", limit="1")
    payment = payments[0] if payments else None
    refund_cents = 0
    refund_id: str | None = None
    stripe_fee_loss_cents = 0

    if payment and payment.get("status") in {"paid", "partially_refunded"}:
        amount_cents = int(payment.get("amount_cents") or booking.get("amount_cents") or 0)
        pi_id = payment.get("stripe_payment_intent_id") or booking.get("stripe_payment_intent_id")
        processing_fee = int(payment.get("stripe_processing_fee_cents") or 0) or resolve_stripe_charge_fee_cents(
            pi_id,
            amount_cents,
            cfg,
        )
        if pi_id:
            refund = refund_group_stripe_payment(
                payment,
                pi_id,
                f"group-refund:{refund_reason}:{booking_id}",
            )
            refund_id = refund.get("id")
        refund_cents = amount_cents
        stripe_fee_loss_cents = processing_fee
        payment_updates: dict[str, Any] = {
            "status": "refunded",
            "stripe_refund_id": refund_id,
            "refund_reason": refund_reason,
            "stripe_processing_fee_cents": processing_fee,
            "stripe_fee_loss_cents": stripe_fee_loss_cents,
            "updated_at": now_iso,
        }
        if payment.get("settlement_mode") == "separate_transfer" and payment.get("transfer_status") == "pending":
            payment_updates["transfer_status"] = "cancelled"
        await target.update("payments", payment_updates, id=f"eq.{payment['id']}")
    elif payment and payment.get("status") == "pending":
        await target.update(
            "payments",
            {
                "status": "cancelled",
                "transfer_status": "cancelled" if payment.get("settlement_mode") == "separate_transfer" else payment.get("transfer_status"),
                "updated_at": now_iso,
            },
            id=f"eq.{payment['id']}",
        )

    await target.update("bookings", {"status": "cancelled", "updated_at": now_iso}, id=f"eq.{booking_id}")
    await revoke_referral_for_booking_or_payment(
        booking_id=booking_id,
        payment_id=payment["id"] if payment else None,
        reason=refund_reason,
        database=target,
    )

    existing_cancel = await target.select("cancellations", booking_id=f"eq.{booking_id}", limit="1")
    if existing_cancel:
        cancellation = existing_cancel[0]
    else:
        cancellation = await target.insert(
            "cancellations",
            {
                "booking_id": booking_id,
                "cancelled_by": cancelled_by,
                "reason": reason[:500],
                "refund_cents": refund_cents,
                "cancellation_kind": cancellation_kind,
            },
        )
    return {
        **cancellation,
        "refund_id": refund_id,
        "stripe_fee_loss_cents": stripe_fee_loss_cents,
        "promo_credit_restored_cents": int(payment.get("promo_credit_cents") or 0) if payment else 0,
    }


async def settle_group_session_transfers(
    session: dict[str, Any],
    database: Any | None = None,
) -> int:
    """Execute deferred Stripe Connect transfers once a group session is definitively confirmed."""
    target = database or db
    bookings = await target.select(
        "bookings",
        select="id,status,coach_id",
        group_session_id=f"eq.{session['id']}",
        status="in.(confirmed,completed)",
    )
    if not bookings:
        return 0
    booking_ids = [item["id"] for item in bookings]
    payments = await target.select(
        "payments",
        booking_id=f"in.({','.join(booking_ids)})",
        settlement_mode="eq.separate_transfer",
        transfer_status="eq.pending",
        status="eq.paid",
    )
    if not payments:
        return 0

    coaches = await target.select("coach_profiles", select="user_id,stripe_account_id", user_id=f"eq.{session['coach_id']}", limit="1")
    stripe_account = coaches[0].get("stripe_account_id") if coaches else None
    transferred_count = 0
    now_iso = datetime.now(timezone.utc).isoformat()

    for payment in payments:
        payout_cents = max(0, int(payment.get("amount_cents") or 0) - int(payment.get("platform_fee_cents") or 0))
        if payout_cents <= 0:
            await target.update(
                "payments",
                {"transfer_status": "transferred", "transferred_at": now_iso, "updated_at": now_iso},
                id=f"eq.{payment['id']}",
            )
            transferred_count += 1
            continue

        if not settings.stripe_secret_key:
            if settings.demo_mode and settings.environment in {"development", "test", "testing"}:
                await target.update(
                    "payments",
                    {
                        "transfer_status": "transferred",
                        "stripe_transfer_id": f"demo-tr-{payment['id']}",
                        "transferred_at": now_iso,
                        "updated_at": now_iso,
                    },
                    id=f"eq.{payment['id']}",
                )
                transferred_count += 1
            continue

        if not stripe_account:
            continue
        stripe.api_key = settings.stripe_secret_key
        try:
            transfer_args: dict[str, Any] = {
                "amount": payout_cents,
                "currency": "eur",
                "destination": stripe_account,
                "transfer_group": f"group_session:{session['id']}",
                "idempotency_key": f"group-transfer:{payment['id']}",
            }
            pi_id = payment.get("stripe_payment_intent_id")
            if pi_id:
                intent = stripe.PaymentIntent.retrieve(pi_id)
                if intent.get("latest_charge"):
                    transfer_args["source_transaction"] = intent["latest_charge"]
            transfer = stripe.Transfer.create(**transfer_args)
            await target.update(
                "payments",
                {
                    "transfer_status": "transferred",
                    "stripe_transfer_id": transfer.get("id"),
                    "transferred_at": now_iso,
                    "updated_at": now_iso,
                },
                id=f"eq.{payment['id']}",
            )
            transferred_count += 1
        except stripe.StripeError as exc:
            logger.warning("No se pudo liquidar transferencia grupal %s: %s", payment["id"], exc)
            await target.update(
                "payments",
                {"transfer_status": "failed", "updated_at": now_iso},
                id=f"eq.{payment['id']}",
            )
    return transferred_count


async def _ensure_shared_group_video_url(session: dict[str, Any], bookings: list[dict[str, Any]], database: Any | None = None) -> str | None:
    target = database or db
    if session.get("video_url"):
        url = session["video_url"]
    else:
        services = await target.select("coach_services", select="mode", id=f"eq.{session['service_id']}", limit="1")
        if not services or services[0].get("mode") == "presencial":
            return None
        if not bookings:
            return None
        url = await provision_meeting(bookings[0]["id"])
        if url:
            await target.update(
                "group_sessions",
                {"video_url": url, "updated_at": datetime.now(timezone.utc).isoformat()},
                id=f"eq.{session['id']}",
            )
    if url:
        now_iso = datetime.now(timezone.utc).isoformat()
        for item in bookings:
            if item.get("video_url") != url:
                await target.update("bookings", {"video_url": url, "updated_at": now_iso}, id=f"eq.{item['id']}")
    return url


async def _notify_safe(user_id: str, kind: str, title: str, body: str, action_url: str = "") -> None:
    try:
        await notify_user(user_id, kind, title, body, action_url)
    except Exception:
        logger.warning("No se pudo enviar notificación grupal (%s) a %s", kind, user_id, exc_info=True)


async def _cancel_session_due_to_minimum(
    session: dict[str, Any],
    confirmed_bookings: list[dict[str, Any]],
    *,
    actor_id: str,
    reason: str,
    cfg: dict[str, Any],
    database: Any | None = None,
) -> int:
    target = database or db
    now_iso = datetime.now(timezone.utc).isoformat()
    await target.update(
        "group_sessions",
        {
            "status": "cancelled_min_not_met",
            "coach_decision": "cancel",
            "coach_decided_at": now_iso,
            "updated_at": now_iso,
        },
        id=f"eq.{session['id']}",
    )
    # Also cancel any pending checkouts so they cannot complete after cancellation.
    pending_bookings = await target.select(
        "bookings",
        group_session_id=f"eq.{session['id']}",
        status="eq.pending_payment",
    )
    for pending in pending_bookings:
        await refund_and_cancel_group_booking(
            pending,
            cancelled_by=actor_id,
            reason=reason,
            cancellation_kind="group_min_not_met",
            refund_reason="group_min_not_met",
            cfg=cfg,
            database=target,
        )

    when = _format_local_when(session.get("starts_at"))
    refunded_count = 0
    for item in confirmed_bookings:
        await refund_and_cancel_group_booking(
            item,
            cancelled_by=actor_id,
            reason=reason,
            cancellation_kind="group_min_not_met",
            refund_reason="group_min_not_met",
            cfg=cfg,
            database=target,
        )
        refunded_count += 1
        await _notify_safe(
            item["consumer_id"],
            "group_session_cancelled",
            "Sesión grupal cancelada con reembolso íntegro",
            f"La sesión del {when} no alcanzó el mínimo de {session['min_participants']} participantes. Hemos devuelto tu importe y cualquier saldo promocional usado.",
            "/reservas",
        )

    await _notify_safe(
        session["coach_id"],
        "group_session_cancelled",
        "Sesión grupal cancelada por falta de mínimo",
        f"La sesión del {when} se canceló al no alcanzar el mínimo ({len(confirmed_bookings)}/{session['min_participants']}). Esta cancelación no afecta a tu fiabilidad.",
        "/profesional?tab=services&section=group",
    )
    return refunded_count


async def evaluate_due_group_sessions(
    *,
    coach_id: str | None = None,
    service_id: str | None = None,
    now: datetime | None = None,
    database: Any | None = None,
) -> dict[str, int]:
    """Advance group session state machine based on min_check_at and final_confirm_at."""
    target = database or db
    if not getattr(target, "ready", False):
        return {"confirmed": 0, "awaiting_decision": 0, "cancelled": 0, "settled": 0}

    now_dt = now or datetime.now(timezone.utc)
    filters: dict[str, str] = {"status": "in.(open,awaiting_coach_decision,confirmed,confirmed_reduced)"}
    if coach_id:
        filters["coach_id"] = f"eq.{coach_id}"
    if service_id:
        filters["service_id"] = f"eq.{service_id}"

    sessions, cfg = await asyncio.gather(
        target.select("group_sessions", **filters),
        get_group_session_settings(target),
    )
    summary = {"confirmed": 0, "awaiting_decision": 0, "cancelled": 0, "settled": 0}
    if not sessions:
        return summary

    session_ids = [item["id"] for item in sessions]
    all_confirmed_bookings = await group_bookings_by_session(
        target, session_ids,
        status="eq.confirmed",
    )
    bookings_by_session: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in all_confirmed_bookings:
        gs_id = item.get("group_session_id")
        if gs_id:
            bookings_by_session[gs_id].append(item)

    for session in sessions:
        status = session["status"]
        min_check_at = _parse_dt(session.get("min_check_at"))
        final_confirm_at = _parse_dt(session.get("final_confirm_at"))
        if not min_check_at or not final_confirm_at:
            continue

        confirmed_bookings = bookings_by_session.get(session["id"], [])
        confirmed_count = len(confirmed_bookings)
        if status == "open" and confirmed_count < int(session["min_participants"]) and now_dt < min_check_at:
            continue
        opted_in = [item for item in confirmed_bookings if item.get("accept_reduced_group")]
        when = _format_local_when(session.get("starts_at"))

        if status == "open":
            if confirmed_count >= int(session["min_participants"]):
                await target.update(
                    "group_sessions",
                    {"status": "confirmed", "updated_at": now_dt.isoformat()},
                    id=f"eq.{session['id']}",
                )
                await _ensure_shared_group_video_url(session, confirmed_bookings, target)
                summary["confirmed"] += 1
                if now_dt >= final_confirm_at:
                    summary["settled"] += await settle_group_session_transfers(session, target)
                continue

            if now_dt < min_check_at:
                continue

            if confirmed_count == 0 or len(opted_in) == 0 or now_dt >= final_confirm_at:
                await _cancel_session_due_to_minimum(
                    session,
                    confirmed_bookings,
                    actor_id=session["coach_id"],
                    reason="No se alcanzó el mínimo de participantes antes del cierre",
                    cfg=cfg,
                    database=target,
                )
                summary["cancelled"] += 1
            else:
                await target.update(
                    "group_sessions",
                    {"status": "awaiting_coach_decision", "updated_at": now_dt.isoformat()},
                    id=f"eq.{session['id']}",
                )
                summary["awaiting_decision"] += 1
                deadline_txt = _format_local_when(final_confirm_at)
                await _notify_safe(
                    session["coach_id"],
                    "group_session_decision_needed",
                    "Decide si impartes la sesión grupal",
                    f"La sesión del {when} tiene {confirmed_count}/{session['min_participants']} inscritos ({len(opted_in)} aceptan grupo reducido). Decide antes del {deadline_txt}.",
                    "/profesional?tab=services&section=group",
                )

        elif status == "awaiting_coach_decision":
            if confirmed_count >= int(session["min_participants"]):
                await target.update(
                    "group_sessions",
                    {"status": "confirmed", "updated_at": now_dt.isoformat()},
                    id=f"eq.{session['id']}",
                )
                await _ensure_shared_group_video_url(session, confirmed_bookings, target)
                summary["confirmed"] += 1
                if now_dt >= final_confirm_at:
                    summary["settled"] += await settle_group_session_transfers(session, target)
            elif now_dt >= final_confirm_at:
                await _cancel_session_due_to_minimum(
                    session,
                    confirmed_bookings,
                    actor_id=session["coach_id"],
                    reason="Plazo de confirmación agotado sin alcanzar el mínimo de participantes",
                    cfg=cfg,
                    database=target,
                )
                summary["cancelled"] += 1

        elif status in {"confirmed", "confirmed_reduced"}:
            if now_dt >= final_confirm_at:
                summary["settled"] += await settle_group_session_transfers(session, target)

    return summary


async def handle_group_seat_confirmed(booking_id: str, database: Any | None = None) -> None:
    """Update parent group session once a seat payment is confirmed via Stripe."""
    target = database or db
    bookings = await target.select("bookings", id=f"eq.{booking_id}", limit="1")
    if not bookings or not bookings[0].get("group_session_id"):
        return
    booking = bookings[0]
    session_id = booking["group_session_id"]
    sessions = await target.select("group_sessions", id=f"eq.{session_id}", limit="1")
    if not sessions:
        return
    session = sessions[0]
    confirmed_bookings = await target.select(
        "bookings",
        group_session_id=f"eq.{session_id}",
        status="eq.confirmed",
    )
    confirmed_count = len(confirmed_bookings)
    when = _format_local_when(session.get("starts_at"))

    if session["status"] in {"open", "awaiting_coach_decision"} and confirmed_count >= int(session["min_participants"]):
        await target.update(
            "group_sessions",
            {"status": "confirmed", "updated_at": datetime.now(timezone.utc).isoformat()},
            id=f"eq.{session_id}",
        )
        await _ensure_shared_group_video_url(session, confirmed_bookings, target)
        await _notify_safe(
            session["coach_id"],
            "group_session_confirmed",
            "Sesión grupal confirmada",
            f"La sesión del {when} alcanzó el mínimo ({confirmed_count}/{session['max_participants']} plazas).",
            "/profesional?tab=services&section=group",
        )
        for item in confirmed_bookings:
            await _notify_safe(
                item["consumer_id"],
                "group_session_confirmed",
                "Tu sesión grupal está confirmada",
                f"Se alcanzó el mínimo de participantes para la sesión del {when}.",
                "/reservas",
            )
    elif session["status"] in {"confirmed", "confirmed_reduced"}:
        await _ensure_shared_group_video_url(session, confirmed_bookings, target)


async def reconcile_pending_booking_checkouts(
    booking_ids: list[str],
    database: Any | None = None,
) -> int:
    """Verify pending automatic-capture Stripe Checkout sessions directly with Stripe.

    Ensures completed payments confirm immediately even when Stripe webhooks are
    delayed or unreachable (for example in local development), and releases
    expired holds so abandoned checkouts do not block seats indefinitely.
    """
    target = database or db
    unique_ids = list(dict.fromkeys(bid for bid in booking_ids if bid))[:10]
    if not unique_ids or not settings.stripe_secret_key or not getattr(target, "ready", False):
        return 0

    pending_payments = await target.select(
        "payments",
        select="id,booking_id,consumer_id,status,capture_method,stripe_checkout_session_id",
        booking_id=f"in.({','.join(unique_ids)})",
        status="eq.pending",
        stripe_checkout_session_id="not.is.null",
    )
    if not pending_payments:
        return 0

    stripe.api_key = settings.stripe_secret_key
    reconciled = 0

    for payment in pending_payments:
        checkout_session_id = payment.get("stripe_checkout_session_id")
        booking_id = payment.get("booking_id")
        if not checkout_session_id or not booking_id:
            continue
        try:
            checkout_session = await asyncio.to_thread(stripe.checkout.Session.retrieve, checkout_session_id)
        except stripe.StripeError as exc:
            logger.warning("No se pudo comprobar sesión Stripe %s: %s", checkout_session_id, exc)
            continue

        status = checkout_session.get("status")
        payment_status = checkout_session.get("payment_status")
        now_iso = datetime.now(timezone.utc).isoformat()

        if status == "complete" and payment_status in {"paid", "no_payment_required"} and payment.get("capture_method") == "automatic":
            payment_intent = checkout_session.get("payment_intent")
            card_fp = await asyncio.to_thread(stripe_card_fingerprint, payment_intent) if payment_intent else None
            receipt_url = await asyncio.to_thread(stripe_receipt_url, payment_intent) if payment_intent else None
            updated_payments = await target.update(
                "payments",
                {
                    "status": "paid",
                    "stripe_payment_intent_id": payment_intent,
                    "stripe_receipt_url": receipt_url,
                    **({"card_fingerprint": card_fp} if card_fp else {}),
                    "updated_at": now_iso,
                },
                id=f"eq.{payment['id']}",
                status="eq.pending",
            )
            if not updated_payments:
                continue
            await target.update(
                "bookings",
                {
                    "status": "confirmed",
                    "stripe_payment_intent_id": payment_intent,
                    "updated_at": now_iso,
                },
                id=f"eq.{booking_id}",
                status="eq.pending_payment",
            )
            bookings_found = await target.select("bookings", id=f"eq.{booking_id}", limit="1")
            if bookings_found:
                booking_row = bookings_found[0]
                if booking_row.get("group_session_id"):
                    await handle_group_seat_confirmed(booking_id, database=target)
                try:
                    await evaluate_referral_for_payment(
                        consumer_id=booking_row["consumer_id"],
                        payment_id=updated_payments[0]["id"],
                        booking_id=booking_id,
                        card_fingerprint=card_fp,
                        database=target,
                    )
                except Exception:
                    logger.warning("Error evaluando referido en reconciliación de pago %s", payment["id"], exc_info=True)
                try:
                    await publish_event(
                        "booking.confirmed",
                        "booking",
                        booking_id,
                        f"booking.confirmed:{booking_id}",
                        actor_id=booking_row["consumer_id"],
                        payload={"checkout_session_id": checkout_session_id},
                    )
                except Exception:
                    logger.warning("Error publicando evento booking.confirmed para %s", booking_id, exc_info=True)
            reconciled += 1
        elif status == "expired":
            try:
                await target.rpc("release_checkout_hold", {"p_payment_id": payment["id"]})
            except Exception:
                await target.update("payments", {"status": "cancelled", "updated_at": now_iso}, id=f"eq.{payment['id']}", status="eq.pending")
            await target.update(
                "bookings",
                {"status": "cancelled", "updated_at": now_iso},
                id=f"eq.{booking_id}",
                status="eq.pending_payment",
            )
            reconciled += 1

    return reconciled


async def handle_group_seat_cancelled(
    booking: dict[str, Any],
    *,
    cancelled_by: str,
    reason: str,
    database: Any | None = None,
) -> dict[str, Any]:
    """Cancel an individual participant's seat and revert the group session to open if below minimum before cutoff."""
    target = database or db
    session_id = booking["group_session_id"]
    sessions = await target.select("group_sessions", id=f"eq.{session_id}", limit="1")
    if not sessions:
        raise HTTPException(404, "Sesión grupal no encontrada")
    session = sessions[0]
    now_dt = datetime.now(timezone.utc)
    min_check_at = _parse_dt(session.get("min_check_at"))
    starts_at = _parse_dt(session.get("starts_at"))

    if cancelled_by == booking["coach_id"]:
        raise HTTPException(
            409,
            "Para cancelar una sesión grupal como entrenador, gestiona la sesión completa desde tu panel profesional",
        )

    if min_check_at and now_dt >= min_check_at:
        raise HTTPException(
            409,
            "El plazo para cancelar tu plaza se cerró al llegar la comprobación del mínimo",
        )
    if starts_at and starts_at - now_dt < timedelta(hours=MIN_FINAL_CONFIRM_HOURS_FLOOR):
        raise HTTPException(409, "Esta sesión ya no admite cancelaciones individuales")

    cfg = await get_group_session_settings(target)
    result = await refund_and_cancel_group_booking(
        booking,
        cancelled_by=cancelled_by,
        reason=reason,
        cancellation_kind="standard",
        refund_reason="client_cancelled",
        cfg=cfg,
        database=target,
    )

    remaining_confirmed = await target.select(
        "bookings",
        group_session_id=f"eq.{session_id}",
        status="eq.confirmed",
    )
    remaining_count = len(remaining_confirmed)
    when = _format_local_when(session.get("starts_at"))

    if session["status"] == "confirmed" and remaining_count < int(session["min_participants"]):
        await target.update(
            "group_sessions",
            {"status": "open", "updated_at": now_dt.isoformat()},
            id=f"eq.{session_id}",
        )
        await _notify_safe(
            session["coach_id"],
            "group_session_below_min",
            "Sesión grupal de nuevo pendiente de mínimo",
            f"Un participante canceló su plaza en la sesión del {when}. Ahora hay {remaining_count}/{session['min_participants']} inscritos.",
            "/profesional?tab=services&section=group",
        )
    else:
        await _notify_safe(
            session["coach_id"],
            "booking_cancelled",
            "Plaza liberada en sesión grupal",
            f"Se canceló una plaza en la sesión del {when}. Quedan {remaining_count}/{session['max_participants']} inscritos.",
            "/profesional?tab=services&section=group",
        )
    return {**result, "credit_restored": False}


async def decide_group_session(
    coach_id: str,
    group_session_id: str,
    payload: GroupSessionDecisionRequest,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    sessions = await target.select("group_sessions", id=f"eq.{group_session_id}", coach_id=f"eq.{coach_id}", limit="1")
    if not sessions:
        raise HTTPException(404, "Sesión grupal no encontrada")
    session = sessions[0]
    if session["status"] not in ACTIVE_GROUP_STATUSES:
        raise HTTPException(409, "Esta sesión grupal ya está cerrada")

    now_dt = datetime.now(timezone.utc)
    final_confirm_at = _parse_dt(session.get("final_confirm_at"))
    confirmed_bookings = await target.select(
        "bookings",
        group_session_id=f"eq.{group_session_id}",
        status="eq.confirmed",
    )
    cfg = await get_group_session_settings(target)
    when = _format_local_when(session.get("starts_at"))

    if payload.decision == "proceed_reduced":
        if session["status"] not in {"open", "awaiting_coach_decision"}:
            raise HTTPException(409, "La sesión ya está confirmada")
        if final_confirm_at and now_dt >= final_confirm_at:
            raise HTTPException(409, "Se ha superado la hora límite de confirmación definitiva")
        opted_in = [item for item in confirmed_bookings if item.get("accept_reduced_group")]
        opted_out = [item for item in confirmed_bookings if not item.get("accept_reduced_group")]
        if not opted_in:
            raise HTTPException(
                409,
                "Ningún participante aceptó entrenar con aforo reducido. Solo puedes esperar nuevas inscripciones o cancelar la sesión.",
            )

        for item in opted_out:
            await refund_and_cancel_group_booking(
                item,
                cancelled_by=coach_id,
                reason="No se alcanzó el mínimo anunciado y el cliente no aceptó grupo reducido",
                cancellation_kind="group_reduced_opt_out",
                refund_reason="group_reduced_opt_out",
                cfg=cfg,
                database=target,
            )
            await _notify_safe(
                item["consumer_id"],
                "group_session_cancelled",
                "Reembolso íntegro de sesión grupal",
                f"La sesión del {when} no llegó al mínimo de {session['min_participants']} personas y se impartirá en formato reducido. Como no activaste esa opción, te devolvemos el importe íntegro.",
                "/reservas",
            )

        updated_rows = await target.update(
            "group_sessions",
            {
                "status": "confirmed_reduced",
                "coach_decision": "proceed_reduced",
                "coach_decided_at": now_dt.isoformat(),
                "updated_at": now_dt.isoformat(),
            },
            id=f"eq.{group_session_id}",
        )
        updated = updated_rows[0] if updated_rows else {**session, "status": "confirmed_reduced"}
        await _ensure_shared_group_video_url(updated, opted_in, target)
        for item in opted_in:
            await _notify_safe(
                item["consumer_id"],
                "group_session_confirmed",
                "Sesión grupal confirmada con grupo reducido",
                f"El entrenador impartirá la sesión del {when} con {len(opted_in)} {'persona' if len(opted_in) == 1 else 'personas'} manteniendo el precio original.",
                "/reservas",
            )
        return {
            "session": updated,
            "kept_attendees": len(opted_in),
            "refunded_attendees": len(opted_out),
        }

    # decision == "cancel"
    min_not_met = len(confirmed_bookings) < int(session["min_participants"])
    if min_not_met:
        refunded = await _cancel_session_due_to_minimum(
            session,
            confirmed_bookings,
            actor_id=coach_id,
            reason=payload.reason.strip() or "Sesión cancelada por no alcanzar el mínimo de participantes",
            cfg=cfg,
            database=target,
        )
        refreshed = await target.select("group_sessions", id=f"eq.{group_session_id}", limit="1")
        return {
            "session": refreshed[0] if refreshed else {**session, "status": "cancelled_min_not_met"},
            "kept_attendees": 0,
            "refunded_attendees": refunded,
        }

    now_iso = now_dt.isoformat()
    updated_rows = await target.update(
        "group_sessions",
        {
            "status": "cancelled_by_coach",
            "coach_decision": "cancel",
            "coach_decided_at": now_iso,
            "updated_at": now_iso,
        },
        id=f"eq.{group_session_id}",
    )
    cancel_reason = payload.reason.strip() or "Sesión grupal cancelada por el entrenador"
    for item in confirmed_bookings:
        await refund_and_cancel_group_booking(
            item,
            cancelled_by=coach_id,
            reason=cancel_reason,
            cancellation_kind="group_coach_cancelled",
            refund_reason="group_coach_cancelled",
            cfg=cfg,
            database=target,
        )
        await _notify_safe(
            item["consumer_id"],
            "group_session_cancelled",
            "El entrenador canceló la sesión grupal",
            f"La sesión del {when} ha sido cancelada por el entrenador. Hemos emitido tu reembolso íntegro.",
            "/reservas",
        )
    return {
        "session": updated_rows[0] if updated_rows else {**session, "status": "cancelled_by_coach"},
        "kept_attendees": 0,
        "refunded_attendees": len(confirmed_bookings),
    }


def _enrich_session_row(
    session: dict[str, Any],
    bookings: list[dict[str, Any]],
    *,
    viewer_user_id: str | None = None,
    include_roster: bool = False,
    profiles_by_id: dict[str, dict[str, Any]] | None = None,
    service: dict[str, Any] | None = None,
) -> dict[str, Any]:
    confirmed = [item for item in bookings if item.get("status") == "confirmed"]
    pending = [item for item in bookings if item.get("status") == "pending_payment"]
    completed = [item for item in bookings if item.get("status") == "completed"]
    seats_taken = len(confirmed) + len(pending)
    max_p = int(session["max_participants"])
    min_p = int(session["min_participants"])
    my_booking = (
        next(
            (
                item
                for item in bookings
                if item.get("consumer_id") == viewer_user_id
                and item.get("status") in {"pending_payment", "confirmed", "completed", "disputed"}
            ),
            None,
        )
        if viewer_user_id
        else None
    )
    can_see_video = bool(
        viewer_user_id
        and (
            viewer_user_id == session["coach_id"]
            or (my_booking and my_booking.get("status") in {"confirmed", "completed"})
        )
    )
    reduced_opt_in_count = sum(1 for item in confirmed if item.get("accept_reduced_group"))
    share_path = f"/entrenadores/{session['coach_id']}?training={session['service_id']}&group=1&session={session['id']}"

    enriched: dict[str, Any] = {
        "id": session["id"],
        "service_id": session["service_id"],
        "coach_id": session["coach_id"],
        "schedule_id": session.get("schedule_id"),
        "starts_at": session["starts_at"],
        "ends_at": session["ends_at"],
        "min_participants": min_p,
        "max_participants": max_p,
        "price_cents": int(session["price_cents"]),
        "min_check_at": session["min_check_at"],
        "final_confirm_at": session["final_confirm_at"],
        "status": session["status"],
        "coach_decision": session.get("coach_decision"),
        "coach_decided_at": session.get("coach_decided_at"),
        "meeting_provider": session.get("meeting_provider") or "meet",
        "notes": session.get("notes") or "",
        "confirmed_count": len(confirmed) if session["status"] != "completed" else len(completed) or len(confirmed),
        "pending_count": len(pending),
        "seats_taken": seats_taken,
        "seats_remaining": max(0, max_p - seats_taken),
        "min_met": len(confirmed) >= min_p,
        "share_path": share_path,
        "my_booking_id": my_booking["id"] if my_booking else None,
        "my_booking_status": my_booking["status"] if my_booking else None,
        "my_accept_reduced_group": bool(my_booking.get("accept_reduced_group")) if my_booking else False,
    }
    if can_see_video and session.get("video_url"):
        enriched["video_url"] = session["video_url"]
    if service:
        enriched["service_name"] = service.get("name")
        enriched["service_mode"] = service.get("mode")
        enriched["duration_minutes"] = service.get("duration_minutes")
        enriched["public_area_label"] = service.get("public_area_label")
    if include_roster:
        enriched["week_closed"] = not accepts_booking_date(
            service or {}, _parse_dt(session["starts_at"]).astimezone(ZoneInfo("Europe/Madrid")).date()
        )
        enriched["reduced_opt_in_count"] = reduced_opt_in_count
        enriched["attendees"] = [
            {
                "booking_id": item["id"],
                "consumer_id": item["consumer_id"],
                "display_name": (profiles_by_id or {}).get(item["consumer_id"], {}).get("display_name") or "Participante",
                "avatar_url": (profiles_by_id or {}).get(item["consumer_id"], {}).get("avatar_url"),
                "status": item["status"],
                "accept_reduced_group": bool(item.get("accept_reduced_group")),
                "amount_cents": int(item.get("amount_cents") or 0),
                "outcome_status": item.get("outcome_status"),
            }
            for item in bookings
            if item.get("status") in {"pending_payment", "confirmed", "completed", "disputed"}
        ]
    return enriched


async def create_one_off_group_session(
    coach_id: str,
    payload: GroupSessionCreateRequest,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    services = await target.select(
        "coach_services",
        id=f"eq.{payload.service_id}",
        coach_id=f"eq.{coach_id}",
        active="eq.true",
        limit="1",
    )
    if not services:
        raise HTTPException(404, "Servicio grupal no encontrado")
    service = services[0]
    if service.get("service_format") != "group":
        raise HTTPException(409, "Solo puedes programar sesiones grupales sobre un servicio de formato grupal")

    cfg = await get_group_session_settings(target)
    start_utc = _normalize_dt(payload.starts_at)
    end_utc = start_utc + timedelta(minutes=int(service["duration_minutes"]))
    min_check_at, final_confirm_at = compute_session_deadlines(
        start_utc,
        service,
        cfg,
        override_min_check_hours=payload.min_check_hours,
        override_final_confirm_hours=payload.final_confirm_hours,
    )

    try:
        created = await target.insert(
            "group_sessions",
            {
                "service_id": str(payload.service_id),
                "coach_id": coach_id,
                "starts_at": start_utc.isoformat(),
                "ends_at": end_utc.isoformat(),
                "min_participants": int(service["min_participants"]),
                "max_participants": int(service["max_participants"]),
                "price_cents": int(service["price_cents"]),
                "min_check_at": min_check_at.isoformat(),
                "final_confirm_at": final_confirm_at.isoformat(),
                "status": "open",
                "meeting_provider": payload.meeting_provider,
                "notes": payload.notes.strip(),
            },
        )
    except HTTPException as exc:
        detail_low = str(exc.detail).lower()
        if "solapa" in detail_low or "coincide" in detail_low or "overlap" in detail_low or "23p01" in detail_low or "exclusion" in detail_low:
            raise HTTPException(409, "Ese horario solapa con otra sesión tuya") from exc
        raise

    return _enrich_session_row(created, [], viewer_user_id=coach_id, include_roster=True, service=service)


def generate_recurring_occurrences(
    *,
    weekday: int,
    starts_at_str: str,
    timezone_name: str,
    horizon_weeks: int,
    start_date: date | None = None,
    end_date: date | None = None,
    now: datetime | None = None,
) -> list[datetime]:
    try:
        zone = ZoneInfo(timezone_name)
    except Exception as exc:
        raise HTTPException(422, "Zona horaria no válida") from exc
    start_time = datetime_time.fromisoformat(starts_at_str)
    now_dt = now or datetime.now(timezone.utc)
    local_today: date = now_dt.astimezone(zone).date()
    effective_start = max(local_today, start_date) if start_date else local_today
    days_ahead = (weekday - effective_start.weekday()) % 7
    first_date = effective_start + timedelta(days=days_ahead)
    occurrences: list[datetime] = []
    if end_date is not None:
        target_day = first_date
        guard = 0
        while target_day <= end_date and guard < 105:
            dt_utc = datetime.combine(target_day, start_time, tzinfo=zone).astimezone(timezone.utc)
            if dt_utc > now_dt:
                occurrences.append(dt_utc)
            target_day += timedelta(days=7)
            guard += 1
        return occurrences

    for week in range(horizon_weeks):
        target_day = first_date + timedelta(days=week * 7)
        dt_utc = datetime.combine(target_day, start_time, tzinfo=zone).astimezone(timezone.utc)
        if dt_utc > now_dt:
            occurrences.append(dt_utc)
    return occurrences


def _effective_horizon_weeks(
    *,
    start_date: date | None,
    end_date: date | None,
    horizon_weeks: int,
    timezone_name: str,
) -> int:
    if end_date is None:
        return max(1, min(105, int(horizon_weeks)))
    try:
        zone = ZoneInfo(timezone_name)
    except Exception:
        zone = timezone.utc
    effective_start = start_date or datetime.now(timezone.utc).astimezone(zone).date()
    days = max(0, (end_date - effective_start).days)
    return max(1, min(105, (days // 7) + 1))


async def _bulk_insert_group_sessions(
    *,
    coach_id: str,
    service: dict[str, Any],
    cfg: dict[str, Any],
    candidates: list[tuple[str, datetime]],
    now_dt: datetime,
    database: Any,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Insert non-overlapping group sessions in a single batched DB call."""
    if not candidates:
        return [], []

    duration = timedelta(minutes=int(service["duration_minutes"]))
    valid_rows: list[dict[str, Any]] = []
    skipped_conflicts: list[str] = []

    min_start = min(start for _, start in candidates)
    max_end = max(start for _, start in candidates) + duration

    existing_groups, existing_bookings = await asyncio.gather(
        database.select(
            "group_sessions",
            select="starts_at,ends_at,status",
            coach_id=f"eq.{coach_id}",
            status="in.(open,awaiting_coach_decision,confirmed,confirmed_reduced)",
            ends_at=f"gt.{min_start.isoformat()}",
            starts_at=f"lt.{max_end.isoformat()}",
        ),
        database.select(
            "bookings",
            select="starts_at,ends_at,status,group_session_id",
            coach_id=f"eq.{coach_id}",
            status="in.(pending_payment,confirmed)",
            ends_at=f"gt.{min_start.isoformat()}",
            starts_at=f"lt.{max_end.isoformat()}",
        ),
    )

    busy_windows: list[tuple[datetime, datetime]] = []
    for row in existing_groups:
        s_dt = _parse_dt(row.get("starts_at"))
        e_dt = _parse_dt(row.get("ends_at"))
        if s_dt and e_dt:
            busy_windows.append((s_dt, e_dt))
    for row in existing_bookings:
        if row.get("group_session_id"):
            continue
        s_dt = _parse_dt(row.get("starts_at"))
        e_dt = _parse_dt(row.get("ends_at"))
        if s_dt and e_dt:
            busy_windows.append((s_dt, e_dt))

    def _overlaps(a_start: datetime, a_end: datetime) -> bool:
        for b_start, b_end in busy_windows:
            if a_start < b_end and a_end > b_start:
                return True
        return False

    for schedule_id, start_utc in sorted(candidates, key=lambda pair: pair[1]):
        try:
            min_check_at, final_confirm_at = compute_session_deadlines(start_utc, service, cfg, now=now_dt)
        except HTTPException:
            skipped_conflicts.append(start_utc.isoformat())
            continue
        end_utc = start_utc + duration
        if _overlaps(start_utc, end_utc):
            skipped_conflicts.append(start_utc.isoformat())
            continue
        busy_windows.append((start_utc, end_utc))
        valid_rows.append(
            {
                "service_id": str(service["id"]),
                "coach_id": coach_id,
                "schedule_id": schedule_id,
                "starts_at": start_utc.isoformat(),
                "ends_at": end_utc.isoformat(),
                "min_participants": int(service["min_participants"]),
                "max_participants": int(service["max_participants"]),
                "price_cents": int(service["price_cents"]),
                "min_check_at": min_check_at.isoformat(),
                "final_confirm_at": final_confirm_at.isoformat(),
                "status": "open",
                "meeting_provider": "meet",
            }
        )

    if not valid_rows:
        return [], skipped_conflicts

    inserted_rows: list[dict[str, Any]] = []
    if hasattr(database, "insert_many"):
        try:
            inserted_rows = await database.insert_many("group_sessions", valid_rows)
        except HTTPException:
            # Rare race condition with another overlapping insert; fall back per row.
            for row_payload in valid_rows:
                try:
                    inserted_rows.append(await database.insert("group_sessions", row_payload))
                except HTTPException:
                    skipped_conflicts.append(row_payload["starts_at"])
    else:
        for row_payload in valid_rows:
            try:
                inserted_rows.append(await database.insert("group_sessions", row_payload))
            except HTTPException:
                skipped_conflicts.append(row_payload["starts_at"])

    enriched = [
        _enrich_session_row(row, [], viewer_user_id=coach_id, include_roster=True, service=service)
        for row in inserted_rows
    ]
    return enriched, skipped_conflicts


async def create_group_schedule(
    coach_id: str,
    payload: GroupScheduleCreateRequest,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    services, cfg = await asyncio.gather(
        target.select(
            "coach_services",
            id=f"eq.{payload.service_id}",
            coach_id=f"eq.{coach_id}",
            active="eq.true",
            limit="1",
        ),
        get_group_session_settings(target),
    )
    if not services:
        raise HTTPException(404, "Servicio grupal no encontrado")
    service = services[0]
    if service.get("service_format") != "group":
        raise HTTPException(409, "Solo puedes crear horarios recurrentes en un servicio grupal")

    effective_horizon = _effective_horizon_weeks(
        start_date=payload.start_date,
        end_date=payload.end_date,
        horizon_weeks=payload.horizon_weeks,
        timezone_name=payload.timezone,
    )
    try:
        schedule = await target.insert(
            "group_session_schedules",
            {
                "service_id": str(payload.service_id),
                "coach_id": coach_id,
                "weekday": payload.weekday,
                "starts_at": payload.starts_at,
                "timezone": payload.timezone,
                "horizon_weeks": effective_horizon,
                "active": True,
            },
        )
    except HTTPException as exc:
        if "duplicate" in str(exc.detail).lower() or "unique" in str(exc.detail).lower():
            raise HTTPException(409, "Ya tienes un horario semanal igual para este entrenamiento") from exc
        raise

    now_dt = datetime.now(timezone.utc)
    occurrences = generate_recurring_occurrences(
        weekday=payload.weekday,
        starts_at_str=payload.starts_at,
        timezone_name=payload.timezone,
        horizon_weeks=effective_horizon,
        start_date=payload.start_date,
        end_date=payload.end_date,
        now=now_dt,
    )
    created_sessions, skipped_conflicts = await _bulk_insert_group_sessions(
        coach_id=coach_id,
        service=service,
        cfg=cfg,
        candidates=[(schedule["id"], start_utc) for start_utc in occurrences],
        now_dt=now_dt,
        database=target,
    )

    return {
        "schedule": schedule,
        "created_sessions": created_sessions,
        "skipped_conflicts": skipped_conflicts,
    }


async def create_group_schedules_batch(
    coach_id: str,
    payload: GroupScheduleBatchCreateRequest,
    database: Any | None = None,
) -> dict[str, Any]:
    """Create multiple weekday recurring schedules and all their sessions in bulk."""
    target = database or db
    services, cfg, existing_schedules = await asyncio.gather(
        target.select(
            "coach_services",
            id=f"eq.{payload.service_id}",
            coach_id=f"eq.{coach_id}",
            active="eq.true",
            limit="1",
        ),
        get_group_session_settings(target),
        target.select(
            "group_session_schedules",
            service_id=f"eq.{payload.service_id}",
            coach_id=f"eq.{coach_id}",
            active="eq.true",
        ),
    )
    if not services:
        raise HTTPException(404, "Servicio grupal no encontrado")
    service = services[0]
    if service.get("service_format") != "group":
        raise HTTPException(409, "Solo puedes crear horarios recurrentes en un servicio grupal")

    effective_horizon = _effective_horizon_weeks(
        start_date=payload.start_date,
        end_date=payload.end_date,
        horizon_weeks=payload.horizon_weeks,
        timezone_name=payload.timezone,
    )
    normalized_time = payload.starts_at[:5]
    existing_by_weekday: dict[int, dict[str, Any]] = {}
    for row in existing_schedules:
        if str(row.get("starts_at") or "")[:5] == normalized_time:
            existing_by_weekday[int(row["weekday"])] = row

    to_create = [
        {
            "service_id": str(payload.service_id),
            "coach_id": coach_id,
            "weekday": weekday,
            "starts_at": payload.starts_at,
            "timezone": payload.timezone,
            "horizon_weeks": effective_horizon,
            "active": True,
        }
        for weekday in payload.weekdays
        if weekday not in existing_by_weekday
    ]

    schedules_by_weekday: dict[int, dict[str, Any]] = {
        weekday: existing_by_weekday[weekday]
        for weekday in payload.weekdays
        if weekday in existing_by_weekday
    }
    if to_create:
        if hasattr(target, "insert_many"):
            created_scheds = await target.insert_many("group_session_schedules", to_create)
        else:
            created_scheds = [await target.insert("group_session_schedules", item) for item in to_create]
        for row in created_scheds:
            schedules_by_weekday[int(row["weekday"])] = row

    now_dt = datetime.now(timezone.utc)
    candidates: list[tuple[str, datetime]] = []
    for weekday in payload.weekdays:
        sched = schedules_by_weekday.get(weekday)
        if not sched:
            continue
        occurrences = generate_recurring_occurrences(
            weekday=weekday,
            starts_at_str=payload.starts_at,
            timezone_name=payload.timezone,
            horizon_weeks=effective_horizon,
            start_date=payload.start_date,
            end_date=payload.end_date,
            now=now_dt,
        )
        for start_utc in occurrences:
            candidates.append((sched["id"], start_utc))

    created_sessions, skipped_conflicts = await _bulk_insert_group_sessions(
        coach_id=coach_id,
        service=service,
        cfg=cfg,
        candidates=candidates,
        now_dt=now_dt,
        database=target,
    )

    return {
        "schedules": [schedules_by_weekday[d] for d in payload.weekdays if d in schedules_by_weekday],
        "created_sessions": created_sessions,
        "skipped_conflicts": skipped_conflicts,
    }


async def delete_group_schedule(
    coach_id: str,
    schedule_id: str,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    now_iso = datetime.now(timezone.utc).isoformat()
    rows, future_sessions = await asyncio.gather(
        target.update(
            "group_session_schedules",
            {"active": False, "updated_at": now_iso},
            id=f"eq.{schedule_id}",
            coach_id=f"eq.{coach_id}",
        ),
        target.select(
            "group_sessions",
            select="id",
            schedule_id=f"eq.{schedule_id}",
            coach_id=f"eq.{coach_id}",
            status="eq.open",
            starts_at=f"gt.{now_iso}",
        ),
    )
    if not rows:
        raise HTTPException(404, "Horario recurrente no encontrado")

    if not future_sessions:
        return {"deleted": True, "removed_empty_sessions": 0}

    future_ids = [item["id"] for item in future_sessions]
    booked_rows = await group_bookings_by_session(
        target, future_ids,
        select="group_session_id",
        status="in.(pending_payment,confirmed)",
    )
    booked_session_ids = {row["group_session_id"] for row in booked_rows if row.get("group_session_id")}
    empty_ids = [sid for sid in future_ids if sid not in booked_session_ids]
    if empty_ids:
        await target.update(
            "group_sessions",
            {"status": "cancelled_by_coach", "updated_at": now_iso},
            id=f"in.({','.join(empty_ids)})",
        )
    return {"deleted": True, "removed_empty_sessions": len(empty_ids)}


async def list_public_group_sessions(
    coach_id: str,
    *,
    service_id: str | None = None,
    viewer_user_id: str | None = None,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    if not getattr(target, "ready", False):
        return {"items": [], "settings": await get_group_session_settings(target)}
    await evaluate_due_group_sessions(coach_id=coach_id, service_id=service_id, database=target)
    now_iso = datetime.now(timezone.utc).isoformat()
    filters: dict[str, str] = {
        "coach_id": f"eq.{coach_id}",
        "status": "in.(open,awaiting_coach_decision,confirmed,confirmed_reduced)",
        "starts_at": f"gt.{now_iso}",
        "order": "starts_at.asc",
    }
    if service_id:
        filters["service_id"] = f"eq.{service_id}"

    sessions, cfg = await asyncio.gather(
        target.select("group_sessions", **filters),
        get_group_session_settings(target),
    )
    if not sessions:
        return {"items": [], "settings": cfg}

    session_ids = [item["id"] for item in sessions]
    service_ids = list({item["service_id"] for item in sessions})
    bookings, services = await asyncio.gather(
        group_bookings_by_session(
            target, session_ids,
            select="id,group_session_id,consumer_id,status,accept_reduced_group,amount_cents,outcome_status",
            status="in.(pending_payment,confirmed,completed,disputed)",
        ),
        target.select(
            "coach_services",
            select="id,name,mode,duration_minutes,public_area_label,excluded_weeks",
            id=f"in.({','.join(service_ids)})",
        ),
    )
    pending_booking_ids = [item["id"] for item in bookings if item.get("status") == "pending_payment"]
    if pending_booking_ids and await reconcile_pending_booking_checkouts(pending_booking_ids, database=target):
        sessions, bookings = await asyncio.gather(
            target.select("group_sessions", **filters),
            group_bookings_by_session(
                target, session_ids,
                select="id,group_session_id,consumer_id,status,accept_reduced_group,amount_cents,outcome_status",
                status="in.(pending_payment,confirmed,completed,disputed)",
            ),
        )
    bookings_by_session: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in bookings:
        bookings_by_session[item["group_session_id"]].append(item)
    services_by_id = {item["id"]: item for item in services}

    items = [
        _enrich_session_row(
            session,
            bookings_by_session.get(session["id"], []),
            viewer_user_id=viewer_user_id,
            include_roster=False,
            service=services_by_id.get(session["service_id"]),
        )
        for session in sessions
        if accepts_booking_date(
            services_by_id.get(session["service_id"], {}),
            _parse_dt(session["starts_at"]).astimezone(ZoneInfo("Europe/Madrid")).date(),
        )
    ]
    return {"items": items, "settings": cfg}


async def list_coach_group_sessions(
    coach_id: str,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    await evaluate_due_group_sessions(coach_id=coach_id, database=target)
    since_iso = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    sessions, schedules, services, cfg = await asyncio.gather(
        target.select("group_sessions", coach_id=f"eq.{coach_id}", starts_at=f"gte.{since_iso}", order="starts_at.asc"),
        target.select("group_session_schedules", coach_id=f"eq.{coach_id}", active="eq.true", order="weekday.asc,starts_at.asc"),
        target.select(
            "coach_services",
            select="id,name,mode,duration_minutes,price_cents,min_participants,max_participants,public_area_label,service_format,group_min_check_hours,group_final_confirm_hours,excluded_weeks",
            coach_id=f"eq.{coach_id}",
            active="eq.true",
            service_format="eq.group",
            order="name.asc",
        ),
        get_group_session_settings(target),
    )

    session_ids = [item["id"] for item in sessions]
    bookings = (
        await group_bookings_by_session(
            target, session_ids,
            select="id,group_session_id,consumer_id,status,accept_reduced_group,amount_cents,outcome_status",
        )
        if session_ids
        else []
    )
    pending_booking_ids = [item["id"] for item in bookings if item.get("status") == "pending_payment"]
    if pending_booking_ids and await reconcile_pending_booking_checkouts(pending_booking_ids, database=target):
        sessions, bookings = await asyncio.gather(
            target.select("group_sessions", coach_id=f"eq.{coach_id}", starts_at=f"gte.{since_iso}", order="starts_at.asc"),
            group_bookings_by_session(
                target, session_ids,
                select="id,group_session_id,consumer_id,status,accept_reduced_group,amount_cents,outcome_status",
            ),
        )
    consumer_ids = list({item["consumer_id"] for item in bookings if item.get("consumer_id")})
    profiles = (
        await target.select("profiles", select="id,display_name,avatar_url", id=f"in.({','.join(consumer_ids)})")
        if consumer_ids
        else []
    )
    profiles_by_id = {item["id"]: item for item in profiles}
    bookings_by_session: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in bookings:
        bookings_by_session[item["group_session_id"]].append(item)
    services_by_id = {item["id"]: item for item in services}

    enriched_sessions = [
        _enrich_session_row(
            session,
            bookings_by_session.get(session["id"], []),
            viewer_user_id=coach_id,
            include_roster=True,
            profiles_by_id=profiles_by_id,
            service=services_by_id.get(session["service_id"]),
        )
        for session in sessions
    ]
    return {
        "sessions": enriched_sessions,
        "schedules": schedules,
        "services": services,
        "settings": cfg,
    }


async def create_group_seat_checkout(
    user_id: str,
    group_session_id: str,
    payload: GroupSeatCheckoutRequest,
    frontend_url: str | None = None,
    database: Any | None = None,
) -> dict[str, Any]:
    target = database or db
    sessions = await target.select("group_sessions", id=f"eq.{group_session_id}", limit="1")
    if not sessions:
        raise HTTPException(404, "Sesión grupal no encontrada")
    session = sessions[0]
    if session["coach_id"] == user_id:
        raise HTTPException(409, "No puedes reservar una plaza en tu propia sesión grupal")
    if session["status"] not in ACTIVE_GROUP_STATUSES:
        raise HTTPException(409, "Esta sesión grupal ya no admite reservas")
    starts_at = _parse_dt(session.get("starts_at"))
    if not starts_at or starts_at <= datetime.now(timezone.utc):
        raise HTTPException(409, "Esta sesión grupal ya ha comenzado")

    await asyncio.gather(
        assert_user_capability(user_id, "training", target),
        assert_user_capability(session["coach_id"], "training", target),
    )

    services, coaches = await asyncio.gather(
        target.select("coach_services", id=f"eq.{session['service_id']}", active="eq.true", limit="1"),
        target.select("coach_profiles", user_id=f"eq.{session['coach_id']}", limit="1"),
    )
    if not services or services[0].get("service_format") != "group":
        raise HTTPException(404, "Servicio grupal no disponible")
    service = services[0]
    if not accepts_booking_date(service, starts_at.astimezone(ZoneInfo("Europe/Madrid")).date()):
        raise HTTPException(409, "Esta semana no admite reservas")
    if not coaches or coaches[0].get("verification_status") != "verified":
        raise HTTPException(409, "Este entrenador aún no puede aceptar reservas")
    if settings.stripe_secret_key:
        require_ready_stripe_account(coaches[0].get("stripe_account_id"))

    from .recognition import effective_platform_fee_terms

    amount = int(session["price_cents"])
    fee_terms = await effective_platform_fee_terms(user_id, session["coach_id"], amount)
    fee_rate_bps = int(fee_terms["platform_fee_rate_bps"])

    try:
        booking = await target.rpc(
            "create_group_seat_booking",
            {
                "p_consumer_id": user_id,
                "p_group_session_id": group_session_id,
                "p_accept_reduced_group": payload.accept_reduced_group,
                "p_notes": payload.notes,
                "p_meeting_provider": payload.meeting_provider,
                "p_platform_fee_percent": fee_rate_bps / 100,
            },
        )
    except HTTPException as exc:
        detail_low = str(exc.detail).lower()
        if "no quedan plazas" in detail_low or "ya tienes una plaza" in detail_low or "no admite reservas" in detail_low:
            raise HTTPException(409, str(exc.detail)) from exc
        raise

    if service.get("location_policy") == "fixed_private":
        await snapshot_service_location(booking["id"], service["id"], session["coach_id"])

    if not settings.stripe_secret_key:
        if not (settings.demo_mode and settings.environment in {"development", "test", "testing"}):
            await target.update("bookings", {"status": "cancelled"}, id=f"eq.{booking['id']}")
            raise HTTPException(503, "Stripe no está configurado")
        return {"booking_id": booking["id"], "checkout_url": None, "status": "pending_payment"}

    service_for_payment = {**service, "price_cents": amount}
    payment = await prepare_checkout_payment(
        user_id, service_for_payment, fee_terms, "booking", booking["id"], None, payload,
    )
    # Group payments use separate charges and deferred transfers until definitive confirmation.
    await target.update(
        "payments",
        {"settlement_mode": "separate_transfer", "transfer_status": "pending"},
        id=f"eq.{payment['id']}",
    )

    charge_amount = int(payment["amount_cents"])
    stripe.api_key = settings.stripe_secret_key
    return_url = (frontend_url or settings.frontend_url).rstrip("/")
    checkout_args: dict[str, Any] = {
        "mode": "payment",
        "client_reference_id": payment["id"],
        "line_items": [{
            "quantity": 1,
            "price_data": {
                "currency": "eur",
                "unit_amount": charge_amount,
                "product_data": {
                    "name": f"{service['name']} (plaza grupal)",
                    "description": service.get("description") or "Plaza en sesión grupal CoachConnect",
                },
            },
        }],
        "success_url": f"{return_url}/reservas?checkout=success&booking={booking['id']}",
        "cancel_url": f"{return_url}/entrenadores/{session['coach_id']}?training={service['id']}&group=1&session={group_session_id}&checkout=cancelled&booking={booking['id']}",
        "metadata": {
            "booking_id": booking["id"],
            "group_session_id": group_session_id,
        },
        "payment_intent_data": {
            "transfer_group": f"group_session:{group_session_id}",
        },
        "expires_at": int(time.time()) + 1800,
    }
    try:
        checkout_session = stripe.checkout.Session.create(
            **checkout_args,
            idempotency_key=payment["idempotency_key"],
        )
    except (stripe.APIConnectionError, stripe.APIError) as exc:
        raise HTTPException(503, "Stripe no ha confirmado el inicio del pago") from exc
    except stripe.StripeError as exc:
        await target.rpc("release_checkout_hold", {"p_payment_id": payment["id"]})
        raise HTTPException(502, "Stripe no pudo iniciar el pago") from exc

    await target.update("payments", {"stripe_checkout_session_id": checkout_session.id}, id=f"eq.{payment['id']}")
    return {"booking_id": booking["id"], "checkout_url": checkout_session.url, "status": "pending_payment"}


async def get_admin_group_analytics(database: Any | None = None) -> dict[str, Any]:
    target = database or db
    cfg, sessions, payments = await asyncio.gather(
        get_group_session_settings(target),
        target.select("group_sessions", select="id,status,starts_at,min_participants,max_participants,price_cents"),
        target.select(
            "payments",
            select="id,booking_id,amount_cents,platform_fee_cents,status,settlement_mode,transfer_status,stripe_processing_fee_cents,stripe_fee_loss_cents,refund_reason,created_at,updated_at",
            settlement_mode="eq.separate_transfer",
            order="created_at.desc",
        ),
    )

    gross_paid = 0
    platform_fees = 0
    refunded_total = 0
    fee_loss_total = 0
    fee_loss_min_not_met = 0
    fee_loss_opt_out = 0
    fee_loss_coach_cancel = 0
    pending_transfer_cents = 0
    recent_refunds: list[dict[str, Any]] = []

    for pay in payments:
        status = pay.get("status")
        amount = int(pay.get("amount_cents") or 0)
        fee = int(pay.get("platform_fee_cents") or 0)
        loss = int(pay.get("stripe_fee_loss_cents") or 0)
        reason = pay.get("refund_reason") or ""

        if status in {"paid", "partially_refunded"}:
            gross_paid += amount
            platform_fees += fee
            if pay.get("transfer_status") == "pending":
                pending_transfer_cents += max(0, amount - fee)
        elif status == "refunded":
            refunded_total += amount
            fee_loss_total += loss
            if reason == "group_min_not_met":
                fee_loss_min_not_met += loss
            elif reason == "group_reduced_opt_out":
                fee_loss_opt_out += loss
            elif reason == "group_coach_cancelled":
                fee_loss_coach_cancel += loss
            if len(recent_refunds) < 12:
                recent_refunds.append({
                    "payment_id": pay["id"],
                    "booking_id": pay.get("booking_id"),
                    "amount_cents": amount,
                    "stripe_fee_loss_cents": loss,
                    "refund_reason": reason or "refunded",
                    "updated_at": pay.get("updated_at") or pay.get("created_at"),
                })

    return {
        "settings": cfg,
        "metrics": {
            "total_group_sessions": len(sessions),
            "active_group_sessions": sum(1 for s in sessions if s.get("status") in ACTIVE_GROUP_STATUSES),
            "confirmed_group_sessions": sum(1 for s in sessions if s.get("status") in {"confirmed", "confirmed_reduced", "completed"}),
            "cancelled_min_not_met_count": sum(1 for s in sessions if s.get("status") == "cancelled_min_not_met"),
            "cancelled_by_coach_count": sum(1 for s in sessions if s.get("status") == "cancelled_by_coach"),
            "group_gross_paid_cents": gross_paid,
            "group_platform_fee_cents": platform_fees,
            "group_refunded_cents": refunded_total,
            "pending_coach_transfer_cents": pending_transfer_cents,
            "stripe_fee_loss_total_cents": fee_loss_total,
            "stripe_fee_loss_min_not_met_cents": fee_loss_min_not_met,
            "stripe_fee_loss_opt_out_cents": fee_loss_opt_out,
            "stripe_fee_loss_coach_cancel_cents": fee_loss_coach_cancel,
            "net_group_margin_cents": platform_fees - fee_loss_total,
        },
        "recent_refunds": recent_refunds,
    }
