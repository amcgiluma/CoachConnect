import base64
import json
import httpx
import logging
from fastapi import Header, HTTPException, status

from .config import settings
from .schemas import AuthUser


_auth_client: httpx.AsyncClient | None = None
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


def _extract_session_id(token: str) -> str | None:
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        padded = parts[1] + "=" * ((4 - len(parts[1]) % 4) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded))
        session_id = claims.get("session_id")
        return str(session_id) if session_id else None
    except Exception:
        return None


async def _authenticate_token(authorization: str | None, *, require_mfa_ready: bool) -> tuple[AuthUser, str | None]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inicia sesión para continuar")

    token = authorization.split(" ", 1)[1].strip()
    if settings.environment in {"test", "testing"} and token == "coachconnect-test-token":
        return AuthUser(id="00000000-0000-0000-0000-000000000001", email="test@coachconnect.local"), None

    if not settings.supabase_url:
        raise HTTPException(status_code=503, detail="Supabase no está configurado")

    api_key = settings.supabase_publishable_key or settings.supabase_secret_key
    supabase_url = settings.supabase_url.rstrip('/')
    headers = {"apikey": api_key, "Authorization": f"Bearer {token}"}
    response = await _get_auth_client().get(
        f"{supabase_url}/auth/v1/user",
        headers=headers,
    )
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
        mfa_response = await _get_auth_client().get(
            f"{supabase_url}/rest/v1/rpc/account_mfa_status",
            headers=headers,
        )
        if mfa_response.status_code != 200:
            logger.warning("Supabase no pudo comprobar la verificación en dos pasos (%s)", mfa_response.status_code)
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

    # Supabase Auth bans prevent future refreshes, while this database check
    # also closes the window of an access token that was already issued.
    from .services import assert_user_capability

    await assert_user_capability(payload["id"], "account")
    return AuthUser(id=payload["id"], email=payload.get("email")), _extract_session_id(token)


async def current_user(authorization: str | None = Header(default=None)) -> AuthUser:
    user, _ = await _authenticate_token(authorization, require_mfa_ready=True)
    return user


async def current_user_pending_mfa(authorization: str | None = Header(default=None)) -> tuple[AuthUser, str | None]:
    return await _authenticate_token(authorization, require_mfa_ready=False)
