from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi.testclient import TestClient

import app.main as main_module
import app.stats_voting as sv
from app.dependencies import current_user
from app.schemas import AuthUser


def _sample_booking(
    *,
    days_ago: int,
    duration_minutes: int = 60,
    consumer_id: str = "client-1",
    coach_id: str = "coach-1",
    coach_name: str = "Sofía Ruiz",
    service_name: str = "Fuerza funcional",
    category_name: str = "Fuerza",
    amount_cents: int = 4500,
    fee_cents: int = 675,
    status: str = "completed",
    outcome_status: str = "attended",
    finalized: bool = True,
) -> dict:
    start = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc) - timedelta(days=days_ago)
    end = start + timedelta(minutes=duration_minutes)
    return {
        "id": str(uuid4()),
        "consumer_id": consumer_id,
        "coach_id": coach_id,
        "service_id": str(uuid4()),
        "starts_at": start.isoformat(),
        "ends_at": end.isoformat(),
        "status": status,
        "outcome_status": outcome_status,
        "outcome_finalized_at": end.isoformat() if finalized else None,
        "amount_cents": amount_cents,
        "platform_fee_cents": fee_cents,
        "coach_services": {
            "id": str(uuid4()),
            "name": service_name,
            "duration_minutes": duration_minutes,
            "mode": "online",
            "category_id": str(uuid4()),
            "categories": {"id": str(uuid4()), "name_es": category_name, "slug": category_name.lower(), "icon_key": "dumbbell"},
        },
        "coach_profiles": {
            "user_id": coach_id,
            "profiles": {"display_name": coach_name, "avatar_url": None},
        },
    }


def test_client_stats_level_0_gates_advanced_and_elite():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    bookings = [
        _sample_booking(days_ago=3, duration_minutes=60),
        _sample_booking(days_ago=10, duration_minutes=90, category_name="Yoga", service_name="Yoga vinyasa"),
        # Unattended booking must be ignored
        _sample_booking(days_ago=1, outcome_status="client_no_show"),
    ]
    payload = sv.compute_client_stats_payload(
        {"tier": "standard", "attended_sessions": 2, "qualifying_review_count": 0, "review_milestone": 0},
        bookings,
        now=now,
    )
    assert payload["access"]["level"] == 0
    assert payload["access"]["next_unlock_at"] == 1
    assert payload["summary"]["completed_sessions"] == 2
    assert len(payload["history"]) == 2
    assert payload["disciplines"][0]["hours"] is None
    assert payload["advanced"] is None
    assert payload["elite"] is None


def test_client_stats_level_1_unlocks_hours_charts_records_streaks():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    bookings = [
        _sample_booking(days_ago=1, duration_minutes=60),
        _sample_booking(days_ago=8, duration_minutes=90),
        _sample_booking(days_ago=15, duration_minutes=60),
    ]
    payload = sv.compute_client_stats_payload(
        {"tier": "bronze", "attended_sessions": 3, "qualifying_review_count": 3, "review_milestone": 1},
        bookings,
        now=now,
    )
    assert payload["access"]["level"] == 1
    assert payload["access"]["next_unlock_at"] == 15
    assert payload["advanced"] is not None
    assert payload["advanced"]["total_hours"] == 3.5
    assert payload["advanced"]["records"]["longest_session_minutes"] == 90
    assert payload["advanced"]["streaks"]["best_weeks"] >= 3
    assert len(payload["advanced"]["monthly_series"]) == 12
    assert payload["elite"] is None


def test_client_stats_level_15_unlocks_wrapped_reports_and_anonymous_benchmarks():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    bookings = [
        _sample_booking(days_ago=2, duration_minutes=60, category_name="Fuerza"),
        _sample_booking(days_ago=9, duration_minutes=60, category_name="Fuerza"),
        _sample_booking(days_ago=105, duration_minutes=90, category_name="Running"),
    ]
    benchmarks = {
        "sample_size": 24,
        "avg_sessions": 2.1,
        "avg_hours": 2.3,
        "avg_categories": 1.4,
        "sessions_percentile": 78,
        "hours_percentile": 82,
    }
    payload = sv.compute_client_stats_payload(
        {"tier": "gold", "attended_sessions": 3, "qualifying_review_count": 15, "review_milestone": 15},
        bookings,
        benchmarks=benchmarks,
        now=now,
    )
    assert payload["access"]["level"] == 2
    assert payload["elite"] is not None
    assert payload["elite"]["comparisons"]["sessions_percentile"] == 78
    assert payload["elite"]["wrapped"]["total_sessions"] == 3
    assert len(payload["elite"]["wrapped"]["disciplines"]) >= 1
    assert len(payload["elite"]["wrapped"]["slides"]) == 3
    assert len(payload["elite"]["quarterly_reports"]) >= 2
    assert "Oct–Dic 2026" in [q["label"] for q in payload["elite"]["quarterly_reports"]]
    assert len(payload["elite"]["annual_reports"]) == 1
    assert len(payload["advanced"]["weekday_distribution_90d"]) == 7


def test_client_stats_history_returns_more_than_20_sessions():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    bookings = [_sample_booking(days_ago=i + 1) for i in range(30)]
    payload = sv.compute_client_stats_payload(
        {"tier": "silver", "attended_sessions": 30, "qualifying_review_count": 5, "review_milestone": 5},
        bookings,
        now=now,
    )
    assert payload["summary"]["completed_sessions"] == 30
    assert len(payload["history"]) == 30


def test_coach_informative_stats_computes_repeat_rate_revenue_and_response():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    bookings = [
        _sample_booking(days_ago=5, consumer_id="c1", amount_cents=5000, fee_cents=750),
        _sample_booking(days_ago=20, consumer_id="c1", amount_cents=5000, fee_cents=750),
        _sample_booking(days_ago=30, consumer_id="c2", amount_cents=4000, fee_cents=600),
    ]
    payments = [
        {"amount_cents": 5000, "platform_fee_cents": 750, "status": "paid", "created_at": (now - timedelta(days=5)).isoformat()},
        {"amount_cents": 5000, "platform_fee_cents": 750, "status": "paid", "created_at": (now - timedelta(days=20)).isoformat()},
        {"amount_cents": 4000, "platform_fee_cents": 600, "status": "paid", "created_at": (now - timedelta(days=30)).isoformat()},
    ]
    responses = [
        {"response_minutes": 18, "first_coach_response_at": (now - timedelta(days=4)).isoformat()},
        {"response_minutes": 42, "first_coach_response_at": (now - timedelta(days=12)).isoformat()},
    ]
    reviews = [
        {"rating": 5, "published": True, "moderation_status": "visible", "created_at": (now - timedelta(days=3)).isoformat()},
    ]
    stats = sv.compute_coach_stats_payload(bookings, payments, responses, reviews, now=now)
    assert stats["informative_only"] is True
    assert stats["summary"]["repeat_clients_90d"] == 1
    assert stats["summary"]["unique_clients_90d"] == 2
    assert stats["summary"]["repeat_rate_90d"] == 50.0
    assert stats["summary"]["gross_revenue_cents_90d"] == 14000
    assert stats["summary"]["net_revenue_cents_90d"] == 11900
    assert stats["summary"]["median_response_minutes_90d"] == 30.0
    assert stats["summary"]["avg_rating_90d"] == 5.0
    assert len(stats["monthly_series"]) == 12


def test_voting_eligibility_weights_match_coa_9():
    e0 = sv.compute_voting_eligibility({"review_milestone": 0, "qualifying_review_count": 2})
    assert e0["can_vote"] is False and e0["vote_weight"] == 0.0 and e0["can_propose"] is False

    e5 = sv.compute_voting_eligibility({"review_milestone": 5, "qualifying_review_count": 5})
    assert e5["can_vote"] is True and e5["vote_weight"] == 1.0 and e5["can_propose"] is False

    e15 = sv.compute_voting_eligibility({"review_milestone": 15, "qualifying_review_count": 15})
    assert e15["vote_weight"] == 1.5 and e15["can_propose"] is False

    e25 = sv.compute_voting_eligibility({"review_milestone": 25, "qualifying_review_count": 25})
    assert e25["vote_weight"] == 2.0 and e25["can_propose"] is False

    e75 = sv.compute_voting_eligibility({"review_milestone": 75, "qualifying_review_count": 75})
    assert e75["vote_weight"] == 2.0 and e75["can_propose"] is True


def test_community_vote_endpoint_enforces_milestone_and_weight(monkeypatch):
    poll_id = str(uuid4())
    opt_a = str(uuid4())
    opt_b = str(uuid4())
    user_id = str(uuid4())
    stored_votes: list[dict] = []
    current_milestone = {"value": 1}

    async def fake_reward_terms(uid: str):
        return {
            "attended_sessions": 6,
            "qualifying_review_count": current_milestone["value"],
            "review_milestone": current_milestone["value"],
            "tier": "standard",
            "balance_cents": 0,
        }

    async def fake_select(table: str, select: str = "*", **filters: str):
        if table == "community_polls":
            return [{
                "id": poll_id,
                "title": "¿Recordatorios por WhatsApp?",
                "description": "Avisos rápidos",
                "poll_type": "yes_no",
                "status": "open",
                "category_tag": "Notificaciones",
                "created_at": "2026-12-10T10:00:00+00:00",
            }]
        if table == "community_poll_options":
            return [
                {"id": opt_a, "poll_id": poll_id, "label": "Sí", "description": "", "sort_order": 1},
                {"id": opt_b, "poll_id": poll_id, "label": "No", "description": "", "sort_order": 2},
            ]
        if table == "community_poll_votes":
            return list(stored_votes)
        return []

    async def fake_upsert(table: str, payload: dict, on_conflict: str):
        stored_votes[:] = [v for v in stored_votes if not (v["poll_id"] == payload["poll_id"] and v["voter_id"] == payload["voter_id"])]
        stored_votes.append(payload)
        return payload

    async def fake_update(table: str, payload: dict, **filters: str):
        for row in stored_votes:
            if row["poll_id"] == poll_id and row["voter_id"] == user_id:
                row.update(payload)
        return stored_votes

    async def fake_delete(table: str, **filters: str):
        stored_votes[:] = [v for v in stored_votes if not (v["poll_id"] == poll_id and v["voter_id"] == user_id)]
        return []

    monkeypatch.setattr(sv, "client_reward_terms", fake_reward_terms)
    monkeypatch.setattr(sv.db, "select", fake_select)
    monkeypatch.setattr(sv.db, "upsert", fake_upsert)
    monkeypatch.setattr(sv.db, "update", fake_update)
    monkeypatch.setattr(sv.db, "delete", fake_delete)

    main_module.app.dependency_overrides[current_user] = lambda: AuthUser(id=user_id, email="user@example.com")
    client = TestClient(main_module.app)
    try:
        # Under 5 reviews -> 403
        res_locked = client.post(f"/api/v1/community/polls/{poll_id}/vote", json={"option_id": opt_a})
        assert res_locked.status_code == 403

        # 15 reviews -> vote weight 1.5
        current_milestone["value"] = 15
        res_ok = client.post(f"/api/v1/community/polls/{poll_id}/vote", json={"option_id": opt_a})
        assert res_ok.status_code == 200
        body = res_ok.json()
        assert body["poll"]["my_vote_option_id"] == opt_a
        assert body["poll"]["my_vote_weight"] == 1.5
        assert body["poll"]["total_weighted_votes"] == 1.5

        # Switch vote to opt_b while open
        res_switch = client.post(f"/api/v1/community/polls/{poll_id}/vote", json={"option_id": opt_b})
        assert res_switch.status_code == 200
        assert res_switch.json()["poll"]["my_vote_option_id"] == opt_b
        assert res_switch.json()["poll"]["total_voters"] == 1

        # Remove vote while open
        res_remove = client.delete(f"/api/v1/community/polls/{poll_id}/vote")
        assert res_remove.status_code == 200
        assert res_remove.json()["poll"]["my_vote_option_id"] is None
        assert res_remove.json()["poll"]["total_voters"] == 0

        # Proposal under 75 reviews -> 403
        res_prop_locked = client.post(
            "/api/v1/community/proposals",
            json={"title": "Exportar a PDF", "description": "Quiero descargar mis informes en PDF cada trimestre.", "category_tag": "Estadísticas"},
        )
        assert res_prop_locked.status_code == 403
    finally:
        main_module.app.dependency_overrides.clear()
