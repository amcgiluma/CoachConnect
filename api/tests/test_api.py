import asyncio
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from fastapi import BackgroundTasks, HTTPException
from starlette.requests import Request

import app.main as main_module
import app.services as services_module
from app.main import app
from app.schemas import AuthUser, CancellationRequest, CoachSummary, MatchRequest, MessageCreateRequest, ReportCreateRequest, ReviewCreateRequest, ServiceCreateRequest, ServiceMode

client = TestClient(app)


def test_health() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_flexible_recurring_service_does_not_require_a_fixed_cadence() -> None:
    service = ServiceCreateRequest(
        category_id="category-1", name="Plan flexible", mode=ServiceMode.online,
        duration_minutes=60, price_cents=12000, package_size=4,
        offer_type="recurring_plan", expiry_days=90,
        recurring_schedule_mode="flexible", cadence_weeks=None,
    )

    assert service.recurring_schedule_mode == "flexible"
    assert service.cadence_weeks is None


def test_service_normalizes_its_available_weekdays_and_horizon() -> None:
    service = ServiceCreateRequest(
        category_id="category-1", name="Fuerza de fin de semana", mode=ServiceMode.online,
        duration_minutes=60, price_cents=3500, booking_window_days=60,
        available_weekdays=[6, 5, 6],
    )

    assert service.available_weekdays == [5, 6]
    assert service.booking_window_days == 60


def test_service_validates_its_available_hours() -> None:
    with pytest.raises(ValueError, match="hora final"):
        ServiceCreateRequest(
            category_id="category-1", name="Fuerza de tarde", mode=ServiceMode.online,
            duration_minutes=60, price_cents=3500,
            available_start_time="19:00", available_end_time="18:00",
        )


def test_request_service_notice_is_configurable_and_covers_response_window() -> None:
    service = ServiceCreateRequest(
        category_id="category-1", name="Solicitud anticipada", mode=ServiceMode.online,
        duration_minutes=60, price_cents=3500, booking_mode="request",
        acceptance_window_hours=12, request_booking_notice_minutes=24 * 60,
    )

    assert service.request_booking_notice_minutes == 1440
    assert services_module.booking_notice_minutes(service.model_dump(), {"min_booking_notice_minutes": 30}) == 1440

    with pytest.raises(ValueError, match="plazo de respuesta"):
        ServiceCreateRequest(
            category_id="category-1", name="Solicitud demasiado próxima", mode=ServiceMode.online,
            duration_minutes=60, price_cents=3500, booking_mode="request",
            acceptance_window_hours=12, request_booking_notice_minutes=6 * 60,
        )


def test_loyalty_uses_attendance_and_keeps_review_unlocks_separate(monkeypatch) -> None:
    class RewardDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            assert table == "loyalty_wallets"
            return [{"qualifying_review_count": 10, "review_milestone": 10, "attended_sessions": 25, "balance_cents": 500, "tier": "silver"}]

    monkeypatch.setattr(services_module, "db", RewardDatabase())
    reward = asyncio.run(services_module.client_reward_terms("consumer-1"))

    assert reward["tier"] == "silver"
    assert reward["next_tier_at"] == 50
    assert reward["balance_cents"] == 500
    assert reward["entitlements"]["vote_weight"] == 1


def test_loyalty_journey_preserves_historical_credits_and_reads_current_settings(monkeypatch) -> None:
    class RewardDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            if table == "loyalty_settings":
                assert filters == {"id": "eq.1"}
                return [{"sessions_10": 999, "sessions_25": 500, "sessions_50": 1500, "sessions_100": 0}]
            assert filters["consumer_id"] == "eq.consumer-1"
            if table == "loyalty_wallets":
                return [{"attended_sessions": 25, "tier": "silver", "balance_cents": 200}]
            assert table == "loyalty_awards" and filters["source"] == "eq.sessions"
            return [{"milestone": 10, "amount_cents": 300}, {"milestone": 25, "amount_cents": 0}]

    monkeypatch.setattr(services_module, "db", RewardDatabase())
    reward = asyncio.run(main_module.loyalty_journey(AuthUser(id="consumer-1")))

    assert reward["balance_cents"] == 200
    assert reward["session_milestones"] == [
        {"sessions": 10, "earned_credit_cents": 300, "configured_credit_cents": 999},
        {"sessions": 25, "earned_credit_cents": 0, "configured_credit_cents": 500},
        {"sessions": 50, "earned_credit_cents": None, "configured_credit_cents": 1500},
        {"sessions": 100, "earned_credit_cents": None, "configured_credit_cents": 0},
    ]


def test_booking_schedule_enforces_notice_horizon_and_weekday() -> None:
    now = datetime.now(timezone.utc)
    service = {"booking_window_days": 60, "available_weekdays": [now.weekday()]}
    coach = {"min_booking_notice_minutes": 120}

    with pytest.raises(HTTPException) as notice_error:
        services_module.validate_booking_schedule(service, coach, [now + timedelta(minutes=60)])
    assert notice_error.value.status_code == 409

    with pytest.raises(HTTPException) as horizon_error:
        services_module.validate_booking_schedule(service, coach, [now + timedelta(days=61)])
    assert horizon_error.value.status_code == 409


def test_booking_schedule_enforces_service_hours() -> None:
    local_zone = ZoneInfo("Europe/Madrid")
    starts_at = (datetime.now(local_zone) + timedelta(days=8)).replace(hour=8, minute=0, second=0, microsecond=0)
    service = {
        "booking_window_days": 60,
        "available_weekdays": [starts_at.weekday()],
        "available_start_time": "09:00",
        "available_end_time": "12:00",
        "duration_minutes": 60,
    }

    with pytest.raises(HTTPException) as time_error:
        services_module.validate_booking_schedule(service, {"min_booking_notice_minutes": 0}, [starts_at])

    assert time_error.value.status_code == 409
    assert "hora" in time_error.value.detail


def test_single_service_does_not_send_unmigrated_recurring_column(monkeypatch) -> None:
    class ServiceDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            assert table == "coach_profiles"
            assert filters["user_id"] == "eq.coach-1"
            return [{"user_id": "coach-1", "availability_rules": [{"weekday": 0}]}]

        async def insert(self, table: str, payload: dict):
            assert table == "coach_services"
            assert "recurring_schedule_mode" not in payload
            return {"id": "service-1", **payload}

    monkeypatch.setattr(main_module, "db", ServiceDatabase())
    payload = ServiceCreateRequest(
        category_id="tennis", name="Tenis con el lete", mode=ServiceMode.in_person,
        duration_minutes=20, price_cents=500,
    )

    result = asyncio.run(main_module.create_service(payload, AuthUser(id="coach-1")))

    assert result["name"] == "Tenis con el lete"


@pytest.mark.parametrize(
    ("profiles", "message"),
    [
        ([], "Completa tu perfil"),
        ([{"user_id": "coach-1", "availability_rules": []}], "Guarda al menos una franja"),
    ],
)
def test_create_service_requires_profile_and_availability(monkeypatch, profiles, message) -> None:
    class ServiceDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            assert table == "coach_profiles"
            return profiles

    monkeypatch.setattr(main_module, "db", ServiceDatabase())
    payload = ServiceCreateRequest(
        category_id="tennis", name="Clases de tenis", mode=ServiceMode.in_person,
        duration_minutes=60, price_cents=2000,
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.create_service(payload, AuthUser(id="coach-1")))

    assert error.value.status_code == 409
    assert message in error.value.detail


def test_coach_cannot_checkout_their_own_service(monkeypatch) -> None:
    class OwnServiceDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            assert table == "coach_services"
            return [{"id": "service-1", "coach_id": "coach-1", "active": True}]

    monkeypatch.setattr(services_module, "db", OwnServiceDatabase())

    with pytest.raises(HTTPException) as error:
        asyncio.run(services_module.create_checkout(
            "coach-1", "service-1", datetime.now(timezone.utc) + timedelta(days=1), "", "meet",
        ))

    assert error.value.status_code == 409
    assert "contigo mismo" in error.value.detail


def test_categories_are_seeded() -> None:
    response = client.get("/api/v1/categories")
    assert response.status_code == 200
    assert len(response.json()) == 8


class DemoDatabase:
    ready = False


def test_matching_prioritises_selected_category(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "db", DemoDatabase())
    response = client.post("/api/v1/matching/search", json={"category": "martial", "city": "Madrid"})
    assert response.status_code == 200
    assert response.json()["items"][0]["id"] == "marcos-sanz"


def test_matching_applies_budget_as_eligibility_filter(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "db", DemoDatabase())
    response = client.post(
        "/api/v1/matching/search",
        json={"category": "running", "max_price": 25},
    )
    assert response.status_code == 200
    assert response.json()["items"]
    assert all(item["price_from"] <= 25 for item in response.json()["items"])


def test_matching_checks_every_active_service_specialty() -> None:
    coach = CoachSummary(
        id="juanma", name="Juanma el mejor", specialty="Soy el mejor",
        specialties=["Entrenamiento de calistenia", "Kung fu juanminator", "kung-fu"],
        category="martial", mode=ServiceMode.hybrid, city="Málaga", rating=0,
        reviews=0, price_from=10, next_slot="Consulta su agenda", responds_now=False,
        verified=True,
    )

    result = main_module.rank_coaches(
        [coach], MatchRequest(category="martial", subcategory="Kung Fu"),
    )

    assert [item.id for item in result.items] == ["juanma"]
    assert "Especialidad específica compatible" in result.items[0].match_reasons


class PublicCoachDatabase:
    ready = True

    def __init__(self) -> None:
        self.selects: list[tuple[str, str, dict]] = []

    async def select(self, table: str, select: str = "*", **filters):
        self.selects.append((table, select, filters))
        if table == "categories":
            return [
                {"id": "parent-fitness", "slug": "fitness", "parent_id": None},
                {"id": "child-strength", "slug": "strength", "parent_id": "parent-fitness"},
            ]
        if table == "coach_profiles":
            return [{
                "user_id": "coach-1",
                "headline": "Fuerza para principiantes",
                "bio": "Entrenamiento progresivo y adaptado.",
                "city": "Madrid",
                "mode": "hibrido",
                "verification_status": "verified",
                "responds_now": False,
                "rating": 4.8,
                "review_count": 12,
                "languages": ["es"],
                "profiles": {"display_name": "Marta Entrenadora", "avatar_url": None},
                "coach_services": [{
                    "id": "service-1",
                    "name": "Fuerza inicial",
                    "price_cents": 3000,
                    "active": True,
                    "categories": {"id": "child-strength", "slug": "strength", "parent_id": "parent-fitness"},
                }],
            }]
        return []


def test_remote_coach_uses_parent_category_and_only_verified_profiles(monkeypatch) -> None:
    database = PublicCoachDatabase()
    monkeypatch.setattr(main_module, "db", database)

    rows = asyncio.run(main_module.remote_coaches())

    assert rows[0].category == "fitness"
    coach_query = next(item for item in database.selects if item[0] == "coach_profiles")
    assert coach_query[2]["verification_status"] == "eq.verified"
    assert "stripe_account_id" not in coach_query[1]
    assert "matching_metrics_for_coach(" in coach_query[1]
    assert not coach_query[1].startswith("*")


def test_matching_selects_one_offer_that_meets_the_filters(monkeypatch) -> None:
    class TrainingDatabase(PublicCoachDatabase):
        async def select(self, table: str, select: str = "*", **filters):
            rows = await super().select(table, select, **filters)
            if table == "coach_profiles":
                service = rows[0]["coach_services"][0]
                rows[0]["headline"] = "También enseño boxeo"
                rows[0]["coach_services"] = [
                    {**service, "id": "strength", "name": "Fuerza inicial", "mode": "presencial", "price_cents": 2000},
                    {**service, "id": "boxing-studio", "name": "Boxeo presencial", "mode": "presencial", "price_cents": 4000},
                    {**service, "id": "boxing-online", "name": "Bono de boxeo", "mode": "online",
                     "price_cents": 10000, "package_size": 4, "offer_type": "flex_pack"},
                    {**service, "id": "boxing-inactive", "name": "Boxeo antiguo", "mode": "presencial", "price_cents": 1500, "active": False},
                ]
            return rows

    monkeypatch.setattr(main_module, "db", TrainingDatabase())
    query = {"category": "fitness", "subcategory": "Boxeo", "max_price": 30}
    online = client.post("/api/v1/matching/search", json={**query, "mode": "online"}).json()

    assert online["relaxed_filter"] is None
    assert len(online["items"]) == 1
    assert online["items"][0]["training"]["id"] == "boxing-online"
    assert online["items"][0]["training"]["price_cents"] == 10000
    assert online["items"][0]["training"]["package_size"] == 4
    assert online["items"][0]["price_from"] == 25

    studio = client.post("/api/v1/matching/search", json={**query, "mode": "presencial", "max_price": 45}).json()
    assert studio["relaxed_filter"] is None
    assert len(studio["items"]) == 1
    assert studio["items"][0]["training"]["id"] == "boxing-studio"
    assert studio["items"][0]["price_from"] == 40

    incompatible = client.post(
        "/api/v1/matching/search", json={**query, "mode": "presencial", "languages": ["en"]},
    ).json()
    assert incompatible == {"items": [], "relaxed_filter": None}


@pytest.mark.parametrize(("stored_language", "requested_language"), [(" Español ", "es"), ("Inglés", "en"), ("en", "English")])
def test_matching_accepts_language_names_and_codes(monkeypatch, stored_language: str, requested_language: str) -> None:
    class LanguageDatabase(PublicCoachDatabase):
        async def select(self, table: str, select: str = "*", **filters):
            rows = await super().select(table, select, **filters)
            if table == "coach_profiles":
                rows[0]["languages"] = [stored_language]
            return rows

    monkeypatch.setattr(main_module, "db", LanguageDatabase())
    response = client.post("/api/v1/matching/search", json={"category": "fitness", "languages": [requested_language]})

    assert response.status_code == 200
    assert response.json()["items"][0]["training"]["id"] == "service-1"
    assert "Habla tu idioma" in response.json()["items"][0]["match_reasons"]


def test_remote_database_errors_are_not_replaced_with_demo_coaches(monkeypatch) -> None:
    class BrokenRemoteDatabase:
        ready = True

        async def select(self, table: str, select: str = "*", **filters):
            raise HTTPException(400, "remote schema error")

    monkeypatch.setattr(main_module, "db", BrokenRemoteDatabase())

    with pytest.raises(HTTPException, match="remote schema error"):
        asyncio.run(main_module.remote_coaches())


def test_public_coach_detail_uses_safe_projection(monkeypatch) -> None:
    database = PublicCoachDatabase()
    monkeypatch.setattr(main_module, "db", database)

    row = asyncio.run(main_module.coach_detail("coach-1"))

    assert row["user_id"] == "coach-1"
    assert "video_path" not in row
    assert "video_status" not in row
    assert row["social_links"] == {}
    coach_query = next(item for item in database.selects if item[0] == "coach_profiles")
    assert coach_query[1] == f"{main_module.PUBLIC_COACH_SELECT},social_links,video_path,video_status"
    assert coach_query[2]["verification_status"] == "eq.verified"


def test_public_coach_detail_exposes_only_an_approved_signed_video(monkeypatch) -> None:
    database = PublicCoachDatabase()
    original_select = database.select

    async def select(table: str, select: str = "*", **filters):
        rows = await original_select(table, select, **filters)
        if table == "coach_profiles" and rows:
            rows[0]["video_path"] = "coach-1/presentation.mp4"
            rows[0]["video_status"] = "approved"
        return rows

    async def signed_url(bucket: str, path: str, expires_in: int = 300):
        assert (bucket, path, expires_in) == ("coach-videos", "coach-1/presentation.mp4", 3600)
        return "https://storage.example/signed-video"

    database.select = select
    monkeypatch.setattr(main_module, "db", database)
    monkeypatch.setattr(main_module, "storage_signed_url", signed_url)

    row = asyncio.run(main_module.coach_detail("coach-1"))

    assert row["presentation_video_url"] == "https://storage.example/signed-video"
    assert "video_path" not in row
    assert "video_status" not in row


def test_account_profile_returns_email_and_keeps_coach_city_in_sync(monkeypatch) -> None:
    class ProfileDatabase:
        ready = False

        def __init__(self) -> None:
            self.updates: list[tuple[str, dict, dict]] = []

        async def select(self, table: str, select: str = "*", **filters):
            assert table == "admin_permissions" and filters["user_id"] == "eq.coach-1"
            return [{"user_id": "coach-1"}]

        async def update(self, table: str, payload: dict, **filters):
            self.updates.append((table, payload, filters))
            if table == "profiles":
                return [{"id": "coach-1", "role": "coach", **payload}]
            return [payload]

    database = ProfileDatabase()
    monkeypatch.setattr(main_module, "db", database)
    payload = main_module.ProfileUpdateRequest(display_name="Marta", city="Sevilla")

    row = asyncio.run(main_module.update_me(payload, AuthUser(id="coach-1", email="marta@example.com")))

    assert row["admin_enabled"] is True
    assert row["email"] == "marta@example.com"
    assert row["city"] == "Sevilla"
    assert database.updates[0][0] == "profiles"
    assert database.updates[1][0] == "coach_profiles"
    assert database.updates[1][1]["city"] == "Sevilla"


def test_coach_calendar_is_scoped_to_owner_and_range(monkeypatch) -> None:
    class CalendarDatabase:
        def __init__(self) -> None:
            self.calls: list[tuple[str, dict]] = []

        async def select(self, table: str, select: str = "*", **filters):
            self.calls.append((table, filters))
            return []

    database = CalendarDatabase()
    monkeypatch.setattr(main_module, "db", database)
    date_from = datetime(2026, 7, 27, tzinfo=timezone.utc)
    date_to = date_from + timedelta(days=7)

    result = asyncio.run(main_module.coach_calendar(date_from, date_to, AuthUser(id="coach-1")))

    assert result == {"bookings": [], "exceptions": [], "group_sessions": []}
    assert all(filters["coach_id"] == "eq.coach-1" for _, filters in database.calls)
    assert database.calls[0][1]["starts_at"].startswith("lt.2026-08-03")


def test_coach_can_save_different_hours_for_each_weekday(monkeypatch) -> None:
    class AvailabilityDatabase:
        def __init__(self) -> None:
            self.rows: list[dict] = []

        async def request(self, method: str, table: str, **kwargs):
            assert (method, table) == ("DELETE", "availability_rules")
            return []

        async def insert(self, table: str, payload: dict):
            assert table == "availability_rules"
            self.rows.append(payload)
            return payload

    database = AvailabilityDatabase()
    monkeypatch.setattr(main_module, "db", database)
    rules = [
        main_module.AvailabilityRuleRequest(weekday=0, starts_at="07:00", ends_at="11:00"),
        main_module.AvailabilityRuleRequest(weekday=4, starts_at="16:00", ends_at="20:30"),
    ]

    asyncio.run(main_module.replace_availability(rules, AuthUser(id="coach-1")))

    assert [(row["weekday"], row["starts_at"], row["ends_at"]) for row in database.rows] == [
        (0, "07:00", "11:00"),
        (4, "16:00", "20:30"),
    ]


def test_coach_can_add_one_off_availability(monkeypatch) -> None:
    class ExceptionDatabase:
        async def insert(self, table: str, payload: dict):
            assert table == "availability_exceptions"
            return payload

    monkeypatch.setattr(main_module, "db", ExceptionDatabase())
    payload = main_module.AvailabilityExceptionRequest(
        starts_at=datetime(2026, 8, 30, 9, tzinfo=timezone.utc),
        ends_at=datetime(2026, 8, 30, 12, tzinfo=timezone.utc),
        available=True,
        label="Clase especial",
    )

    row = asyncio.run(main_module.create_availability_exception(payload, AuthUser(id="coach-1")))

    assert row["available"] is True
    assert row["coach_id"] == "coach-1"


def test_credential_upload_preserves_a_conflict_returned_by_the_database(monkeypatch) -> None:
    class SuspendedDatabase:
        async def rpc(self, function: str, payload: dict):
            assert function == "register_coach_credential"
            raise HTTPException(409, "El equipo de CoachConnect debe revisar un perfil suspendido")

    monkeypatch.setattr(main_module, "db", SuspendedDatabase())
    payload = main_module.CredentialCreateRequest(title="Título", storage_path="coach-1/title.pdf")

    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.record_credential(payload, AuthUser(id="coach-1")))

    assert error.value.status_code == 409


def test_new_credential_is_submitted_through_one_transaction(monkeypatch) -> None:
    class CredentialDatabase:
        async def rpc(self, function: str, payload: dict):
            assert function == "register_coach_credential"
            assert payload == {
                "coach_id": "coach-1", "document_title": "Nuevo título",
                "document_kind": "qualification", "object_path": "coach-1/new.pdf",
            }
            return {"id": "credential-2", "title": payload["document_title"]}

    monkeypatch.setattr(main_module, "db", CredentialDatabase())
    row = asyncio.run(main_module.record_credential(
        main_module.CredentialCreateRequest(title="Nuevo título", storage_path="coach-1/new.pdf"),
        AuthUser(id="coach-1"),
    ))

    assert row["title"] == "Nuevo título"


def test_admin_routes_are_omitted_from_openapi_and_require_a_permission(monkeypatch) -> None:
    class NoPermission:
        async def select(self, table: str, select: str = "*", **filters):
            assert table == "admin_permissions"
            return []

    monkeypatch.setattr(main_module, "db", NoPermission())
    assert not any(path.startswith("/api/v1/admin/") for path in main_module.app.openapi()["paths"])
    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.admin_validation_queue(25, 0, AuthUser(id="coach-1")))
    assert error.value.status_code == 403


def test_only_owner_and_maximum_admins_can_manage_administrators(monkeypatch) -> None:
    class PermissionDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            assert table == "admin_permissions"
            return [{
                "user_id": filters["user_id"][3:], "is_owner": filters["user_id"] == "eq.owner-1",
                "is_maximum": filters["user_id"] == "eq.maximum-1",
            }]

        async def rpc(self, function: str, payload: dict):
            assert function == "set_admin_level"
            assert payload["actor_id"] in {"owner-1", "maximum-1"}
            assert payload["maximum"] is True
            return {"id": payload["target_id"], "admin_enabled": payload["enabled"], "admin_maximum": payload["maximum"]}

    monkeypatch.setattr(main_module, "db", PermissionDatabase())
    target = main_module.UUID("00000000-0000-4000-8000-000000000022")
    request = main_module.AdminPermissionRequest(enabled=True, maximum=True)
    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.admin_user_permission(target, request, AuthUser(id="admin-1")))
    assert error.value.status_code == 403
    for actor in ("owner-1", "maximum-1"):
        assert asyncio.run(main_module.admin_user_permission(target, request, AuthUser(id=actor))) == {
            "id": str(target), "admin_enabled": True, "admin_maximum": True,
        }


def test_admin_creates_a_subcategory_under_an_active_root(monkeypatch) -> None:
    parent_id = "00000000-0000-4000-8000-000000000022"

    class CatalogDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin-1"}]
            assert filters == {"id": f"eq.{parent_id}", "parent_id": "is.null", "active": "eq.true"}
            return [{"id": parent_id}]

        async def insert(self, table: str, payload: dict):
            if table == "categories":
                assert payload["parent_id"] == parent_id
            return {"id": "category-1", **payload}

    monkeypatch.setattr(main_module, "db", CatalogDatabase())
    row = asyncio.run(main_module.admin_create_category(
        main_module.CategoryWriteRequest(slug="jiu-jitsu", name_es="Jiu-jitsu", name_en="Jiu-jitsu", parent_id=parent_id, sort_order=20),
        AuthUser(id="admin-1"),
    ))
    assert row["sort_order"] == 20
    assert row["parent_id"] == parent_id


def test_root_category_accepts_icon_key_and_public_catalog_returns_it(monkeypatch) -> None:
    class CatalogDatabase:
        ready = True

        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin-1"}]
            return [
                {"id": "cat-1", "slug": "escalada", "name_es": "Escalada", "name_en": "Climbing", "parent_id": None, "icon_key": "climbing", "image_path": None, "image_hidden": False},
                {"id": "cat-2", "slug": "bulder", "name_es": "Búlder", "name_en": "Bouldering", "parent_id": "cat-1", "icon_key": "climbing", "image_path": None, "image_hidden": False},
            ]

        async def insert(self, table: str, payload: dict):
            if table == "categories":
                assert payload["parent_id"] is None
                assert payload["icon_key"] == "climbing"
            return {"id": "cat-1", **payload}

    monkeypatch.setattr(main_module, "db", CatalogDatabase())
    created = asyncio.run(main_module.admin_create_category(
        main_module.CategoryWriteRequest(slug="escalada", name_es="Escalada", name_en="Climbing", parent_id=None, sort_order=90, icon_key="climbing"),
        AuthUser(id="admin-1"),
    ))
    assert created["icon_key"] == "climbing"
    catalog = asyncio.run(main_module.list_categories())
    assert catalog[0].icon_key == "climbing"
    assert catalog[0].subcategory_icons == ["climbing"]


def test_admin_restores_a_category_without_overwriting_its_fields(monkeypatch) -> None:
    class CatalogDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin-1"}]
            return [{"parent_id": None, "active": False}]

        async def update(self, table: str, payload: dict, **filters):
            assert table == "categories" and payload == {"active": True}
            return [{"name_es": "Artes marciales", **payload}]

        async def insert(self, table: str, payload: dict):
            assert table == "audit_logs" and payload["action"] == "category.restored"

    monkeypatch.setattr(main_module, "db", CatalogDatabase())
    category_id = main_module.UUID("00000000-0000-4000-8000-000000000022")
    row = asyncio.run(main_module.admin_restore_category(category_id, AuthUser(id="admin-1")))
    assert row == {"name_es": "Artes marciales", "active": True, "image_url": None}


def test_admin_credentials_include_coach_identity_and_only_pending_items(monkeypatch) -> None:
    class AdminDatabase:
        def __init__(self) -> None:
            self.credential_filters = {}

        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin-1"}]
            if table == "credential_documents":
                self.credential_filters = filters
                return [{"id": "doc-1", "coach_id": "coach-1", "title": "Técnico deportivo"}]
            if table == "profiles":
                return [{"id": "coach-1", "display_name": "Marta Entrenadora"}]
            return []

    database = AdminDatabase()
    monkeypatch.setattr(main_module, "db", database)

    rows = asyncio.run(main_module.admin_credentials(AuthUser(id="admin-1")))

    assert database.credential_filters["status"] == "eq.pending"
    assert rows[0]["profile"]["display_name"] == "Marta Entrenadora"


def test_admin_user_directory_combines_auth_access_and_coach_validity(monkeypatch) -> None:
    class AdminDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin-1"}, {"user_id": "coach-1", "is_owner": True}] if not filters else [{"user_id": "admin-1"}]
            if table == "profiles":
                return [{"id": "coach-1", "display_name": "Marta", "role": "coach", "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"}]
            if table == "coach_profiles":
                return [{"user_id": "coach-1", "verification_status": "verified", "verification_note": None}]
            return []

    async def auth_users():
        return [{"id": "coach-1", "email": "marta@example.com", "banned_until": "2126-01-01T00:00:00Z"}]

    monkeypatch.setattr(main_module, "db", AdminDatabase())
    monkeypatch.setattr(main_module, "auth_admin_list_users", auth_users)

    rows = asyncio.run(main_module.admin_users(AuthUser(id="admin-1")))

    assert rows[0]["email"] == "marta@example.com"
    assert rows[0]["role"] == "coach" and rows[0]["admin_enabled"] is True
    assert rows[0]["admin_owner"] is True
    assert rows[0]["access_enabled"] is False
    assert rows[0]["coach"]["verification_status"] == "verified"


def test_credential_status_returns_latest_document_and_video_state(monkeypatch) -> None:
    class CredentialDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            if table == "coach_profiles":
                return [{
                    "verification_status": "credentials_submitted",
                    "verification_note": None,
                    "video_path": "coach-1/video.mp4",
                    "video_status": "pending",
                    "video_review_note": None,
                    "updated_at": "2026-07-30T10:00:00Z",
                }]
            assert filters["order"] == "created_at.desc"
            assert filters["limit"] == "1"
            return [{"id": "doc-2", "title": "Título actualizado", "status": "pending"}]

    monkeypatch.setattr(main_module, "db", CredentialDatabase())

    row = asyncio.run(main_module.credential_status(AuthUser(id="coach-1")))

    assert row["video_status"] == "pending"
    assert row["credential"]["title"] == "Título actualizado"


def test_admin_can_revoke_user_access_but_not_their_own(monkeypatch) -> None:
    class AdminDatabase:
        def __init__(self) -> None:
            self.audit: list[dict] = []

        async def select(self, table: str, select: str = "*", **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin-1"}] if filters["user_id"] == "eq.admin-1" else []
            return [{"id": "coach-1"}]

        async def insert(self, table: str, payload: dict):
            self.audit.append(payload)
            return payload

    changes: list[tuple[str, bool]] = []

    async def set_access(user_id: str, enabled: bool):
        changes.append((user_id, enabled))
        return {"id": user_id}

    database = AdminDatabase()
    monkeypatch.setattr(main_module, "db", database)
    monkeypatch.setattr(main_module, "auth_admin_set_user_access", set_access)

    row = asyncio.run(main_module.admin_user_access(
        "coach-1",
        main_module.UserAccessRequest(enabled=False),
        AuthUser(id="admin-1"),
    ))

    assert row == {"id": "coach-1", "access_enabled": False}
    assert changes == [("coach-1", False)]
    assert database.audit[0]["action"] == "user.access.revoked"

    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.admin_user_access(
            "admin-1",
            main_module.UserAccessRequest(enabled=False),
            AuthUser(id="admin-1"),
        ))
    assert error.value.status_code == 409


def test_protected_routes_require_a_bearer_token() -> None:
    response = client.get("/api/v1/me")
    assert response.status_code == 401


def test_checkout_keeps_local_auth_origin() -> None:
    request = Request({
        "type": "http",
        "method": "POST",
        "path": "/api/v1/checkout",
        "headers": [(b"origin", b"http://127.0.0.1:5173")],
    })

    assert main_module.frontend_url_for_request(request) == "http://127.0.0.1:5173"


def test_local_frontend_origins_accept_both_loopback_hosts_on_the_configured_port() -> None:
    origins = main_module.local_frontend_origins("http://localhost:5175")
    assert {"http://localhost:5175", "http://127.0.0.1:5175"} <= origins
    assert "http://127.0.0.1:5176" not in origins

    remote_origins = main_module.local_frontend_origins("https://coachconnect.example:5175")
    assert "http://localhost:5175" not in remote_origins


def test_checkout_rejects_untrusted_return_origin() -> None:
    request = Request({
        "type": "http",
        "method": "POST",
        "path": "/api/v1/checkout",
        "headers": [(b"origin", b"https://attacker.example")],
    })

    assert main_module.frontend_url_for_request(request) == main_module.settings.frontend_url.rstrip("/")


def test_stripe_account_is_only_ready_when_charges_and_payouts_are_enabled(monkeypatch) -> None:
    monkeypatch.setattr(services_module.settings, "stripe_secret_key", "sk_test_example")
    monkeypatch.setattr(
        services_module.stripe.Account,
        "retrieve",
        lambda _: {
            "details_submitted": False,
            "charges_enabled": False,
            "payouts_enabled": False,
            "requirements": {"currently_due": ["external_account", "individual.id_number"]},
        },
    )

    state = services_module.stripe_account_status("acct_pending")

    assert state == {"status": "pending", "ready": False, "requirements_due": 2}


def test_supabase_admin_authenticates_database_calls_as_service_role(monkeypatch) -> None:
    monkeypatch.setattr(services_module.settings, "supabase_url", "http://127.0.0.1:54321")
    monkeypatch.setattr(services_module.settings, "supabase_secret_key", "service-role-test-key")

    database = services_module.SupabaseAdmin()

    assert database.headers["apikey"] == "service-role-test-key"
    assert database.headers["Authorization"] == "Bearer service-role-test-key"


def test_supabase_admin_surfaces_postgrest_multiple_choice_as_an_error(monkeypatch) -> None:
    monkeypatch.setattr(services_module.settings, "demo_mode", False)
    monkeypatch.setattr(services_module.settings, "supabase_url", "http://127.0.0.1:54321")
    monkeypatch.setattr(services_module.settings, "supabase_secret_key", "service-role-test-key")

    class MultipleChoiceResponse:
        status_code = 300
        content = b'{"message":"Could not embed because more than one relationship was found"}'
        text = content.decode()

        def json(self):
            return {"message": "Could not embed because more than one relationship was found"}

    class FakeClient:
        is_closed = False

        async def request(self, *args, **kwargs):
            return MultipleChoiceResponse()

    database = services_module.SupabaseAdmin()
    database._client = FakeClient()

    with pytest.raises(HTTPException) as error:
        asyncio.run(database.select("bookings", select="*,profiles(display_name)"))

    assert error.value.status_code == 502
    assert "more than one relationship" in error.value.detail


def test_integrations_does_not_treat_a_saved_stripe_id_as_connected(monkeypatch) -> None:
    class IntegrationDatabase:
        async def select(self, table: str, select: str = "*", **filters):
            if table == "coach_profiles":
                return [{"stripe_account_id": "acct_pending", "custom_video_url": None}]
            return []

    monkeypatch.setattr(main_module, "db", IntegrationDatabase())
    monkeypatch.setattr(
        main_module,
        "stripe_account_status",
        lambda _: {"status": "pending", "ready": False, "requirements_due": 17},
    )

    result = asyncio.run(main_module.coach_integrations(AuthUser(id="coach-1")))

    assert result["stripe"] is False
    assert result["stripe_status"] == "pending"
    assert result["stripe_requirements_due"] == 17


def test_zoom_oauth_rejects_a_localhost_callback(monkeypatch) -> None:
    monkeypatch.setattr(services_module.settings, "zoom_client_id", "zoom-client")
    monkeypatch.setattr(services_module.settings, "zoom_client_secret", "zoom-secret")
    monkeypatch.setattr(
        services_module.settings,
        "zoom_redirect_uri",
        "http://localhost:8000/api/v1/integrations/zoom/callback",
    )
    monkeypatch.setattr(services_module, "signed_oauth_state", lambda _: "signed-state")

    with pytest.raises(HTTPException) as error:
        services_module.oauth_url("zoom", "coach-1")

    assert error.value.status_code == 503
    assert "HTTPS no-localhost" in error.value.detail


class ChatDatabase:
    def __init__(self, *, has_existing_message: bool = False) -> None:
        self.has_existing_message = has_existing_message
        self.inserted: list[tuple[str, dict]] = []

    async def select(self, table: str, select: str = "*", **filters):
        if table == "conversations":
            return [{"id": "conversation-1", "consumer_id": "consumer-1", "coach_id": "coach-1", "last_message_at": "2026-07-27T12:00:00Z"}]
        if table == "blocked_users":
            return []
        if table == "messages":
            return [{"id": "older-message"}] if self.has_existing_message else []
        if table == "profiles":
            if select == "display_name":
                return [{"display_name": "Lucía Prueba"}]
            return [
                {"id": "consumer-1", "display_name": "Lucía Prueba"},
                {"id": "coach-1", "display_name": "Marta Entrenadora"},
            ]
        return []

    async def insert(self, table: str, payload: dict):
        self.inserted.append((table, payload))
        return {
            "id": "message-1",
            **payload,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }

    async def update(self, table: str, payload: dict, **filters):
        return [{"id": filters.get("id", "row"), **payload}]


def test_conversations_resolve_both_participant_profiles(monkeypatch) -> None:
    database = ChatDatabase()
    monkeypatch.setattr(main_module, "db", database)

    rows = asyncio.run(main_module.conversations(AuthUser(id="consumer-1", email="consumer@example.com")))

    assert rows[0]["consumer"]["display_name"] == "Lucía Prueba"
    assert rows[0]["coach"]["display_name"] == "Marta Entrenadora"


def test_first_message_is_persisted_before_new_conversation_notification(monkeypatch) -> None:
    database = ChatDatabase()
    notifications: list[tuple] = []
    monkeypatch.setattr(main_module, "db", database)

    async def capture_notification(*args):
        notifications.append(args)

    monkeypatch.setattr(main_module, "notify_user", capture_notification)

    async def send_and_deliver():
        background = BackgroundTasks()
        row = await main_module.send_message(
            "conversation-1",
            MessageCreateRequest(body="Hola Marta"),
            background,
            AuthUser(id="consumer-1", email="consumer@example.com"),
        )
        assert notifications == []
        await background()
        return row

    row = asyncio.run(send_and_deliver())

    assert row["body"] == "Hola Marta"
    assert database.inserted[0][0] == "messages"
    assert notifications[0][1:4] == ("conversation_started", "Nueva conversación", "Lucía Prueba: Hola Marta")


def test_notification_failure_does_not_turn_saved_message_into_failed_send(monkeypatch) -> None:
    database = ChatDatabase(has_existing_message=True)
    monkeypatch.setattr(main_module, "db", database)

    async def failed_notification(*_args):
        raise HTTPException(503, "Proveedor de correo no disponible")

    monkeypatch.setattr(main_module, "notify_user", failed_notification)

    async def send_and_deliver():
        background = BackgroundTasks()
        row = await main_module.send_message(
            "conversation-1",
            MessageCreateRequest(body="Segundo mensaje"),
            background,
            AuthUser(id="coach-1", email="coach@example.com"),
        )
        await background()
        return row

    row = asyncio.run(send_and_deliver())

    assert row["id"] == "message-1"
    assert len([entry for entry in database.inserted if entry[0] == "messages"]) == 1


def test_messages_returns_latest_page_in_chronological_order(monkeypatch) -> None:
    class MessageDatabase(ChatDatabase):
        async def select(self, table: str, select: str = "*", **filters):
            if table == "messages":
                assert filters["order"] == "created_at.desc"
                assert filters["limit"] == "200"
                return [{"id": "newest"}, {"id": "older"}]
            return await super().select(table, select, **filters)

    monkeypatch.setattr(main_module, "db", MessageDatabase())

    rows = asyncio.run(main_module.messages(
        "conversation-1",
        AuthUser(id="consumer-1", email="consumer@example.com"),
    ))

    assert [row["id"] for row in rows] == ["older", "newest"]


def test_conversation_report_infers_the_other_participant(monkeypatch) -> None:
    database = ChatDatabase()
    monkeypatch.setattr(main_module, "db", database)

    row = asyncio.run(main_module.create_report(
        ReportCreateRequest(
            conversation_id="conversation-1",
            reason="Comportamiento abusivo",
            details="Ha insistido después de pedirle que parase.",
        ),
        AuthUser(id="consumer-1", email="consumer@example.com"),
    ))

    assert row["reported_user_id"] == "coach-1"
    assert database.inserted[-1][0] == "reports"
    assert database.inserted[-1][1]["reporter_id"] == "consumer-1"


def test_active_messaging_sanction_prevents_sending(monkeypatch) -> None:
    class SanctionedChatDatabase(ChatDatabase):
        async def select(self, table: str, select: str = "*", **filters):
            if table == "moderation_sanctions":
                return [{
                    "id": "sanction-1", "kind": "messaging",
                    "expires_at": (datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
                }]
            return await super().select(table, select, **filters)

    database = SanctionedChatDatabase()
    monkeypatch.setattr(main_module, "db", database)

    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.send_message(
            "conversation-1",
            MessageCreateRequest(body="Este mensaje no debe guardarse"),
            BackgroundTasks(),
            AuthUser(id="consumer-1", email="consumer@example.com"),
        ))

    assert error.value.status_code == 403
    assert "mensajería" in error.value.detail
    assert database.inserted == []


class CancellationDatabase:
    ready = False

    def __init__(self, starts_at: datetime) -> None:
        self.starts_at = starts_at
        self.updates: list[tuple[str, dict, dict]] = []

    async def select(self, table: str, select: str = "*", **filters):
        if table == "bookings":
            return [{
                "id": "booking-1", "consumer_id": "consumer-1", "coach_id": "coach-1",
                "status": "confirmed", "starts_at": self.starts_at.isoformat(), "amount_cents": 4000,
                "stripe_payment_intent_id": None,
            }]
        return []

    async def update(self, table: str, payload: dict, **filters):
        self.updates.append((table, payload, filters))
        return [{"id": filters.get("id", "row"), **payload}]

    async def insert(self, table: str, payload: dict):
        return {"id": "cancellation-1", **payload}


def test_client_cannot_cancel_inside_24_hour_window(monkeypatch) -> None:
    database = CancellationDatabase(datetime.now(timezone.utc) + timedelta(hours=23))
    monkeypatch.setattr(main_module, "db", database)

    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.cancel_booking(
            "booking-1", CancellationRequest(reason="Cambio de planes"), AuthUser(id="consumer-1"),
        ))

    assert error.value.status_code == 409
    assert database.updates == []


def test_coach_cannot_cancel_inside_24_hour_window(monkeypatch) -> None:
    database = CancellationDatabase(datetime.now(timezone.utc) + timedelta(hours=2))
    monkeypatch.setattr(main_module, "db", database)

    with pytest.raises(HTTPException) as error:
        asyncio.run(main_module.cancel_booking(
            "booking-1", CancellationRequest(reason="Emergencia"), AuthUser(id="coach-1"),
        ))

    assert error.value.status_code == 409
    assert "ambas partes" in error.value.detail
    assert database.updates == []


def test_bilateral_reviews_stay_hidden_until_both_parties_submit(monkeypatch) -> None:
    class ReviewDatabase:
        ready = False

        def __init__(self) -> None:
            self.reviews = [{"id": "review-client", "author_id": "consumer-1"}]
            self.revealed = False

        async def select(self, table: str, select: str = "*", **filters):
            if table == "bookings":
                return [{
                    "id": "booking-1", "consumer_id": "consumer-1", "coach_id": "coach-1",
                    "status": "completed", "outcome_status": "attended", "ends_at": datetime.now(timezone.utc).isoformat(),
                    "outcome_finalized_at": datetime.now(timezone.utc).isoformat(),
                }]
            if table == "reviews":
                return self.reviews
            return []

        async def upsert(self, table: str, payload: dict, _conflict: str):
            row = {"id": "review-coach", **payload}
            self.reviews.append(row)
            return row

        async def update(self, table: str, payload: dict, **filters):
            self.revealed = bool(payload.get("revealed_at"))
            return self.reviews

    database = ReviewDatabase()
    monkeypatch.setattr(main_module, "db", database)
    payload = ReviewCreateRequest(
        rating=5, comment="Cliente comprometido", punctuality=5, communication=5, respect=5, commitment=5,
    )

    result = asyncio.run(main_module.create_review("booking-1", payload, AuthUser(id="coach-1")))

    assert result["target_role"] == "consumer"
    assert result["subject_id"] == "consumer-1"
    assert database.revealed is True
    assert result["revealed_at"] is not None


def test_user_can_review_after_confirming_own_attendance(monkeypatch) -> None:
    class AttendanceReviewDatabase:
        ready = False

        async def select(self, table: str, select: str = "*", **filters):
            if table == "bookings":
                return [{
                    "id": "booking-1", "consumer_id": "consumer-1", "coach_id": "coach-1",
                    "status": "completed", "outcome_status": None,
                    "ends_at": datetime.now(timezone.utc).isoformat(), "outcome_finalized_at": None,
                }]
            if table == "session_reports":
                return [{"author_id": "consumer-1", "outcome": "attended"}]
            if table == "reviews":
                return [{"id": "review-1", "author_id": "consumer-1"}]
            return []

        async def upsert(self, table: str, payload: dict, _conflict: str):
            return {"id": "review-1", **payload}

    monkeypatch.setattr(main_module, "db", AttendanceReviewDatabase())
    payload = ReviewCreateRequest(
        rating=5, comment="Buena sesión", punctuality=5, communication=5, respect=5,
        quality=5, personalization=5, safety=5,
    )

    result = asyncio.run(main_module.create_review("booking-1", payload, AuthUser(id="consumer-1")))

    assert result["target_role"] == "coach"


@pytest.mark.parametrize("kind", ["problem", "suggestion"])
def test_product_feedback_uses_registered_account_and_enforces_cooldown(monkeypatch, kind) -> None:
    submissions = []

    class FeedbackDatabase:
        async def rpc(self, function, data):
            assert function == "submit_account_feedback"
            submissions.append(data)
            return {"received": True} if len(submissions) == 1 else {"retry_after": 79}

    async def authenticate(authorization):
        if authorization == "Bearer registered":
            return AuthUser(id="registered-user", email="owner@example.com")
        if authorization == "Bearer anonymous":
            return AuthUser(id="anonymous-user", is_anonymous=True)
        raise HTTPException(401, "Inicia sesión para continuar")

    monkeypatch.setattr(main_module, "db", FeedbackDatabase())
    monkeypatch.setattr(main_module, "current_user", authenticate)
    payload = {"submission_id": "509642b0-6ea4-4c64-ac0d-db2ab93e351e", "message": "Mensaje de prueba",
               "kind": kind, "contact_email": "other@example.com"}
    endpoint = "/api/v1/product-feedback"
    assert client.post(endpoint, json=payload).status_code == 401
    assert client.post(endpoint, json=payload, headers={"Authorization": "Bearer anonymous"}).status_code == 401
    headers = {"Authorization": "Bearer registered"}
    assert client.post(endpoint, json=payload, headers=headers).status_code == 200
    assert len(submissions) == 1
    assert submissions[0]["p_author"] == "registered-user"
    assert submissions[0]["p_email"] == "owner@example.com"
    payload["submission_id"] = "509642b0-6ea4-4c64-ac0d-db2ab93e351f"
    limited = client.post(endpoint, json=payload, headers=headers)
    assert limited.status_code == 429
    assert limited.headers["Retry-After"] == "79"


def test_feedback_reply_and_report_archive_preserve_private_notes(monkeypatch):
    from app.schemas import AdminReportUpdateRequest, FeedbackReplyRequest, FeedbackSettings

    class AdminDatabase:
        async def update(self, table, data, **conditions):
            if table == "product_feedback":
                assert conditions == {"id": "eq.4", "author_id": "not.is.null", "reply": "is.null"}
                assert data["replied_by"] == "admin"
            if table == "reports":
                assert set(data) == {"archived_at"}
            return [data]

        async def insert(self, table, data):
            assert table == "audit_logs"

    async def check_admin(user_id):
        if user_id != "admin":
            raise HTTPException(403, "Sin permiso")

    monkeypatch.setattr(main_module, "db", AdminDatabase())
    monkeypatch.setattr(main_module, "assert_admin", check_admin)
    admin = AuthUser(id="admin")
    reply = FeedbackReplyRequest(reply="  Ya está solucionado. ")
    with pytest.raises(HTTPException) as denied:
        asyncio.run(main_module.reply_to_feedback(4, reply, AuthUser(id="other")))
    assert denied.value.status_code == 403
    assert asyncio.run(main_module.reply_to_feedback(4, reply, admin))["reply"] == "Ya está solucionado."
    assert asyncio.run(main_module.set_feedback_settings(FeedbackSettings(cooldown_minutes=45), admin)).cooldown_minutes == 45
    for status in ("archived", "restore"):
        result = asyncio.run(main_module.admin_resolve_report("case", AdminReportUpdateRequest(status=status), admin))
        assert bool(result["archived_at"]) == (status == "archived")


def test_message_retry_does_not_repeat_notifications(monkeypatch):
    class RetryDatabase(ChatDatabase):
        row = None

        async def request(self, method, table, **options):
            assert "ignore-duplicates" in options["prefer"]
            if self.row:
                return []
            self.row = await self.insert(table, options["json"])
            return [self.row]

        async def select(self, table, select="*", **filters):
            if table == "messages" and "id" in filters:
                return [self.row]
            return await super().select(table, select, **filters)

    database = RetryDatabase()
    monkeypatch.setattr(main_module, "db", database)
    message = MessageCreateRequest(body="Hola", client_id="509642b0-6ea4-4c64-ac0d-db2ab93e351e")
    user = AuthUser(id="consumer-1")
    first = asyncio.run(main_module.send_message("conversation-1", message, BackgroundTasks(), user))
    background = BackgroundTasks()
    assert asyncio.run(main_module.send_message("conversation-1", message, background, user)) == first
    assert not background.tasks
    assert len(database.inserted) == 1


def test_my_feedback_and_incidents_return_user_scoped_records(monkeypatch) -> None:
    class AccountRecordsDatabase:
        async def select(self, table, **params):
            if table == "reviews":
                assert params["author_id"] == "eq.user-1"
                return [{
                    "id": "rev-1",
                    "booking_id": "book-1",
                    "subject_id": "coach-1",
                    "target_role": "coach",
                    "rating": 5,
                    "comment": "Sesión muy clara",
                    "revealed_at": "2026-12-10T10:00:00Z",
                    "created_at": "2026-12-09T10:00:00Z",
                    "review_replies": [{"id": "rep-1", "body": "Gracias por venir", "created_at": "2026-12-10T12:00:00Z"}],
                }]
            if table == "product_feedback":
                assert params["author_id"] == "eq.user-1"
                assert "contact_email" not in params and "reply" in params["select"]
                return [{
                    "id": 42,
                    "kind": "suggestion",
                    "message": "Añadir filtro de horario",
                    "status": "reviewing",
                    "linked_poll_id": "poll-9",
                    "created_at": "2026-12-08T10:00:00Z",
                }]
            if table == "profiles":
                return [{"id": "coach-1", "display_name": "Carlos Entrenador"}]
            if table == "bookings":
                if params.get("status") == "eq.disputed":
                    return [{
                        "id": "book-2",
                        "consumer_id": "user-1",
                        "coach_id": "coach-1",
                        "status": "disputed",
                        "outcome_status": "coach_no_show",
                        "starts_at": "2026-12-11T18:00:00Z",
                        "coach_services": {"name": "Boxeo individual"},
                    }]
                return [{
                    "id": "book-1",
                    "consumer_id": "user-1",
                    "coach_id": "coach-1",
                    "status": "completed",
                    "outcome_status": "attended",
                    "starts_at": "2026-12-08T18:00:00Z",
                    "coach_services": {"name": "Fuerza funcional"},
                }]
            if table == "reports":
                assert params["reporter_id"] == "eq.user-1"
                return [{
                    "id": "rep-mod-1",
                    "reported_user_id": "coach-1",
                    "conversation_id": "conv-1",
                    "reason": "Contenido inapropiado",
                    "details": "Mensaje fuera de lugar",
                    "status": "reviewing",
                    "created_at": "2026-12-11T11:00:00Z",
                }]
            if table == "session_reports":
                assert params["author_id"] == "eq.user-1"
                return [{
                    "id": "srep-1",
                    "booking_id": "book-2",
                    "outcome": "coach_no_show",
                    "circumstances": ["late"],
                    "note": "No se conectó a la videollamada",
                    "created_at": "2026-12-11T19:00:00Z",
                }]
            return []

    monkeypatch.setattr(main_module, "db", AccountRecordsDatabase())
    main_module.app.dependency_overrides[main_module.current_user] = lambda: AuthUser(id="user-1", email="ana@example.com")
    try:
        feedback_resp = client.get("/api/v1/me/feedback")
        assert feedback_resp.status_code == 200
        feedback_data = feedback_resp.json()
        assert len(feedback_data["reviews"]) == 1
        assert feedback_data["reviews"][0]["subject_name"] == "Carlos Entrenador"
        assert feedback_data["reviews"][0]["service_name"] == "Fuerza funcional"
        assert feedback_data["reviews"][0]["reply"]["body"] == "Gracias por venir"
        assert feedback_data["product_feedback"][0]["linked_poll_id"] == "poll-9"

        incidents_resp = client.get("/api/v1/me/incidents")
        assert incidents_resp.status_code == 200
        incidents_data = incidents_resp.json()
        assert len(incidents_data["reports"]) == 1
        assert incidents_data["reports"][0]["reported_user_name"] == "Carlos Entrenador"
        assert len(incidents_data["session_incidents"]) == 1
        assert incidents_data["session_incidents"][0]["outcome"] == "coach_no_show"
        assert incidents_data["session_incidents"][0]["service_name"] == "Boxeo individual"
    finally:
        main_module.app.dependency_overrides.pop(main_module.current_user, None)


def test_custom_dates_close_entire_weeks_in_both_slots_and_checkout(monkeypatch):
    zone = ZoneInfo("Europe/Madrid")
    today = datetime.now(zone).date()
    first = today + timedelta(days=14 - today.weekday())
    last = first + timedelta(weeks=2)
    closed = first + timedelta(weeks=1)
    service = ServiceCreateRequest(
        category_id="fitness", name="Fuerza", mode="online", duration_minutes=60, price_cents=3000,
        booking_start_date=first, booking_end_date=last, excluded_weeks=[closed],
        available_weekdays=[0], available_start_time="10:00", available_end_time="11:00",
    ).model_dump(mode="json")

    class SlotsDatabase:
        async def select(self, table, **kwargs):
            if table == "coach_services":
                return [service]
            if table == "availability_rules":
                return [{"weekday": 0, "starts_at": "09:00", "ends_at": "12:00", "timezone": "Europe/Madrid"}]
            if table == "availability_exceptions":
                return [{"starts_at": f"{closed}T10:00:00+01:00", "ends_at": f"{closed}T11:00:00+01:00", "available": True}]
            return []

    monkeypatch.setattr(main_module, "db", SlotsDatabase())
    slots = asyncio.run(main_module.coach_slots("coach", "service", None))["items"]
    assert [datetime.fromisoformat(slot["starts_at"]).astimezone(zone).date() for slot in slots] == [first, last]
    start = datetime.combine(closed, datetime.min.time(), zone).replace(hour=10)
    with pytest.raises(HTTPException, match="fuera del periodo"):
        services_module.validate_booking_schedule(service, {}, [start])
    service["excluded_weeks"] = []
    services_module.validate_booking_schedule(service, {}, [start])
    assert len(asyncio.run(main_module.coach_slots("coach", "service", None))["items"]) >= 3


def test_radius_crosses_municipal_boundaries_but_never_relaxes_distance():
    from app.matching import rank_coaches
    from app.schemas import AreaPoint
    from app.seed import COACHES

    nearby = COACHES[0].model_copy(update={
        "city": "Torremolinos", "area": AreaPoint(latitude=36.65, longitude=-4.5), "languages": ["fr"],
    })
    other = nearby.model_copy(update={"id": "far", "city": "Málaga", "area": AreaPoint(latitude=36.8, longitude=-4.4)})
    missing = nearby.model_copy(update={"id": "unknown", "area": None})
    request = MatchRequest(category="fitness", mode="presencial", city="Málaga", languages=["Francés"],
                           near={"latitude": 36.66, "longitude": -4.5}, radius_km=2)
    result = rank_coaches([nearby, other, missing], request)
    assert [item.id for item in result.items] == [nearby.id]
    assert result.items[0].distance_km == 1.1
    assert rank_coaches([other], request).items == []


def test_training_attachment_requires_active_service_owned_by_conversation_coach(monkeypatch):
    service_id = "7dc8fe3b-634e-46a8-8466-7793624d2daa"

    class OfferDatabase(ChatDatabase):
        async def select(self, table, select="*", **filters):
            if table == "coach_services":
                assert filters["coach_id"] == "eq.coach-1" and filters["active"] == "eq.true"
                return [{"id": service_id, "name": "Boxeo"}] if filters["id"] == "eq." + service_id else []
            return await super().select(table, select, **filters)

    database = OfferDatabase()
    monkeypatch.setattr(main_module, "db", database)

    def send(user_id, training):
        return asyncio.run(main_module.send_message(
            "conversation-1", MessageCreateRequest(service_id=training, body="Otra oferta"),
            BackgroundTasks(), AuthUser(id=user_id),
        ))

    with pytest.raises(HTTPException) as error:
        send("consumer-1", service_id)
    assert error.value.status_code == 403
    with pytest.raises(HTTPException) as missing:
        send("coach-1", "5aeb59f4-f418-4128-be42-559892cbc761")
    assert missing.value.status_code == 404
    assert not database.inserted
    message = send("coach-1", service_id)
    assert message["body"] == "Boxeo" and message["service_id"] == service_id


def test_fixed_location_is_stored_separately_and_hidden_before_confirmation(monkeypatch):
    class LocationDatabase:
        async def select(self, table, **filters):
            if table == "coach_profiles":
                return [{"availability_rules": [{"weekday": 0}]}]
            assert table == "booking_private_locations"
            assert filters["booking_id"] == "in.(paid)"
            return [{"booking_id": "paid", **self.location}]

        async def insert(self, table, data):
            assert table == "coach_services"
            assert not any(key.startswith("private_") for key in data)
            return {"id": "svc", **data}

        async def upsert(self, table, data, key):
            assert table == "service_private_locations"
            self.location = data

    monkeypatch.setattr(main_module, "db", LocationDatabase())
    payload = ServiceCreateRequest(
        category_id="fitness", name="Fuerza", mode="presencial", duration_minutes=60, price_cents=3000,
        location_policy="fixed_private", public_area_label="Málaga", private_address_line="Calle Larios 1",
        private_locality="Málaga", private_point={"latitude": 36.72018, "longitude": -4.4212},
    )
    asyncio.run(main_module.create_service(payload, AuthUser(id="coach-1")))
    rows = [{"id": "paid", "status": "confirmed"}, {"id": "pending", "status": "pending_payment"}]
    asyncio.run(main_module.enrich_session_details(rows))
    assert rows[0]["private_location"]["latitude"] == 36.72018
    assert rows[1]["private_location"] is None


def test_coach_can_open_conversation_only_with_linked_client(monkeypatch):
    class ChatDatabase:
        def __init__(self, has_request: bool):
            self.has_request = has_request

        async def select(self, table, **filters):
            if table == "moderation_sanctions":
                return []
            if table == "blocked_users":
                return []
            if table == "booking_requests" and self.has_request:
                return [{"id": "req-1"}]
            return []

        async def upsert(self, table, data, key):
            assert table == "conversations"
            assert data == {"consumer_id": "client-1", "coach_id": "coach-1"}
            return {"id": "conv-1", **data}

    monkeypatch.setattr(main_module, "db", ChatDatabase(has_request=False))
    with pytest.raises(HTTPException) as denied:
        asyncio.run(main_module.create_conversation(
            main_module.ConversationCreateRequest(consumer_id="client-1"),
            AuthUser(id="coach-1"),
        ))
    assert denied.value.status_code == 403

    monkeypatch.setattr(main_module, "db", ChatDatabase(has_request=True))
    conv = asyncio.run(main_module.create_conversation(
        main_module.ConversationCreateRequest(consumer_id="client-1"),
        AuthUser(id="coach-1"),
    ))
    assert conv["id"] == "conv-1"


def test_search_filters_custom_min_and_max_price():
    from app.matching import rank_coaches
    from app.schemas import CoachSummary, MatchRequest, ServiceMode

    coaches = [
        CoachSummary(
            id="cheap", name="Ana", specialty="Fuerza", category="fitness",
            mode=ServiceMode.online, city="Online", rating=4.8, reviews=5, price_from=15,
            response_time="< 1 h", next_slot="Hoy", verified=True, responds_now=True,
        ),
        CoachSummary(
            id="mid", name="Beto", specialty="Fuerza", category="fitness",
            mode=ServiceMode.online, city="Online", rating=4.8, reviews=5, price_from=35,
            response_time="< 1 h", next_slot="Hoy", verified=True, responds_now=True,
        ),
        CoachSummary(
            id="high", name="Clara", specialty="Fuerza", category="fitness",
            mode=ServiceMode.online, city="Online", rating=4.8, reviews=5, price_from=75,
            response_time="< 1 h", next_slot="Hoy", verified=True, responds_now=True,
        ),
    ]
    res = rank_coaches(coaches, MatchRequest(category="fitness", min_price=25, max_price=50))
    assert [c.id for c in res.items] == ["mid"]
    assert res.relaxed_filter is None


def test_bilateral_dispute_visibility_thread_and_free_makeup_agreement(monkeypatch):
    from datetime import datetime, timedelta, timezone
    from fastapi import BackgroundTasks
    from app.schemas import DisputeAgreementCreateRequest, DisputeAgreementRespondRequest, DisputeMessageCreateRequest

    future_deadline = (datetime.now(timezone.utc) + timedelta(hours=36)).isoformat()

    class DisputeDB:
        def __init__(self):
            self.booking = {
                "id": "book-1", "consumer_id": "client-1", "coach_id": "coach-1", "service_id": "svc-1",
                "status": "completed", "outcome_status": None, "outcome_finalized_at": None,
                "starts_at": "2026-12-10T10:00:00Z", "ends_at": "2026-12-10T11:00:00Z",
                "amount_cents": 4000, "coach_services": {"name": "Fuerza"},
                "dispute_deadline_at": None,
            }
            self.reports = [
                {"id": "rep-1", "booking_id": "book-1", "author_id": "client-1", "outcome": "coach_no_show", "note": "No apareció", "created_at": "2026-12-10T12:00:00Z"},
            ]
            self.messages = []
            self.agreements = []
            self.packages = []
            self.credits = []
            self.audits = []
            self.notifications = []

        async def select(self, table, **filters):
            if table == "bookings":
                return [self.booking]
            if table == "session_reports":
                return list(self.reports)
            if table == "dispute_messages":
                return list(self.messages)
            if table == "dispute_agreements":
                return list(self.agreements)
            if table == "profiles":
                return [
                    {"id": "client-1", "display_name": "Lucía", "role": "consumer"},
                    {"id": "coach-1", "display_name": "Diego", "role": "coach"},
                ]
            if table in {"payments", "session_credits"}:
                return []
            return []

        async def insert(self, table, data):
            row = {"id": f"{table}-{len(self.messages) + len(self.agreements) + len(self.packages) + 1}", "created_at": "2026-12-10T13:00:00Z", **data}
            if table == "dispute_messages":
                self.messages.append(row)
            elif table == "dispute_agreements":
                self.agreements.append(row)
            elif table == "booking_packages":
                self.packages.append(row)
            elif table == "session_credits":
                self.credits.append(row)
            elif table == "audit_logs":
                self.audits.append(row)
            elif table == "notifications":
                self.notifications.append(row)
            return row

        async def update(self, table, data, **filters):
            if table == "dispute_agreements":
                for agr in self.agreements:
                    if filters.get("id") == f"eq.{agr['id']}" or filters.get("status") == f"eq.{agr['status']}":
                        agr.update(data)
                return self.agreements
            if table == "bookings":
                self.booking.update(data)
                return [self.booking]
            return []

    fake = DisputeDB()
    monkeypatch.setattr(main_module, "db", fake)

    # 1. Only client reported: coach cannot see client's statement yet
    coach_view_early = asyncio.run(main_module.get_booking_dispute("book-1", AuthUser(id="coach-1")))
    assert coach_view_early["both_reported"] is False
    assert coach_view_early["awaiting_other_party"] is True
    assert coach_view_early["reports"] == []

    # 2. Both reported and booking enters disputed with 48h deadline: both see both statements
    fake.reports.append({"id": "rep-2", "booking_id": "book-1", "author_id": "coach-1", "outcome": "attended", "note": "Estuve conectado", "created_at": "2026-12-10T12:30:00Z"})
    fake.booking["status"] = "disputed"
    fake.booking["dispute_deadline_at"] = future_deadline

    client_view = asyncio.run(main_module.get_booking_dispute("book-1", AuthUser(id="client-1")))
    assert client_view["both_reported"] is True
    assert client_view["window_open"] is True
    assert len(client_view["reports"]) == 2

    # 3. Post message in 48h thread & propose free makeup session
    msg = asyncio.run(main_module.post_dispute_message(
        "book-1", DisputeMessageCreateRequest(body="¿La repetimos el jueves?"), AuthUser(id="coach-1"),
    ))
    assert msg["body"] == "¿La repetimos el jueves?"

    proposal = asyncio.run(main_module.propose_dispute_agreement(
        "book-1", DisputeAgreementCreateRequest(agreement_type="free_makeup_session", note="Jueves a las 18:00"), AuthUser(id="coach-1"),
    ))
    assert proposal["status"] == "pending"

    # 4. Proposer cannot accept their own proposal
    with pytest.raises(HTTPException) as self_accept:
        asyncio.run(main_module.respond_dispute_agreement(
            "book-1", proposal["id"], DisputeAgreementRespondRequest(decision="accept"), BackgroundTasks(), AuthUser(id="coach-1"),
        ))
    assert self_accept.value.status_code == 403

    # 5. Client accepts -> grants free 1-session makeup credit and resolves booking
    resolved = asyncio.run(main_module.respond_dispute_agreement(
        "book-1", proposal["id"], DisputeAgreementRespondRequest(decision="accept"), BackgroundTasks(), AuthUser(id="client-1"),
    ))
    assert resolved["credit_restored"] is True
    assert len(fake.packages) == 1
    assert len(fake.credits) == 1
    assert fake.booking["status"] == "completed"
    assert fake.booking["dispute_resolution_type"] == "free_makeup_session"


def test_admin_dispute_resolution_with_ruling_partial_refund_and_sanction(monkeypatch):
    from fastapi import BackgroundTasks
    from app.schemas import AdminDisputeSanctionPayload, AdminOutcomeResolutionRequest

    class AdminDisputeDB:
        ready = False

        def __init__(self):
            self.booking = {
                "id": "book-admin-1", "consumer_id": "client-1", "coach_id": "coach-1", "service_id": "svc-1",
                "status": "disputed", "amount_cents": 4000,
            }
            self.payment = {
                "id": "pay-1", "booking_id": "book-admin-1", "status": "paid",
                "amount_cents": 4000, "stripe_payment_intent_id": "pi_test_123",
                "promo_credit_cents": 0, "coach_commission_credit_cents": 0,
            }
            self.sanctions = []
            self.audits = []

        async def select(self, table, **filters):
            if table == "bookings":
                return [self.booking]
            if table == "payments":
                return [self.payment]
            if table in {"session_credits", "admin_permissions"}:
                return []
            return []

        async def insert(self, table, data):
            row = {"id": f"{table}-1", **data}
            if table == "moderation_sanctions":
                self.sanctions.append(row)
            elif table == "audit_logs":
                self.audits.append(row)
            return row

        async def update(self, table, data, **filters):
            if table == "bookings":
                self.booking.update(data)
                return [self.booking]
            if table == "payments":
                self.payment.update(data)
                return [self.payment]
            return []

    fake = AdminDisputeDB()
    monkeypatch.setattr(main_module, "db", fake)

    async def allow_admin(_uid):
        return None

    async def noop_publish(*_a, **_kw):
        return None

    monkeypatch.setattr(main_module, "assert_admin", allow_admin)
    monkeypatch.setattr(main_module, "publish_event", noop_publish)
    monkeypatch.setattr(
        main_module,
        "refund_destination_payment",
        lambda pi, key, amount_cents=None: {"id": "re_partial", "status": "succeeded", "amount": amount_cents},
    )

    payload = AdminOutcomeResolutionRequest(
        outcome="attended_with_issues",
        ruling="client_favor",
        refund_mode="partial_50",
        note="Sesión incompleta, devolución del 50 % y advertencia.",
        sanction=AdminDisputeSanctionPayload(
            target_user_id="coach-1", kind="training", duration_hours=72, reason="Incumplimiento reiterado",
        ),
    )
    result = asyncio.run(main_module.admin_resolve_session_dispute("book-admin-1", payload, BackgroundTasks(), AuthUser(id="admin-1")))
    assert result["refund_id"] == "re_partial"
    assert result["refunded_cents"] == 2000
    assert fake.payment["status"] == "partially_refunded"
    assert len(fake.sanctions) == 1
    assert fake.sanctions[0]["user_id"] == "coach-1"
    assert fake.booking["dispute_ruling"] == "client_favor"


def test_abandon_booking_checkout_releases_unpaid_slot(monkeypatch) -> None:
    from uuid import UUID
    from fastapi import BackgroundTasks

    booking_uuid = UUID("11111111-2222-3333-4444-555555555555")

    class AbandonDb:
        def __init__(self) -> None:
            self.booking = {
                "id": str(booking_uuid),
                "consumer_id": "client-1",
                "coach_id": "coach-1",
                "status": "pending_payment",
            }
            self.payment = {
                "id": "pay-1",
                "booking_id": str(booking_uuid),
                "status": "pending",
                "stripe_checkout_session_id": None,
            }
            self.released_ids: list[str] = []

        async def select(self, table: str, **params):
            if table == "bookings":
                return [self.booking]
            if table == "payments":
                return [self.payment] if self.payment["status"] == "pending" else []
            return []

        async def rpc(self, name: str, payload: dict):
            if name == "release_checkout_hold":
                self.released_ids.append(payload["p_payment_id"])
                self.payment["status"] = "failed"
                return {"released": True}
            return {}

        async def update(self, table: str, payload: dict, **params):
            if table == "bookings" and self.booking["status"] == "pending_payment":
                self.booking.update(payload)
                return [self.booking]
            return []

    fake = AbandonDb()
    monkeypatch.setattr(main_module, "db", fake)
    res = asyncio.run(
        main_module.abandon_booking_checkout(booking_uuid, BackgroundTasks(), AuthUser(id="client-1"))
    )
    assert res["released"] is True
    assert res["status"] == "cancelled"
    assert fake.booking["status"] == "cancelled"
    assert fake.released_ids == ["pay-1"]
