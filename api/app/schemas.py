from datetime import date, datetime, time
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import UUID4, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from .social_links import normalize_social_link


class ServiceMode(StrEnum):
    online = "online"
    in_person = "presencial"
    hybrid = "hibrido"


ServiceFormat = Literal["individual", "group"]


class Category(BaseModel):
    id: str
    name: str
    name_en: str
    icon_key: str | None = None
    subcategories: list[str] = []
    subcategories_en: list[str] = []
    subcategory_icons: list[str | None] = []
    image_url: str | None = None
    image_hidden: bool = False


class AreaPoint(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class PublicVenue(BaseModel):
    address: str = Field(min_length=3, max_length=240)
    point: AreaPoint | None = None


class MatchRequest(BaseModel):
    radius_km: float | None = Field(default=None, gt=0, le=200)

    near: AreaPoint | None = None
    category: str
    subcategory: str | None = None
    mode: ServiceMode | None = None
    format: ServiceFormat | None = None
    city: str | None = None
    min_price: float | None = Field(default=None, ge=0)
    max_price: float | None = Field(default=None, gt=0)
    languages: list[str] = Field(default_factory=list)
    search_session_id: str | None = Field(default=None, min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")

    @model_validator(mode="after")
    def validate_price_bounds(self):
        if self.min_price is not None and self.max_price is not None and self.min_price > self.max_price:
            raise ValueError("El precio mínimo no puede superar al máximo")
        return self


class MatchingSettings(BaseModel):
    fit_weight: int = Field(default=65, ge=51, le=100)
    quality_weight: int = Field(default=18, ge=0, le=49)
    reliability_weight: int = Field(default=12, ge=0, le=49)
    response_weight: int = Field(default=5, ge=0, le=49)
    prior_rating: float = Field(default=4.2, ge=1, le=5)
    prior_reviews: int = Field(default=8, ge=1, le=100)
    missing_reliability_percent: float = Field(default=50, ge=0, le=100)
    missing_response_percent: float = Field(default=50, ge=0, le=100)
    boost_points: float = Field(default=2, ge=0, le=10)
    boost_days: int = Field(default=60, ge=1, le=365)
    boost_sessions: int = Field(default=10, ge=1, le=1000)
    rotation_margin: float = Field(default=0.5, ge=0, le=5)

    @model_validator(mode="after")
    def validate_weights(self):
        if self.fit_weight + self.quality_weight + self.reliability_weight + self.response_weight != 100:
            raise ValueError("Los pesos de matching deben sumar 100.")
        return self


class MatchingMetrics(BaseModel):
    first_verified_at: datetime | None = None
    completed_sessions: int = 0
    reliability_percent: float | None = None
    median_response_minutes: int | None = None


class MatchTraining(BaseModel):
    id: str
    name: str
    discipline: str | None = None
    icon_key: str | None = None
    duration_minutes: int | None = None
    price_cents: int
    package_size: int = 1
    offer_type: str = "single"
    service_format: ServiceFormat = "individual"
    min_participants: int | None = None
    max_participants: int | None = None
    next_group_session_at: str | None = None
    next_group_seats_left: int | None = None
    upcoming_group_sessions_count: int = 0
    recurring_schedule_mode: Literal["fixed", "flexible"] | None = None
    cadence_weeks: int | None = None
    cover_url: str | None = None
    cover_thumb_url: str | None = None


class AdminRemoveServiceCoverRequest(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None


class PublicMilestone(BaseModel):
    id: str
    code: str
    label: str
    description: str = ""
    icon_key: str = "award"
    kind: Literal["manual", "sessions", "seniority", "community"] = "sessions"
    achieved_at: str | None = None


class CoachSummary(BaseModel):
    area: AreaPoint | None = None
    distance_km: float | None = None
    id: str
    name: str
    avatar_url: str | None = None
    specialty: str
    category: str
    mode: ServiceMode
    city: str
    rating: float
    reviews: int
    price_from: float
    next_slot: str
    responds_now: bool
    verified: bool
    featured: bool = False
    featured_icon: str = "award"
    rising_star: bool = False
    rising_star_icon: str = "sprout"
    public_milestones: list[PublicMilestone] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=lambda: ["es"])
    specialties: list[str] = Field(default_factory=list)
    match_reasons: list[str] = []
    training: MatchTraining | None = None
    matching_metrics: MatchingMetrics = Field(default_factory=MatchingMetrics, exclude=True)


class MatchScoreBreakdown(BaseModel):
    fit: float
    quality: float
    reliability: float
    response: float
    boost: float

    @property
    def total(self) -> float:
        return self.fit + self.quality + self.reliability + self.response + self.boost


class MatchResponse(BaseModel):
    items: list[CoachSummary]
    relaxed_filter: str | None = None
    internal_scores: dict[str, float] = Field(default_factory=dict, exclude=True)
    internal_breakdowns: dict[str, MatchScoreBreakdown] = Field(default_factory=dict, exclude=True)


class AdminMatchResponse(MatchResponse):
    scores: dict[str, float]
    breakdowns: dict[str, MatchScoreBreakdown]


class AuthUser(BaseModel):
    id: str
    email: str | None = None
    is_anonymous: bool = False


ProductFeedbackStatus = Literal["new", "reviewing", "closed"]


class ProductFeedbackCreateRequest(BaseModel):
    submission_id: UUID4
    kind: Literal["problem", "suggestion"]
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class ProductFeedbackUpdateRequest(BaseModel):
    status: ProductFeedbackStatus


class FeedbackReplyRequest(BaseModel):
    reply: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class FeedbackSettings(BaseModel):
    cooldown_minutes: int = Field(ge=1, le=10080)


class ProfileUpdateRequest(BaseModel):
    display_name: str = Field(min_length=2, max_length=80)
    city: str | None = Field(default=None, min_length=2, max_length=80)
    avatar_url: str | None = Field(default=None, max_length=2048)
    timezone: str = Field(default="Europe/Madrid", min_length=3, max_length=80)


class CoachSocialLinks(BaseModel):
    model_config = ConfigDict(extra="forbid")

    instagram: str | None = None
    tiktok: str | None = None
    youtube: str | None = None
    linkedin: str | None = None
    website: str | None = None

    @field_validator("instagram", mode="before")
    @classmethod
    def validate_instagram(cls, value: str | None) -> str | None:
        return normalize_social_link("instagram", value)

    @field_validator("tiktok", mode="before")
    @classmethod
    def validate_tiktok(cls, value: str | None) -> str | None:
        return normalize_social_link("tiktok", value)

    @field_validator("youtube", mode="before")
    @classmethod
    def validate_youtube(cls, value: str | None) -> str | None:
        return normalize_social_link("youtube", value)

    @field_validator("linkedin", mode="before")
    @classmethod
    def validate_linkedin(cls, value: str | None) -> str | None:
        return normalize_social_link("linkedin", value)

    @field_validator("website", mode="before")
    @classmethod
    def validate_website(cls, value: str | None) -> str | None:
        return normalize_social_link("website", value)

    def to_storage_dict(self) -> dict[str, str]:
        return {key: value for key, value in self.model_dump().items() if value}


class CoachOnboardingRequest(BaseModel):
    public_venue: PublicVenue | None = None
    area: AreaPoint | None = None
    display_name: str = Field(min_length=2, max_length=80)
    headline: str = Field(min_length=5, max_length=120)
    bio: str = Field(min_length=20, max_length=1200)
    city: str = Field(min_length=2, max_length=80)
    mode: ServiceMode
    years_experience: int = Field(default=0, ge=0, le=70)
    languages: list[str] = ["es"]
    social_links: CoachSocialLinks = Field(default_factory=CoachSocialLinks)


class ServiceCreateRequest(BaseModel):
    category_id: str
    name: str = Field(min_length=3, max_length=100)
    description: str = Field(default="", max_length=500)
    mode: ServiceMode
    service_format: ServiceFormat = "individual"
    min_participants: int | None = Field(default=None, ge=2, le=100)
    max_participants: int | None = Field(default=None, ge=2, le=100)
    group_min_check_hours: int | None = Field(default=None, ge=12, le=168)
    group_final_confirm_hours: int | None = Field(default=None, ge=12, le=168)
    duration_minutes: int = Field(ge=20, le=240)
    price_cents: int = Field(ge=500, le=100000)
    regular_price_cents: int | None = Field(default=None, ge=500, le=100000)
    package_size: int = Field(default=1, ge=1, le=24)
    offer_type: str = "single"
    booking_mode: str = "instant"
    acceptance_window_hours: int = Field(default=12, ge=1, le=24)
    request_booking_notice_minutes: int = Field(default=2160, ge=60, le=10080)
    expiry_days: int | None = Field(default=None, ge=30, le=365)
    cadence_weeks: int | None = None
    recurring_schedule_mode: str = "fixed"
    booking_window_days: int = Field(default=31, ge=1, le=731)
    booking_start_date: date | None = None
    booking_end_date: date | None = None
    excluded_weeks: list[date] = Field(default_factory=list, max_length=106)
    public_area: AreaPoint | None = None
    public_city: str | None = Field(default=None, max_length=120)
    private_point: AreaPoint | None = None
    available_weekdays: list[int] = Field(default_factory=lambda: list(range(7)), min_length=1, max_length=7)
    available_start_time: str = "09:00"
    available_end_time: str = "19:00"
    location_policy: Literal["fixed_private", "travel", "agreed"] = "agreed"
    public_area_label: str | None = Field(default=None, max_length=120)
    private_address_line: str | None = Field(default=None, max_length=240)
    private_locality: str | None = Field(default=None, max_length=120)
    private_postal_code: str = Field(default="", max_length=20)
    private_location_instructions: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def validate_offer(self):
        start, end = self.booking_start_date, self.booking_end_date
        if bool(start) != bool(end) or (start and end and not 0 <= (end - start).days <= 731):
            raise ValueError("Elige un periodo de reserva de hasta dos años")
        if any(day.weekday() != 0 for day in self.excluded_weeks):
            raise ValueError("Las semanas sin reservas deben empezar en lunes")
        self.excluded_weeks = sorted(set(self.excluded_weeks))
        if self.public_area:
            self.public_area = AreaPoint(latitude=round(self.public_area.latitude, 2), longitude=round(self.public_area.longitude, 2))
        if self.regular_price_cents is not None and self.regular_price_cents <= self.price_cents:
            raise ValueError("El precio en oferta debe ser menor que el habitual")
        if any(day < 0 or day > 6 for day in self.available_weekdays):
            raise ValueError("Los días disponibles no son válidos")
        self.available_weekdays = sorted(set(self.available_weekdays))
        try:
            starts_at = time.fromisoformat(self.available_start_time)
            ends_at = time.fromisoformat(self.available_end_time)
        except ValueError as exc:
            raise ValueError("Las horas del servicio no son válidas") from exc
        if ends_at <= starts_at:
            raise ValueError("La hora final del servicio debe ser posterior a la inicial")
        if self.offer_type not in {"single", "flex_pack", "recurring_plan"}:
            raise ValueError("Tipo de oferta no válido")
        if self.booking_mode not in {"instant", "request"}:
            raise ValueError("Modo de reserva no válido")
        if self.request_booking_notice_minutes < self.acceptance_window_hours * 60:
            raise ValueError("La antelación de una solicitud debe cubrir el plazo de respuesta")
        if self.recurring_schedule_mode not in {"fixed", "flexible"}:
            raise ValueError("Modo de fechas no válido")
        if self.mode != ServiceMode.online and self.location_policy in {"fixed_private", "travel"} and not self.public_area_label:
            raise ValueError("Indica la zona pública aproximada del servicio presencial")
        if self.mode != ServiceMode.online and self.location_policy == "fixed_private":
            if len((self.private_address_line or "").strip()) < 3 or len((self.private_locality or "").strip()) < 2:
                raise ValueError("La ubicación fija necesita dirección y localidad privadas")
        if self.service_format == "group":
            if self.min_participants is None or self.max_participants is None:
                raise ValueError("Indica el mínimo y máximo de participantes para un entrenamiento grupal")
            if self.max_participants < self.min_participants:
                raise ValueError("El aforo máximo debe ser mayor o igual que el mínimo")
            if (
                self.group_min_check_hours is not None
                and self.group_final_confirm_hours is not None
                and self.group_min_check_hours < self.group_final_confirm_hours
            ):
                raise ValueError("La comprobación del mínimo debe ocurrir antes o a la vez que la confirmación definitiva")
            self.offer_type = "single"
            self.package_size = 1
            self.booking_mode = "instant"
            self.expiry_days = None
            self.cadence_weeks = None
            self.recurring_schedule_mode = "fixed"
            return self
        self.min_participants = None
        self.max_participants = None
        self.group_min_check_hours = None
        self.group_final_confirm_hours = None
        if self.offer_type == "single":
            if self.package_size != 1:
                raise ValueError("Una sesión individual debe incluir una sesión")
            self.expiry_days = None
            self.cadence_weeks = None
            self.recurring_schedule_mode = "fixed"
        elif self.offer_type == "flex_pack":
            if self.package_size < 2 or self.expiry_days is None:
                raise ValueError("El bono necesita entre 2 y 24 sesiones y caducidad")
            self.cadence_weeks = None
            self.recurring_schedule_mode = "fixed"
        else:
            if self.package_size < 2 or self.expiry_days is None:
                raise ValueError("El plan necesita sesiones y caducidad")
            if self.recurring_schedule_mode == "fixed" and self.cadence_weeks not in {1, 2}:
                raise ValueError("El patrón fijo necesita frecuencia semanal o quincenal")
            if self.recurring_schedule_mode == "flexible":
                self.cadence_weeks = None
        return self


class BookingSettingsRequest(BaseModel):
    min_booking_notice_minutes: int = Field(ge=0, le=10080)


class AvailabilityRuleRequest(BaseModel):
    weekday: int = Field(ge=0, le=6)
    starts_at: str
    ends_at: str
    timezone: str = "Europe/Madrid"

    @model_validator(mode="after")
    def validate_hours(self):
        if time.fromisoformat(self.ends_at) <= time.fromisoformat(self.starts_at):
            raise ValueError("La franja debe terminar después de empezar")
        return self


class AvailabilityExceptionRequest(BaseModel):
    starts_at: datetime
    ends_at: datetime
    available: bool = False
    label: str = Field(default="", max_length=120)

    @model_validator(mode="after")
    def validate_interval(self):
        if self.ends_at <= self.starts_at:
            raise ValueError("La excepción debe terminar después de empezar")
        return self


class RespondsNowRequest(BaseModel):
    enabled: bool


class ShowcaseEvent(BaseModel):
    session_key: UUID
    coach_id: UUID
    kind: Literal["featured", "rising"]
    event: Literal["impression", "profile_click"]


class ShowcaseSettings(BaseModel):
    featured_count: int = Field(ge=0, le=12)
    rising_count: int = Field(ge=0, le=12)
    rotation_days: int = Field(ge=1, le=90)
    exposure_days: int = Field(ge=1, le=365)
    relevance_percent: int = Field(ge=0, le=100)
    broaden: bool


class LoyaltySettings(BaseModel):
    sessions_10: int = Field(ge=0, le=100000)
    sessions_25: int = Field(ge=0, le=100000)
    sessions_50: int = Field(ge=0, le=100000)
    sessions_100: int = Field(ge=0, le=100000)


class CheckoutOptions(BaseModel):
    credit_cents: int = Field(default=0, ge=0, le=100000)
    showcase_session: UUID | None = None
    showcase_kind: Literal["featured", "rising"] | None = None


class CheckoutRequest(CheckoutOptions):
    service_id: str
    starts_at: datetime
    notes: str = Field(default="", max_length=500)
    meeting_provider: str = "meet"

    @model_validator(mode="after")
    def validate_provider(self):
        if self.meeting_provider not in {"meet", "zoom", "custom"}:
            raise ValueError("Proveedor de videollamada no válido")
        return self


class CheckoutResponse(BaseModel):
    booking_id: str
    checkout_url: str | None
    status: str


class PackageCheckoutRequest(CheckoutOptions):
    service_id: str
    starts_at: datetime | None = None
    occurrences: list[datetime] | None = Field(default=None, min_length=2, max_length=24)
    timezone: str = "Europe/Madrid"


class PackageCheckoutResponse(BaseModel):
    package_id: str
    checkout_url: str | None
    status: str


class PackageBookingRequest(BaseModel):
    package_id: str
    starts_at: datetime
    meeting_provider: str = "meet"


class ConversationCreateRequest(BaseModel):
    coach_id: str | None = None
    consumer_id: str | None = None

    @model_validator(mode="after")
    def validate_participant(self):
        if bool(self.coach_id) == bool(self.consumer_id):
            raise ValueError("Indica un entrenador o un cliente para abrir la conversación")
        return self


class MessageReceiptRequest(BaseModel):
    message_ids: list[UUID] = Field(min_length=1, max_length=200)
    read: bool = False


class MessageCreateRequest(BaseModel):
    service_id: UUID | None = None
    client_id: UUID4 | None = None
    body: str = Field(default="", max_length=4000)
    attachment_path: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_content(self):
        if not self.body.strip() and not self.attachment_path and not self.service_id:
            raise ValueError("El mensaje necesita texto o un archivo")
        return self


class ReportCreateRequest(BaseModel):
    conversation_id: str | None = None
    message_id: str | None = None
    reported_user_id: str | None = None
    reason: str = Field(min_length=3, max_length=120)
    details: str = Field(default="", max_length=1200)


class BlockUserRequest(BaseModel):
    user_id: str


class CategoryWriteRequest(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=80)
    name_es: str = Field(min_length=2, max_length=100)
    name_en: str = Field(min_length=2, max_length=100)
    parent_id: UUID | None = None
    sort_order: int = Field(default=0, ge=0, le=10000)
    active: bool = True
    icon_key: str | None = Field(default=None, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=64)


class CancellationRequest(BaseModel):
    reason: str = Field(default="", max_length=500)


class ReviewCreateRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=1200)
    punctuality: int = Field(ge=1, le=5)
    communication: int = Field(ge=1, le=5)
    respect: int = Field(ge=1, le=5)
    quality: int | None = Field(default=None, ge=1, le=5)
    personalization: int | None = Field(default=None, ge=1, le=5)
    safety: int | None = Field(default=None, ge=1, le=5)
    commitment: int | None = Field(default=None, ge=1, le=5)


class SessionReportRequest(BaseModel):
    outcome: str
    circumstances: list[str] = Field(default_factory=list, max_length=8)
    note: str = Field(default="", max_length=1200)

    @model_validator(mode="after")
    def validate_outcome(self):
        allowed = {
            "attended", "attended_with_issues", "client_no_show", "coach_no_show",
            "mutually_rescheduled", "technical_failure",
        }
        allowed_circumstances = {"late_start", "shortened", "technical_issue", "location_issue", "other"}
        if self.outcome not in allowed:
            raise ValueError("Resultado de sesión no válido")
        if any(item not in allowed_circumstances for item in self.circumstances):
            raise ValueError("Circunstancia no válida")
        return self


class BookingDecisionRequest(BaseModel):
    decision: str
    reason_code: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def validate_decision(self):
        if self.decision not in {"accept", "reject"}:
            raise ValueError("Decisión no válida")
        return self


class BookingLocationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    address_line: str = Field(min_length=3, max_length=240)
    locality: str = Field(min_length=2, max_length=120)
    postal_code: str = Field(default="", max_length=20)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    instructions: str = Field(default="", max_length=1000)


class BookingRescheduleCreateRequest(BaseModel):
    starts_at: datetime
    reason: str = Field(default="", max_length=500)


class BookingRescheduleDecisionRequest(BaseModel):
    decision: Literal["accept", "reject"]


class NotificationPreferenceUpdateRequest(BaseModel):
    category: Literal["reminders", "chat", "reviews", "summaries"]
    email_enabled: bool
    in_app_enabled: bool


class CalendarPreferenceUpdateRequest(BaseModel):
    enabled: bool
    calendar_id: str = Field(default="primary", min_length=1, max_length=240)


class ReviewReplyRequest(BaseModel):
    body: str = Field(min_length=1, max_length=1200)


class DisputeMessageCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class DisputeAgreementCreateRequest(BaseModel):
    agreement_type: Literal["free_makeup_session", "full_refund", "partial_refund_50", "keep_completed"]
    note: str = Field(default="", max_length=800)


class DisputeAgreementRespondRequest(BaseModel):
    decision: Literal["accept", "reject"]


class AdminDisputeSanctionPayload(BaseModel):
    target_user_id: str
    kind: Literal["messaging", "training", "account"]
    duration_hours: int = Field(default=168, ge=1, le=2160)
    reason: str = Field(min_length=3, max_length=500)


class AdminOutcomeResolutionRequest(BaseModel):
    outcome: str
    note: str = Field(default="", max_length=1200)
    ruling: Literal["client_favor", "coach_favor", "mutual", "technical_failure"] | None = None
    refund_mode: Literal["auto", "none", "full", "partial_50", "free_makeup_session"] = "auto"
    sanction: AdminDisputeSanctionPayload | None = None

    @model_validator(mode="after")
    def validate_resolution(self):
        if self.outcome not in {"attended", "attended_with_issues", "client_no_show", "coach_no_show", "mutually_rescheduled", "technical_failure"}:
            raise ValueError("Resolución no válida")
        return self


class CredentialCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    kind: str = "qualification"
    storage_path: str = Field(min_length=3, max_length=500)


class CoachVideoRequest(BaseModel):
    storage_path: str = Field(min_length=3, max_length=500)


class CustomVideoLinkRequest(BaseModel):
    url: str = Field(pattern=r"^https://", max_length=500)


class VideoReviewRequest(BaseModel):
    status: str
    note: str = Field(default="", max_length=1000)
    submission_id: UUID | None = None


class VerificationRequest(BaseModel):
    status: str
    note: str = Field(default="", max_length=1000)
    submission_id: UUID | None = None


class UserAccessRequest(BaseModel):
    enabled: bool


class AdminPermissionRequest(UserAccessRequest):
    maximum: bool | None = None

    @model_validator(mode="after")
    def validate_level(self):
        if not self.enabled and self.maximum is not None:
            raise ValueError("El nivel máximo solo se indica al conceder o modificar el permiso")
        return self


class AdminSanctionCreateRequest(BaseModel):
    user_id: str
    kind: Literal["account", "messaging", "training"]
    duration_hours: int = Field(ge=1, le=8760)
    reason: str = Field(min_length=3, max_length=500)
    report_id: str | None = None


class AdminSanctionRevokeRequest(BaseModel):
    reason: str = Field(default="Revocada manualmente por administración", max_length=500)


class AdminReportUpdateRequest(BaseModel):
    status: Literal["reviewing", "resolved", "dismissed", "archived", "restore"]
    resolution_note: str = Field(default="", max_length=1200)


class OAuthUrlResponse(BaseModel):
    provider: str
    url: str


class RecoveryCodeVerifyRequest(BaseModel):
    code: str = Field(min_length=6, max_length=32)


class MfaNicknameRequest(BaseModel):
    nickname: str = Field(default="", max_length=60)


ICON_KEY_PATTERN = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"


class AdminRecognitionSettingsRequest(BaseModel):
    base_fee_bps: int = Field(ge=100, le=5000)
    destacado_s_fee_bps: int = Field(ge=100, le=5000)
    destacado_ss_fee_bps: int = Field(ge=100, le=5000)
    destacado_sss_fee_bps: int = Field(ge=100, le=5000)
    min_fee_floor_bps: int = Field(ge=100, le=5000)
    evaluation_window_days: int = Field(ge=30, le=365)
    grace_period_days: int = Field(ge=7, le=90)
    ss_consecutive_months: int = Field(ge=2, le=24)
    sss_consecutive_months: int = Field(ge=3, le=36)
    min_sessions_90d: int = Field(ge=1, le=200)
    min_rating_90d: float = Field(ge=3.0, le=5.0)
    min_unique_reviewers_90d: int = Field(ge=1, le=100)
    min_reliability_percent: float = Field(ge=50.0, le=100.0)
    max_median_response_minutes: int = Field(ge=15, le=2880)
    rising_star_window_days: int = Field(ge=14, le=180)
    rising_star_max_sessions: int = Field(ge=2, le=50)
    rising_star_min_good_sessions: int = Field(ge=1, le=10)
    rising_star_min_rating: float = Field(ge=3.0, le=5.0)
    featured_badge_icon: str = Field(default="award", pattern=ICON_KEY_PATTERN, max_length=64)
    rising_star_icon: str = Field(default="sprout", pattern=ICON_KEY_PATTERN, max_length=64)
    pioneer_icon: str = Field(default="compass", pattern=ICON_KEY_PATTERN, max_length=64)
    rank_s_icon: str = Field(default="rank-s", pattern=ICON_KEY_PATTERN, max_length=64)
    rank_ss_icon: str = Field(default="rank-ss", pattern=ICON_KEY_PATTERN, max_length=64)
    rank_sss_icon: str = Field(default="rank-sss", pattern=ICON_KEY_PATTERN, max_length=64)

    @model_validator(mode="after")
    def validate_progression(self):
        if not (
            self.min_fee_floor_bps
            <= self.destacado_sss_fee_bps
            <= self.destacado_ss_fee_bps
            <= self.destacado_s_fee_bps
            <= self.base_fee_bps
        ):
            raise ValueError(
                "Las comisiones deben respetar el orden: suelo mínimo ≤ SSS ≤ SS ≤ S ≤ comisión base"
            )
        if self.sss_consecutive_months <= self.ss_consecutive_months:
            raise ValueError("Los meses para Destacado SSS deben ser mayores que los de Destacado SS")
        if self.rising_star_min_good_sessions > self.rising_star_max_sessions:
            raise ValueError("Las buenas sesiones de Nueva promesa no pueden superar el máximo de sesiones de la ventana")
        return self


class AdminRecognitionEvaluateRequest(BaseModel):
    coach_id: UUID | None = None
    force_monthly_cycle: bool = False


class AdminCoachDistinctionCreateRequest(BaseModel):
    code: str = Field(default="pionero", pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=48)
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)] | None = None
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=240)] | None = None
    icon_key: str | None = Field(default=None, pattern=ICON_KEY_PATTERN, max_length=64)


class AdminDistinctionTypeWriteRequest(BaseModel):
    code: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=48)
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=240)] = ""
    icon_key: str = Field(default="compass", pattern=ICON_KEY_PATTERN, max_length=64)
    custom_fees_enabled: bool = False
    base_fee_bps: int | None = Field(default=None, ge=100, le=5000)
    destacado_s_fee_bps: int | None = Field(default=None, ge=100, le=5000)
    destacado_ss_fee_bps: int | None = Field(default=None, ge=100, le=5000)
    destacado_sss_fee_bps: int | None = Field(default=None, ge=100, le=5000)
    custom_progression_enabled: bool = False
    ss_consecutive_months: int | None = Field(default=None, ge=1, le=24)
    sss_consecutive_months: int | None = Field(default=None, ge=2, le=36)
    active: bool = True
    sort_order: int = Field(default=100, ge=0, le=10000)

    @model_validator(mode="after")
    def validate_custom_rules(self):
        if self.custom_fees_enabled:
            fees = (
                self.base_fee_bps,
                self.destacado_s_fee_bps,
                self.destacado_ss_fee_bps,
                self.destacado_sss_fee_bps,
            )
            if any(v is None for v in fees):
                raise ValueError("Debes indicar las cuatro comisiones (Verificado, S, SS y SSS)")
            assert self.base_fee_bps is not None
            assert self.destacado_s_fee_bps is not None
            assert self.destacado_ss_fee_bps is not None
            assert self.destacado_sss_fee_bps is not None
            if not (
                self.destacado_sss_fee_bps
                <= self.destacado_ss_fee_bps
                <= self.destacado_s_fee_bps
                <= self.base_fee_bps
            ):
                raise ValueError("Las comisiones deben respetar el orden: SSS ≤ SS ≤ S ≤ Verificado")
        else:
            self.base_fee_bps = None
            self.destacado_s_fee_bps = None
            self.destacado_ss_fee_bps = None
            self.destacado_sss_fee_bps = None

        if self.custom_progression_enabled:
            if self.ss_consecutive_months is None or self.sss_consecutive_months is None:
                raise ValueError("Debes indicar los meses necesarios para SS y SSS")
            if self.sss_consecutive_months <= self.ss_consecutive_months:
                raise ValueError("Los meses para SSS deben ser mayores que los de SS")
        else:
            self.ss_consecutive_months = None
            self.sss_consecutive_months = None
        return self


class AdminDistinctionTypeStatusRequest(BaseModel):
    active: bool


class CommunityPollOptionInput(BaseModel):
    label: str = Field(min_length=1, max_length=140)
    description: str = Field(default="", max_length=600)


class CommunityVoteRequest(BaseModel):
    option_id: UUID


class CommunityProposalCreateRequest(BaseModel):
    title: str = Field(min_length=4, max_length=140)
    description: str = Field(min_length=10, max_length=2000)
    category_tag: str = Field(default="Producto", min_length=1, max_length=60)


class AdminCommunityPollCreateRequest(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(default="", max_length=2000)
    poll_type: Literal["multi_choice", "yes_no"] = "multi_choice"
    status: Literal["draft", "open", "closed", "implemented"] = "open"
    category_tag: str = Field(default="Producto", min_length=1, max_length=60)
    closes_at: datetime | None = None
    options: list[CommunityPollOptionInput] | None = None
    source_proposal_id: UUID | None = None
    source_feedback_ids: list[int] = Field(default_factory=list, max_length=30)


class AdminCommunityPollUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    category_tag: str | None = Field(default=None, min_length=1, max_length=60)
    status: Literal["draft", "open", "closed", "implemented"] | None = None
    closes_at: datetime | None = None
    clear_closes_at: bool = False
    options: list[CommunityPollOptionInput] | None = None


class AdminCommunityProposalModerateRequest(BaseModel):
    status: Literal["pending", "approved_for_voting", "rejected", "implemented"]
    admin_note: str = Field(default="", max_length=1000)
    create_poll: bool = False
    poll_type: Literal["multi_choice", "yes_no"] = "yes_no"
    poll_options: list[CommunityPollOptionInput] | None = None


class ReferralCodeUpdateRequest(BaseModel):
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=24)]
    program: Literal["client", "coach"] = "client"


class ReferralClaimRequest(BaseModel):
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=24)]
    source: Literal["manual", "link", "metadata"] = "link"
    landing_path: str = Field(default="", max_length=500)
    landing_kind: Literal["coach_profile", "training", "group_training", "search", "discipline", "generic"] | None = None
    referrer_program: Literal["client", "coach"] | None = None
    captured_at: datetime | None = None
    post_signup_manual: bool = False


class GroupSessionCreateRequest(BaseModel):
    service_id: UUID
    starts_at: datetime
    notes: str = Field(default="", max_length=500)
    meeting_provider: Literal["meet", "zoom", "custom"] = "meet"
    min_check_hours: int | None = Field(default=None, ge=12, le=168)
    final_confirm_hours: int | None = Field(default=None, ge=12, le=168)

    @model_validator(mode="after")
    def validate_hours(self):
        if (
            self.min_check_hours is not None
            and self.final_confirm_hours is not None
            and self.min_check_hours < self.final_confirm_hours
        ):
            raise ValueError("La comprobación del mínimo debe ser anterior o igual a la confirmación definitiva")
        return self


class GroupScheduleCreateRequest(BaseModel):
    service_id: UUID
    weekday: int = Field(ge=0, le=6)
    starts_at: str
    timezone: str = Field(default="Europe/Madrid", min_length=3, max_length=80)
    horizon_weeks: int = Field(default=8, ge=1, le=105)
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="after")
    def validate_schedule(self):
        try:
            time.fromisoformat(self.starts_at)
        except ValueError as exc:
            raise ValueError("La hora de inicio no es válida") from exc
        if self.start_date and self.end_date:
            if self.end_date < self.start_date:
                raise ValueError("La fecha final debe ser posterior o igual a la fecha inicial")
            if (self.end_date - self.start_date).days > 731:
                raise ValueError("El rango máximo para programar sesiones recurrentes es de dos años")
        return self


class GroupScheduleBatchCreateRequest(BaseModel):
    service_id: UUID
    weekdays: list[int] = Field(min_length=1, max_length=7)
    starts_at: str
    timezone: str = Field(default="Europe/Madrid", min_length=3, max_length=80)
    horizon_weeks: int = Field(default=8, ge=1, le=105)
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="after")
    def validate_batch(self):
        try:
            time.fromisoformat(self.starts_at)
        except ValueError as exc:
            raise ValueError("La hora de inicio no es válida") from exc
        cleaned = sorted(set(self.weekdays))
        if not cleaned or any(day < 0 or day > 6 for day in cleaned):
            raise ValueError("Los días de la semana deben estar entre lunes (0) y domingo (6)")
        self.weekdays = cleaned
        if self.start_date and self.end_date:
            if self.end_date < self.start_date:
                raise ValueError("La fecha final debe ser posterior o igual a la fecha inicial")
            if (self.end_date - self.start_date).days > 731:
                raise ValueError("El rango máximo para programar sesiones recurrentes es de dos años")
        return self


class GroupSeatCheckoutRequest(CheckoutOptions):
    accept_reduced_group: bool = False
    notes: str = Field(default="", max_length=500)
    meeting_provider: Literal["meet", "zoom", "custom"] = "meet"


class GroupSessionDecisionRequest(BaseModel):
    decision: Literal["proceed_reduced", "cancel"]
    reason: str = Field(default="", max_length=500)


class AdminGroupSessionSettingsRequest(BaseModel):
    default_min_check_hours: int = Field(ge=12, le=168)
    default_final_confirm_hours: int = Field(ge=12, le=168)
    min_allowed_min_check_hours: int = Field(ge=12, le=168)
    max_allowed_min_check_hours: int = Field(ge=12, le=168)
    min_allowed_final_confirm_hours: int = Field(ge=12, le=168)
    max_allowed_final_confirm_hours: int = Field(ge=12, le=168)
    stripe_fee_percent_bps: int = Field(default=150, ge=0, le=1000)
    stripe_fee_fixed_cents: int = Field(default=25, ge=0, le=500)

    @model_validator(mode="after")
    def validate_bounds(self):
        if self.min_allowed_final_confirm_hours < 12:
            raise ValueError("La confirmación definitiva nunca puede ser inferior a 12 horas antes de la sesión")
        if not (self.min_allowed_min_check_hours <= self.default_min_check_hours <= self.max_allowed_min_check_hours):
            raise ValueError("El valor por defecto de comprobación del mínimo debe quedar dentro de los límites permitidos")
        if not (
            self.min_allowed_final_confirm_hours
            <= self.default_final_confirm_hours
            <= self.max_allowed_final_confirm_hours
        ):
            raise ValueError("El valor por defecto de confirmación definitiva debe quedar dentro de los límites permitidos")
        if self.default_min_check_hours < self.default_final_confirm_hours:
            raise ValueError("La comprobación del mínimo no puede ser posterior a la confirmación definitiva")
        return self


class CoachCommissionCreditToggleRequest(BaseModel):
    apply_commission_credit: bool


class ReferralSettingsUpdateRequest(BaseModel):
    client_to_client_referrer_cents: int = Field(default=500, ge=0, le=100000)
    client_to_client_invited_cents: int = Field(default=500, ge=0, le=100000)
    client_to_coach_referrer_cents: int = Field(default=1000, ge=0, le=100000)
    client_to_coach_invited_cents: int = Field(default=1000, ge=0, le=100000)
    coach_to_client_referrer_cents: int = Field(default=500, ge=0, le=100000)
    coach_to_client_invited_cents: int = Field(default=500, ge=0, le=100000)
    coach_to_coach_referrer_cents: int = Field(default=1000, ge=0, le=100000)
    coach_to_coach_invited_cents: int = Field(default=1000, ge=0, le=100000)
    client_milestone_5_cents: int = Field(default=1000, ge=0, le=100000)
    client_milestone_25_cents: int = Field(default=2500, ge=0, le=100000)
    client_milestone_50_cents: int = Field(default=5000, ge=0, le=250000)
    coach_milestone_5_cents: int = Field(default=1500, ge=0, le=100000)
    coach_milestone_10_cents: int = Field(default=2500, ge=0, le=100000)
    coach_milestone_10_label: str = Field(default="", max_length=160)
    coach_milestone_25_cents: int = Field(default=5000, ge=0, le=250000)
    coach_milestone_50_cents: int = Field(default=10000, ge=0, le=500000)
    coach_milestone_50_label: str = Field(default="", max_length=160)
    coach_qualifying_min_sessions: int = Field(default=1, ge=1, le=50)
    coach_qualifying_min_clients: int = Field(default=1, ge=1, le=50)
