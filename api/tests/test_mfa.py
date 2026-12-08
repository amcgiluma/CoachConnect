import asyncio
from typing import Any
from uuid import UUID

import pytest
from fastapi import HTTPException

import app.dependencies as dependencies_module
import app.main as main_module
import app.services as services_module
from app.schemas import AuthUser, MfaNicknameRequest, RecoveryCodeVerifyRequest


class _FakeResponse:
    def __init__(self, status_code: int, payload: Any = None, raw_error: bool = False) -> None:
        self.status_code = status_code
        self._payload = payload
        self._raw_error = raw_error

    def json(self) -> Any:
        if self._raw_error:
            raise ValueError("invalid json")
        return self._payload


class _FakeAuthClient:
    def __init__(self, responses: dict[str, _FakeResponse]) -> None:
        self.responses = responses
        self.calls: list[tuple[str, dict[str, str]]] = []

    async def get(self, url: str, headers: dict[str, str] | None = None) -> _FakeResponse:
        self.calls.append((url, headers or {}))
        for suffix, response in self.responses.items():
            if url.endswith(suffix):
                return response
        raise AssertionError(f"Unexpected URL {url}")


def _configure_auth(monkeypatch, mfa_response: _FakeResponse) -> _FakeAuthClient:
    monkeypatch.setattr(dependencies_module.settings, "environment", "production")
    monkeypatch.setattr(dependencies_module.settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(dependencies_module.settings, "supabase_publishable_key", "sb_publishable_test")

    fake_client = _FakeAuthClient(
        {
            "/auth/v1/user": _FakeResponse(200, {"id": "user-123", "email": "ana@example.com"}),
            "/rest/v1/rpc/account_mfa_status": mfa_response,
        }
    )
    monkeypatch.setattr(dependencies_module, "_get_auth_client", lambda: fake_client)

    async def _allow_capability(user_id: str, kind: str) -> None:
        assert user_id == "user-123"
        assert kind == "account"

    monkeypatch.setattr(services_module, "assert_user_capability", _allow_capability)
    return fake_client


def test_current_user_allows_session_when_mfa_state_is_ready(monkeypatch) -> None:
    fake_client = _configure_auth(monkeypatch, _FakeResponse(200, {"state": "ready", "required": False}))

    user = asyncio.run(dependencies_module.current_user("Bearer valid-token"))

    assert user.id == "user-123"
    assert user.email == "ana@example.com"
    assert fake_client.calls[1][0] == "https://example.supabase.co/rest/v1/rpc/account_mfa_status"
    assert fake_client.calls[1][1]["Authorization"] == "Bearer valid-token"


def test_current_user_coalesces_concurrent_requests_without_caching_stale_state(monkeypatch) -> None:
    fake_client = _configure_auth(monkeypatch, _FakeResponse(200, {"state": "ready", "required": False}))
    original_get = fake_client.get

    async def slow_get(url: str, headers: dict[str, str] | None = None) -> _FakeResponse:
        await asyncio.sleep(0.02)
        return await original_get(url, headers)

    monkeypatch.setattr(fake_client, "get", slow_get)

    async def _run() -> None:
        users = await asyncio.gather(
            dependencies_module.current_user("Bearer burst-token"),
            dependencies_module.current_user("Bearer burst-token"),
            dependencies_module.current_user("Bearer burst-token"),
        )
        assert [u.id for u in users] == ["user-123", "user-123", "user-123"]
        # One /auth/v1/user + one /rest/v1/rpc/account_mfa_status shared by all 3 concurrent callers
        assert len(fake_client.calls) == 2

        # A subsequent call after the burst finishes must verify live again (no stale cache)
        await dependencies_module.current_user("Bearer burst-token")
        assert len(fake_client.calls) == 4

    asyncio.run(_run())


@pytest.mark.parametrize(
    "mfa_payload",
    [
        {"state": "verify", "required": False},
        {"state": "enroll", "required": True},
    ],
)
def test_current_user_rejects_session_requiring_mfa(monkeypatch, mfa_payload: dict[str, Any]) -> None:
    _configure_auth(monkeypatch, _FakeResponse(200, mfa_payload))

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(dependencies_module.current_user("Bearer aal1-token"))

    assert exc_info.value.status_code == 403
    assert "verificación en dos pasos" in exc_info.value.detail


@pytest.mark.parametrize(
    "mfa_response",
    [
        _FakeResponse(500, {"message": "db unavailable"}),
        _FakeResponse(200, raw_error=True),
        _FakeResponse(200, {"state": "unknown", "required": False}),
    ],
)
def test_current_user_fails_closed_when_mfa_status_cannot_be_verified(monkeypatch, mfa_response: _FakeResponse) -> None:
    _configure_auth(monkeypatch, mfa_response)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(dependencies_module.current_user("Bearer aal1-token"))

    assert exc_info.value.status_code == 503


def test_recovery_codes_generation_normalization_and_verification() -> None:
    codes, hashes = services_module.generate_recovery_codes()
    assert len(codes) == services_module.RECOVERY_CODE_COUNT
    assert len(set(codes)) == services_module.RECOVERY_CODE_COUNT
    assert len(hashes) == len(codes)

    first_code = codes[0]
    assert "-" in first_code
    assert services_module.verify_recovery_code_hash(first_code, hashes[0])
    assert services_module.verify_recovery_code_hash(first_code.lower().replace("-", " "), hashes[0])
    assert not services_module.verify_recovery_code_hash("ZZZZ-ZZZZ", hashes[0])


def test_verify_recovery_code_consumes_code_and_records_session(monkeypatch) -> None:
    codes, hashes = services_module.generate_recovery_codes(2)
    stored_rows = [
        {"id": "code-1", "code_hash": hashes[0], "used_at": None},
        {"id": "code-2", "code_hash": hashes[1], "used_at": None},
    ]
    recorded_sessions: list[dict[str, Any]] = []

    class FakeDb:
        async def select(self, table: str, select: str = "*", **filters: str):
            assert table == "mfa_recovery_codes"
            return [row for row in stored_rows if row["used_at"] is None]

        async def request(self, method: str, table: str, *, params=None, json=None, prefer=None):
            assert method == "PATCH" and table == "mfa_recovery_codes"
            target_id = params["id"].split(".", 1)[1]
            for row in stored_rows:
                if row["id"] == target_id and row["used_at"] is None:
                    row["used_at"] = json["used_at"]
                    return [row]
            return []

        async def upsert(self, table: str, payload: dict[str, Any], on_conflict: str):
            assert table == "mfa_recovery_sessions"
            recorded_sessions.append(payload)
            return payload

    monkeypatch.setattr(main_module, "db", FakeDb())
    user = AuthUser(id="00000000-0000-0000-0000-000000000010", email="ana@example.com")
    session_id = "11111111-1111-1111-1111-111111111111"

    result = asyncio.run(
        main_module.verify_my_mfa_recovery_code(
            RecoveryCodeVerifyRequest(code=codes[0]),
            auth_session=(user, session_id),
        )
    )
    assert result == {"verified": True, "remaining": 1}
    assert recorded_sessions[0]["session_id"] == session_id

    # Reusing the same code must fail.
    with pytest.raises(HTTPException) as reuse_err:
        asyncio.run(
            main_module.verify_my_mfa_recovery_code(
                RecoveryCodeVerifyRequest(code=codes[0]),
                auth_session=(user, session_id),
            )
        )
    assert reuse_err.value.status_code == 400


def test_admin_mfa_permission_hierarchy_protects_owner_and_maximum_admins() -> None:
    owner = {"user_id": "owner-1", "is_owner": True, "is_maximum": True}
    maximum = {"user_id": "max-1", "is_owner": False, "is_maximum": True}
    regular_admin = {"user_id": "admin-1", "is_owner": False, "is_maximum": False}

    # Any admin can manage a standard consumer/coach
    assert main_module._can_manage_target_mfa("admin-1", regular_admin, "consumer-1", None)[0] is True
    # Regular admin cannot manage another admin, maximum, or owner
    assert main_module._can_manage_target_mfa("admin-1", regular_admin, "admin-2", {"is_owner": False, "is_maximum": False})[0] is False
    assert main_module._can_manage_target_mfa("admin-1", regular_admin, "owner-1", owner)[0] is False
    # Maximum admin can manage a regular admin, but not the owner or another maximum
    assert main_module._can_manage_target_mfa("max-1", maximum, "admin-1", regular_admin)[0] is True
    assert main_module._can_manage_target_mfa("max-1", maximum, "owner-1", owner)[0] is False
    assert main_module._can_manage_target_mfa("max-1", maximum, "max-2", {"is_owner": False, "is_maximum": True})[0] is False
    # Owner can manage everyone
    assert main_module._can_manage_target_mfa("owner-1", owner, "max-1", maximum)[0] is True
    assert main_module._can_manage_target_mfa("owner-1", owner, "admin-1", regular_admin)[0] is True


def test_admin_reset_factor_and_recovery_codes_log_audit_entries(monkeypatch) -> None:
    deleted_factors: list[tuple[str, str]] = []
    deleted_tables: list[str] = []
    audit_actions: list[str] = []

    async def fake_admin_permission(uid: str):
        if uid == "00000000-0000-0000-0000-000000000001":
            return {"user_id": uid, "is_owner": True, "is_maximum": True}
        return None

    async def fake_delete_factor(uid: str, fid: str):
        deleted_factors.append((uid, fid))

    async def fake_list_factors(uid: str):
        return []

    class FakeDb:
        async def select(self, table: str, select: str = "*", **filters: str):
            if table == "profiles":
                return [{"id": "00000000-0000-0000-0000-000000000002", "display_name": "Cliente", "role": "consumer"}]
            return []

        async def delete(self, table: str, **filters: str):
            deleted_tables.append(table)
            return []

        async def insert(self, table: str, payload: dict[str, Any]):
            if table == "audit_logs":
                audit_actions.append(payload["action"])
            return payload

    monkeypatch.setattr(main_module, "admin_permission", fake_admin_permission)
    monkeypatch.setattr(main_module, "auth_admin_delete_user_factor", fake_delete_factor)
    monkeypatch.setattr(main_module, "auth_admin_list_user_factors", fake_list_factors)
    monkeypatch.setattr(main_module, "db", FakeDb())

    actor = AuthUser(id="00000000-0000-0000-0000-000000000001", email="owner@coachconnect.local")
    target = UUID("00000000-0000-0000-0000-000000000002")
    factor = UUID("00000000-0000-0000-0000-000000000099")

    asyncio.run(main_module.admin_reset_user_mfa_factor(target, factor, actor))
    asyncio.run(main_module.admin_reset_user_mfa_recovery_codes(target, actor))

    assert deleted_factors == [(str(target), str(factor))]
    assert set(deleted_tables) == {"mfa_factor_nicknames", "mfa_recovery_codes", "mfa_recovery_sessions"}
    assert audit_actions == ["user.mfa.factor_reset", "user.mfa.recovery_codes_reset"]


def test_user_can_set_and_admin_can_see_mfa_factor_nickname(monkeypatch) -> None:
    factor_uuid = UUID("00000000-0000-0000-0000-000000000055")
    user_id = "00000000-0000-0000-0000-000000000002"
    admin_id = "00000000-0000-0000-0000-000000000001"
    saved_nicknames: dict[str, str] = {}

    async def fake_list_factors(uid: str):
        if uid == user_id:
            return [{"id": str(factor_uuid), "friendly_name": "App autenticadora 1", "factor_type": "totp", "status": "verified"}]
        return []

    async def fake_admin_permission(uid: str):
        if uid == admin_id:
            return {"user_id": uid, "is_owner": True, "is_maximum": True}
        return None

    class FakeDb:
        async def select(self, table: str, select: str = "*", **filters: str):
            if table == "mfa_factor_nicknames":
                return [{"factor_id": fid, "nickname": name} for fid, name in saved_nicknames.items()]
            if table == "profiles":
                return [{"id": user_id, "display_name": "Cliente", "role": "consumer"}]
            return []

        async def upsert(self, table: str, payload: dict[str, Any], on_conflict: str):
            assert table == "mfa_factor_nicknames"
            saved_nicknames[payload["factor_id"]] = payload["nickname"]
            return payload

        async def delete(self, table: str, **filters: str):
            assert table == "mfa_factor_nicknames"
            fid = filters["factor_id"].split(".", 1)[1]
            saved_nicknames.pop(fid, None)
            return []

    monkeypatch.setattr(main_module, "auth_admin_list_user_factors", fake_list_factors)
    monkeypatch.setattr(main_module, "admin_permission", fake_admin_permission)
    monkeypatch.setattr(main_module, "db", FakeDb())

    user = AuthUser(id=user_id, email="cliente@example.com")
    saved = asyncio.run(
        main_module.set_my_mfa_factor_nickname(factor_uuid, MfaNicknameRequest(nickname="  iPhone personal  "), user)
    )
    assert saved == {"factor_id": str(factor_uuid), "nickname": "iPhone personal"}

    # Rejects setting a nickname on an unknown factor ID
    with pytest.raises(HTTPException) as not_found:
        asyncio.run(
            main_module.set_my_mfa_factor_nickname(
                UUID("00000000-0000-0000-0000-000000000099"),
                MfaNicknameRequest(nickname="Otro"),
                user,
            )
        )
    assert not_found.value.status_code == 404

    # Admin summary exposes the user's custom nickname
    summary = asyncio.run(main_module._build_admin_user_mfa_summary(admin_id, user_id))
    assert summary["factors"][0]["nickname"] == "iPhone personal"
    assert summary["factors"][0]["friendly_name"] == "iPhone personal"
