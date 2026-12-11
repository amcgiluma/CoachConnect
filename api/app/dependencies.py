import asyncio
import base64
import json
import httpx
import logging
from fastapi import Header, HTTPException, status

from .config import settings
from .schemas import AuthUser


_auth_client: httpx.AsyncClient | None = None
_inflight_auth: dict[tuple[str, bool], asyncio.Task[tuple[AuthUser, str | None]]] = {}
logger = logging.getLogger(__name__)


def _get_auth_client() -> httpx.AsyncClient:
    global _auth_client
    if _auth_client is None or _auth_client.is_closed:
        _auth_client = httpx.AsyncClient(
            timeout=10,
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
        )
    return _auth_client


async def close_auth_client() -> None:
    if _auth_client is not None and not _auth_client.is_closed:
        await _auth_client.aclose()


def _extract_jwt_claims(token: str) -> dict[str, object]:
    parts = token.split(".")
    if len(parts) != 3:
        return {}
    try:
        padded = parts[1] + "=" * ((4 - len(parts[1]) % 4) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded))
        return claims if isinstance(claims, dict) else {}
    except Exception:
        return {}


def _extract_session_id(token: str) -> str | None:
    session_id = _extract_jwt_claims(token).get("session_id")
    return str(session_id) if session_id else None


async def _run_authentication(token: str, *, require_mfa_ready: bool) -> tuple[AuthUser, str | None]:
    if not settings.supabase_url:
        raise HTTPException(status_code=503, detail="Supabase no está configurado")

    api_key = settings.supabase_publishable_key or settings.supabase_secret_key
    supabase_url = settings.supabase_url.rstrip('/')
    headers = {"apikey": api_key, "Authorization": f"Bearer {token}"}
    client = _get_auth_client()

    # Supabase Auth bans prevent future refreshes, while this database check
    # also closes the window of an access token that was already issued.
    from .services import assert_user_capability

    claims = _extract_jwt_claims(token)
    jwt_sub = str(claims["sub"]) if claims.get("sub") else None

    user_coro = client.get(f"{supabase_url}/auth/v1/user", headers=headers)
    mfa_coro = (
        client.get(f"{supabase_url}/rest/v1/rpc/account_mfa_status", headers=headers)
        if require_mfa_ready
        else None
    )
    capability_coro = assert_user_capability(jwt_sub, "account") if jwt_sub else None

    coros: list[object] = [user_coro]
    if mfa_coro is not None:
        coros.append(mfa_coro)
    if capability_coro is not None:
        coros.append(capability_coro)

    results = await asyncio.gather(*coros, return_exceptions=True)  # type: ignore[arg-type]
    cursor = 0
    user_result = results[cursor]
    cursor += 1
    mfa_result = results[cursor] if mfa_coro is not None else None
    if mfa_coro is not None:
        cursor += 1
    capability_result = results[cursor] if capability_coro is not None else None

    if isinstance(user_result, BaseException):
        raise user_result
    response = user_result
    if response.status_code != 200:
        error_code = "unknown"
        try:
            error_code = response.json().get("error_code") or response.json().get("code") or "unknown"
        except ValueError:
            pass
        logger.warning("Supabase rechazó la validación de sesión (%s, %s)", response.status_code, error_code)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesión no válida o caducada")
    payload = response.json()

    if require_mfa_ready:
        if isinstance(mfa_result, BaseException):
            raise mfa_result
        mfa_response = mfa_result
        if mfa_response is None or mfa_response.status_code != 200:
            logger.warning(
                "Supabase no pudo comprobar la verificación en dos pasos (%s)",
                getattr(mfa_response, "status_code", "none"),
            )
            raise HTTPException(503, "No se pudo comprobar la verificación en dos pasos")
        try:
            mfa_payload = mfa_response.json()
        except ValueError as exc:
            logger.warning("Supabase devolvió una respuesta no válida al comprobar la verificación en dos pasos")
            raise HTTPException(503, "No se pudo comprobar la verificación en dos pasos") from exc
        if not isinstance(mfa_payload, dict) or mfa_payload.get("state") not in {"ready", "verify", "enroll"}:
            logger.warning("Estado inesperado al comprobar la verificación en dos pasos")
            raise HTTPException(503, "No se pudo comprobar la verificación en dos pasos")
        if mfa_payload.get("state") != "ready":
            raise HTTPException(403, "Completa la verificación en dos pasos para continuar")

    verified_user_id = payload["id"]
    if jwt_sub and jwt_sub == verified_user_id:
        if isinstance(capability_result, BaseException):
            raise capability_result
    else:
        await assert_user_capability(verified_user_id, "account")

    session_id = str(claims["session_id"]) if claims.get("session_id") else None
    return AuthUser(id=verified_user_id, email=payload.get("email"), is_anonymous=payload.get("is_anonymous", False)), session_id


async def _authenticate_token(authorization: str | None, *, require_mfa_ready: bool) -> tuple[AuthUser, str | None]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inicia sesión para continuar")

    token = authorization.split(" ", 1)[1].strip()
    if settings.environment in {"test", "testing"} and token == "coachconnect-test-token":
        return AuthUser(id="00000000-0000-0000-0000-000000000001", email="test@coachconnect.local"), None

    key = (token, require_mfa_ready)
    task = _inflight_auth.get(key)
    if task is None or task.done():
        task = asyncio.create_task(_run_authentication(token, require_mfa_ready=require_mfa_ready))
        _inflight_auth[key] = task
        try:
            return await asyncio.shield(task)
        finally:
            if _inflight_auth.get(key) is task:
                _inflight_auth.pop(key, None)
    return await asyncio.shield(task)


async def current_user(authorization: str | None = Header(default=None)) -> AuthUser:
    user, _ = await _authenticate_token(authorization, require_mfa_ready=True)
    return user


async def current_user_pending_mfa(authorization: str | None = Header(default=None)) -> tuple[AuthUser, str | None]:
    return await _authenticate_token(authorization, require_mfa_ready=False)


async def optional_current_user(authorization: str | None = Header(default=None)) -> AuthUser | None:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    try:
        user, _ = await _authenticate_token(authorization, require_mfa_ready=True)
        return user
    except HTTPException:
        return None
