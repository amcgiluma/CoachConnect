import asyncio
import base64
import struct
from typing import Any

import pytest
from fastapi import HTTPException

import app.promo_studio as promo_module
from app.promo_studio import (
    PromoStudioConfigRequest,
    PromoStudioPhotoRequest,
    delete_coach_promo_photo,
    get_coach_promo_studio,
    save_coach_promo_studio_config,
    upload_coach_promo_photo,
)


class FakeDb:
    def __init__(self, profiles: list[dict[str, Any]], configs: list[dict[str, Any]] | None = None) -> None:
        self.profiles = profiles
        self.configs: dict[str, dict[str, Any]] = {row["coach_id"]: dict(row) for row in (configs or [])}

    async def select(self, table: str, select: str = "*", **filters: Any) -> list[dict[str, Any]]:
        if table == "coach_profiles":
            user_filter = str(filters.get("user_id", "")).removeprefix("eq.")
            return [row for row in self.profiles if row["user_id"] == user_filter]
        if table == "coach_promo_studio_configs":
            coach_filter = str(filters.get("coach_id", "")).removeprefix("eq.")
            row = self.configs.get(coach_filter)
            return [dict(row)] if row else []
        return []

    async def upsert(self, table: str, payload: dict[str, Any], on_conflict: str) -> dict[str, Any]:
        if table == "coach_promo_studio_configs":
            self.configs[payload["coach_id"]] = dict(payload)
            return dict(payload)
        return payload


def _make_minimal_jpeg(width: int = 400, height: int = 300) -> str:
    # Minimal valid JPEG header with SOF0 dimensions for _parse_jpeg_dimensions
    sof0_payload = struct.pack(">BHHB", 8, height, width, 3) + b"\x01\x11\x00\x02\x11\x00\x03\x11\x00"
    sof0_segment = b"\xff\xc0" + struct.pack(">H", len(sof0_payload) + 2) + sof0_payload
    raw = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00" + sof0_segment + b"\xff\xd9"
    return base64.b64encode(raw).decode("ascii")


def _stub_context(
    monkeypatch: pytest.MonkeyPatch,
    *,
    qualified_invitations: int = 1,
    tier: str = "verified",
    is_featured: bool = False,
    rising_star: bool = False,
    milestones: list[dict[str, Any]] | None = None,
) -> None:
    async def fake_referrals(user_id: str, *, database: Any = None) -> dict[str, Any]:
        return {
            "code": "CLI-ANA",
            "coach_program": {
                "code": "COA-ANA",
                "total_qualified": qualified_invitations,
                "advanced_promo_kit_unlocked": qualified_invitations >= 3,
                "milestones": [
                    {
                        "code": "coach-conector-profesional",
                        "label": "Conector profesional",
                        "icon_key": "handshake",
                        "reached": qualified_invitations >= 1,
                    },
                    {
                        "code": "coach-promotor-profesional",
                        "label": "Promotor profesional",
                        "icon_key": "sparkles",
                        "reached": qualified_invitations >= 3,
                    },
                ],
            },
        }

    async def fake_recognition(user_id: str) -> dict[str, Any]:
        return {
            "tier": tier,
            "tier_label": {
                "verified": "Verificado",
                "destacado_s": "Destacado S",
                "destacado_ss": "Destacado SS",
                "destacado_sss": "Destacado SSS",
            }[tier],
            "is_featured": is_featured,
            "public_badge": {"featured": is_featured, "featured_icon": "award", "note": ""},
            "rising_star": {"active": rising_star, "icon_key": "sprout"},
            "milestones": milestones or [],
        }

    monkeypatch.setattr(promo_module, "get_my_referral_state", fake_referrals)
    monkeypatch.setattr(promo_module, "get_coach_recognition_dashboard", fake_recognition)


def test_unverified_coach_cannot_save_promo_config(monkeypatch: pytest.MonkeyPatch) -> None:
    _stub_context(monkeypatch, qualified_invitations=0)
    fake_db = FakeDb([{"user_id": "coach-1", "verification_status": "pending"}])

    state = asyncio.run(get_coach_promo_studio("coach-1", database=fake_db))
    assert state["verified"] is False
    assert state["advanced_unlocked"] is False

    with pytest.raises(HTTPException) as exc:
        asyncio.run(save_coach_promo_studio_config("coach-1", PromoStudioConfigRequest(), database=fake_db))
    assert exc.value.status_code == 403


def test_verified_coach_basic_kit_enforces_real_recognitions_and_blocks_advanced(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _stub_context(
        monkeypatch,
        qualified_invitations=1,
        tier="destacado_ss",
        is_featured=True,
        rising_star=False,
        milestones=[
            {"code": "pioneer", "label": "Pionero", "icon_key": "sparkles", "kind": "manual"},
            {"code": "sessions-25", "label": "25 sesiones", "icon_key": "award", "kind": "sessions"},
        ],
    )
    fake_db = FakeDb([{"user_id": "coach-2", "verification_status": "verified"}])

    state = asyncio.run(get_coach_promo_studio("coach-2", database=fake_db))
    assert state["verified"] is True
    assert state["advanced_unlocked"] is False
    assert state["referral_code"] == "COA-ANA"
    assert state["internal_rank"] == {"tier": "destacado_ss", "code": "SS", "label": "Destacado SS"}
    rec_ids = [item["id"] for item in state["recognitions"]]
    assert "verified" in rec_ids
    assert "featured" in rec_ids
    assert "milestone:pioneer" in rec_ids
    assert "milestone:sessions-25" in rec_ids
    assert "referral:coach-conector-profesional" in rec_ids
    assert "referral:coach-promotor-profesional" not in rec_ids

    # Basic kit save with voluntary internal rank opt-in and real recognitions succeeds
    saved = asyncio.run(
        save_coach_promo_studio_config(
            "coach-2",
            PromoStudioConfigRequest(
                format="card",
                content_mode="recognition",
                selected_recognitions=["verified", "featured", "milestone:pioneer"],
                include_internal_rank=True,
                include_social_links=True,
                selected_social_platforms=["instagram", "website"],
            ),
            database=fake_db,
        )
    )
    assert saved["config"]["format"] == "card"
    assert saved["config"]["include_internal_rank"] is True
    assert saved["config"]["selected_recognitions"] == ["verified", "featured", "milestone:pioneer"]

    # Unearned recognition is rejected
    with pytest.raises(HTTPException) as unearned_exc:
        asyncio.run(
            save_coach_promo_studio_config(
                "coach-2",
                PromoStudioConfigRequest(selected_recognitions=["verified", "rising-star"]),
                database=fake_db,
            )
        )
    assert unearned_exc.value.status_code == 422

    # Advanced palette/layout customization is blocked until 3 qualified invitations
    with pytest.raises(HTTPException) as locked_exc:
        asyncio.run(
            save_coach_promo_studio_config(
                "coach-2",
                PromoStudioConfigRequest(palette_id="slate", layout_variant="qr-top"),
                database=fake_db,
            )
        )
    assert locked_exc.value.status_code == 403


def test_coach_without_internal_rank_cannot_opt_in_to_rank_badge(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _stub_context(monkeypatch, qualified_invitations=3, tier="verified")
    fake_db = FakeDb([{"user_id": "coach-3", "verification_status": "verified"}])

    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            save_coach_promo_studio_config(
                "coach-3",
                PromoStudioConfigRequest(include_internal_rank=True),
                database=fake_db,
            )
        )
    assert exc.value.status_code == 422


def test_advanced_kit_saves_customizations_and_uploads_custom_photo(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _stub_context(monkeypatch, qualified_invitations=3, tier="destacado_s", is_featured=True)
    fake_db = FakeDb([{"user_id": "coach-4", "verification_status": "verified"}])
    uploaded: list[tuple[str, str, str]] = []
    removed: list[tuple[str, str]] = []

    async def fake_upload(bucket: str, path: str, content: bytes, content_type: str, **kwargs: Any) -> None:
        uploaded.append((bucket, path, content_type))

    async def fake_remove(bucket: str, path: str) -> None:
        removed.append((bucket, path))

    monkeypatch.setattr(promo_module, "storage_upload", fake_upload)
    monkeypatch.setattr(promo_module, "storage_remove", fake_remove)
    monkeypatch.setattr(promo_module, "storage_public_url", lambda b, p: f"https://cdn.example/{b}/{p}")

    photo_res = asyncio.run(
        upload_coach_promo_photo(
            "coach-4",
            PromoStudioPhotoRequest(photo_base64=_make_minimal_jpeg(800, 600)),
            database=fake_db,
        )
    )
    assert photo_res["width"] == 800
    assert photo_res["height"] == 600
    assert photo_res["custom_photo_url"].startswith("https://cdn.example/coach-promo-assets/coach-4/")
    assert len(uploaded) == 1

    saved = asyncio.run(
        save_coach_promo_studio_config(
            "coach-4",
            PromoStudioConfigRequest(
                format="poster",
                content_mode="profile",
                palette_id="clay",
                accent_color="#d96b43",
                font_pair="editorial",
                layout_variant="split",
                qr_alignment="center",
                photo_source="custom",
                photo_focus_y=25,
                custom_headline="Entrena fuerza con método",
                custom_subtitle="Sesiones presenciales en Madrid y seguimiento online",
                custom_cta="Escanea para reservar tu primera sesión",
            ),
            database=fake_db,
        )
    )
    assert saved["config"]["palette_id"] == "clay"
    assert saved["config"]["accent_color"] == "#d96b43"
    assert saved["config"]["font_pair"] == "editorial"
    assert saved["config"]["layout_variant"] == "split"
    assert saved["config"]["photo_source"] == "custom"

    reloaded = asyncio.run(get_coach_promo_studio("coach-4", database=fake_db))
    assert reloaded["config"]["custom_headline"] == "Entrena fuerza con método"
    assert reloaded["custom_photo_url"] == photo_res["custom_photo_url"]

    deleted = asyncio.run(delete_coach_promo_photo("coach-4", database=fake_db))
    assert deleted["custom_photo_url"] is None
    assert deleted["config"]["photo_source"] == "avatar"
    assert len(removed) == 1
