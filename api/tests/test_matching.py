from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

import app.main as main
from app.dependencies import current_user
from app.matching import rank_coaches, score_offer
from app.schemas import AuthUser, CoachSummary, MatchTraining, MatchingMetrics, MatchingSettings, MatchRequest, ServiceMode


NOW = datetime(2026, 12, 10, tzinfo=timezone.utc)
QUERY = MatchRequest(category="fitness", subcategory="Fuerza", mode=ServiceMode.in_person, city="Madrid")


def coach(coach_id: str, *, metrics: MatchingMetrics | None = None, **overrides) -> CoachSummary:
    return CoachSummary.model_validate({
        "id": coach_id,
        "name": coach_id,
        "specialty": "Fuerza",
        "category": "fitness",
        "city": "Madrid",
        "mode": "presencial",
        "rating": 4.9,
        "reviews": 40,
        "price_from": 30,
        "next_slot": "Mañana",
        "responds_now": False,
        "verified": True,
        "matching_metrics": metrics or MatchingMetrics(),
        **overrides,
    })


def order(items: list[CoachSummary], request: MatchRequest = QUERY, config: MatchingSettings | None = None) -> list[str]:
    return [item.id for item in rank_coaches(items, request, config, now=NOW).items]


def test_matching_smooths_ratings_and_caps_historical_volume() -> None:
    strong = coach("historial", metrics=MatchingMetrics(reliability_percent=100, median_response_minutes=30))
    isolated_review = coach("reseña-aislada", rating=5, reviews=1)
    assert order([isolated_review, strong]) == [strong.id, isolated_review.id]

    config = MatchingSettings()
    assert score_offer(coach("muchas-reseñas", reviews=1000), 1, config, NOW) == score_offer(
        coach("tope"), 1, config, NOW,
    )


def test_matching_weights_use_reliability_and_measured_response() -> None:
    fast = coach("fast", metrics=MatchingMetrics(reliability_percent=70, median_response_minutes=30))
    reliable = coach("reliable", metrics=MatchingMetrics(reliability_percent=100, median_response_minutes=360))

    assert order([fast, reliable]) == [reliable.id, fast.id]
    config = MatchingSettings(fit_weight=65, quality_weight=18, reliability_weight=0, response_weight=17)
    assert order([reliable, fast], config=config) == [fast.id, reliable.id]


@pytest.mark.parametrize(("age", "sessions", "expected"), [
    (timedelta(days=60) - timedelta(seconds=1), 9, 2),
    (timedelta(days=60), 9, 0),
    (timedelta(days=1), 10, 0),
    (timedelta(seconds=-1), 0, 0),
])
def test_boost_ends_at_first_limit(age: timedelta, sessions: int, expected: float) -> None:
    recent = coach("reciente", metrics=MatchingMetrics(first_verified_at=NOW - age, completed_sessions=sessions))
    config = MatchingSettings()
    disabled = MatchingSettings(boost_points=0)
    assert score_offer(recent, 1, config, NOW) - score_offer(recent, 1, disabled, NOW) == pytest.approx(expected)


def test_boost_never_bypasses_exact_fit_and_uses_configured_thresholds() -> None:
    established = coach("establecido")
    metrics = MatchingMetrics(first_verified_at=NOW - timedelta(days=3), completed_sessions=2)
    recent = coach("reciente", metrics=metrics, city="Sevilla")
    assert order([recent, established], config=MatchingSettings(boost_points=10)) == [established.id]

    recent = coach("reciente", metrics=metrics, rating=4.8)
    assert order([established, recent]) == [recent.id, established.id]
    assert order([recent, established], config=MatchingSettings(boost_days=3)) == [established.id, recent.id]
    assert order([recent, established], config=MatchingSettings(boost_sessions=2)) == [established.id, recent.id]


def test_rotation_is_stable_per_session_and_bounded_by_score_and_fit() -> None:
    leading = coach("top", rating=5, metrics=MatchingMetrics(reliability_percent=100))
    peers = [coach(name) for name in ("a", "b", "c")]
    weaker_discipline = coach(
        "weak", rating=4.9, specialties=["Rutina de fuerza"],
        training=MatchTraining(id="weak", name="Rutina", discipline="Movilidad", price_cents=3000),
        metrics=MatchingMetrics(first_verified_at=NOW),
    )
    items = [weaker_discipline, *peers, leading]
    config = MatchingSettings(boost_points=4)
    permutations = set()
    for i in range(12):
        query = QUERY.model_copy(update={"search_session_id": f"session-{i}"})
        result = order(items, query, config)
        assert result == order(list(reversed(items)), query, config)
        assert result[0] == leading.id
        assert result[-1] == weaker_discipline.id
        permutations.add(tuple(result[1:-1]))
    assert len(permutations) > 1

    query = QUERY.model_copy(update={"search_session_id": "session-2"})
    assert order(items, query, MatchingSettings(boost_points=4, rotation_margin=0)) == ["top", "a", "b", "c", "weak"]


def test_admin_matching_settings_take_effect_in_the_next_search(monkeypatch) -> None:
    now = datetime.now(timezone.utc)
    recent = coach("reciente", rating=4.8, metrics=MatchingMetrics(first_verified_at=now - timedelta(days=1)))
    established = coach("establecido")

    class SettingsDatabase:
        ready = True
        config = MatchingSettings().model_dump()

        async def select(self, table, **filters):
            if table == "admin_permissions":
                return [{"user_id": "admin"}] if filters["user_id"] == "eq.admin" else []
            assert table == "matching_settings"
            return [self.config]

        async def rpc(self, function, payload):
            assert function == "update_matching_settings"
            assert payload["actor_id"] == "admin"
            self.config = payload["config"]
            return self.config

    async def remote_coaches():
        return [established, recent]

    monkeypatch.setattr(main, "db", SettingsDatabase())
    monkeypatch.setattr(main, "remote_coaches", remote_coaches)
    client = TestClient(main.app)
    path = "/api/v1/admin/matching/settings"
    admin_search_path = "/api/v1/admin/matching/search"
    query = QUERY.model_dump(mode="json")
    assert client.post(admin_search_path, json=query).status_code == 401

    monkeypatch.setitem(main.app.dependency_overrides, current_user, lambda: AuthUser(id="regular"))
    assert client.get(path).status_code == 403
    assert client.put(path, json=MatchingSettings().model_dump()).status_code == 403
    assert client.post(admin_search_path, json=query).status_code == 403

    monkeypatch.setitem(main.app.dependency_overrides, current_user, lambda: AuthUser(id="admin"))
    settings = client.get(path).json()
    assert settings == MatchingSettings().model_dump()
    assert client.put(path, json={**settings, "quality_weight": 0}).status_code == 422

    def search():
        result = client.post("/api/v1/matching/search", json=query)
        assert result.status_code == 200
        assert set(result.json()) == {"items", "relaxed_filter"}
        assert all("matching_metrics" not in item for item in result.json()["items"])
        return [item["id"] for item in result.json()["items"]]

    assert search() == [recent.id, established.id]
    admin_response = client.post(admin_search_path, json=query)
    assert admin_response.status_code == 200
    assert admin_response.headers["cache-control"] == "private, no-store"
    ranked = admin_response.json()
    assert [item["id"] for item in ranked["items"]] == search()
    assert set(ranked["scores"]) == {recent.id, established.id}
    assert ranked["scores"][recent.id] > ranked["scores"][established.id]
    assert sum(ranked["breakdowns"][recent.id].values()) == pytest.approx(ranked["scores"][recent.id])
    assert ranked["breakdowns"][recent.id]["boost"] == settings["boost_points"]

    response = client.put(path, json={**settings, "boost_points": 0, "missing_response_percent": 45})
    assert response.status_code == 200
    assert response.json()["boost_points"] == 0
    assert response.json()["missing_response_percent"] == 45
    changed = client.post(admin_search_path, json=query).json()
    assert changed["breakdowns"][recent.id]["response"] == pytest.approx(settings["response_weight"] * 0.45)
    assert search() == [established.id, recent.id]


def test_street_orders_offers_by_distance_without_inventing_missing_coordinates():
    query = MatchRequest(category="fitness", mode="presencial", city="Málaga",
                         near={"latitude": 36.72, "longitude": -4.42})
    offers = [
        coach("city", city="Málaga"),
        coach("far", city="Malaga", area={"latitude": 36.75, "longitude": -4.42}),
        coach("near", city="Málaga", area={"latitude": 36.72, "longitude": -4.42}),
        coach("other", city="Madrid"),
    ]
    rows = rank_coaches(offers, query).items
    assert [row.id for row in rows] == ["near", "far", "city"]
    assert rows[0].distance_km == 0
    assert rows[1].distance_km == pytest.approx(3.3, abs=0.1)
    assert rows[2].distance_km is None
