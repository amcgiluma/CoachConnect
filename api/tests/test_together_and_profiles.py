from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.client_profiles import (
    evaluate_operational_access,
    get_coach_client_operational_profile,
    get_own_operational_profile_preview,
)
from app.together import (
    FriendRequestCreate,
    TogetherChallengeCreate,
    TogetherGroupCreate,
    TogetherPrivacyUpdate,
    TogetherWrappedGenerate,
    compute_challenge_progress,
    compute_collective_wrapped,
    create_together_challenge,
    create_together_group,
    extract_friend_code,
    generate_group_wrapped,
    get_social_profile,
    get_together_group_detail,
    get_together_overview,
    leave_together_group,
    respond_friend_request,
    respond_group_invitation,
    revoke_friendship,
    send_friend_request,
    update_privacy_settings,
)


class FakeTogetherDB:
    """Minimal in-memory PostgREST-compatible fake database for COA-59 & COA-51 tests."""

    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "profiles": [],
            "coach_profiles": [],
            "booking_requests": [],
            "bookings": [],
            "reputation_summaries": [],
            "reviews": [],
            "client_rewards": [],
            "referral_attributions": [],
            "referral_reward_ledger": [],
            "together_friend_codes": [],
            "together_privacy_settings": [],
            "together_friendships": [],
            "together_groups": [],
            "together_group_members": [],
            "together_challenges": [],
            "together_wrapped_editions": [],
        }

    def _matches(self, row: dict[str, Any], key: str, expr: str) -> bool:
        val = row.get(key)
        if expr.startswith("eq."):
            expected = expr[3:]
            if expected == "true":
                return val is True
            if expected == "false":
                return val is False
            return str(val) == expected if val is not None else False
        if expr.startswith("in.(") and expr.endswith(")"):
            items = [x for x in expr[4:-1].split(",") if x]
            return val is not None and str(val) in items
        if expr == "not.is.null":
            return val is not None
        if expr == "is.null":
            return val is None
        return True

    async def select(self, table: str, select: str = "*", **filters: str) -> list[dict[str, Any]]:
        rows = list(self.tables.get(table, []))
        limit = None
        order = None
        clean_filters: dict[str, str] = {}
        for k, v in filters.items():
            if k == "limit":
                limit = int(v)
            elif k == "order":
                order = v
            else:
                clean_filters[k] = v

        matched = [
            dict(r)
            for r in rows
            if all(self._matches(r, k, v) for k, v in clean_filters.items())
        ]
        if order:
            col, *rest = order.split(".")
            desc = rest and rest[0] == "desc"
            matched.sort(key=lambda r: str(r.get(col) or ""), reverse=desc)
        if limit is not None:
            matched = matched[:limit]
        return matched

    async def insert(self, table: str, payload: dict[str, Any]) -> dict[str, Any]:
        row = dict(payload)
        if "id" not in row and table not in {"together_friend_codes", "together_privacy_settings"}:
            row["id"] = str(uuid4())
        self.tables.setdefault(table, []).append(row)
        return dict(row)

    async def upsert(self, table: str, payload: dict[str, Any], on_conflict: str) -> dict[str, Any]:
        rows = self.tables.setdefault(table, [])
        key_val = payload.get(on_conflict)
        for idx, existing in enumerate(rows):
            if existing.get(on_conflict) == key_val:
                merged = {**existing, **payload}
                rows[idx] = merged
                return dict(merged)
        rows.append(dict(payload))
        return dict(payload)

    async def update(self, table: str, payload: dict[str, Any], **filters: str) -> list[dict[str, Any]]:
        rows = self.tables.setdefault(table, [])
        updated: list[dict[str, Any]] = []
        for idx, existing in enumerate(rows):
            if all(self._matches(existing, k, v) for k, v in filters.items()):
                merged = {**existing, **payload}
                rows[idx] = merged
                updated.append(dict(merged))
        return updated


def _attended_booking(
    consumer_id: str,
    starts_at: datetime,
    *,
    duration_min: int = 60,
    category_name: str = "Fuerza",
    icon_key: str = "dumbbell",
    coach_id: str = "coach-x",
) -> dict[str, Any]:
    ends_at = starts_at + timedelta(minutes=duration_min)
    return {
        "id": str(uuid4()),
        "consumer_id": consumer_id,
        "coach_id": coach_id,
        "starts_at": starts_at.isoformat(),
        "ends_at": ends_at.isoformat(),
        "completed_at": ends_at.isoformat(),
        "status": "completed",
        "outcome_status": "attended",
        "outcome_finalized_at": (ends_at + timedelta(hours=1)).isoformat(),
        "coach_services": {
            "duration_minutes": duration_min,
            "categories": {"name_es": category_name, "icon_key": icon_key},
        },
    }


def _seed_qualified_invites(db: FakeTogetherDB, user_id: str, count: int) -> None:
    for i in range(count):
        db.tables["referral_attributions"].append({
            "id": str(uuid4()),
            "referrer_user_id": user_id,
            "invited_user_id": f"invited-{user_id}-{i}",
            "referrer_program": "client",
            "status": "qualified",
        })


# ==========================================
# COA-59: Client Operational Profile Tests
# ==========================================

def test_operational_access_states_for_coach() -> None:
    now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
    coach_profiles = [{"user_id": "coach-1"}, {"user_id": "coach-2"}]

    # 1. Pending request grants access
    ok, reason = evaluate_operational_access(
        "coach-1",
        "client-1",
        coach_profiles=coach_profiles,
        booking_requests=[{
            "coach_id": "coach-1",
            "consumer_id": "client-1",
            "status": "awaiting_coach",
            "expires_at": (now + timedelta(hours=6)).isoformat(),
        }],
        bookings=[],
        now=now,
    )
    assert ok is True and reason == "pending_request"

    # 2. Unrelated coach is denied
    ok2, reason2 = evaluate_operational_access(
        "coach-2",
        "client-1",
        coach_profiles=coach_profiles,
        booking_requests=[{
            "coach_id": "coach-1",
            "consumer_id": "client-1",
            "status": "awaiting_coach",
            "expires_at": (now + timedelta(hours=6)).isoformat(),
        }],
        bookings=[],
        now=now,
    )
    assert ok2 is False and reason2 is None

    # 3. Rejected, expired, or cancelled request denies access
    for bad_status in ("rejected", "expired", "cancelled"):
        ok_bad, _ = evaluate_operational_access(
            "coach-1",
            "client-1",
            coach_profiles=coach_profiles,
            booking_requests=[{
                "coach_id": "coach-1",
                "consumer_id": "client-1",
                "status": bad_status,
                "expires_at": (now + timedelta(hours=6)).isoformat(),
            }],
            bookings=[],
            now=now,
        )
        assert ok_bad is False

    # 4. Completed session within 30 days grants access; older than 30 days denies
    ok_recent, reason_recent = evaluate_operational_access(
        "coach-1",
        "client-1",
        coach_profiles=coach_profiles,
        booking_requests=[],
        bookings=[{
            "coach_id": "coach-1",
            "consumer_id": "client-1",
            "status": "completed",
            "completed_at": (now - timedelta(days=15)).isoformat(),
        }],
        now=now,
    )
    assert ok_recent is True and reason_recent == "recent_completed_booking"

    ok_old, _ = evaluate_operational_access(
        "coach-1",
        "client-1",
        coach_profiles=coach_profiles,
        booking_requests=[],
        bookings=[{
            "coach_id": "coach-1",
            "consumer_id": "client-1",
            "status": "completed",
            "completed_at": (now - timedelta(days=45)).isoformat(),
        }],
        now=now,
    )
    assert ok_old is False


def test_operational_profile_distinguishes_no_history_from_incidents_and_excludes_social_financial_data() -> None:
    db = FakeTogetherDB()
    now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
    coach_id = str(uuid4())
    new_client_id = str(uuid4())
    incident_client_id = str(uuid4())
    stranger_coach_id = str(uuid4())

    db.tables["coach_profiles"].extend([{"user_id": coach_id}, {"user_id": stranger_coach_id}])
    db.tables["profiles"].extend([
        {"id": new_client_id, "display_name": "Lucía Nueva", "avatar_url": None, "created_at": "2026-11-01T10:00:00Z"},
        {"id": incident_client_id, "display_name": "Carlos Incidencias", "avatar_url": None, "created_at": "2026-06-01T10:00:00Z"},
    ])
    db.tables["booking_requests"].extend([
        {"id": str(uuid4()), "coach_id": coach_id, "consumer_id": new_client_id, "status": "awaiting_coach", "expires_at": (now + timedelta(hours=5)).isoformat()},
        {"id": str(uuid4()), "coach_id": coach_id, "consumer_id": incident_client_id, "status": "awaiting_coach", "expires_at": (now + timedelta(hours=5)).isoformat()},
    ])
    db.tables["reputation_summaries"].append({
        "profile_id": incident_client_id,
        "completed_sessions": 8,
        "reliability_percent": 75.0,
        "late_cancellations": 1,
        "no_shows": 1,
        "star_rating": 4.2,
        "unique_reviewers": 3,
        "review_count": 4,
    })

    # New client -> history_state == 'no_history'
    p_new = asyncio.run(get_coach_client_operational_profile(coach_id, new_client_id, database=db, now=now))
    assert p_new["history_state"] == "no_history"
    assert p_new["completed_sessions"] == 0
    assert p_new["late_cancellations"] == 0
    assert p_new["no_shows"] == 0
    assert p_new["rating_visible"] is False
    assert p_new["star_rating"] is None

    # Incident client -> history_state == 'has_incidents'
    p_inc = asyncio.run(get_coach_client_operational_profile(coach_id, incident_client_id, database=db, now=now))
    assert p_inc["history_state"] == "has_incidents"
    assert p_inc["completed_sessions"] == 8
    assert p_inc["late_cancellations"] == 1
    assert p_inc["no_shows"] == 1
    assert p_inc["rating_visible"] is True
    assert p_inc["star_rating"] == 4.2
    # Must NOT leak promotional balance, friends, groups, challenges, or bookings list
    for forbidden_key in ("balance_cents", "friends", "groups", "challenges", "bookings", "payments"):
        assert forbidden_key not in p_inc

    # Unrelated coach denied (403)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(get_coach_client_operational_profile(stranger_coach_id, incident_client_id, database=db, now=now))
    assert exc.value.status_code == 403

    # Self preview matches operational payload
    preview = asyncio.run(get_own_operational_profile_preview(incident_client_id, database=db))
    assert preview["history_state"] == "has_incidents"
    assert preview["completed_sessions"] == 8
    assert "windows" in preview
    assert "last_90_days" in preview["windows"]
    assert "all_time" in preview["windows"]


def test_operational_profile_distinguishes_last_90_days_from_all_time() -> None:
    db = FakeTogetherDB()
    now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
    coach_id = str(uuid4())
    client_id = str(uuid4())
    db.tables["coach_profiles"].append({"user_id": coach_id})
    db.tables["profiles"].append({
        "id": client_id,
        "display_name": "Sergio Mejora",
        "avatar_url": None,
        "created_at": "2026-04-01T10:00:00Z",
    })
    db.tables["booking_requests"].append({
        "id": str(uuid4()),
        "coach_id": coach_id,
        "consumer_id": client_id,
        "status": "awaiting_coach",
        "expires_at": (now + timedelta(hours=6)).isoformat(),
    })

    # Old incident (> 90 days ago): 1 no-show + 1 late cancellation
    old_lc_id = str(uuid4())
    old_lc_start = now - timedelta(days=140)
    db.tables["bookings"].extend([
        _attended_booking(client_id, now - timedelta(days=10), coach_id=coach_id),
        _attended_booking(client_id, now - timedelta(days=25), coach_id=coach_id),
        _attended_booking(client_id, now - timedelta(days=45), coach_id=coach_id),
        _attended_booking(client_id, now - timedelta(days=130), coach_id=coach_id),
        {
            "id": str(uuid4()),
            "consumer_id": client_id,
            "coach_id": coach_id,
            "starts_at": (now - timedelta(days=135)).isoformat(),
            "ends_at": (now - timedelta(days=135) + timedelta(hours=1)).isoformat(),
            "completed_at": (now - timedelta(days=135) + timedelta(hours=1)).isoformat(),
            "status": "completed",
            "outcome_status": "client_no_show",
            "outcome_finalized_at": (now - timedelta(days=135) + timedelta(hours=3)).isoformat(),
        },
        {
            "id": old_lc_id,
            "consumer_id": client_id,
            "coach_id": coach_id,
            "starts_at": old_lc_start.isoformat(),
            "ends_at": (old_lc_start + timedelta(hours=1)).isoformat(),
            "status": "cancelled",
        },
    ])
    db.tables.setdefault("cancellations", []).append({
        "id": str(uuid4()),
        "booking_id": old_lc_id,
        "cancelled_by": client_id,
        "cancellation_kind": "standard",
        "created_at": (old_lc_start - timedelta(hours=3)).isoformat(),
    })

    payload = asyncio.run(get_coach_client_operational_profile(coach_id, client_id, database=db, now=now))
    recent = payload["windows"]["last_90_days"]
    all_time = payload["windows"]["all_time"]

    # Last 90 days: clean (3 attended, 0 incidents, 100%)
    assert recent["history_state"] == "clean"
    assert recent["completed_sessions"] == 3
    assert recent["late_cancellations"] == 0
    assert recent["no_shows"] == 0
    assert recent["reliability_percent"] == 100.0

    # All time: has_incidents (4 attended, 1 late cancel, 1 no-show -> 66.7%)
    assert all_time["history_state"] == "has_incidents"
    assert all_time["completed_sessions"] == 4
    assert all_time["late_cancellations"] == 1
    assert all_time["no_shows"] == 1
    assert all_time["reliability_percent"] == 66.7


# ==========================================
# COA-51: CoachConnect Together Tests
# ==========================================

def test_friend_code_extraction_and_connection_without_touching_referrals() -> None:
    assert extract_friend_code("amigo-ab12cd") == "AMIGO-AB12CD"
    assert extract_friend_code("https://coachconnect.es/cuenta/together?add=AMIGO-XYZ987") == "AMIGO-XYZ987"
    assert extract_friend_code("/together/unirse/AMIGO-K9M2") == "AMIGO-K9M2"

    db = FakeTogetherDB()
    u1, u2 = str(uuid4()), str(uuid4())
    db.tables["profiles"].extend([
        {"id": u1, "display_name": "Ana López", "avatar_url": None},
        {"id": u2, "display_name": "Bruno Martín", "avatar_url": None},
    ])

    overview_u2 = asyncio.run(get_together_overview(u2, database=db))
    code_u2 = overview_u2["friend_code"]
    assert code_u2.startswith("AMIGO-")

    # Send, accept, verify referrals untouched
    req = asyncio.run(send_friend_request(u1, FriendRequestCreate(code_or_link=code_u2), database=db))
    assert req["status"] == "pending"

    accepted = asyncio.run(respond_friend_request(u2, req["id"], "accept", database=db))
    assert accepted["status"] == "accepted"

    # Referral tables remain completely untouched!
    assert len(db.tables["referral_attributions"]) == 0
    assert len(db.tables["referral_reward_ledger"]) == 0

    # Revoking friendship removes social profile access immediately
    asyncio.run(revoke_friendship(u1, req["id"], database=db))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(get_social_profile(u1, u2, database=db))
    assert exc.value.status_code == 403


def test_group_co_member_without_friendship_cannot_open_social_profile() -> None:
    db = FakeTogetherDB()
    owner, friend_a, friend_b = str(uuid4()), str(uuid4()), str(uuid4())
    db.tables["profiles"].extend([
        {"id": owner, "display_name": "Marta", "avatar_url": None},
        {"id": friend_a, "display_name": "Diego", "avatar_url": None},
        {"id": friend_b, "display_name": "Sofía", "avatar_url": None},
    ])
    _seed_qualified_invites(db, owner, 1)  # Conector

    # Owner is friends with friend_a and friend_b, but friend_a and friend_b are NOT friends with each other
    for other in (friend_a, friend_b):
        low, high = (owner, other) if owner < other else (other, owner)
        db.tables["together_friendships"].append({
            "id": str(uuid4()),
            "user_low_id": low,
            "user_high_id": high,
            "requester_id": owner,
            "status": "accepted",
        })

    group = asyncio.run(
        create_together_group(
            owner,
            TogetherGroupCreate(name="Entreno Mañanas", friend_ids=[friend_a, friend_b]),
            database=db,
        )
    )
    # 0-invite friends can still accept group invitation and participate
    asyncio.run(respond_group_invitation(friend_a, group["id"], "accept", database=db))
    asyncio.run(respond_group_invitation(friend_b, group["id"], "accept", database=db))

    # Both can open the group detail
    detail = asyncio.run(get_together_group_detail(friend_a, group["id"], database=db))
    assert len(detail["members"]) == 3

    # friend_a CANNOT open friend_b's social profile (same group, NOT friends)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(get_social_profile(friend_a, friend_b, database=db))
    assert exc.value.status_code == 403


def test_privacy_switches_prevent_metric_reconstruction_in_profile_comparisons_challenges_and_wrapped() -> None:
    db = FakeTogetherDB()
    now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
    u_impulsor, u_private, u_zero = str(uuid4()), str(uuid4()), str(uuid4())
    db.tables["profiles"].extend([
        {"id": u_impulsor, "display_name": "Elena", "avatar_url": None},
        {"id": u_private, "display_name": "Marcos", "avatar_url": None},
        {"id": u_zero, "display_name": "Nuria", "avatar_url": None},
    ])
    _seed_qualified_invites(db, u_impulsor, 10)  # Impulsor: groups + challenges + Wrapped

    for other in (u_private, u_zero):
        low, high = (u_impulsor, other) if u_impulsor < other else (other, u_impulsor)
        db.tables["together_friendships"].append({
            "id": str(uuid4()),
            "user_low_id": low,
            "user_high_id": high,
            "requester_id": u_impulsor,
            "status": "accepted",
        })

    # Elena: 2 sessions (2h) in Fuerza
    # Marcos: 5 sessions (5h) in Boxeo, BUT hides sessions & hours! Keeps disciplines ON.
    # Nuria: 0 sessions, keeps sessions ON.
    db.tables["bookings"].extend([
        _attended_booking(u_impulsor, datetime(2026, 11, 5, 10, 0, tzinfo=timezone.utc), duration_min=60, category_name="Fuerza"),
        _attended_booking(u_impulsor, datetime(2026, 11, 12, 10, 0, tzinfo=timezone.utc), duration_min=60, category_name="Fuerza"),
        *[_attended_booking(u_private, datetime(2026, 11, 1 + i * 3, 10, 0, tzinfo=timezone.utc), duration_min=60, category_name="Boxeo") for i in range(5)],
    ])

    asyncio.run(
        update_privacy_settings(
            u_private,
            TogetherPrivacyUpdate(share_sessions=False, share_hours=False, share_disciplines=True, share_consistency=True),
            database=db,
        )
    )

    # 1. Social profile of Marcos hides sessions & hours AND omits raw counts inside disciplines & consistency
    social = asyncio.run(get_social_profile(u_impulsor, u_private, database=db, now=now))
    assert social["sessions"] is None
    assert social["hours"] is None
    assert social["disciplines"] is not None
    assert social["disciplines"][0]["name"] == "Boxeo"
    assert social["disciplines"][0]["sessions"] is None  # Cannot reconstruct hidden session count!
    assert social["consistency"] is not None
    assert all(w["sessions"] is None for w in social["consistency"]["weekly_activity"])
    # No operational or financial keys leaked, and friend profile MUST NOT expose preview_source
    assert "preview_source" not in social
    for forbidden in ("balance_cents", "late_cancellations", "no_shows", "reliability_percent", "bookings"):
        assert forbidden not in social

    # Self social preview DOES include preview_source for instant client-side privacy toggling
    self_social = asyncio.run(get_social_profile(u_private, u_private, database=db, now=now))
    assert self_social["sessions"] is None
    assert "preview_source" in self_social
    assert self_social["preview_source"]["sessions"]["total"] == 5

    # 2. Group comparisons, challenges, and Collective Wrapped exclude Marcos's hidden sessions from ALL totals
    group = asyncio.run(
        create_together_group(u_impulsor, TogetherGroupCreate(name="Club Norte", friend_ids=[u_private, u_zero]), database=db)
    )
    asyncio.run(respond_group_invitation(u_private, group["id"], "accept", database=db))
    asyncio.run(respond_group_invitation(u_zero, group["id"], "accept", database=db))

    challenge = asyncio.run(
        create_together_challenge(
            u_impulsor,
            group["id"],
            TogetherChallengeCreate(
                title="Reto de noviembre",
                mode="team",
                metric="sessions",
                target_value=10,
                start_date=date(2026, 11, 1),
                end_date=date(2026, 11, 30),
            ),
            database=db,
        )
    )
    assert challenge["id"]

    wrapped = asyncio.run(
        generate_group_wrapped(
            u_impulsor,
            group["id"],
            TogetherWrappedGenerate(
                period_label="Otoño 2026",
                period_start=date(2026, 11, 1),
                period_end=date(2026, 11, 30),
            ),
            database=db,
        )
    )

    # Group total sessions MUST be 2 (Elena=2 + Nuria=0), NEVER 7 (Marcos hidden!)
    assert wrapped["sessions_block"]["sharing_count"] == 2
    assert wrapped["sessions_block"]["total"] == 2
    assert wrapped["sessions_block"]["average"] == 1.0  # 2 / 2 sharing members (Nuria counts as 0)
    marcos_wrapped_row = next(m for m in wrapped["members"] if m["user_id"] == u_private)
    assert marcos_wrapped_row["sessions"] is None
    assert marcos_wrapped_row["hours"] is None

    detail = asyncio.run(get_together_group_detail(u_impulsor, group["id"], database=db, now=now))
    assert detail["comparison"]["sessions"]["total"] == 2
    assert detail["comparison"]["sessions"]["sharing_count"] == 2
    ch_detail = detail["challenges"][0]
    assert ch_detail["team_current"] == 2  # Marcos's 5 hidden sessions excluded from team total!
    assert ch_detail["sharing_members_count"] == 2


def test_unlock_thresholds_and_member_departure_freezes_challenge_progress() -> None:
    db = FakeTogetherDB()
    u0, u3 = str(uuid4()), str(uuid4())
    db.tables["profiles"].extend([
        {"id": u0, "display_name": "Sin Invites", "avatar_url": None},
        {"id": u3, "display_name": "Compañero", "avatar_url": None},
    ])
    _seed_qualified_invites(db, u3, 3)

    # 0 invites cannot create group
    with pytest.raises(HTTPException) as exc_g:
        asyncio.run(create_together_group(u0, TogetherGroupCreate(name="Test"), database=db))
    assert exc_g.value.status_code == 403

    # 3 invites can create group & challenge, but cannot generate Wrapped (needs 10)
    low, high = (u0, u3) if u0 < u3 else (u3, u0)
    db.tables["together_friendships"].append({
        "id": str(uuid4()),
        "user_low_id": low,
        "user_high_id": high,
        "requester_id": u3,
        "status": "accepted",
    })
    group = asyncio.run(create_together_group(u3, TogetherGroupCreate(name="Grupo 3", friend_ids=[u0]), database=db))
    asyncio.run(respond_group_invitation(u0, group["id"], "accept", database=db))

    # 0 invites cannot create challenge
    with pytest.raises(HTTPException) as exc_c:
        asyncio.run(
            create_together_challenge(
                u0,
                group["id"],
                TogetherChallengeCreate(
                    title="Intento",
                    mode="individual",
                    metric="sessions",
                    target_value=5,
                    start_date=date(2026, 11, 1),
                    end_date=date(2026, 11, 30),
                ),
                database=db,
            )
        )
    assert exc_c.value.status_code == 403

    # 3 invites cannot generate Wrapped (requires 10)
    with pytest.raises(HTTPException) as exc_w:
        asyncio.run(
            generate_group_wrapped(
                u3,
                group["id"],
                TogetherWrappedGenerate(
                    period_label="2026",
                    period_start=date(2026, 1, 1),
                    period_end=date(2026, 12, 31),
                ),
                database=db,
            )
        )
    assert exc_w.value.status_code == 403

    # Duration > 365 days rejected
    with pytest.raises(HTTPException) as exc_dur:
        asyncio.run(
            create_together_challenge(
                u3,
                group["id"],
                TogetherChallengeCreate(
                    title="Muy largo",
                    mode="team",
                    metric="sessions",
                    target_value=50,
                    start_date=date(2026, 1, 1),
                    end_date=date(2027, 2, 1),
                ),
                database=db,
            )
        )
    assert exc_dur.value.status_code == 422

    # Member departure freezes challenge accumulation at left_at
    progress = compute_challenge_progress(
        challenge={
            "id": "ch-1",
            "group_id": group["id"],
            "created_by": u3,
            "title": "Constancia noviembre",
            "mode": "team",
            "metric": "sessions",
            "target_value": 10,
            "start_date": "2026-11-01",
            "end_date": "2026-11-30",
        },
        members=[
            {"user_id": u0, "display_name": "Sin Invites", "status": "left", "left_at": "2026-11-10T18:00:00+00:00"},
            {"user_id": u3, "display_name": "Compañero", "status": "active", "left_at": None},
        ],
        bookings_by_user={
            u0: [
                _attended_booking(u0, datetime(2026, 11, 5, 10, 0, tzinfo=timezone.utc)),  # Before leaving -> counts
                _attended_booking(u0, datetime(2026, 11, 20, 10, 0, tzinfo=timezone.utc)),  # After leaving -> frozen!
            ],
            u3: [
                _attended_booking(u3, datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)),
            ],
        },
        privacy_by_user={},
        today=date(2026, 11, 25),
    )
    u0_row = next(p for p in progress["participants"] if p["user_id"] == u0)
    assert u0_row["value"] == 1
    assert u0_row["member_status"] == "left"
    assert progress["team_current"] == 2


def test_http_routes_enforce_access_and_privacy_end_to_end(monkeypatch: pytest.MonkeyPatch) -> None:
    from fastapi.testclient import TestClient
    import app.client_profiles as cp_mod
    import app.main as main_mod
    import app.together as together_mod
    from app.dependencies import current_user
    from app.schemas import AuthUser

    db = FakeTogetherDB()
    coach_id = str(uuid4())
    client_id = str(uuid4())
    db.tables["coach_profiles"].append({"user_id": coach_id})
    db.tables["profiles"].extend([
        {"id": coach_id, "display_name": "Entrenador", "avatar_url": None, "created_at": "2026-01-01T10:00:00Z"},
        {"id": client_id, "display_name": "Cliente", "avatar_url": None, "created_at": "2026-05-01T10:00:00Z"},
    ])
    monkeypatch.setattr(cp_mod, "default_db", db)
    monkeypatch.setattr(together_mod, "default_db", db)

    active_user = {"id": coach_id}
    main_mod.app.dependency_overrides[current_user] = lambda: AuthUser(id=active_user["id"], email="u@test.local")
    try:
        client = TestClient(main_mod.app)

        # Unrelated coach gets 403 on operational profile route
        res_denied = client.get(f"/api/v1/clients/{client_id}/operational-profile")
        assert res_denied.status_code == 403

        # Non-friend gets 403 on social profile route
        res_social_denied = client.get(f"/api/v1/together/friends/{client_id}/profile")
        assert res_social_denied.status_code == 403

        # Client can read own operational preview and toggle Together privacy
        active_user["id"] = client_id
        res_preview = client.get("/api/v1/me/operational-profile-preview")
        assert res_preview.status_code == 200
        assert res_preview.json()["history_state"] == "no_history"

        res_priv = client.put("/api/v1/together/privacy", json={"share_hours": False})
        assert res_priv.status_code == 200
        assert res_priv.json()["share_hours"] is False

        res_self_social = client.get("/api/v1/together/me/social-preview")
        assert res_self_social.status_code == 200
        assert res_self_social.json()["hours"] is None
    finally:
        main_mod.app.dependency_overrides.pop(current_user, None)

