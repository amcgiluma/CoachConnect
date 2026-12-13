from __future__ import annotations

import hashlib
import math
import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from .schemas import CoachSummary, MatchRequest, MatchResponse, MatchScoreBreakdown, MatchingSettings, ServiceMode


MAX_RATING_REVIEWS = 40
RESPONSE_REFERENCE_MINUTES = 240


def normalize_matching_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value.casefold())
    without_accents = "".join(character for character in decomposed if not unicodedata.combining(character))
    return re.sub(r"[^a-z0-9]+", " ", without_accents).strip()


MATCHING_LANGUAGE_CODES = {
    "espanol": "es",
    "castellano": "es",
    "spanish": "es",
    "ingles": "en",
    "english": "en",
    "frances": "fr", "aleman": "de", "italiano": "it", "portugues": "pt",
    "catalan": "ca", "euskera": "eu", "gallego": "gl", "arabe": "ar",
    "chino": "zh", "japones": "ja", "ruso": "ru",
}


def normalize_matching_language(value: str) -> str:
    normalized = normalize_matching_text(value)
    return MATCHING_LANGUAGE_CODES.get(normalized, normalized)


@dataclass(frozen=True)
class RankedOffer:
    coach: CoachSummary
    fit: float
    breakdown: MatchScoreBreakdown
    failed_filters: set[str]

    @property
    def score(self) -> float:
        return self.breakdown.total


def score_breakdown(
    coach: CoachSummary,
    fit: float,
    config: MatchingSettings,
    now: datetime,
) -> MatchScoreBreakdown:
    metrics = coach.matching_metrics
    review_count = min(max(coach.reviews, 0), MAX_RATING_REVIEWS)
    rating = min(max(coach.rating, 1), 5)
    quality = (rating * review_count + config.prior_rating * config.prior_reviews) / (review_count + config.prior_reviews) / 5
    reliability = config.missing_reliability_percent / 100 if metrics.reliability_percent is None else min(max(metrics.reliability_percent / 100, 0), 1)
    response = (
        config.missing_response_percent / 100 if metrics.median_response_minutes is None
        else 1 / (1 + max(metrics.median_response_minutes, 0) / RESPONSE_REFERENCE_MINUTES)
    )

    boost = 0.0
    verified_at = metrics.first_verified_at
    if (
        coach.verified
        and verified_at is not None
        and timedelta(0) <= now - verified_at < timedelta(days=config.boost_days)
        and metrics.completed_sessions < config.boost_sessions
    ):
        boost = config.boost_points

    return MatchScoreBreakdown(
        fit=config.fit_weight * fit,
        quality=config.quality_weight * quality,
        reliability=config.reliability_weight * reliability,
        response=config.response_weight * response,
        boost=boost,
    )


def score_offer(coach: CoachSummary, fit: float, config: MatchingSettings, now: datetime) -> float:
    return score_breakdown(coach, fit, config, now).total


def rotate_ties(offers: list[RankedOffer], session_id: str | None, margin: float) -> list[RankedOffer]:
    if not session_id or margin == 0:
        return offers

    rotated: list[RankedOffer] = []
    start = 0
    while start < len(offers):
        leader = offers[start]
        end = start + 1
        # Compare with the first offer so adjacent ties cannot widen the group.
        while end < len(offers) and offers[end].fit == leader.fit and leader.score - offers[end].score <= margin:
            end += 1
        group = offers[start:end]
        if len(group) > 1:
            group.sort(key=lambda offer: hashlib.sha256(f"{session_id}:{offer.coach.id}".encode()).digest())
        rotated.extend(group)
        start = end
    return rotated


def rank_coaches(
    items: list[CoachSummary],
    request: MatchRequest,
    config: MatchingSettings | None = None,
    *,
    now: datetime | None = None,
) -> MatchResponse:
    config = config or MatchingSettings()
    now = now or datetime.now(timezone.utc)
    ranked: list[RankedOffer] = []
    requested_subcategory = normalize_matching_text(request.subcategory or "")
    requested_languages = {normalize_matching_language(item) for item in request.languages}
    use_radius = bool(request.radius_km and request.near and request.mode != ServiceMode.online)
    city_applies = bool((request.city or use_radius) and request.mode != ServiceMode.online)
    price_applies = request.min_price is not None or request.max_price is not None
    criteria_count = (
        1 + bool(requested_subcategory) + bool(request.mode) + bool(request.format) + city_applies
        + price_applies + bool(requested_languages)
    )
    for coach in items:
        reasons: list[str] = []
        failed_filters: set[str] = set()
        if coach.category == request.category:
            reasons.append("Coincide con tu especialidad")
        else:
            failed_filters.add("especialidad")

        discipline_discount = 0
        if requested_subcategory:
            specialties = coach.specialties if coach.training else [coach.specialty, *coach.specialties]
            searchable_specialties = {normalize_matching_text(value) for value in specialties}
            if any(
                value and (requested_subcategory in value or value in requested_subcategory)
                for value in searchable_specialties
            ):
                reasons.append("Especialidad específica compatible")
                if coach.training and requested_subcategory not in {
                    normalize_matching_text(coach.training.discipline or ""),
                    normalize_matching_text(coach.training.name),
                }:
                    discipline_discount = 0.25
            else:
                failed_filters.add("disciplina")

        if request.mode:
            if coach.mode == request.mode or coach.mode == ServiceMode.hybrid:
                reasons.append("Modalidad compatible")
            else:
                failed_filters.add("modalidad")

        if request.format:
            item_format = coach.training.service_format if coach.training else "individual"
            if item_format == request.format:
                reasons.append("Formato grupal" if request.format == "group" else "Formato individual")
            else:
                failed_filters.add("formato")

        if city_applies:
            if use_radius and (not coach.area or coach.mode == ServiceMode.online):
                continue
            if use_radius or normalize_matching_text(coach.city) == normalize_matching_text(request.city or ""):
                if request.near and coach.area and coach.mode != ServiceMode.online:
                    lat1, lat2 = math.radians(request.near.latitude), math.radians(coach.area.latitude)
                    delta = math.radians(coach.area.longitude - request.near.longitude)
                    hav = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(delta / 2) ** 2
                    actual_distance = 12742 * math.asin(math.sqrt(min(1.0, hav)))
                    if use_radius and actual_distance > request.radius_km:
                        continue
                    distance = round(actual_distance, 1)
                    coach = coach.model_copy(update={"distance_km": distance})
                    reasons.append("Cerca de la zona elegida" if distance < 1 else f"A unos {distance:g} km")
                else:
                    reasons.append("En el mismo municipio" if request.near else "En tu zona")
            else:
                failed_filters.add("zona")

        if price_applies:
            min_ok = request.min_price is None or coach.price_from >= request.min_price
            max_ok = request.max_price is None or coach.price_from <= request.max_price
            if min_ok and max_ok:
                reasons.append("Dentro de tu presupuesto")
            else:
                failed_filters.add("presupuesto")

        if requested_languages:
            if requested_languages.intersection(normalize_matching_language(language) for language in coach.languages):
                reasons.append("Habla tu idioma")
            else:
                failed_filters.add("idioma")

        fit = (len(reasons) - discipline_discount) / criteria_count
        ranked.append(RankedOffer(
            coach.model_copy(update={"match_reasons": reasons}),
            fit,
            score_breakdown(coach, fit, config, now),
            failed_filters,
        ))

    eligible = [offer for offer in ranked if not offer.failed_filters]
    relaxed_filter = None
    if not eligible:
        for criterion in ("zona", "modalidad", "presupuesto", "formato", "disciplina"):
            eligible = [offer for offer in ranked if offer.failed_filters == {criterion}]
            if eligible:
                relaxed_filter = criterion
                break

    eligible.sort(key=lambda offer: (-offer.score, -offer.fit, offer.coach.id, offer.coach.price_from))
    best_by_coach: dict[str, RankedOffer] = {}
    for offer in eligible:
        best_by_coach.setdefault(offer.coach.id, offer)
    ordered = rotate_ties(list(best_by_coach.values()), request.search_session_id, config.rotation_margin)
    if request.near and city_applies:
        ordered.sort(key=lambda offer: offer.coach.distance_km if offer.coach.distance_km is not None else math.inf)
    return MatchResponse(
        items=[offer.coach for offer in ordered],
        relaxed_filter=relaxed_filter,
        internal_scores={offer.coach.id: offer.score for offer in ordered},
        internal_breakdowns={offer.coach.id: offer.breakdown for offer in ordered},
    )
