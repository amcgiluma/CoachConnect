"""Validation, storage lifecycle, and URL helpers for training service covers."""

from __future__ import annotations

import base64
import binascii
import logging
import struct
from typing import Any

import httpx
from fastapi import HTTPException

from .services import storage_public_url, storage_remove

logger = logging.getLogger(__name__)

SERVICE_COVER_BUCKET = "service-covers"
SERVICE_COVER_CACHE_CONTROL = "public, max-age=31536000, immutable"

# Compressed WebP/JPEG limits (original upload up to 5 MB is cropped & compressed client-side).
SERVICE_COVER_MAX_BYTES = 1024 * 1024  # 1 MB hard cap (~300-500 KB target)
SERVICE_THUMB_MAX_BYTES = 350 * 1024  # 350 KB hard cap (~80-120 KB target)
SERVICE_COVER_PAYLOAD_MAX_BYTES = 2_100_000  # Base64 JSON envelope ceiling

SERVICE_COVER_MAX_WIDTH = 1600
SERVICE_COVER_MAX_HEIGHT = 900
SERVICE_COVER_MIN_WIDTH = 320
SERVICE_COVER_MIN_HEIGHT = 180

SERVICE_THUMB_MAX_WIDTH = 640
SERVICE_THUMB_MAX_HEIGHT = 360
SERVICE_THUMB_MIN_WIDTH = 160
SERVICE_THUMB_MIN_HEIGHT = 90

# 16:9 is 1.777...; allow slight rounding tolerance across browsers/canvas encoders.
SERVICE_COVER_MIN_RATIO = 1.55
SERVICE_COVER_MAX_RATIO = 1.95


def _parse_webp_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    chunk = data[12:16]
    if chunk == b"VP8X" and len(data) >= 30:
        width = 1 + int.from_bytes(data[24:27], "little")
        height = 1 + int.from_bytes(data[27:30], "little")
        return width, height
    if chunk == b"VP8 " and len(data) >= 30:
        # Lossy VP8 bitstream: frame tag (3 bytes) + start code 0x9d 0x01 0x2a
        if data[23:26] != b"\x9d\x01\x2a":
            return None
        raw_w, raw_h = struct.unpack_from("<HH", data, 26)
        return raw_w & 0x3FFF, raw_h & 0x3FFF
    if chunk == b"VP8L" and len(data) >= 25:
        if data[20] != 0x2F:
            return None
        bits = struct.unpack_from("<I", data, 21)[0]
        width = (bits & 0x3FFF) + 1
        height = ((bits >> 14) & 0x3FFF) + 1
        return width, height
    return None


def _parse_jpeg_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 4 or not data.startswith(b"\xff\xd8"):
        return None
    sof_markers = {
        0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7,
        0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF,
    }
    pos = 2
    size = len(data)
    while pos < size:
        while pos < size and data[pos] != 0xFF:
            pos += 1
        while pos < size and data[pos] == 0xFF:
            pos += 1
        if pos >= size:
            return None
        marker = data[pos]
        pos += 1
        if marker in (0xD8, 0xD9, 0x01) or 0xD0 <= marker <= 0xD7:
            continue
        if pos + 2 > size:
            return None
        seg_len = struct.unpack_from(">H", data, pos)[0]
        if seg_len < 2 or pos + seg_len > size:
            return None
        if marker in sof_markers:
            if seg_len < 7:
                return None
            height, width = struct.unpack_from(">HH", data, pos + 3)
            return width, height
        pos += seg_len
    return None


def inspect_cover_image(
    data: bytes,
    *,
    max_bytes: int,
    min_width: int,
    min_height: int,
    max_width: int,
    max_height: int,
    label: str,
) -> tuple[str, str, int, int]:
    """Validate magic bytes, byte size, pixel dimensions, and 16:9 aspect ratio."""
    if not data:
        raise HTTPException(422, f"Falta el archivo de {label}.")
    if len(data) > max_bytes:
        limit_kb = max_bytes // 1024
        raise HTTPException(413, f"La {label} supera el tamaño máximo ({limit_kb} KB).")

    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        dims = _parse_webp_dimensions(data)
        extension, content_type = "webp", "image/webp"
    elif data.startswith(b"\xff\xd8\xff"):
        dims = _parse_jpeg_dimensions(data)
        extension, content_type = "jpg", "image/jpeg"
    else:
        raise HTTPException(415, f"La {label} debe enviarse en formato WebP o JPG.")

    if not dims or dims[0] <= 0 or dims[1] <= 0:
        raise HTTPException(422, f"No pudimos leer las dimensiones de la {label}.")

    width, height = dims
    if width < min_width or height < min_height:
        raise HTTPException(
            422,
            f"La {label} es demasiado pequeña (mínimo {min_width}×{min_height} px).",
        )
    if width > max_width or height > max_height:
        raise HTTPException(
            422,
            f"La {label} supera las dimensiones máximas ({max_width}×{max_height} px).",
        )

    ratio = width / height
    if ratio < SERVICE_COVER_MIN_RATIO or ratio > SERVICE_COVER_MAX_RATIO:
        raise HTTPException(422, f"La {label} debe mantener una relación 16:9.")

    return extension, content_type, width, height


def decode_base64_image(raw: str, *, label: str) -> bytes:
    value = raw.strip()
    if value.startswith("data:") and "," in value:
        value = value.split(",", 1)[1].strip()
    if not value:
        raise HTTPException(422, f"Falta el contenido de {label}.")
    try:
        return base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(422, f"El contenido de {label} no es válido.") from exc


def service_cover_url(path: str | None) -> str | None:
    return storage_public_url(SERVICE_COVER_BUCKET, path) if path else None


def attach_service_cover_urls(service: dict[str, Any], *, include_moderation: bool = False) -> dict[str, Any]:
    cover_path = service.pop("cover_image_path", None)
    thumb_path = service.pop("cover_thumb_path", None)
    service["cover_url"] = service_cover_url(cover_path)
    service["cover_thumb_url"] = service_cover_url(thumb_path)
    if not include_moderation:
        service.pop("cover_removed_by_admin_at", None)
        service.pop("cover_removal_reason", None)
    return service


async def remove_service_cover_assets(paths: list[str | None]) -> None:
    for path in paths:
        if not path:
            continue
        try:
            await storage_remove(SERVICE_COVER_BUCKET, path)
        except (HTTPException, httpx.HTTPError):
            logger.warning("No se pudo borrar una portada retirada del bucket %s", SERVICE_COVER_BUCKET)
