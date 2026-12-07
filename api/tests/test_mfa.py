import asyncio
from typing import Any

import pytest
from fastapi import HTTPException

import app.dependencies as dependencies_module
import app.services as services_module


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
