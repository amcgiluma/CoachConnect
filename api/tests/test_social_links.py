import asyncio

import pytest
from pydantic import ValidationError

import app.main as main_module
from app.matching import rank_coaches
from app.schemas import CoachOnboardingRequest, CoachSummary, MatchRequest, ServiceMode
from app.social_links import normalize_social_link, normalize_social_links, sanitize_public_social_links


def test_social_links_normalize_handles_and_urls() -> None:
    normalized = normalize_social_links({
        "instagram": "@Ines.Coach",
        "tiktok": "https://tiktok.com/@ines_fit/",
        "youtube": "@InesMobility",
        "linkedin": "https://es.linkedin.com/in/ines-martin/",
        "website": "https://InesMartin.es/",
    })

    assert normalized == {
        "instagram": "https://www.instagram.com/Ines.Coach",
        "tiktok": "https://www.tiktok.com/@ines_fit",
        "youtube": "https://www.youtube.com/@InesMobility",
        "linkedin": "https://www.linkedin.com/in/ines-martin",
        "website": "https://inesmartin.es",
    }


def test_social_links_accept_youtube_channels_and_linkedin_handles() -> None:
    assert normalize_social_link("youtube", "https://www.youtube.com/channel/UC1234567890") == "https://www.youtube.com/channel/UC1234567890"
    assert normalize_social_link("linkedin", "@ana-entrenadora") == "https://www.linkedin.com/in/ana-entrenadora"
    assert normalize_social_link("instagram", "  ") is None


@pytest.mark.parametrize(
    ("platform", "bad_value"),
    [
        ("instagram", "javascript:alert(1)"),
        ("instagram", "http://instagram.com/ines"),
        ("instagram", "https://evil.com/ines"),
        ("instagram", "https://www.instagram.com/p/abc123"),
        ("tiktok", "https://vm.tiktok.com/abc123"),
        ("youtube", "https://youtu.be/dQw4w9WgXcQ"),
        ("linkedin", "https://www.linkedin.com/feed/"),
        ("website", "http://miweb.com"),
        ("website", "javascript:alert(1)"),
        ("website", "data:text/html,<h1>hi</h1>"),
        ("website", "https://bit.ly/coach123"),
        ("website", "https://tinyurl.com/coach123"),
        ("website", "https://t.co/coach123"),
        ("website", "https://wa.me/34600111222"),
        ("website", "https://api.whatsapp.com/send?phone=34600111222"),
        ("website", "https://t.me/mycoach"),
        ("website", "https://localhost/profile"),
        ("website", "https://127.0.0.1/profile"),
        ("website", "https://user:pass@miweb.com"),
    ],
)
def test_social_links_reject_unsafe_or_disallowed_values(platform, bad_value: str) -> None:
    with pytest.raises(ValueError):
        normalize_social_link(platform, bad_value)


def test_coach_onboarding_schema_normalizes_and_clears_social_links() -> None:
    request = CoachOnboardingRequest(
        display_name="Inés Martín",
        headline="Fuerza y movilidad",
        bio="Entrenamiento personalizado orientado a resultados reales y técnica segura.",
        city="Madrid",
        mode=ServiceMode.hybrid,
        years_experience=6,
        languages=["es"],
        social_links={"instagram": "@inesfit", "tiktok": "", "website": "https://inesfit.es/planes"},
    )
    assert request.social_links.to_storage_dict() == {
        "instagram": "https://www.instagram.com/inesfit",
        "website": "https://inesfit.es/planes",
    }

    with pytest.raises(ValidationError):
        CoachOnboardingRequest(
            display_name="Inés Martín",
            headline="Fuerza y movilidad",
            bio="Entrenamiento personalizado orientado a resultados reales y técnica segura.",
            city="Madrid",
            mode=ServiceMode.hybrid,
            social_links={"website": "https://wa.me/34600000000"},
        )


def test_sanitize_public_social_links_drops_malformed_stored_values() -> None:
    cleaned = sanitize_public_social_links({
        "instagram": "https://www.instagram.com/inesfit",
        "website": "javascript:alert(1)",
        "unknown": "https://example.com",
    })
    assert cleaned == {"instagram": "https://www.instagram.com/inesfit"}


def test_matching_algorithm_remains_isolated_from_social_links() -> None:
    assert "social_links" not in CoachSummary.model_fields
    assert "social_links" not in main_module.PUBLIC_COACH_SELECT

    coach_a = CoachSummary(
        id="coach-a",
        name="Ana",
        specialty="Fuerza",
        category="fitness",
        mode=ServiceMode.online,
        city="Madrid",
        rating=4.8,
        reviews=20,
        price_from=30,
        next_slot="Hoy",
        responds_now=True,
        verified=True,
    )
    coach_b = coach_a.model_copy(update={"id": "coach-b", "name": "Beto"})
    response = rank_coaches([coach_a, coach_b], MatchRequest(category="fitness", mode=ServiceMode.online))
    assert response.internal_scores["coach-a"] == response.internal_scores["coach-b"]
