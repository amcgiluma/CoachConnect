from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
import pytest

import app.main as main_module
import app.recognition as recognition_module
from app.schemas import (
    AdminDistinctionTypeWriteRequest,
    AdminRecognitionSettingsRequest,
    CategoryWriteRequest,
    CoachSummary,
    MatchRequest,
    ServiceMode,
)


def _good_metrics(
    *,
    sessions_90d: int = 10,
    rating_90d: float = 4.9,
    unique_reviewers_90d: int = 5,
    reliability_90d: float = 98.0,
    median_response_minutes_90d: int = 35,
    completed_sessions_total: int = 25,
    good_sessions_total: int = 25,
    incident_free_total: bool = True,
) -> dict:
    return {
        "sessions_90d": sessions_90d,
        "rating_90d": rating_90d,
        "unique_reviewers_90d": unique_reviewers_90d,
        "reliability_90d": reliability_90d,
        "median_response_minutes_90d": median_response_minutes_90d,
        "unique_clients_90d": 4,
        "repeat_clients_90d": 3,
        "repeat_rate_90d": 75.0,
        "completed_sessions_total": completed_sessions_total,
        "good_sessions_total": good_sessions_total,
        "incident_free_total": incident_free_total,
    }


def test_commission_tiers_no_stacking_and_floor():
    cfg = recognition_module.DEFAULT_RECOGNITION_SETTINGS

    verified = recognition_module.compute_effective_platform_fee(10000, coach_tier="verified", client_discount_bps=0, settings_row=cfg)
    tier_s = recognition_module.compute_effective_platform_fee(10000, coach_tier="destacado_s", client_discount_bps=0, settings_row=cfg)
    tier_ss = recognition_module.compute_effective_platform_fee(10000, coach_tier="destacado_ss", client_discount_bps=0, settings_row=cfg)
    tier_sss = recognition_module.compute_effective_platform_fee(10000, coach_tier="destacado_sss", client_discount_bps=0, settings_row=cfg)

    assert (verified["platform_fee_rate_bps"], verified["platform_fee_cents"], verified["coach_fee_savings_cents"]) == (1500, 1500, 0)
    assert (tier_s["platform_fee_rate_bps"], tier_s["platform_fee_cents"], tier_s["coach_fee_savings_cents"]) == (1300, 1300, 200)
    assert (tier_ss["platform_fee_rate_bps"], tier_ss["platform_fee_cents"], tier_ss["coach_fee_savings_cents"]) == (1200, 1200, 300)
    assert (tier_sss["platform_fee_rate_bps"], tier_sss["platform_fee_cents"], tier_sss["coach_fee_savings_cents"]) == (1000, 1000, 500)

    # Platform-funded discounts do not stack: SSS (500 bps off) + client gold (300 bps off) stays 10% (not 7%)
    no_stack = recognition_module.compute_effective_platform_fee(10000, coach_tier="destacado_sss", client_discount_bps=300, settings_row=cfg)
    assert no_stack["platform_fee_rate_bps"] == 1000
    assert no_stack["fee_funding_source"] == "coach_recognition"

    # Client reward wins if higher than coach tier discount, still without stacking: S (200 bps) vs client gold (300 bps) -> 12%
    client_wins = recognition_module.compute_effective_platform_fee(10000, coach_tier="destacado_s", client_discount_bps=300, settings_row=cfg)
    assert client_wins["platform_fee_rate_bps"] == 1200
    assert client_wins["fee_funding_source"] == "client_reward"

    # Hard 8% floor is never breached even with huge client discount
    floored = recognition_module.compute_effective_platform_fee(10000, coach_tier="destacado_sss", client_discount_bps=950, settings_row=cfg)
    assert floored["platform_fee_rate_bps"] == 800
    assert floored["platform_fee_cents"] == 800


def test_rolling_90_day_metrics_and_informative_repeat_rate():
    now = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
    bookings = [
        {"id": "b1", "consumer_id": "c1", "status": "completed", "outcome_status": "attended", "starts_at": (now - timedelta(days=10)).isoformat()},
        {"id": "b2", "consumer_id": "c1", "status": "completed", "outcome_status": "attended", "starts_at": (now - timedelta(days=20)).isoformat()},
        {"id": "b3", "consumer_id": "c2", "status": "completed", "outcome_status": "assumed_attended", "starts_at": (now - timedelta(days=30)).isoformat()},
        # Outside 90-day window -> counts for total sessions, NOT 90d window
        {"id": "b4", "consumer_id": "c3", "status": "completed", "outcome_status": "attended", "starts_at": (now - timedelta(days=120)).isoformat()},
    ]
    reviews = [
        {"author_id": "c1", "rating": 5, "target_role": "coach", "published": True, "moderation_status": "visible", "revealed_at": now.isoformat(), "created_at": (now - timedelta(days=5)).isoformat()},
        {"author_id": "c1", "rating": 5, "target_role": "coach", "published": True, "moderation_status": "visible", "revealed_at": now.isoformat(), "created_at": (now - timedelta(days=15)).isoformat()},
        {"author_id": "c2", "rating": 4, "target_role": "coach", "published": True, "moderation_status": "visible", "revealed_at": now.isoformat(), "created_at": (now - timedelta(days=25)).isoformat()},
    ]
    # Free chat messages must NOT count toward commission-linked response time
    samples = [
        {"response_minutes": 5, "first_coach_response_at": (now - timedelta(days=4)).isoformat()},
    ]
    requests = [
        {
            "status": "accepted",
            "created_at": (now - timedelta(days=3, minutes=60)).isoformat(),
            "decided_at": (now - timedelta(days=3)).isoformat(),
        },
        {
            "status": "rejected",
            "created_at": (now - timedelta(days=2, minutes=120)).isoformat(),
            "decided_at": (now - timedelta(days=2)).isoformat(),
        },
        # Abandoned unpaid checkout must be ignored
        {
            "status": "awaiting_payment",
            "created_at": (now - timedelta(days=1, minutes=5)).isoformat(),
            "decided_at": None,
        },
    ]
    metrics = recognition_module.compute_coach_window_metrics(
        bookings=bookings,
        cancellations=[],
        reviews=reviews,
        response_samples=samples,
        booking_requests=requests,
        coach_id="coach-1",
        window_days=90,
        now=now,
    )
    assert metrics["sessions_90d"] == 3
    assert metrics["completed_sessions_total"] == 4
    assert metrics["unique_reviewers_90d"] == 2
    assert metrics["rating_90d"] == 4.5  # Equal weight per author: avg(5.0, 4.0)
    assert metrics["reliability_90d"] == 100.0
    assert metrics["median_response_minutes_90d"] == 90  # median([60, 120]), ignoring chat sample (5) and unpaid request
    assert metrics["unique_clients_90d"] == 2
    assert metrics["repeat_clients_90d"] == 1
    assert metrics["repeat_rate_90d"] == 50.0

    # No response data must NOT mark the requirement as met
    checks, _ = recognition_module.evaluate_requirements(
        {**metrics, "median_response_minutes_90d": None},
        recognition_module.DEFAULT_RECOGNITION_SETTINGS,
    )
    response_check = next(item for item in checks if item["metric"] == "median_response_minutes_90d")
    assert response_check["met"] is False
    assert response_check["label"] == "Gestión de solicitudes de reserva"
    assert "pagadas o autorizadas" in response_check["description"]


def test_monthly_progression_s_to_ss_to_sss():
    now = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
    verified_since = now - timedelta(days=200)
    state = None

    # Month 1: enters Destacado S (13%)
    state, event = recognition_module.evaluate_coach_recognition_state(
        current_state=state,
        metrics=_good_metrics(),
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=verified_since,
        now=now,
        is_monthly_review=True,
    )
    assert state["tier"] == "destacado_s"
    assert state["consecutive_months"] == 1
    assert state["effective_fee_bps"] == 1300
    assert event["event_type"] == "promoted"

    # Month 2: remains S
    state, event = recognition_module.evaluate_coach_recognition_state(
        current_state=state,
        metrics=_good_metrics(),
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=verified_since,
        now=now + timedelta(days=30),
        is_monthly_review=True,
    )
    assert state["tier"] == "destacado_s"
    assert state["consecutive_months"] == 2
    assert event["event_type"] == "maintained"

    # Month 3: ascends to Destacado SS (12%)
    state, event = recognition_module.evaluate_coach_recognition_state(
        current_state=state,
        metrics=_good_metrics(),
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=verified_since,
        now=now + timedelta(days=60),
        is_monthly_review=True,
    )
    assert state["tier"] == "destacado_ss"
    assert state["consecutive_months"] == 3
    assert state["effective_fee_bps"] == 1200
    assert event["event_type"] == "promoted"

    # Months 4, 5, 6 -> reaches Destacado SSS (10%) at month 6
    for step in (4, 5, 6):
        state, event = recognition_module.evaluate_coach_recognition_state(
            current_state=state,
            metrics=_good_metrics(),
            settings_row=None,
            is_verified=True,
            has_severe_sanction=False,
            verified_since=verified_since,
            now=now + timedelta(days=30 * (step - 1)),
            is_monthly_review=True,
        )
    assert state["tier"] == "destacado_sss"
    assert state["consecutive_months"] == 6
    assert state["effective_fee_bps"] == 1000
    assert event["event_type"] == "promoted"


def test_grace_period_recovery_and_single_step_demotion():
    now = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
    verified_since = now - timedelta(days=250)
    sss_state = {
        "tier": "destacado_sss",
        "consecutive_months": 6,
        "effective_fee_bps": 1000,
        "next_review_at": now.isoformat(),
    }
    weak_metrics = _good_metrics(reliability_90d=88.0, sessions_90d=5)

    # Missed monthly review -> enters 30-day grace keeping SSS & 10%
    grace_state, event = recognition_module.evaluate_coach_recognition_state(
        current_state=sss_state,
        metrics=weak_metrics,
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=verified_since,
        now=now,
        is_monthly_review=True,
    )
    assert grace_state["tier"] == "destacado_sss"
    assert grace_state["effective_fee_bps"] == 1000
    assert grace_state["grace_started_at"] is not None
    assert len(grace_state["grace_reasons"]) == 2
    assert event["event_type"] == "grace_started"

    # Recovery before grace expires -> keeps SSS and clears grace
    recovered, rec_event = recognition_module.evaluate_coach_recognition_state(
        current_state=grace_state,
        metrics=_good_metrics(),
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=verified_since,
        now=now + timedelta(days=10),
        is_monthly_review=False,
    )
    assert recovered["tier"] == "destacado_sss"
    assert recovered["grace_started_at"] is None
    assert rec_event["event_type"] == "grace_recovered"

    # Expiry without recovery -> drops ONE subrank (SSS -> SS, 12%), NOT straight to verified
    demoted, dem_event = recognition_module.evaluate_coach_recognition_state(
        current_state=grace_state,
        metrics=weak_metrics,
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=verified_since,
        now=now + timedelta(days=31),
        is_monthly_review=True,
    )
    assert demoted["tier"] == "destacado_ss"
    assert demoted["effective_fee_bps"] == 1200
    assert demoted["grace_started_at"] is None
    assert dem_event["event_type"] == "demoted"


def test_severe_sanction_revokes_recognition_immediately():
    now = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
    sss_state = {"tier": "destacado_sss", "consecutive_months": 8, "effective_fee_bps": 1000}
    revoked, event = recognition_module.evaluate_coach_recognition_state(
        current_state=sss_state,
        metrics=_good_metrics(),
        settings_row=None,
        is_verified=True,
        has_severe_sanction=True,
        verified_since=now - timedelta(days=300),
        now=now,
    )
    assert revoked["tier"] == "verified"
    assert revoked["consecutive_months"] == 0
    assert revoked["effective_fee_bps"] == 1500
    assert revoked["grace_started_at"] is None
    assert revoked["rising_star_active"] is False
    assert event["event_type"] == "sanction_revoked"


def test_rising_star_and_permanent_milestones():
    now = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
    early_metrics = _good_metrics(
        sessions_90d=2,
        unique_reviewers_90d=1,
        rating_90d=5.0,
        completed_sessions_total=2,
        good_sessions_total=2,
        incident_free_total=True,
    )
    state, _ = recognition_module.evaluate_coach_recognition_state(
        current_state=None,
        metrics=early_metrics,
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=now - timedelta(days=15),
        now=now,
    )
    assert state["tier"] == "verified"
    assert state["rising_star_active"] is True

    # After 11 sessions, rising star expires
    past_window, _ = recognition_module.evaluate_coach_recognition_state(
        current_state=state,
        metrics=_good_metrics(completed_sessions_total=11, good_sessions_total=11),
        settings_row=None,
        is_verified=True,
        has_severe_sanction=False,
        verified_since=now - timedelta(days=20),
        now=now,
    )
    assert past_window["rising_star_active"] is False

    milestones = recognition_module.compute_permanent_milestones(
        completed_sessions_total=52,
        verified_since=now - timedelta(days=1120),
        distinctions=[{"id": "d1", "code": "pionero", "label": "Pionero", "icon_key": "compass", "granted_at": now.isoformat(), "revoked_at": None}],
        unique_reviewers_total=6,
        repeat_clients_total=3,
        now=now,
    )
    codes = [item["code"] for item in milestones]
    assert "pionero" in codes
    assert "sessions-10" in codes
    assert "sessions-25" in codes
    assert "sessions-50" in codes
    assert "sessions-100" not in codes
    assert "seniority-180" in codes
    assert "seniority-365" in codes
    assert "seniority-730" in codes
    assert "seniority-1095" in codes
    assert "first-review" in codes
    assert "reviewers-5" in codes
    assert "reviewers-25" not in codes
    assert "loyal-clients-3" in codes


def test_public_recognition_only_shows_highest_milestone_per_track():
    now = datetime.now(timezone.utc)
    summary = recognition_module.public_recognition_summary(
        {"completed_sessions_total": 100, "verified_since": (now - timedelta(days=1120)).isoformat()},
        [{"code": "pionero", "label": "Pionero"}],
        None,
        now=now,
    )
    assert [item["code"] for item in summary["public_milestones"]] == [
        "pionero", "sessions-100", "seniority-1095",
    ]


def test_public_recognition_unifies_s_ss_sss_without_matching_monopoly():
    pub_s = recognition_module.public_recognition_summary({"tier": "destacado_s"}, [], None)
    pub_ss = recognition_module.public_recognition_summary({"tier": "destacado_ss"}, [], None)
    pub_sss = recognition_module.public_recognition_summary({"tier": "destacado_sss"}, [], None)

    assert pub_s == pub_ss == pub_sss
    assert pub_s["featured"] is True
    assert "tier" not in pub_s
    assert "effective_fee_bps" not in pub_s

    # Featured recognition does not add points to matching.
    coach_regular = CoachSummary(
        id="c-reg", name="Ana", specialty="Fuerza", category="fitness", mode=ServiceMode.online,
        city="Madrid", rating=4.9, reviews=20, price_from=30, next_slot="Hoy", responds_now=True,
        verified=True, featured=False,
    )
    coach_featured = CoachSummary(
        id="c-feat", name="Luis", specialty="Fuerza", category="fitness", mode=ServiceMode.online,
        city="Madrid", rating=4.8, reviews=20, price_from=30, next_slot="Hoy", responds_now=True,
        verified=True, featured=True,
    )
    response = main_module.rank_coaches([coach_featured, coach_regular], MatchRequest(category="fitness"))
    assert [item.id for item in response.items] == ["c-reg", "c-feat"]


def test_schemas_allow_root_category_icon_and_validate_recognition_settings():
    root_category = CategoryWriteRequest(
        slug="escalada",
        name_es="Escalada",
        name_en="Climbing",
        parent_id=None,
        icon_key="climbing",
    )
    assert root_category.icon_key == "climbing"

    valid = AdminRecognitionSettingsRequest(**recognition_module.DEFAULT_RECOGNITION_SETTINGS)
    assert valid.min_fee_floor_bps == 800

    # Rejects SSS fee lower than floor
    bad_floor = {**recognition_module.DEFAULT_RECOGNITION_SETTINGS, "destacado_sss_fee_bps": 700, "min_fee_floor_bps": 800}
    with pytest.raises(ValueError):
        AdminRecognitionSettingsRequest(**bad_floor)

    # Rejects SSS months <= SS months
    bad_months = {**recognition_module.DEFAULT_RECOGNITION_SETTINGS, "ss_consecutive_months": 4, "sss_consecutive_months": 4}
    with pytest.raises(ValueError):
        AdminRecognitionSettingsRequest(**bad_months)


def test_coach_recognition_endpoint_returns_dashboard_payload(monkeypatch):
    client = TestClient(main_module.app)
    main_module.app.dependency_overrides[main_module.current_user] = lambda: main_module.AuthUser(id="coach-demo", email="coach@example.com")
    monkeypatch.setattr(main_module.settings, "environment", "test")
    monkeypatch.setattr(main_module.settings, "demo_mode", True)
    try:
        response = client.get("/api/v1/coach/recognition")
        assert response.status_code == 200
        body = response.json()
        assert body["tier"] == "verified"
        assert body["effective_fee_bps"] == 1500
        assert body["min_fee_floor_bps"] == 800
        assert len(body["tier_ladder"]) == 4
        assert [step["tier"] for step in body["tier_ladder"]] == [
            "verified", "destacado_s", "destacado_ss", "destacado_sss",
        ]
        assert body["active_program"]["has_custom_terms"] is False
    finally:
        main_module.app.dependency_overrides.clear()


def test_distinction_programs_override_fees_and_months_without_stacking_or_breaching_floor():
    global_cfg = recognition_module.DEFAULT_RECOGNITION_SETTINGS
    pionero = {
        "code": "pionero",
        "label": "Pionero",
        "active": True,
        "custom_fees_enabled": True,
        "base_fee_bps": 1200,
        "destacado_s_fee_bps": 1100,
        "destacado_ss_fee_bps": 1000,
        "destacado_sss_fee_bps": 900,
        "custom_progression_enabled": True,
        "ss_consecutive_months": 2,
        "sss_consecutive_months": 4,
    }
    honorary = {
        "code": "embajador",
        "label": "Embajador",
        "active": True,
        "custom_fees_enabled": False,
        "custom_progression_enabled": False,
    }
    below_floor = {
        "code": "vip",
        "label": "VIP",
        "active": True,
        "custom_fees_enabled": True,
        "base_fee_bps": 1100,
        "destacado_s_fee_bps": 1000,
        "destacado_ss_fee_bps": 850,
        "destacado_sss_fee_bps": 600,  # Below 8% floor -> clamped to 800
        "custom_progression_enabled": False,
    }
    archived = {
        "code": "old",
        "label": "Archivada",
        "active": False,
        "custom_fees_enabled": True,
        "base_fee_bps": 800,
        "destacado_s_fee_bps": 800,
        "destacado_ss_fee_bps": 800,
        "destacado_sss_fee_bps": 800,
        "custom_progression_enabled": True,
        "ss_consecutive_months": 1,
        "sss_consecutive_months": 2,
    }

    # Honorary & archived leave global rules unchanged
    unchanged_cfg, unchanged_prog = recognition_module.resolve_effective_coach_settings(global_cfg, [honorary, archived])
    assert unchanged_cfg["base_fee_bps"] == 1500
    assert unchanged_cfg["ss_consecutive_months"] == 3
    assert unchanged_prog["has_custom_terms"] is False

    # Pionero applies custom fees (12/11/10/9%) and faster months (2/4)
    p_cfg, p_prog = recognition_module.resolve_effective_coach_settings(global_cfg, [pionero, honorary])
    assert (p_cfg["base_fee_bps"], p_cfg["destacado_s_fee_bps"], p_cfg["destacado_ss_fee_bps"], p_cfg["destacado_sss_fee_bps"]) == (1200, 1100, 1000, 900)
    assert (p_cfg["ss_consecutive_months"], p_cfg["sss_consecutive_months"]) == (2, 4)
    assert p_prog["has_custom_terms"] is True
    assert p_prog["label"] == "Pionero"

    # Effective checkout fee uses global base (15%) for savings & non-stacking
    fee_verified = recognition_module.compute_effective_platform_fee(
        10000,
        coach_tier="verified",
        client_discount_bps=200,  # 2% client discount must NOT stack on top of Pionero 3% discount
        settings_row=global_cfg,
        effective_settings_row=p_cfg,
    )
    assert fee_verified["platform_fee_rate_bps"] == 1200
    assert fee_verified["coach_fee_savings_cents"] == 300
    assert fee_verified["fee_funding_source"] == "coach_recognition"

    # Multiple distinctions pick best rate per tier without stacking and respect 8% floor
    merged_cfg, _ = recognition_module.resolve_effective_coach_settings(global_cfg, [pionero, below_floor])
    assert merged_cfg["base_fee_bps"] == 1100
    assert merged_cfg["destacado_sss_fee_bps"] == 800  # Clamped to global 8% floor

    # Accelerated monthly progression for Pionero: SS at month 2 (10%), SSS at month 4 (9%)
    now = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
    verified_since = now - timedelta(days=120)
    state = None
    for step in range(4):
        state, _ = recognition_module.evaluate_coach_recognition_state(
            current_state=state,
            metrics=_good_metrics(),
            settings_row=p_cfg,
            is_verified=True,
            has_severe_sanction=False,
            verified_since=verified_since,
            now=now + timedelta(days=30 * step),
            is_monthly_review=True,
        )
        if step == 1:
            assert state["tier"] == "destacado_ss"
            assert state["effective_fee_bps"] == 1000
    assert state is not None
    assert state["tier"] == "destacado_sss"
    assert state["effective_fee_bps"] == 900


def test_distinction_type_schema_validation_and_open_icon_keys():
    valid = AdminDistinctionTypeWriteRequest(
        code="fundador-2026",
        label="Fundador 2026",
        description="Condiciones especiales de lanzamiento.",
        icon_key="custom-flame-badge",
        custom_fees_enabled=True,
        base_fee_bps=1200,
        destacado_s_fee_bps=1100,
        destacado_ss_fee_bps=1000,
        destacado_sss_fee_bps=900,
        custom_progression_enabled=True,
        ss_consecutive_months=2,
        sss_consecutive_months=4,
    )
    assert valid.icon_key == "custom-flame-badge"

    # Invalid fee ordering rejected
    with pytest.raises(ValueError):
        AdminDistinctionTypeWriteRequest(
            code="bad-fees",
            label="Mala ordenación",
            custom_fees_enabled=True,
            base_fee_bps=1200,
            destacado_s_fee_bps=1300,
            destacado_ss_fee_bps=1000,
            destacado_sss_fee_bps=900,
        )

    # Invalid progression ordering rejected
    with pytest.raises(ValueError):
        AdminDistinctionTypeWriteRequest(
            code="bad-months",
            label="Malos meses",
            custom_progression_enabled=True,
            ss_consecutive_months=4,
            sss_consecutive_months=3,
        )
