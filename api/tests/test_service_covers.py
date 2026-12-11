import asyncio
import base64
import struct
from uuid import uuid4

import pytest
from fastapi import BackgroundTasks, HTTPException
from fastapi.testclient import TestClient

import app.main as main_module
from app.dependencies import current_user
from app.schemas import AdminRemoveServiceCoverRequest, AuthUser
from app.service_covers import inspect_cover_image


def make_vp8x_webp(width: int, height: int, extra_bytes: int = 0) -> bytes:
    w_minus = (width - 1).to_bytes(3, "little")
    h_minus = (height - 1).to_bytes(3, "little")
    payload = b"VP8X" + struct.pack("<I", 10) + b"\x00\x00\x00\x00" + w_minus + h_minus
    if extra_bytes:
        payload += b"\x00" * extra_bytes
    riff_size = 4 + len(payload)
    return b"RIFF" + struct.pack("<I", riff_size) + b"WEBP" + payload


def make_jpeg(width: int, height: int) -> bytes:
    sof0_body = struct.pack(">BHHB", 8, height, width, 3) + b"\x01\x11\x00\x02\x11\x00\x03\x11\x00"
    sof0 = b"\xff\xc0" + struct.pack(">H", len(sof0_body) + 2) + sof0_body
    return b"\xff\xd8\xff\xe0\x00\x02" + sof0 + b"\xff\xd9"


def test_inspect_cover_image_accepts_valid_webp_and_jpeg() -> None:
    webp = make_vp8x_webp(1600, 900)
    assert inspect_cover_image(
        webp,
        max_bytes=1024 * 1024,
        min_width=320,
        min_height=180,
        max_width=1600,
        max_height=900,
        label="portada",
    ) == ("webp", "image/webp", 1600, 900)

    jpeg = make_jpeg(640, 360)
    assert inspect_cover_image(
        jpeg,
        max_bytes=350 * 1024,
        min_width=160,
        min_height=90,
        max_width=640,
        max_height=360,
        label="miniatura",
    ) == ("jpg", "image/jpeg", 640, 360)


def test_inspect_cover_image_rejects_bad_format_dimensions_ratio_and_size() -> None:
    with pytest.raises(HTTPException) as exc:
        inspect_cover_image(
            b"\x89PNG\r\n\x1a\n" + b"\x00" * 40,
            max_bytes=1024 * 1024,
            min_width=320,
            min_height=180,
            max_width=1600,
            max_height=900,
            label="portada",
        )
    assert exc.value.status_code == 415

    with pytest.raises(HTTPException) as exc:
        inspect_cover_image(
            make_vp8x_webp(2000, 1125),
            max_bytes=1024 * 1024,
            min_width=320,
            min_height=180,
            max_width=1600,
            max_height=900,
            label="portada",
        )
    assert exc.value.status_code == 422

    with pytest.raises(HTTPException) as exc:
        inspect_cover_image(
            make_vp8x_webp(800, 800),
            max_bytes=1024 * 1024,
            min_width=320,
            min_height=180,
            max_width=1600,
            max_height=900,
            label="portada",
        )
    assert exc.value.status_code == 422

    with pytest.raises(HTTPException) as exc:
        inspect_cover_image(
            make_vp8x_webp(1600, 900, extra_bytes=1024 * 1024),
            max_bytes=1024 * 1024,
            min_width=320,
            min_height=180,
            max_width=1600,
            max_height=900,
            label="portada",
        )
    assert exc.value.status_code == 413


def test_upload_and_replace_service_cover_cleans_up_previous_files(monkeypatch) -> None:
    coach_id = str(uuid4())
    service_id = str(uuid4())
    uploaded: list[tuple[str, str, str, str]] = []
    removed: list[tuple[str, str]] = []

    class CoverDb:
        ready = True

        async def select(self, table: str, select: str = "*", **filters):
            if table == "coach_services":
                return [{"id": service_id, "coach_id": coach_id, "active": True}]
            return []

        async def rpc(self, fn: str, params: dict):
            assert fn == "set_service_cover"
            assert params["actor_id"] == coach_id
            assert params["target_service_id"] == service_id
            assert params["removed_by_admin"] is False
            return {
                "service": {
                    "id": service_id,
                    "coach_id": coach_id,
                    "name": "Fuerza 1:1",
                    "cover_image_path": params["next_cover_path"],
                    "cover_thumb_path": params["next_thumb_path"],
                    "cover_updated_at": "2026-12-11T16:30:00Z",
                    "cover_removed_by_admin_at": None,
                    "cover_removal_reason": None,
                },
                "previous_cover_path": f"{coach_id}/{service_id}/oldcover.webp",
                "previous_thumb_path": f"{coach_id}/{service_id}/oldcover-thumb.webp",
            }

    async def fake_upload(bucket: str, path: str, content: bytes, content_type: str, *, cache_control: str = ""):
        uploaded.append((bucket, path, content_type, cache_control))

    async def fake_remove(bucket: str, path: str):
        removed.append((bucket, path))

    monkeypatch.setattr(main_module, "db", CoverDb())
    monkeypatch.setattr(main_module, "storage_upload", fake_upload)
    monkeypatch.setattr("app.service_covers.storage_remove", fake_remove)
    monkeypatch.setattr(main_module.settings, "supabase_url", "https://example.supabase.co")

    main_module.app.dependency_overrides[current_user] = lambda: AuthUser(id=coach_id)
    try:
        client = TestClient(main_module.app)
        response = client.put(
            f"/api/v1/coach/services/{service_id}/cover",
            json={
                "cover_base64": base64.b64encode(make_vp8x_webp(1600, 900)).decode(),
                "thumb_base64": base64.b64encode(make_vp8x_webp(640, 360)).decode(),
            },
        )
    finally:
        main_module.app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["cover_url"].startswith(f"https://example.supabase.co/storage/v1/object/public/service-covers/{coach_id}/{service_id}/")
    assert body["cover_thumb_url"].endswith("-thumb.webp")
    assert "cover_image_path" not in body
    assert len(uploaded) == 2
    assert all(item[0] == "service-covers" and "immutable" in item[3] for item in uploaded)
    assert removed == [
        ("service-covers", f"{coach_id}/{service_id}/oldcover.webp"),
        ("service-covers", f"{coach_id}/{service_id}/oldcover-thumb.webp"),
    ]


def test_delete_service_removes_cover_assets_from_storage(monkeypatch) -> None:
    coach_id = str(uuid4())
    service_id = str(uuid4())
    removed: list[tuple[str, str]] = []
    updated_payloads: list[dict] = []

    class DeleteDb:
        ready = True

        async def select(self, table: str, select: str = "*", **filters):
            assert table == "coach_services"
            return [{
                "id": service_id,
                "cover_image_path": f"{coach_id}/{service_id}/a.webp",
                "cover_thumb_path": f"{coach_id}/{service_id}/a-thumb.webp",
            }]

        async def update(self, table: str, payload: dict, **filters):
            updated_payloads.append(payload)
            return [{"id": service_id, "active": False}]

    async def fake_remove(bucket: str, path: str):
        removed.append((bucket, path))

    monkeypatch.setattr(main_module, "db", DeleteDb())
    monkeypatch.setattr("app.service_covers.storage_remove", fake_remove)

    bg = BackgroundTasks()
    res = asyncio.run(main_module.delete_service(service_id, bg, AuthUser(id=coach_id)))
    asyncio.run(bg())

    assert res == {"deleted": True}
    assert updated_payloads == [{
        "active": False,
        "cover_image_path": None,
        "cover_thumb_path": None,
        "cover_updated_at": None,
    }]
    assert removed == [
        ("service-covers", f"{coach_id}/{service_id}/a.webp"),
        ("service-covers", f"{coach_id}/{service_id}/a-thumb.webp"),
    ]


def test_admin_can_list_and_remove_service_cover(monkeypatch) -> None:
    admin_id = str(uuid4())
    coach_id = str(uuid4())
    service_id = str(uuid4())
    removed: list[tuple[str, str]] = []

    class AdminCoverDb:
        ready = True

        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": admin_id}]
            if table == "coach_services":
                return [{
                    "id": service_id,
                    "coach_id": coach_id,
                    "name": "Boxeo 1:1",
                    "mode": "presencial",
                    "cover_image_path": f"{coach_id}/{service_id}/b.webp",
                    "cover_thumb_path": f"{coach_id}/{service_id}/b-thumb.webp",
                    "cover_updated_at": "2026-12-11T16:40:00Z",
                    "categories": {"slug": "boxeo", "name_es": "Boxeo", "icon_key": "boxing"},
                    "coach_profiles": {"profiles": {"display_name": "Marcos Sanz", "avatar_url": None}},
                }]
            return []

        async def rpc(self, fn: str, params: dict):
            assert fn == "set_service_cover"
            assert params["removed_by_admin"] is True
            assert params["removal_reason"] == "Imagen promocional con texto externo"
            return {
                "service": {"id": service_id},
                "previous_cover_path": f"{coach_id}/{service_id}/b.webp",
                "previous_thumb_path": f"{coach_id}/{service_id}/b-thumb.webp",
            }

    async def fake_remove(bucket: str, path: str):
        removed.append((bucket, path))

    monkeypatch.setattr(main_module, "db", AdminCoverDb())
    monkeypatch.setattr("app.service_covers.storage_remove", fake_remove)
    monkeypatch.setattr(main_module.settings, "supabase_url", "https://example.supabase.co")

    items = asyncio.run(main_module.admin_list_service_covers(AuthUser(id=admin_id)))
    assert len(items) == 1
    assert items[0]["service_name"] == "Boxeo 1:1"
    assert items[0]["coach_name"] == "Marcos Sanz"
    assert items[0]["cover_thumb_url"].endswith("b-thumb.webp")

    bg = BackgroundTasks()
    result = asyncio.run(
        main_module.admin_remove_service_cover(
            service_id,
            bg,
            AdminRemoveServiceCoverRequest(reason="Imagen promocional con texto externo"),
            AuthUser(id=admin_id),
        )
    )
    asyncio.run(bg())
    assert result == {"removed": True, "service_id": service_id}
    assert removed == [
        ("service-covers", f"{coach_id}/{service_id}/b.webp"),
        ("service-covers", f"{coach_id}/{service_id}/b-thumb.webp"),
    ]
