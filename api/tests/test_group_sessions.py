from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

import pytest
from fastapi import HTTPException

import app.group_sessions as gs
from app.matching import rank_coaches
from app.recognition import compute_coach_window_metrics
from app.schemas import (
    AdminGroupSessionSettingsRequest,
    CoachSummary,
    GroupScheduleBatchCreateRequest,
    GroupSessionDecisionRequest,
    MatchRequest,
    MatchTraining,
    ServiceCreateRequest,
    ServiceMode,
)
from app.stats_voting import compute_coach_stats_payload


class FakeGroupDB:
    ready = True

    def __init__(self, tables: dict[str, list[dict[str, Any]]] | None = None) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "group_session_settings": [dict(gs.DEFAULT_GROUP_SETTINGS)],
            "group_sessions": [],
            "group_session_schedules": [],
            "bookings": [],
            "payments": [],
            "cancellations": [],
            "coach_services": [],
            "coach_profiles": [],
            "profiles": [],
            "notifications": [],
            "referral_attributions": [],
        }
        if tables:
            for key, rows in tables.items():
                self.tables[key] = [dict(row) for row in rows]

    def _matches(self, row: dict[str, Any], filters: dict[str, str]) -> bool:
        for key, expr in filters.items():
            if key in {"select", "order", "limit"}:
                continue
            val = row.get(key)
            if expr.startswith("eq."):
                target = expr[3:]
                if str(val).lower() != target.lower() if isinstance(val, bool) else str(val) != target:
                    return False
            elif expr.startswith("in.(") and expr.endswith(")"):
                allowed = set(expr[4:-1].split(","))
                if str(val) not in allowed:
                    return False
            elif expr.startswith("gt."):
                if val is None or str(val) <= expr[3:]:
                    return False
            elif expr.startswith("gte."):
                if val is None or str(val) < expr[4:]:
                    return False
            elif expr.startswith("lt."):
                if val is None or str(val) >= expr[3:]:
                    return False
            elif expr == "not.is.null":
                if val is None:
                    return False
        return True

    async def select(self, table: str, select: str = "*", **filters: str) -> list[dict[str, Any]]:
        rows = [dict(row) for row in self.tables.get(table, []) if self._matches(row, filters)]
        limit = filters.get("limit")
        if limit:
            rows = rows[: int(limit)]
        return rows

    async def insert(self, table: str, payload: dict[str, Any]) -> dict[str, Any]:
        row = {"id": str(uuid4()), "created_at": datetime.now(timezone.utc).isoformat(), **payload}
        self.tables.setdefault(table, []).append(row)
        return dict(row)

    async def insert_many(self, table: str, payload: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [await self.insert(table, item) for item in payload]

    async def update(self, table: str, payload: dict[str, Any], **filters: str) -> list[dict[str, Any]]:
        updated: list[dict[str, Any]] = []
        for row in self.tables.get(table, []):
            if self._matches(row, filters):
                row.update(payload)
                updated.append(dict(row))
        return updated

    async def upsert(self, table: str, payload: dict[str, Any], on_conflict: str) -> dict[str, Any]:
        rows = self.tables.setdefault(table, [])
        for row in rows:
            if row.get(on_conflict) == payload.get(on_conflict):
                row.update(payload)
                return dict(row)
        rows.append(dict(payload))
        return dict(payload)


def test_group_service_schema_enforces_single_seat_and_capacity() -> None:
    req = ServiceCreateRequest(
        category_id="cat-1",
        name="HIIT grupal en Retiro",
        mode=ServiceMode.in_person,
        service_format="group",
        min_participants=4,
        max_participants=10,
        group_min_check_hours=24,
        group_final_confirm_hours=12,
        duration_minutes=60,
        price_cents=1500,
        offer_type="flex_pack",
        package_size=4,
        booking_mode="request",
        location_policy="agreed",
    )
    assert req.service_format == "group"
    assert req.offer_type == "single"
    assert req.package_size == 1
    assert req.booking_mode == "instant"

    with pytest.raises(ValueError, match="aforo máximo"):
        ServiceCreateRequest(
            category_id="cat-1",
            name="Yoga grupal",
            mode=ServiceMode.online,
            service_format="group",
            min_participants=6,
            max_participants=4,
            duration_minutes=60,
            price_cents=1200,
        )

    with pytest.raises(ValueError):
        AdminGroupSessionSettingsRequest(
            default_min_check_hours=24,
            default_final_confirm_hours=10,
            min_allowed_min_check_hours=12,
            max_allowed_min_check_hours=72,
            min_allowed_final_confirm_hours=10,
            max_allowed_final_confirm_hours=48,
        )


def test_validate_coach_cutoffs_respects_admin_bounds() -> None:
    cfg = dict(gs.DEFAULT_GROUP_SETTINGS)
    assert gs.validate_coach_group_cutoffs(36, 18, cfg) == (36, 18)
    assert gs.validate_coach_group_cutoffs(None, None, cfg) == (24, 12)

    with pytest.raises(HTTPException) as exc:
        gs.validate_coach_group_cutoffs(24, 6, cfg)
    assert exc.value.status_code == 422

    with pytest.raises(HTTPException) as exc2:
        gs.validate_coach_group_cutoffs(12, 24, cfg)
    assert exc2.value.status_code == 422


def test_matching_filters_and_relaxes_by_format() -> None:
    indiv = CoachSummary(
        id="coach-indiv",
        name="Ana Individual",
        specialty="Fuerza",
        category="fitness",
        mode=ServiceMode.online,
        city="Madrid",
        rating=4.9,
        reviews=15,
        price_from=40.0,
        next_slot="Hoy",
        responds_now=True,
        verified=True,
        training=MatchTraining(id="svc-1", name="Fuerza 1:1", price_cents=4000, service_format="individual"),
    )
    group = CoachSummary(
        id="coach-group",
        name="Carlos Grupal",
        specialty="Bootcamp",
        category="fitness",
        mode=ServiceMode.online,
        city="Madrid",
        rating=4.8,
        reviews=12,
        price_from=15.0,
        next_slot="Mañana 19:00",
        responds_now=True,
        verified=True,
        training=MatchTraining(
            id="svc-2",
            name="Bootcamp grupal",
            price_cents=1500,
            service_format="group",
            min_participants=4,
            max_participants=12,
        ),
    )

    res_group = rank_coaches([indiv, group], MatchRequest(category="fitness", format="group"))
    assert [item.id for item in res_group.items] == ["coach-group"]
    assert "Formato grupal" in res_group.items[0].match_reasons

    res_indiv = rank_coaches([indiv, group], MatchRequest(category="fitness", format="individual"))
    assert [item.id for item in res_indiv.items] == ["coach-indiv"]

    res_any = rank_coaches([indiv, group], MatchRequest(category="fitness"))
    assert {item.id for item in res_any.items} == {"coach-indiv", "coach-group"}

    res_relaxed = rank_coaches([indiv], MatchRequest(category="fitness", format="group"))
    assert res_relaxed.relaxed_filter == "formato"
    assert [item.id for item in res_relaxed.items] == ["coach-indiv"]


def test_recurring_occurrences_generation() -> None:
    now = datetime(2026, 12, 14, 10, 0, tzinfo=timezone.utc)  # Monday
    occs = gs.generate_recurring_occurrences(
        weekday=1,  # Tuesday
        starts_at_str="19:00",
        timezone_name="Europe/Madrid",
        horizon_weeks=4,
        now=now,
    )
    assert len(occs) == 4
    assert occs[1] - occs[0] == timedelta(days=7)


def test_group_lifecycle_min_check_and_coach_reduced_decision(monkeypatch) -> None:
    now = datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc)
    starts = now + timedelta(hours=20)
    min_check = now - timedelta(hours=1)
    final_confirm = now + timedelta(hours=8)

    fake_db = FakeGroupDB({
        "group_sessions": [{
            "id": "gs-1",
            "service_id": "svc-1",
            "coach_id": "coach-1",
            "starts_at": starts.isoformat(),
            "ends_at": (starts + timedelta(hours=1)).isoformat(),
            "min_participants": 4,
            "max_participants": 8,
            "price_cents": 2000,
            "min_check_at": min_check.isoformat(),
            "final_confirm_at": final_confirm.isoformat(),
            "status": "open",
        }],
        "coach_services": [{"id": "svc-1", "name": "Funcional grupal", "mode": "presencial"}],
        "coach_profiles": [{"user_id": "coach-1", "stripe_account_id": "acct_123"}],
        "bookings": [
            {
                "id": "b-1", "group_session_id": "gs-1", "consumer_id": "c-1", "coach_id": "coach-1",
                "service_id": "svc-1", "starts_at": starts.isoformat(), "ends_at": (starts + timedelta(hours=1)).isoformat(),
                "status": "confirmed", "accept_reduced_group": True, "amount_cents": 2000,
            },
            {
                "id": "b-2", "group_session_id": "gs-1", "consumer_id": "c-2", "coach_id": "coach-1",
                "service_id": "svc-1", "starts_at": starts.isoformat(), "ends_at": (starts + timedelta(hours=1)).isoformat(),
                "status": "confirmed", "accept_reduced_group": False, "amount_cents": 2000,
            },
        ],
        "payments": [
            {
                "id": "p-1", "booking_id": "b-1", "amount_cents": 2000, "platform_fee_cents": 300,
                "promo_credit_cents": 0, "status": "paid", "settlement_mode": "separate_transfer", "transfer_status": "pending",
            },
            {
                "id": "p-2", "booking_id": "b-2", "amount_cents": 2000, "platform_fee_cents": 300,
                "promo_credit_cents": 500, "status": "paid", "settlement_mode": "separate_transfer", "transfer_status": "pending",
            },
        ],
    })
    monkeypatch.setattr(gs, "notify_user", lambda *args, **kwargs: asyncio.sleep(0))

    # 1. Passing min_check with 1 opted-in attendee moves session to awaiting_coach_decision
    summary = asyncio.run(gs.evaluate_due_group_sessions(now=now, database=fake_db))
    assert summary["awaiting_decision"] == 1
    assert fake_db.tables["group_sessions"][0]["status"] == "awaiting_coach_decision"

    # 2. Coach decides proceed_reduced -> keeps c-1, refunds c-2 with Stripe fee loss tracked
    decision = asyncio.run(
        gs.decide_group_session(
            "coach-1",
            "gs-1",
            GroupSessionDecisionRequest(decision="proceed_reduced"),
            database=fake_db,
        )
    )
    assert decision["kept_attendees"] == 1
    assert decision["refunded_attendees"] == 1
    assert fake_db.tables["group_sessions"][0]["status"] == "confirmed_reduced"

    b1 = next(b for b in fake_db.tables["bookings"] if b["id"] == "b-1")
    b2 = next(b for b in fake_db.tables["bookings"] if b["id"] == "b-2")
    p2 = next(p for p in fake_db.tables["payments"] if p["id"] == "p-2")
    assert b1["status"] == "confirmed"
    assert b2["status"] == "cancelled"
    assert p2["status"] == "refunded"
    assert p2["refund_reason"] == "group_reduced_opt_out"
    assert p2["stripe_fee_loss_cents"] == 55  # 1.5% of 2000 (30) + 25
    assert fake_db.tables["cancellations"][0]["cancellation_kind"] == "group_reduced_opt_out"

    # 3. After final_confirm_at, deferred transfer settles for kept attendee (in demo mode)
    monkeypatch.setattr(gs.settings, "stripe_secret_key", "")
    monkeypatch.setattr(gs.settings, "demo_mode", True)
    monkeypatch.setattr(gs.settings, "environment", "test")
    after_confirm = final_confirm + timedelta(minutes=1)
    settle_summary = asyncio.run(gs.evaluate_due_group_sessions(now=after_confirm, database=fake_db))
    assert settle_summary["settled"] == 1
    p1 = next(p for p in fake_db.tables["payments"] if p["id"] == "p-1")
    assert p1["transfer_status"] == "transferred"


def test_group_auto_cancel_when_coach_does_not_decide_before_deadline(monkeypatch) -> None:
    now = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
    starts = now + timedelta(hours=10)
    fake_db = FakeGroupDB({
        "group_sessions": [{
            "id": "gs-2",
            "service_id": "svc-1",
            "coach_id": "coach-1",
            "starts_at": starts.isoformat(),
            "ends_at": (starts + timedelta(hours=1)).isoformat(),
            "min_participants": 3,
            "max_participants": 6,
            "price_cents": 1500,
            "min_check_at": (starts - timedelta(hours=24)).isoformat(),
            "final_confirm_at": (starts - timedelta(hours=12)).isoformat(),
            "status": "awaiting_coach_decision",
        }],
        "bookings": [{
            "id": "b-10", "group_session_id": "gs-2", "consumer_id": "c-10", "coach_id": "coach-1",
            "service_id": "svc-1", "starts_at": starts.isoformat(), "ends_at": (starts + timedelta(hours=1)).isoformat(),
            "status": "confirmed", "accept_reduced_group": True, "amount_cents": 1500,
        }],
        "payments": [{
            "id": "p-10", "booking_id": "b-10", "amount_cents": 1500, "platform_fee_cents": 225,
            "promo_credit_cents": 200, "status": "paid", "settlement_mode": "separate_transfer", "transfer_status": "pending",
        }],
    })
    monkeypatch.setattr(gs, "notify_user", lambda *args, **kwargs: asyncio.sleep(0))

    summary = asyncio.run(gs.evaluate_due_group_sessions(now=now, database=fake_db))
    assert summary["cancelled"] == 1
    assert fake_db.tables["group_sessions"][0]["status"] == "cancelled_min_not_met"
    assert fake_db.tables["bookings"][0]["status"] == "cancelled"
    assert fake_db.tables["payments"][0]["status"] == "refunded"
    assert fake_db.tables["cancellations"][0]["cancellation_kind"] == "group_min_not_met"

    analytics = asyncio.run(gs.get_admin_group_analytics(database=fake_db))
    assert analytics["metrics"]["cancelled_min_not_met_count"] == 1
    assert analytics["metrics"]["stripe_fee_loss_min_not_met_cents"] == 47  # round(1500*150/10000)=22 + 25


def test_individual_cancellation_before_cutoff_reverts_confirmed_group_to_open(monkeypatch) -> None:
    now = datetime.now(timezone.utc)
    starts = now + timedelta(hours=48)
    fake_db = FakeGroupDB({
        "group_sessions": [{
            "id": "gs-3",
            "service_id": "svc-1",
            "coach_id": "coach-1",
            "starts_at": starts.isoformat(),
            "ends_at": (starts + timedelta(hours=1)).isoformat(),
            "min_participants": 2,
            "max_participants": 6,
            "price_cents": 2000,
            "min_check_at": (starts - timedelta(hours=24)).isoformat(),
            "final_confirm_at": (starts - timedelta(hours=12)).isoformat(),
            "status": "confirmed",
        }],
        "bookings": [
            {
                "id": "b-a", "group_session_id": "gs-3", "consumer_id": "c-a", "coach_id": "coach-1",
                "service_id": "svc-1", "starts_at": starts.isoformat(), "ends_at": (starts + timedelta(hours=1)).isoformat(),
                "status": "confirmed", "accept_reduced_group": False, "amount_cents": 2000,
            },
            {
                "id": "b-b", "group_session_id": "gs-3", "consumer_id": "c-b", "coach_id": "coach-1",
                "service_id": "svc-1", "starts_at": starts.isoformat(), "ends_at": (starts + timedelta(hours=1)).isoformat(),
                "status": "confirmed", "accept_reduced_group": False, "amount_cents": 2000,
            },
        ],
        "payments": [{
            "id": "p-a", "booking_id": "b-a", "amount_cents": 2000, "platform_fee_cents": 300,
            "promo_credit_cents": 0, "status": "paid", "settlement_mode": "separate_transfer", "transfer_status": "pending",
        }],
    })
    notified: list[tuple[str, str]] = []

    async def fake_notify(user_id: str, kind: str, title: str, body: str, action_url: str = ""):
        notified.append((user_id, kind))

    monkeypatch.setattr(gs, "notify_user", fake_notify)

    asyncio.run(
        gs.handle_group_seat_cancelled(
            fake_db.tables["bookings"][0],
            cancelled_by="c-a",
            reason="Imprevisto",
            database=fake_db,
        )
    )
    assert fake_db.tables["group_sessions"][0]["status"] == "open"
    assert ("coach-1", "group_session_below_min") in notified


def test_coach_recognition_and_stats_count_group_session_as_one_and_ignore_min_not_met_cancel() -> None:
    now = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
    dt = (now - timedelta(days=5)).isoformat()
    dt_end = (now - timedelta(days=5) + timedelta(hours=1)).isoformat()

    bookings = [
        {
            "id": f"b-{idx}",
            "group_session_id": "gs-completed",
            "consumer_id": f"client-{idx}",
            "coach_id": "coach-1",
            "starts_at": dt,
            "ends_at": dt_end,
            "status": "completed",
            "outcome_status": "attended",
            "outcome_finalized_at": dt_end,
            "amount_cents": 1500,
            "platform_fee_cents": 225,
            "coach_services": {"name": "HIIT grupal", "duration_minutes": 60, "categories": {"name_es": "Fitness"}},
        }
        for idx in range(5)
    ] + [
        {
            "id": "b-cancelled-min",
            "group_session_id": "gs-cancelled",
            "consumer_id": "client-99",
            "coach_id": "coach-1",
            "starts_at": (now - timedelta(days=2)).isoformat(),
            "ends_at": (now - timedelta(days=2) + timedelta(hours=1)).isoformat(),
            "status": "cancelled",
            "outcome_status": None,
            "amount_cents": 1500,
            "platform_fee_cents": 225,
        }
    ]
    cancellations = [{
        "booking_id": "b-cancelled-min",
        "cancelled_by": "coach-1",
        "created_at": (now - timedelta(days=2) - timedelta(hours=12)).isoformat(),
        "cancellation_kind": "group_min_not_met",
    }]

    rec = compute_coach_window_metrics(
        bookings=bookings,
        cancellations=cancellations,
        reviews=[],
        coach_id="coach-1",
        window_days=90,
        now=now,
    )
    assert rec["sessions_90d"] == 1
    assert rec["completed_sessions_total"] == 1
    assert rec["unique_clients_90d"] == 5
    assert rec["late_cancellations_90d"] == 0
    assert rec["reliability_90d"] == 100.0

    stats = compute_coach_stats_payload(
        bookings=bookings[:5],
        payments=[
            {"id": f"p-{idx}", "amount_cents": 1500, "platform_fee_cents": 225, "status": "paid", "created_at": dt}
            for idx in range(5)
        ],
        response_samples=[],
        reviews=[],
        now=now,
    )
    assert stats["summary"]["total_sessions"] == 1
    assert stats["summary"]["total_hours"] == 1.0
    assert stats["summary"]["unique_clients"] == 5
    assert stats["summary"]["total_gross_revenue_cents"] == 7500
    assert stats["service_breakdown"][0]["sessions"] == 1


def test_batch_schedule_supports_custom_date_range_and_batched_delete() -> None:
    service_id = str(uuid4())
    coach_id = str(uuid4())
    today = datetime.now(timezone.utc).date()
    start_d = today + timedelta(days=3)
    end_d = start_d + timedelta(days=13)  # 2-week custom window

    fake_db = FakeGroupDB({
        "coach_services": [{
            "id": service_id,
            "coach_id": coach_id,
            "name": "HIIT parque",
            "mode": "presencial",
            "service_format": "group",
            "duration_minutes": 60,
            "price_cents": 2000,
            "min_participants": 2,
            "max_participants": 8,
            "active": True,
        }],
    })

    payload = GroupScheduleBatchCreateRequest(
        service_id=service_id,
        weekdays=[0, 2, 4],
        starts_at="19:00",
        timezone="Europe/Madrid",
        start_date=start_d,
        end_date=end_d,
    )
    created = asyncio.run(gs.create_group_schedules_batch(coach_id, payload, database=fake_db))
    assert len(created["schedules"]) == 3
    assert len(created["created_sessions"]) == 6  # 3 weekdays x 2 weeks

    # Delete first weekday schedule in bulk; all its empty sessions should be cancelled cleanly.
    first_sched_id = created["schedules"][0]["id"]
    deleted = asyncio.run(gs.delete_group_schedule(coach_id, first_sched_id, database=fake_db))
    assert deleted["deleted"] is True
    assert deleted["removed_empty_sessions"] == 2


def test_reconcile_pending_booking_checkout_confirms_paid_group_seat(monkeypatch: pytest.MonkeyPatch) -> None:
    booking_id = str(uuid4())
    session_id = str(uuid4())
    payment_id = str(uuid4())
    now = datetime.now(timezone.utc)
    fake_db = FakeGroupDB({
        "group_sessions": [{
            "id": session_id,
            "service_id": "svc-1",
            "coach_id": "coach-1",
            "starts_at": (now + timedelta(days=3)).isoformat(),
            "ends_at": (now + timedelta(days=3, hours=1)).isoformat(),
            "min_participants": 2,
            "max_participants": 8,
            "price_cents": 2000,
            "min_check_at": (now + timedelta(days=2)).isoformat(),
            "final_confirm_at": (now + timedelta(days=2, hours=12)).isoformat(),
            "status": "open",
        }],
        "bookings": [
            {
                "id": "existing-seat",
                "group_session_id": session_id,
                "consumer_id": "client-1",
                "coach_id": "coach-1",
                "status": "confirmed",
            },
            {
                "id": booking_id,
                "group_session_id": session_id,
                "consumer_id": "client-2",
                "coach_id": "coach-1",
                "status": "pending_payment",
            },
        ],
        "payments": [{
            "id": payment_id,
            "booking_id": booking_id,
            "consumer_id": "client-2",
            "status": "pending",
            "capture_method": "automatic",
            "stripe_checkout_session_id": "cs_test_reconcile_1",
        }],
    })

    monkeypatch.setattr(gs.settings, "stripe_secret_key", "sk_test_fake")
    monkeypatch.setattr(
        gs.stripe.checkout.Session,
        "retrieve",
        lambda _sid: {"status": "complete", "payment_status": "paid", "payment_intent": "pi_test_1"},
    )
    monkeypatch.setattr(gs, "stripe_card_fingerprint", lambda _pi: None)
    monkeypatch.setattr(gs, "stripe_receipt_url", lambda _pi: "https://stripe.test/receipt")

    async def _noop(*args: Any, **kwargs: Any) -> None:
        return None

    monkeypatch.setattr(gs, "evaluate_referral_for_payment", _noop)
    monkeypatch.setattr(gs, "publish_event", _noop)
    monkeypatch.setattr(gs, "notify_user", _noop)

    count = asyncio.run(gs.reconcile_pending_booking_checkouts([booking_id], database=fake_db))
    assert count == 1
    assert fake_db.tables["bookings"][1]["status"] == "confirmed"
    assert fake_db.tables["payments"][0]["status"] == "paid"
    assert fake_db.tables["group_sessions"][0]["status"] == "confirmed"


def test_two_year_schedule_keeps_local_time_across_summer_and_winter():
    from datetime import date
    from zoneinfo import ZoneInfo
    start, end = date(2027, 1, 4), date(2029, 1, 4)
    occurrences = gs.generate_recurring_occurrences(
        weekday=0, starts_at_str="09:30", timezone_name="Europe/Madrid",
        horizon_weeks=105, start_date=start, end_date=end,
        now=datetime(2027, 1, 1, tzinfo=timezone.utc),
    )
    local = [value.astimezone(ZoneInfo("Europe/Madrid")) for value in occurrences]
    assert len(local) == 105 and local[-1].date() == date(2029, 1, 1)
    assert all(value.hour == 9 and value.minute == 30 for value in local)
