"""Coach Promo Studio (COA-52): configuration persistence, unlock enforcement, and earned recognitions."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
import re
from typing import Any, Literal
from uuid import uuid4

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator

from .recognition import get_coach_recognition_dashboard
from .referrals import get_my_referral_state
from .service_covers import (
    _parse_jpeg_dimensions,
    _parse_webp_dimensions,
    decode_base64_image,
)
from .services import db as default_db, storage_public_url, storage_remove, storage_upload

logger = logging.getLogger(__name__)

PROMO_PHOTO_BUCKET = "coach-promo-assets"
PROMO_PHOTO_CACHE_CONTROL = "public, max-age=31536000, immutable"
PROMO_PHOTO_MAX_BYTES = 1_400_000
PROMO_PHOTO_MIN_SIDE = 240
PROMO_PHOTO_MAX_SIDE = 2400

ADVANCED_REQUIRED_INVITATIONS = 3

PromoFormat = Literal["story", "post", "poster", "card"]
PromoContentMode = Literal["profile", "training", "recognition"]
PromoPaletteId = Literal["coachconnect", "paper", "slate", "clay", "forest"]
PromoFontPair = Literal["technical", "editorial", "athletic"]
PromoLayoutVariant = Literal["hero-top", "qr-top", "split"]
PromoQrAlignment = Literal["left", "center", "right"]
PromoPhotoSource = Literal["avatar", "service_cover", "custom", "none"]
PromoPhotoFrame = Literal["auto", "square", "landscape", "portrait"]
SocialPlatformKey = Literal["instagram", "tiktok", "youtube", "linkedin", "website"]

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
UUID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")

INTERNAL_RANK_CODES: dict[str, tuple[str, str]] = {
    "destacado_s": ("S", "Destacado S"),
    "destacado_ss": ("SS", "Destacado SS"),
    "destacado_sss": ("SSS", "Destacado SSS"),
}

DEFAULT_PROMO_CONFIG: dict[str, Any] = {
    "format": "story",
    "content_mode": "profile",
    "service_id": None,
    "selected_recognitions": ["verified"],
    "include_internal_rank": False,
    "include_social_links": True,
    "selected_social_platforms": ["instagram", "tiktok", "youtube", "linkedin", "website"],
    "show_coach_avatar_on_training": True,
    # Advanced kit defaults (Promotor profesional)
    "palette_id": "coachconnect",
    "accent_color": None,
    "font_pair": "technical",
    "layout_variant": "hero-top",
    "qr_alignment": "right",
    "photo_source": "avatar",
    "photo_frame": "auto",
    "photo_focus_x": 50,
    "photo_focus_y": 32,
    "show_location": True,
    "show_rating": True,
    "show_modality": True,
    "emphasize_training_specs": False,
    "custom_headline": None,
    "custom_subtitle": None,
    "custom_cta": None,
}

ADVANCED_FIELDS: tuple[str, ...] = (
    "palette_id",
    "accent_color",
    "font_pair",
    "layout_variant",
    "qr_alignment",
    "photo_source",
    "photo_frame",
    "photo_focus_x",
    "photo_focus_y",
    "show_location",
    "show_rating",
    "show_modality",
    "emphasize_training_specs",
    "custom_headline",
    "custom_subtitle",
    "custom_cta",
)


class PromoStudioConfigRequest(BaseModel):
    format: PromoFormat = "story"
    content_mode: PromoContentMode = "profile"
    service_id: str | None = None
    selected_recognitions: list[str] = Field(default_factory=lambda: ["verified"], max_length=6)
    include_internal_rank: bool = False
    include_social_links: bool = True
    selected_social_platforms: list[SocialPlatformKey] = Field(
        default_factory=lambda: ["instagram", "tiktok", "youtube", "linkedin", "website"],
        max_length=5,
    )
    show_coach_avatar_on_training: bool = True
    palette_id: PromoPaletteId = "coachconnect"
    accent_color: str | None = None
    font_pair: PromoFontPair = "technical"
    layout_variant: PromoLayoutVariant = "hero-top"
    qr_alignment: PromoQrAlignment = "right"
    photo_source: PromoPhotoSource = "avatar"
    photo_frame: PromoPhotoFrame = "auto"
    photo_focus_x: int = Field(default=50, ge=0, le=100)
    photo_focus_y: int = Field(default=32, ge=0, le=100)
    show_location: bool = True
    show_rating: bool = True
    show_modality: bool = True
    emphasize_training_specs: bool = False
    custom_headline: str | None = Field(default=None, max_length=90)
    custom_subtitle: str | None = Field(default=None, max_length=150)
    custom_cta: str | None = Field(default=None, max_length=56)

    @field_validator("service_id", mode="before")
    @classmethod
    def clean_service_id(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        if not UUID_RE.match(cleaned):
            raise ValueError("Identificador de entrenamiento no válido.")
        return cleaned

    @field_validator("accent_color", mode="before")
    @classmethod
    def clean_accent_color(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError("Usa un color hexadecimal válido (#RRGGBB).")
        return cleaned.lower()

    @field_validator("custom_headline", "custom_subtitle", "custom_cta", mode="before")
    @classmethod
    def clean_optional_text(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(str(value).strip().split())
        return cleaned or None


class PromoStudioPhotoRequest(BaseModel):
    photo_base64: str = Field(..., min_length=16, max_length=2_100_000)


def _promo_photo_url(path: str | None) -> str | None:
    return storage_public_url(PROMO_PHOTO_BUCKET, path) if path else None


def _build_earned_recognitions(
    *,
    verified: bool,
    recognition_dashboard: dict[str, Any] | None,
    coach_program: dict[str, Any] | None,
) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    items: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    def push(item: dict[str, Any]) -> None:
        item_id = str(item["id"])
        if item_id in seen_ids:
            return
        seen_ids.add(item_id)
        items.append(item)

    if verified:
        push({
            "id": "verified",
            "code": "verified",
            "label": "Verificado",
            "category": "status",
            "icon_key": "badge-check",
        })

    internal_rank: dict[str, Any] | None = None
    if recognition_dashboard:
        tier = str(recognition_dashboard.get("tier") or "verified")
        if tier in INTERNAL_RANK_CODES:
            rank_code, rank_label = INTERNAL_RANK_CODES[tier]
            internal_rank = {
                "tier": tier,
                "code": rank_code,
                "label": rank_label,
            }
        if recognition_dashboard.get("is_featured"):
            public_badge = recognition_dashboard.get("public_badge") or {}
            push({
                "id": "featured",
                "code": "featured",
                "label": "Destacado",
                "category": "status",
                "icon_key": str(public_badge.get("featured_icon") or "award"),
            })
        rising = recognition_dashboard.get("rising_star") or {}
        if rising.get("active"):
            push({
                "id": "rising-star",
                "code": "rising-star",
                "label": "Nueva promesa",
                "category": "status",
                "icon_key": str(rising.get("icon_key") or "sprout"),
            })
        for milestone in recognition_dashboard.get("milestones") or []:
            code = str(milestone.get("code") or "").strip()
            label = str(milestone.get("label") or "").strip()
            if not code or not label:
                continue
            push({
                "id": f"milestone:{code}",
                "code": code,
                "label": label,
                "category": str(milestone.get("kind") or "sessions"),
                "icon_key": str(milestone.get("icon_key") or "award"),
            })

    if coach_program:
        for milestone in coach_program.get("milestones") or []:
            if not milestone.get("reached"):
                continue
            code = str(milestone.get("code") or "").strip()
            label = str(milestone.get("label") or "").strip()
            if not code or not label:
                continue
            push({
                "id": f"referral:{code}",
                "code": code,
                "label": label,
                "category": "referral",
                "icon_key": str(milestone.get("icon_key") or "sparkles"),
            })

    return items, internal_rank


def _is_advanced_override_requested(
    candidate: dict[str, Any],
    *,
    has_custom_photo: bool,
) -> bool:
    for key in ADVANCED_FIELDS:
        default_val = DEFAULT_PROMO_CONFIG[key]
        val = candidate.get(key, default_val)
        if key == "photo_source":
            # In basic kit, photo_source stays automatic (avatar or service_cover for trainings)
            if val not in ("avatar", "service_cover"):
                return True
            continue
        if val != default_val:
            return True
    if candidate.get("photo_source") == "custom" and not has_custom_photo:
        return True
    return False


def _sanitize_config(
    raw: dict[str, Any] | None,
    *,
    allowed_recognition_ids: set[str],
    has_internal_rank: bool,
    advanced_unlocked: bool,
    has_custom_photo: bool,
) -> dict[str, Any]:
    merged = {**DEFAULT_PROMO_CONFIG, **(raw or {})}
    try:
        validated = PromoStudioConfigRequest(**merged).model_dump()
    except Exception:
        validated = {**DEFAULT_PROMO_CONFIG}

    filtered_recognitions: list[str] = []
    for rec_id in validated["selected_recognitions"]:
        if rec_id in allowed_recognition_ids and rec_id not in filtered_recognitions:
            filtered_recognitions.append(rec_id)
        if len(filtered_recognitions) >= 4:
            break
    if not filtered_recognitions and "verified" in allowed_recognition_ids:
        filtered_recognitions = ["verified"]
    validated["selected_recognitions"] = filtered_recognitions

    if not has_internal_rank:
        validated["include_internal_rank"] = False

    if not advanced_unlocked:
        for key in ADVANCED_FIELDS:
            if key == "photo_source" and validated.get("photo_source") in ("avatar", "service_cover"):
                continue
            validated[key] = DEFAULT_PROMO_CONFIG[key]
    elif validated.get("photo_source") == "custom" and not has_custom_photo:
        validated["photo_source"] = "avatar"

    return validated


def _inspect_promo_photo(data: bytes) -> tuple[str, str, int, int]:
    if not data:
        raise HTTPException(422, "Falta la imagen seleccionada.")
    if len(data) > PROMO_PHOTO_MAX_BYTES:
        raise HTTPException(413, "La imagen supera el límite permitido (1,4 MB).")

    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        dims = _parse_webp_dimensions(data)
        extension, content_type = "webp", "image/webp"
    elif data.startswith(b"\xff\xd8\xff"):
        dims = _parse_jpeg_dimensions(data)
        extension, content_type = "jpg", "image/jpeg"
    else:
        raise HTTPException(415, "Usa una imagen en formato WebP o JPG.")

    if not dims or dims[0] <= 0 or dims[1] <= 0:
        raise HTTPException(422, "No pudimos leer las dimensiones de la imagen.")

    width, height = dims
    if min(width, height) < PROMO_PHOTO_MIN_SIDE:
        raise HTTPException(422, f"La imagen es demasiado pequeña (mínimo {PROMO_PHOTO_MIN_SIDE} px por lado).")
    if max(width, height) > PROMO_PHOTO_MAX_SIDE:
        raise HTTPException(422, f"La imagen supera el máximo de {PROMO_PHOTO_MAX_SIDE} px.")
    return extension, content_type, width, height


async def _load_coach_studio_context(
    user_id: str,
    *,
    database: Any | None = None,
) -> dict[str, Any]:
    db = database or default_db

    async def _safe_recognition() -> dict[str, Any] | None:
        try:
            return await get_coach_recognition_dashboard(user_id)
        except HTTPException:
            return None

    profiles, referral_state, recognition_dashboard, stored_rows = await asyncio.gather(
        db.select("coach_profiles", select="user_id,verification_status", user_id=f"eq.{user_id}"),
        get_my_referral_state(user_id, database=db),
        _safe_recognition(),
        db.select(
            "coach_promo_studio_configs",
            select="coach_id,config,custom_photo_path,updated_at",
            coach_id=f"eq.{user_id}",
        ),
    )

    if not profiles:
        raise HTTPException(404, "Perfil profesional no encontrado.")
    coach_profile = profiles[0]
    verified = coach_profile.get("verification_status") == "verified"

    coach_program = referral_state.get("coach_program") or {}
    advanced_unlocked = bool(coach_program.get("advanced_promo_kit_unlocked"))
    qualified_invitations = int(coach_program.get("total_qualified") or 0)
    referral_code = coach_program.get("code") or referral_state.get("code")

    recognitions, internal_rank = _build_earned_recognitions(
        verified=verified,
        recognition_dashboard=recognition_dashboard,
        coach_program=coach_program,
    )

    stored_row = stored_rows[0] if stored_rows else None

    return {
        "verified": verified,
        "advanced_unlocked": advanced_unlocked,
        "qualified_invitations": qualified_invitations,
        "referral_code": referral_code,
        "recognitions": recognitions,
        "internal_rank": internal_rank,
        "stored_row": stored_row,
    }


async def get_coach_promo_studio(
    user_id: str,
    *,
    database: Any | None = None,
) -> dict[str, Any]:
    ctx = await _load_coach_studio_context(user_id, database=database)
    stored_row = ctx["stored_row"] or {}
    custom_photo_path = stored_row.get("custom_photo_path")
    allowed_ids = {item["id"] for item in ctx["recognitions"]}
    config = _sanitize_config(
        stored_row.get("config") if isinstance(stored_row.get("config"), dict) else None,
        allowed_recognition_ids=allowed_ids,
        has_internal_rank=ctx["internal_rank"] is not None,
        advanced_unlocked=ctx["advanced_unlocked"],
        has_custom_photo=bool(custom_photo_path),
    )

    return {
        "verified": ctx["verified"],
        "advanced_unlocked": ctx["advanced_unlocked"],
        "qualified_invitations": ctx["qualified_invitations"],
        "required_invitations": ADVANCED_REQUIRED_INVITATIONS,
        "referral_code": ctx["referral_code"],
        "recognitions": ctx["recognitions"],
        "internal_rank": ctx["internal_rank"],
        "custom_photo_url": _promo_photo_url(custom_photo_path),
        "config": config,
        "updated_at": stored_row.get("updated_at"),
    }


async def save_coach_promo_studio_config(
    user_id: str,
    payload: PromoStudioConfigRequest,
    *,
    database: Any | None = None,
) -> dict[str, Any]:
    db = database or default_db
    ctx = await _load_coach_studio_context(user_id, database=db)
    if not ctx["verified"]:
        raise HTTPException(
            403,
            "Tu perfil profesional debe estar verificado para guardar configuraciones del Estudio de promoción.",
        )

    raw_data = payload.model_dump()
    stored_row = ctx["stored_row"] or {}
    custom_photo_path = stored_row.get("custom_photo_path")

    if not ctx["advanced_unlocked"] and _is_advanced_override_requested(
        raw_data,
        has_custom_photo=bool(custom_photo_path),
    ):
        raise HTTPException(
            403,
            "El kit avanzado se desbloquea al alcanzar Promotor profesional (3 invitaciones exitosas).",
        )

    if raw_data.get("include_internal_rank") and ctx["internal_rank"] is None:
        raise HTTPException(
            422,
            "Solo puedes mostrar un rango S, SS o SSS si lo tienes activo en tu perfil.",
        )

    allowed_ids = {item["id"] for item in ctx["recognitions"]}
    invalid_recognitions = [
        rec_id for rec_id in raw_data["selected_recognitions"] if rec_id not in allowed_ids
    ]
    if invalid_recognitions:
        raise HTTPException(
            422,
            "Solo puedes incluir reconocimientos reales que hayas conseguido.",
        )

    sanitized = _sanitize_config(
        raw_data,
        allowed_recognition_ids=allowed_ids,
        has_internal_rank=ctx["internal_rank"] is not None,
        advanced_unlocked=ctx["advanced_unlocked"],
        has_custom_photo=bool(custom_photo_path),
    )

    now_iso = datetime.now(timezone.utc).isoformat()
    await db.upsert(
        "coach_promo_studio_configs",
        {
            "coach_id": user_id,
            "config": sanitized,
            "custom_photo_path": custom_photo_path,
            "updated_at": now_iso,
        },
        "coach_id",
    )

    return {
        "config": sanitized,
        "custom_photo_url": _promo_photo_url(custom_photo_path),
        "updated_at": now_iso,
    }


async def upload_coach_promo_photo(
    user_id: str,
    payload: PromoStudioPhotoRequest,
    *,
    database: Any | None = None,
) -> dict[str, Any]:
    db = database or default_db
    ctx = await _load_coach_studio_context(user_id, database=db)
    if not ctx["verified"]:
        raise HTTPException(403, "Tu perfil profesional debe estar verificado para subir fotos promocionales.")
    if not ctx["advanced_unlocked"]:
        raise HTTPException(
            403,
            "Subir fotografías propias forma parte del kit avanzado (Promotor profesional).",
        )

    raw_bytes = decode_base64_image(payload.photo_base64, label="la foto promocional")
    extension, content_type, width, height = _inspect_promo_photo(raw_bytes)
    next_path = f"{user_id}/{uuid4().hex}.{extension}"

    await storage_upload(
        PROMO_PHOTO_BUCKET,
        next_path,
        raw_bytes,
        content_type,
        cache_control=PROMO_PHOTO_CACHE_CONTROL,
    )

    stored_row = ctx["stored_row"] or {}
    previous_path = stored_row.get("custom_photo_path")
    existing_config = stored_row.get("config") if isinstance(stored_row.get("config"), dict) else {**DEFAULT_PROMO_CONFIG}
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        await db.upsert(
            "coach_promo_studio_configs",
            {
                "coach_id": user_id,
                "config": {**existing_config, "photo_source": "custom"},
                "custom_photo_path": next_path,
                "updated_at": now_iso,
            },
            "coach_id",
        )
    except Exception:
        try:
            await storage_remove(PROMO_PHOTO_BUCKET, next_path)
        except (HTTPException, httpx.HTTPError):
            pass
        raise

    if previous_path and previous_path != next_path:
        try:
            await storage_remove(PROMO_PHOTO_BUCKET, previous_path)
        except (HTTPException, httpx.HTTPError):
            logger.warning("No se pudo limpiar la foto promocional anterior del bucket %s", PROMO_PHOTO_BUCKET)

    return {
        "custom_photo_url": _promo_photo_url(next_path),
        "width": width,
        "height": height,
        "updated_at": now_iso,
    }


async def delete_coach_promo_photo(
    user_id: str,
    *,
    database: Any | None = None,
) -> dict[str, Any]:
    db = database or default_db
    ctx = await _load_coach_studio_context(user_id, database=db)
    if not ctx["verified"]:
        raise HTTPException(403, "Tu perfil profesional debe estar verificado.")

    stored_row = ctx["stored_row"] or {}
    previous_path = stored_row.get("custom_photo_path")
    existing_config = stored_row.get("config") if isinstance(stored_row.get("config"), dict) else {**DEFAULT_PROMO_CONFIG}
    next_config = {**existing_config}
    if next_config.get("photo_source") == "custom":
        next_config["photo_source"] = "avatar"

    now_iso = datetime.now(timezone.utc).isoformat()
    await db.upsert(
        "coach_promo_studio_configs",
        {
            "coach_id": user_id,
            "config": next_config,
            "custom_photo_path": None,
            "updated_at": now_iso,
        },
        "coach_id",
    )

    if previous_path:
        try:
            await storage_remove(PROMO_PHOTO_BUCKET, previous_path)
        except (HTTPException, httpx.HTTPError):
            logger.warning("No se pudo eliminar la foto promocional del bucket %s", PROMO_PHOTO_BUCKET)

    return {
        "custom_photo_url": None,
        "config": next_config,
        "updated_at": now_iso,
    }
