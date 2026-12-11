import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi import HTTPException

from app.referrals import (
    SHARED_CARD_NOTICE,
    canonicalize_email,
    claim_referral_attribution,
    classify_landing_path,
    compute_combined_credit_allocation,
    compute_partial_refund_credit_restoration,
    count_coach_qualifying_activity,
    ensure_user_referral_code,
    evaluate_invited_coach_referral,
    evaluate_referral_for_payment,
    get_admin_referrals_overview,
    get_my_referral_state,
    get_public_coach_referral_recognitions,
    revoke_referral_for_booking_or_payment,
    update_coach_commission_credit_preference,
    update_referral_settings,
    update_user_referral_code,
    validate_referral_code,
)


class FakeReferralDb:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "profiles": [],
            "coach_profiles": [],
            "coach_services": [],
            "bookings": [],
            "booking_packages": [],
            "payments": [],
            "referral_codes": [],
            "referral_attributions": [],
            "referral_settings": [],
            "referral_reward_ledger": [],
            "coach_recognition_settings": [],
            "audit_logs": [],
            "notifications": [],
        }

    def _matches(self, row: dict[str, Any], filters: dict[str, str]) -> bool:
        for key, expr in filters.items():
            if key in {"limit", "order"}:
                continue
            val = row.get(key)
            if expr.startswith("eq."):
                if str(val) != expr[3:]:
                    return False
            elif expr.startswith("neq."):
                if str(val) == expr[4:]:
                    return False
            elif expr.startswith("gt."):
                if val is None or float(val) <= float(expr[3:]):
                    return False
            elif expr.startswith("ilike."):
                if (val or "").lower() != expr[6:].lower():
                    return False
            elif expr.startswith("in.(") and expr.endswith(")"):
                allowed = set(expr[4:-1].split(","))
                if str(val) not in allowed:
                    return False
        return True

    async def select(self, table: str, select: str = "*", **filters: str) -> list[dict[str, Any]]:
        rows = [dict(row) for row in self.tables.get(table, []) if self._matches(row, filters)]
        if "limit" in filters:
            rows = rows[: int(filters["limit"])]
        return rows

    async def insert(self, table: str, payload: dict[str, Any]) -> dict[str, Any]:
        row = {"id": f"{table}-{len(self.tables[table]) + 1}", **payload}
        if table == "referral_codes":
            if any(item["code"].upper() == row["code"].upper() for item in self.tables[table]):
                raise HTTPException(409, "duplicate code")
        if table == "referral_attributions":
            if row["referrer_user_id"] == row["invited_user_id"]:
                raise HTTPException(409, "self referral")
            if any(item["invited_user_id"] == row["invited_user_id"] for item in self.tables[table]):
                raise HTTPException(409, "already attributed")
        self.tables[table].append(row)
        return dict(row)

    async def upsert(self, table: str, payload: dict[str, Any], on_conflict: str) -> dict[str, Any]:
        items = self.tables[table]
        conflict_cols = [col.strip() for col in on_conflict.split(",")]
        for idx, item in enumerate(items):
            if all(item.get(col) == payload.get(col) for col in conflict_cols):
                items[idx] = {**item, **payload}
                return dict(items[idx])
        return await self.insert(table, payload)

    async def update(self, table: str, payload: dict[str, Any], **filters: str) -> list[dict[str, Any]]:
        updated: list[dict[str, Any]] = []
        for idx, row in enumerate(self.tables[table]):
            if self._matches(row, filters):
                self.tables[table][idx] = {**row, **payload}
                updated.append(dict(self.tables[table][idx]))
        return updated


def test_validate_referral_code_checks_existence_without_leaking_user_data() -> None:
    db = FakeReferralDb()
    db.tables["referral_codes"].append({"user_id": "u-owner", "code": "ANA-2026", "is_custom": True})

    valid = asyncio.run(validate_referral_code("ana-2026", database=db))
    assert valid == {"valid": True, "code": "ANA-2026"}

    missing = asyncio.run(validate_referral_code("NOEXISTE99", database=db))
    assert missing == {"valid": False, "code": "NOEXISTE99"}

    bad_format = asyncio.run(validate_referral_code("x", database=db))
    assert bad_format == {"valid": False, "code": None}

    reserved = asyncio.run(validate_referral_code("ADMIN", database=db))
    assert reserved == {"valid": False, "code": None}


def test_referral_code_generation_and_custom_uniqueness() -> None:
    db = FakeReferralDb()
    db.tables["profiles"].append({"id": "user-1", "display_name": "Inés Martín"})
    db.tables["profiles"].append({"id": "user-2", "display_name": "Marcos Sanz"})
    db.tables["coach_profiles"].append({"user_id": "user-1", "verification_status": "verified"})

    generated = asyncio.run(ensure_user_referral_code("user-1", database=db))
    assert generated["code"].startswith("CLI-INESMART-")
    assert generated["program"] == "client"
    assert generated["is_custom"] is False

    generated_coach = asyncio.run(ensure_user_referral_code("user-1", program="coach", database=db))
    assert generated_coach["code"].startswith("COA-INESMART-")
    assert generated_coach["program"] == "coach"

    custom = asyncio.run(update_user_referral_code("user-1", "ines-fit", program="client", database=db))
    assert custom["code"] == "CLI-INES-FIT"
    assert custom["is_custom"] is True

    custom_coach = asyncio.run(update_user_referral_code("user-1", "ines-pro", program="coach", database=db))
    assert custom_coach["code"] == "COA-INES-PRO"
    assert custom_coach["is_custom"] is True

    # Rejects opposite prefix (e.g. COA- on client code or CLI- on coach code).
    with pytest.raises(HTTPException) as wrong_prefix:
        asyncio.run(update_user_referral_code("user-2", "COA-MARCOS", program="client", database=db))
    assert wrong_prefix.value.status_code == 422

    with pytest.raises(HTTPException) as collision:
        asyncio.run(update_user_referral_code("user-2", "CLI-INES-FIT", program="client", database=db))
    assert collision.value.status_code == 409

    with pytest.raises(HTTPException) as reserved:
        asyncio.run(update_user_referral_code("user-2", "ADMIN", program="client", database=db))
    assert reserved.value.status_code == 422


def test_landing_path_classification_supports_profiles_trainings_groups_and_searches() -> None:
    coach_uuid = "11111111-1111-4111-8111-111111111111"
    service_uuid = "22222222-2222-4222-8222-222222222222"

    _, kind_profile, cid, sid = classify_landing_path(f"/entrenadores/{coach_uuid}")
    assert (kind_profile, cid, sid) == ("coach_profile", coach_uuid, None)

    _, kind_training, cid, sid = classify_landing_path(f"/entrenadores/{coach_uuid}?training={service_uuid}")
    assert (kind_training, cid, sid) == ("training", coach_uuid, service_uuid)

    _, kind_group, cid, sid = classify_landing_path(f"/entrenadores/{coach_uuid}?training={service_uuid}", "group_training")
    assert (kind_group, cid, sid) == ("group_training", coach_uuid, service_uuid)

    _, kind_discipline, _, _ = classify_landing_path("/buscar?category=fitness&subcategory=Musculacion")
    assert kind_discipline == "discipline"


def test_claim_is_unique_idempotent_and_blocks_self_and_alias_referrals() -> None:
    db = FakeReferralDb()
    db.tables["referral_codes"].append({"user_id": "referrer-1", "code": "ANA-2026", "is_custom": True})
    db.tables["referral_codes"].append({"user_id": "referrer-2", "code": "LUIS-2026", "is_custom": True})

    # Self-referral by user ID blocked.
    with pytest.raises(HTTPException) as self_err:
        asyncio.run(
            claim_referral_attribution(
                invited_user_id="referrer-1",
                invited_email="ana@example.com",
                raw_code="ANA-2026",
                source="link",
                database=db,
            )
        )
    assert self_err.value.status_code == 409

    # Self-referral by Gmail +alias blocked.
    async def lookup_email(uid: str) -> str | None:
        return "ana.garcia@gmail.com" if uid == "referrer-1" else None

    assert canonicalize_email("anagarcia+promo@googlemail.com") == canonicalize_email("ana.garcia@gmail.com")
    with pytest.raises(HTTPException) as alias_err:
        asyncio.run(
            claim_referral_attribution(
                invited_user_id="invited-alias",
                invited_email="anagarcia+promo@googlemail.com",
                raw_code="ANA-2026",
                source="link",
                referrer_email_lookup=lookup_email,
                database=db,
            )
        )
    assert alias_err.value.status_code == 409

    # Valid claim succeeds and subsequent claim with another code is idempotent (never overwrites).
    first = asyncio.run(
        claim_referral_attribution(
            invited_user_id="invited-1",
            invited_email="nuevo@example.com",
            raw_code="ANA-2026",
            source="link",
            landing_path="/buscar?category=fitness",
            database=db,
        )
    )
    assert first["claimed"] is True
    assert first["attribution"]["referrer_user_id"] == "referrer-1"
    assert first["attribution"]["landing_kind"] == "discipline"

    second = asyncio.run(
        claim_referral_attribution(
            invited_user_id="invited-1",
            invited_email="nuevo@example.com",
            raw_code="LUIS-2026",
            source="manual",
            database=db,
        )
    )
    assert second["claimed"] is False
    assert second["already_attributed"] is True
    assert second["attribution"]["referrer_user_id"] == "referrer-1"


def test_claim_enforces_30_day_link_ttl_and_24h_manual_window() -> None:
    db = FakeReferralDb()
    now = datetime(2026, 12, 11, 15, 0, tzinfo=timezone.utc)
    db.tables["referral_codes"].append({"user_id": "ref-1", "code": "REF-30D", "is_custom": True})
    db.tables["profiles"].append({"id": "old-user", "created_at": (now - timedelta(hours=30)).isoformat()})
    db.tables["profiles"].append({"id": "booked-user", "created_at": (now - timedelta(hours=2)).isoformat()})
    db.tables["bookings"].append({"id": "booking-1", "consumer_id": "booked-user"})

    with pytest.raises(HTTPException) as expired_err:
        asyncio.run(
            claim_referral_attribution(
                invited_user_id="fresh-user",
                invited_email="fresh@example.com",
                raw_code="REF-30D",
                source="link",
                captured_at=now - timedelta(days=31),
                now=now,
                database=db,
            )
        )
    assert expired_err.value.status_code == 410

    with pytest.raises(HTTPException) as late_manual:
        asyncio.run(
            claim_referral_attribution(
                invited_user_id="old-user",
                invited_email="old@example.com",
                raw_code="REF-30D",
                source="manual",
                post_signup_manual=True,
                now=now,
                database=db,
            )
        )
    assert late_manual.value.status_code == 409

    with pytest.raises(HTTPException) as booked_manual:
        asyncio.run(
            claim_referral_attribution(
                invited_user_id="booked-user",
                invited_email="booked@example.com",
                raw_code="REF-30D",
                source="manual",
                post_signup_manual=True,
                now=now,
                database=db,
            )
        )
    assert booked_manual.value.status_code == 409


def test_shared_card_blocks_reward_with_explicit_notice_without_blocking_booking() -> None:
    db = FakeReferralDb()
    db.tables["referral_codes"].append({"user_id": "ref-1", "code": "CARD-TEST", "is_custom": True})
    db.tables["payments"].append({"id": "pay-ref", "consumer_id": "ref-1", "card_fingerprint": "fp_shared_123"})
    db.tables["payments"].append({"id": "pay-inv", "consumer_id": "inv-1", "card_fingerprint": None})

    asyncio.run(
        claim_referral_attribution(
            invited_user_id="inv-1",
            invited_email="inv@example.com",
            raw_code="CARD-TEST",
            source="link",
            database=db,
        )
    )

    result = asyncio.run(
        evaluate_referral_for_payment(
            consumer_id="inv-1",
            payment_id="pay-inv",
            booking_id="booking-inv",
            card_fingerprint="fp_shared_123",
            database=db,
        )
    )
    assert result is not None
    assert result["status"] == "reward_blocked"
    assert result["blocked_reason"] == "shared_payment_card"
    assert result["blocked_notice"] == SHARED_CARD_NOTICE
    assert len(db.tables["notifications"]) == 1
    assert db.tables["notifications"][0]["user_id"] == "inv-1"
    assert SHARED_CARD_NOTICE in db.tables["notifications"][0]["body"]


def test_qualification_and_revocation_on_cancel_or_refund() -> None:
    db = FakeReferralDb()
    db.tables["profiles"].append({"id": "ref-1", "display_name": "Referrer"})
    db.tables["referral_codes"].append({"user_id": "ref-1", "code": "QUAL-1", "is_custom": True})
    db.tables["payments"].append({"id": "pay-1", "consumer_id": "inv-1", "card_fingerprint": "fp_unique"})

    asyncio.run(
        claim_referral_attribution(
            invited_user_id="inv-1",
            invited_email="inv1@example.com",
            raw_code="QUAL-1",
            source="metadata",
            database=db,
        )
    )

    qualified = asyncio.run(
        evaluate_referral_for_payment(
            consumer_id="inv-1",
            payment_id="pay-1",
            booking_id="booking-other-coach",
            card_fingerprint="fp_unique",
            booking_completed=True,
            database=db,
        )
    )
    assert qualified is not None
    assert qualified["status"] == "qualified"
    assert qualified["qualifying_booking_id"] == "booking-other-coach"

    state = asyncio.run(get_my_referral_state("ref-1", database=db))
    assert state["summary"]["qualified_count"] == 1

    revoked = asyncio.run(
        revoke_referral_for_booking_or_payment(
            payment_id="pay-1",
            reason="payment_refunded",
            database=db,
        )
    )
    assert len(revoked) == 1
    assert revoked[0]["status"] == "revoked"
    assert revoked[0]["revoked_reason"] == "payment_refunded"
    # Both referrer and invited reward ledger rows are revoked too.
    assert len(db.tables["referral_reward_ledger"]) >= 2
    assert all(
        row["status"] == "revoked"
        for row in db.tables["referral_reward_ledger"]
        if row.get("attribution_id") == qualified["id"]
    )


def test_invited_coach_default_qualifies_on_verified_plus_first_paid_session_and_supports_custom_thresholds() -> None:
    db = FakeReferralDb()
    db.tables["profiles"].extend([
        {"id": "ref-coach", "display_name": "Marta Coach"},
        {"id": "inv-coach", "display_name": "Carlos Nuevo"},
        {"id": "inv-coach-2", "display_name": "Sofía Pro"},
    ])
    db.tables["coach_profiles"].extend([
        {"user_id": "ref-coach", "verification_status": "verified", "apply_commission_credit": True},
        {"user_id": "inv-coach", "verification_status": "under_review", "apply_commission_credit": True},
        {"user_id": "inv-coach-2", "verification_status": "verified", "apply_commission_credit": True},
    ])
    db.tables["referral_codes"].append({"user_id": "ref-coach", "program": "coach", "code": "COA-MARTA", "is_custom": True})

    # Manual claim with COA- code automatically attributes to coach program (no rp param needed).
    claimed = asyncio.run(
        claim_referral_attribution(
            invited_user_id="inv-coach",
            invited_email="carlos@example.com",
            raw_code="COA-MARTA",
            source="manual",
            database=db,
        )
    )
    assert claimed["attribution"]["referrer_program"] == "coach"

    # First paid, completed & validated session while still unverified -> does NOT qualify yet.
    db.tables["payments"].extend([
        {"id": "p-first", "coach_id": "inv-coach", "booking_id": "b-first", "status": "paid"},
        {"id": "p-ref", "coach_id": "inv-coach", "booking_id": "b-refunded", "status": "refunded"},
    ])
    db.tables["bookings"].extend([
        {
            "id": "b-first", "coach_id": "inv-coach", "consumer_id": "c1",
            "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-10T10:00:00Z",
        },
        {
            "id": "b-refunded", "coach_id": "inv-coach", "consumer_id": "c2",
            "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-11T11:00:00Z",
        },
    ])

    activity = asyncio.run(count_coach_qualifying_activity("inv-coach", database=db))
    assert activity["verified"] is False
    assert activity["valid_sessions"] == 1
    assert activity["distinct_clients"] == 1
    assert asyncio.run(evaluate_invited_coach_referral("inv-coach", database=db))["status"] == "attributed"

    # Verify coach -> immediately qualifies under default 1 session / 1 client rule & credits 10 € to BOTH!
    db.tables["coach_profiles"][1]["verification_status"] = "verified"
    qualified = asyncio.run(evaluate_invited_coach_referral("inv-coach", database=db))
    assert qualified is not None
    assert qualified["status"] == "qualified"
    assert qualified["invited_role"] == "coach"

    ref_ledger = [row for row in db.tables["referral_reward_ledger"] if row["user_id"] == "ref-coach" and row["entry_kind"] == "referral_referrer"]
    inv_ledger = [row for row in db.tables["referral_reward_ledger"] if row["user_id"] == "inv-coach" and row["entry_kind"] == "referral_invited"]
    assert len(ref_ledger) == 1 and ref_ledger[0]["amount_cents"] == 1000 and ref_ledger[0]["wallet_type"] == "coach_commission"
    assert len(inv_ledger) == 1 and inv_ledger[0]["amount_cents"] == 1000 and inv_ledger[0]["wallet_type"] == "coach_commission"

    # Public profile exposes coach referral recognition separately.
    public_rec = asyncio.run(get_public_coach_referral_recognitions(["ref-coach"], database=db))
    assert [b["label"] for b in public_rec["ref-coach"]] == ["Conector profesional"]

    # If the qualifying payment is fully refunded -> attribution & ledger revoked.
    db.tables["payments"][0]["status"] = "refunded"
    revoked = asyncio.run(
        revoke_referral_for_booking_or_payment(
            payment_id="p-first",
            coach_id="inv-coach",
            reason="payment_refunded",
            database=db,
        )
    )
    assert len(revoked) == 1
    assert revoked[0]["status"] == "revoked"
    assert all(row["status"] == "revoked" for row in db.tables["referral_reward_ledger"] if row.get("attribution_id") == qualified["id"])

    # Admin raises thresholds to 3 sessions / 2 clients; group session still counts once.
    db.tables["referral_settings"].append({"id": 1, "coach_qualifying_min_sessions": 3, "coach_qualifying_min_clients": 2})
    asyncio.run(claim_referral_attribution(invited_user_id="inv-coach-2", invited_email="sofia@example.com", raw_code="COA-MARTA", source="link", database=db))
    db.tables["payments"].extend([
        {"id": "p-g1", "coach_id": "inv-coach-2", "booking_id": "b-g1", "status": "paid"},
        {"id": "p-g2", "coach_id": "inv-coach-2", "booking_id": "b-g2", "status": "paid"},
        {"id": "p-pkg", "coach_id": "inv-coach-2", "package_id": "pkg-2", "status": "paid"},
    ])
    db.tables["bookings"].extend([
        {"id": "b-g1", "coach_id": "inv-coach-2", "consumer_id": "c1", "group_session_id": "grp-1", "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-10T10:00:00Z"},
        {"id": "b-g2", "coach_id": "inv-coach-2", "consumer_id": "c2", "group_session_id": "grp-1", "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-10T10:00:00Z"},
        {"id": "b-pkg-1", "coach_id": "inv-coach-2", "consumer_id": "c1", "package_id": "pkg-2", "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-11T10:00:00Z"},
    ])
    assert asyncio.run(evaluate_invited_coach_referral("inv-coach-2", database=db))["status"] == "attributed"
    db.tables["bookings"].append({"id": "b-pkg-2", "coach_id": "inv-coach-2", "consumer_id": "c2", "package_id": "pkg-2", "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-11T12:00:00Z"})
    assert asyncio.run(evaluate_invited_coach_referral("inv-coach-2", database=db))["status"] == "qualified"


def test_dual_role_milestones_sum_clients_and_coaches_without_cross_program_duplication() -> None:
    db = FakeReferralDb()
    db.tables["profiles"].append({"id": "dual-1", "display_name": "Elena Dual"})
    db.tables["coach_profiles"].append({"user_id": "dual-1", "verification_status": "verified", "apply_commission_credit": True})
    db.tables["referral_codes"].extend([
        {"user_id": "dual-1", "program": "client", "code": "CLI-ELENA", "is_custom": True},
        {"user_id": "dual-1", "program": "coach", "code": "COA-ELENA", "is_custom": True},
    ])

    # 3 invited clients + 2 invited coaches under CLIENT code (CLI-ELENA) -> hits level 5 (Promotor: +10 €)
    for idx in range(3):
        uid = f"c-{idx}"
        db.tables["profiles"].append({"id": uid, "display_name": f"Cliente {idx}"})
        asyncio.run(claim_referral_attribution(invited_user_id=uid, invited_email=f"{uid}@e.com", raw_code="CLI-ELENA", source="link", database=db))
        db.tables["payments"].append({"id": f"pc-{idx}", "consumer_id": uid, "status": "paid", "card_fingerprint": f"fp-{idx}"})
        asyncio.run(evaluate_referral_for_payment(consumer_id=uid, payment_id=f"pc-{idx}", booking_id=f"bc-{idx}", card_fingerprint=f"fp-{idx}", booking_completed=True, database=db))

    for idx in range(2):
        cid = f"co-{idx}"
        db.tables["profiles"].append({"id": cid, "display_name": f"Coach {idx}"})
        db.tables["coach_profiles"].append({"user_id": cid, "verification_status": "verified", "apply_commission_credit": True})
        asyncio.run(claim_referral_attribution(invited_user_id=cid, invited_email=f"{cid}@e.com", raw_code="CLI-ELENA", source="link", database=db))
        bid = f"b-{cid}-0"
        pid = f"p-{cid}-0"
        db.tables["payments"].append({"id": pid, "coach_id": cid, "booking_id": bid, "status": "paid"})
        db.tables["bookings"].append({
            "id": bid, "coach_id": cid, "consumer_id": "cli-0",
            "status": "completed", "outcome_status": "attended", "outcome_finalized_at": "2026-12-11T10:00:00Z",
        })
        asyncio.run(evaluate_invited_coach_referral(cid, database=db))

    # 1 invited client under COACH code (COA-ELENA) -> hits level 1 (Conector profesional) ONLY in coach program
    db.tables["profiles"].append({"id": "c-coachprog", "display_name": "Luis Pro"})
    asyncio.run(claim_referral_attribution(invited_user_id="c-coachprog", invited_email="lp@e.com", raw_code="COA-ELENA", source="manual", database=db))
    db.tables["payments"].append({"id": "p-lp", "consumer_id": "c-coachprog", "status": "paid", "card_fingerprint": "fp-lp"})
    asyncio.run(evaluate_referral_for_payment(consumer_id="c-coachprog", payment_id="p-lp", booking_id="b-lp", card_fingerprint="fp-lp", booking_completed=True, database=db))

    state = asyncio.run(get_my_referral_state("dual-1", database=db))
    cp = state["client_program"]
    assert cp["code"] == "CLI-ELENA"
    assert cp["clients_invited"] == 3
    assert cp["coaches_invited"] == 2
    assert cp["total_qualified"] == 5
    assert cp["current_level"]["label"] == "Promotor"
    assert "+5 €" in cp["milestones"][0]["benefit"]
    # 3*5€ + 2*10€ + 10€ milestone 5 = 45 € = 4500 cents
    assert cp["earned_cents"] == 4500

    coach_p = state["coach_program"]
    assert coach_p is not None
    assert coach_p["code"] == "COA-ELENA"
    assert coach_p["clients_invited"] == 1
    assert coach_p["coaches_invited"] == 0
    assert coach_p["total_qualified"] == 1
    assert coach_p["current_level"]["label"] == "Conector profesional"
    assert coach_p["commission_credit_balance_cents"] == 500
    assert coach_p["advanced_promo_kit_unlocked"] is False


def test_combined_credit_allocation_prioritizes_client_and_respects_8_percent_floor_and_toggle() -> None:
    # 100 € service, 15% base fee (15 €), 8% floor (8 €) -> 7 € total margin.
    # Client asks for 5 € -> client gets 5 €, coach gets remaining 2 € (out of 10 € balance).
    combined = compute_combined_credit_allocation(
        amount_cents=10000,
        platform_fee_cents=1500,
        min_fee_floor_bps=800,
        requested_client_credit_cents=500,
        client_balance_cents=2000,
        coach_balance_cents=1000,
        coach_credit_enabled=True,
    )
    assert combined["client_credit_cents"] == 500
    assert combined["coach_credit_cents"] == 200
    assert combined["charged_amount_cents"] == 9500
    assert combined["final_platform_fee_cents"] == 800

    # When coach pauses commission credit toggle -> coach_credit = 0, fee stays 10 €.
    paused = compute_combined_credit_allocation(
        amount_cents=10000,
        platform_fee_cents=1500,
        min_fee_floor_bps=800,
        requested_client_credit_cents=500,
        client_balance_cents=2000,
        coach_balance_cents=1000,
        coach_credit_enabled=False,
    )
    assert paused["client_credit_cents"] == 500
    assert paused["coach_credit_cents"] == 0
    assert paused["final_platform_fee_cents"] == 1000

    # Partial refund restores proportional share idempotently; full refund restores 100%.
    partial = compute_partial_refund_credit_restoration(
        amount_cents=9500,
        refunded_amount_cents=4750,
        promo_credit_cents=500,
        coach_commission_credit_cents=200,
        full_refund=False,
    )
    assert partial["promo_credit_refunded_cents"] == 250
    assert partial["coach_commission_credit_refunded_cents"] == 100

    full = compute_partial_refund_credit_restoration(
        amount_cents=9500,
        refunded_amount_cents=9500,
        promo_credit_cents=500,
        coach_commission_credit_cents=200,
        full_refund=True,
    )
    assert full["promo_credit_refunded_cents"] == 500
    assert full["coach_commission_credit_refunded_cents"] == 200


def test_coach_toggle_and_admin_referral_settings_and_metrics() -> None:
    db = FakeReferralDb()
    db.tables["coach_profiles"].append({"user_id": "coach-1", "verification_status": "verified", "apply_commission_credit": True})
    db.tables["coach_recognition_settings"].append({"id": 1, "min_fee_floor_bps": 800})

    toggled = asyncio.run(update_coach_commission_credit_preference("coach-1", False, database=db))
    assert toggled == {"apply_commission_credit": False}
    assert db.tables["coach_profiles"][0]["apply_commission_credit"] is False

    saved = asyncio.run(
        update_referral_settings(
            {
                "client_to_client_referrer_cents": 700,
                "client_to_client_invited_cents": 600,
                "client_milestone_50_cents": 7500,
                "coach_milestone_10_cents": 3000,
                "coach_milestone_10_label": "30 € + insignia Catalizador",
                "coach_milestone_50_cents": 15000,
                "coach_qualifying_min_sessions": 4,
                "coach_qualifying_min_clients": 2,
            },
            actor_id="admin-1",
            database=db,
        )
    )
    assert saved["client_to_client_referrer_cents"] == 700
    assert saved["coach_milestone_10_label"] == "30 € + insignia Catalizador"
    assert saved["coach_qualifying_min_sessions"] == 4

    overview = asyncio.run(get_admin_referrals_overview(database=db))
    assert overview["min_fee_floor_bps"] == 800
    assert overview["settings"]["client_milestone_50_cents"] == 7500
    assert overview["metrics"]["total_attributions"] == 0
