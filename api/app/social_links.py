from __future__ import annotations

import ipaddress
import re
from typing import Literal
from urllib.parse import urlsplit, urlunsplit


SocialPlatform = Literal["instagram", "tiktok", "youtube", "linkedin", "website"]
SOCIAL_PLATFORMS: tuple[SocialPlatform, ...] = ("instagram", "tiktok", "youtube", "linkedin", "website")

MAX_SOCIAL_URL_LENGTH = 300

SHORTENER_DOMAINS: frozenset[str] = frozenset({
    "bit.ly",
    "bitly.com",
    "tinyurl.com",
    "t.co",
    "goo.gl",
    "ow.ly",
    "is.gd",
    "buff.ly",
    "cutt.ly",
    "rb.gy",
    "shorturl.at",
    "tiny.cc",
    "rebrand.ly",
    "s.id",
    "bl.ink",
    "lnkd.in",
    "v.gd",
    "clck.ru",
    "short.io",
})

MESSAGING_DOMAINS: frozenset[str] = frozenset({
    "wa.me",
    "whatsapp.com",
    "t.me",
    "telegram.me",
    "telegram.dog",
    "telegram.org",
    "discord.gg",
    "discord.com",
    "signal.me",
    "m.me",
    "line.me",
    "viber.com",
    "skype.com",
    "wechat.com",
})

_INSTAGRAM_HANDLE_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._]{0,28}[A-Za-z0-9])?$")
_INSTAGRAM_RESERVED = frozenset({"p", "reel", "reels", "stories", "explore", "accounts", "direct", "tv", "about"})
_TIKTOK_HANDLE_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._]{0,22}[A-Za-z0-9])?$")
_YOUTUBE_HANDLE_RE = re.compile(r"^[A-Za-z0-9._-]{3,30}$")
_YOUTUBE_CHANNEL_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,64}$")
_YOUTUBE_CUSTOM_RE = re.compile(r"^[A-Za-z0-9._-]{2,64}$")
_LINKEDIN_SLUG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{1,98}[A-Za-z0-9]$")
_LINKEDIN_HOST_RE = re.compile(r"^(?:(?:www|[a-z]{2})\.)?linkedin\.com$")
_HOST_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")


def _matches_domain(host: str, blocked: frozenset[str]) -> bool:
    return any(host == domain or host.endswith(f".{domain}") for domain in blocked)


def _reject_control_or_whitespace(value: str) -> None:
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise ValueError("El enlace no puede contener espacios ni caracteres de control.")


def _parse_https_url(raw: str, *, allow_handle_hint: bool = False) -> tuple[str, str, str, str]:
    lower = raw.lower()
    if not lower.startswith("https://"):
        if allow_handle_hint:
            raise ValueError("Escribe un @usuario o un enlace que empiece por https://.")
        raise ValueError("La web personal debe empezar por https://.")
    if len(raw) > MAX_SOCIAL_URL_LENGTH:
        raise ValueError("El enlace es demasiado largo.")

    parsed = urlsplit(raw)
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        raise ValueError("El enlace no es válido.")
    if parsed.username or parsed.password:
        raise ValueError("El enlace no puede incluir credenciales.")
    host = (parsed.hostname or "").lower().rstrip(".")
    if not host:
        raise ValueError("El enlace necesita un dominio válido.")
    return host, parsed.path or "", parsed.query or "", parsed.netloc


def _validate_public_hostname(host: str) -> None:
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal", ".invalid", ".example")):
        raise ValueError("Introduce un dominio público válido.")
    try:
        ipaddress.ip_address(host)
        raise ValueError("Introduce un dominio público en lugar de una dirección IP.")
    except ValueError as exc:
        if "dirección IP" in str(exc):
            raise
    labels = host.split(".")
    if len(labels) < 2 or len(labels[-1]) < 2 or not labels[-1].isalpha():
        raise ValueError("Introduce un dominio público válido (por ejemplo, https://tuweb.com).")
    if any(not _HOST_LABEL_RE.match(label) for label in labels):
        raise ValueError("El dominio de la web no es válido.")


def normalize_social_link(platform: SocialPlatform, raw: str | None) -> str | None:
    if raw is None:
        return None
    value = raw.strip()
    if not value:
        return None
    _reject_control_or_whitespace(value)

    if platform == "instagram":
        if value.startswith("@"):
            handle = value[1:]
            if not _INSTAGRAM_HANDLE_RE.match(handle) or ".." in handle or handle.lower() in _INSTAGRAM_RESERVED:
                raise ValueError("Usuario de Instagram no válido.")
            return f"https://www.instagram.com/{handle}"
        host, path, _, _ = _parse_https_url(value, allow_handle_hint=True)
        if host not in {"instagram.com", "www.instagram.com", "m.instagram.com"}:
            raise ValueError("El enlace de Instagram debe pertenecer a instagram.com.")
        segments = [seg for seg in path.split("/") if seg]
        if len(segments) != 1:
            raise ValueError("Indica el enlace a tu perfil de Instagram (por ejemplo, https://www.instagram.com/tuusuario).")
        handle = segments[0].lstrip("@")
        if not _INSTAGRAM_HANDLE_RE.match(handle) or ".." in handle or handle.lower() in _INSTAGRAM_RESERVED:
            raise ValueError("Perfil de Instagram no válido.")
        return f"https://www.instagram.com/{handle}"

    if platform == "tiktok":
        if value.startswith("@"):
            handle = value[1:]
            if not _TIKTOK_HANDLE_RE.match(handle) or ".." in handle:
                raise ValueError("Usuario de TikTok no válido.")
            return f"https://www.tiktok.com/@{handle}"
        host, path, _, _ = _parse_https_url(value, allow_handle_hint=True)
        if host not in {"tiktok.com", "www.tiktok.com", "m.tiktok.com"}:
            raise ValueError("El enlace de TikTok debe pertenecer a tiktok.com.")
        segments = [seg for seg in path.split("/") if seg]
        if len(segments) != 1 or not segments[0].startswith("@"):
            raise ValueError("Indica el enlace a tu perfil de TikTok (por ejemplo, https://www.tiktok.com/@tuusuario).")
        handle = segments[0][1:]
        if not _TIKTOK_HANDLE_RE.match(handle) or ".." in handle:
            raise ValueError("Perfil de TikTok no válido.")
        return f"https://www.tiktok.com/@{handle}"

    if platform == "youtube":
        if value.startswith("@"):
            handle = value[1:]
            if not _YOUTUBE_HANDLE_RE.match(handle):
                raise ValueError("Usuario de YouTube no válido.")
            return f"https://www.youtube.com/@{handle}"
        host, path, _, _ = _parse_https_url(value, allow_handle_hint=True)
        if host not in {"youtube.com", "www.youtube.com", "m.youtube.com"}:
            raise ValueError("El enlace de YouTube debe pertenecer a youtube.com.")
        segments = [seg for seg in path.split("/") if seg]
        if len(segments) == 1 and segments[0].startswith("@"):
            handle = segments[0][1:]
            if not _YOUTUBE_HANDLE_RE.match(handle):
                raise ValueError("Canal de YouTube no válido.")
            return f"https://www.youtube.com/@{handle}"
        if len(segments) == 2 and segments[0] == "channel" and _YOUTUBE_CHANNEL_ID_RE.match(segments[1]):
            return f"https://www.youtube.com/channel/{segments[1]}"
        if len(segments) == 2 and segments[0] in {"c", "user"} and _YOUTUBE_CUSTOM_RE.match(segments[1]):
            return f"https://www.youtube.com/{segments[0]}/{segments[1]}"
        raise ValueError("Indica el enlace a tu canal de YouTube (por ejemplo, @tuusuario o https://www.youtube.com/@tuusuario).")

    if platform == "linkedin":
        if value.startswith("@"):
            slug = value[1:]
            if not _LINKEDIN_SLUG_RE.match(slug):
                raise ValueError("Usuario de LinkedIn no válido.")
            return f"https://www.linkedin.com/in/{slug}"
        host, path, _, _ = _parse_https_url(value, allow_handle_hint=True)
        if not _LINKEDIN_HOST_RE.match(host):
            raise ValueError("El enlace de LinkedIn debe pertenecer a linkedin.com.")
        segments = [seg for seg in path.split("/") if seg]
        if len(segments) == 2 and segments[0] in {"in", "company"} and _LINKEDIN_SLUG_RE.match(segments[1]):
            return f"https://www.linkedin.com/{segments[0]}/{segments[1]}"
        raise ValueError("Indica el enlace a tu perfil de LinkedIn (por ejemplo, @tuusuario o https://www.linkedin.com/in/tuusuario).")

    if platform == "website":
        host, path, query, _ = _parse_https_url(value, allow_handle_hint=False)
        _validate_public_hostname(host)
        if _matches_domain(host, SHORTENER_DOMAINS):
            raise ValueError("No se admiten acortadores de enlaces en la web personal.")
        if _matches_domain(host, MESSAGING_DOMAINS):
            raise ValueError("No se admiten enlaces directos a mensajería externa.")
        parsed = urlsplit(value)
        if parsed.port is not None:
            raise ValueError("No incluyas un puerto en la dirección web.")
        clean_path = "" if path in {"", "/"} else path
        normalized = urlunsplit(("https", host, clean_path, query, ""))
        if len(normalized) > MAX_SOCIAL_URL_LENGTH:
            raise ValueError("El enlace es demasiado largo.")
        return normalized

    raise ValueError(f"Plataforma no compatible: {platform}")


def normalize_social_links(raw: dict[str, str | None] | None) -> dict[str, str]:
    if not raw:
        return {}
    if not isinstance(raw, dict):
        raise ValueError("Los enlaces sociales deben ser un objeto.")
    unknown = set(raw.keys()) - set(SOCIAL_PLATFORMS)
    if unknown:
        raise ValueError("Se han recibido plataformas no admitidas.")
    result: dict[str, str] = {}
    for platform in SOCIAL_PLATFORMS:
        normalized = normalize_social_link(platform, raw.get(platform))
        if normalized:
            result[platform] = normalized
    return result


def sanitize_public_social_links(raw: object) -> dict[str, str]:
    """Return only valid canonical https:// links when serving public profiles."""
    if not isinstance(raw, dict):
        return {}
    cleaned: dict[str, str] = {}
    for platform in SOCIAL_PLATFORMS:
        value = raw.get(platform)
        if isinstance(value, str):
            try:
                normalized = normalize_social_link(platform, value)
            except ValueError:
                normalized = None
            if normalized:
                cleaned[platform] = normalized
    return cleaned
