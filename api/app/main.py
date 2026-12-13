from __future__ import annotations

import asyncio
import base64
import binascii
from contextlib import asynccontextmanager
from datetime import date, datetime, time as datetime_time, timedelta, timezone
from functools import lru_cache
from time import monotonic
import hashlib
import hmac
import json
import logging
import re
from typing import Any, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import httpx
import stripe
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse, Response

from .client_profiles import check_coach_operational_access, router as client_profiles_router
from .config import settings
from .together import router as together_router
from .dependencies import close_auth_client, current_user, current_user_pending_mfa, optional_current_user
from .schemas import (
    AuthUser,
    ShowcaseEvent, ShowcaseSettings, LoyaltySettings,
    AdminCoachDistinctionCreateRequest,
    AdminCommunityPollCreateRequest,
    AdminCommunityPollUpdateRequest,
    AdminCommunityProposalModerateRequest,
    AdminDistinctionTypeStatusRequest,
    AdminDistinctionTypeWriteRequest,
    AdminGroupSessionSettingsRequest,
    AdminRemoveServiceCoverRequest,
    AdminMatchResponse,
    AdminOutcomeResolutionRequest,
    AdminPermissionRequest,
    AdminRecognitionEvaluateRequest,
    AdminRecognitionSettingsRequest,
    AdminReportUpdateRequest,
    AdminSanctionCreateRequest,
    AdminSanctionRevokeRequest,
    AvailabilityExceptionRequest,
    AvailabilityRuleRequest,
    BlockUserRequest,
    BookingLocationRequest,
    BookingRescheduleCreateRequest,
    BookingRescheduleDecisionRequest,
    CalendarPreferenceUpdateRequest,
    BookingSettingsRequest,
    BookingDecisionRequest,
    CancellationRequest,
    Category,
    CategoryWriteRequest,
    CheckoutRequest,
    CheckoutResponse,
    CoachCommissionCreditToggleRequest,
    CoachOnboardingRequest,
    CoachSummary,
    CoachVideoRequest,
    CommunityProposalCreateRequest,
    CommunityVoteRequest,
    ConversationCreateRequest,
    CredentialCreateRequest,
    CustomVideoLinkRequest,
    DisputeAgreementCreateRequest,
    DisputeAgreementRespondRequest,
    DisputeMessageCreateRequest,
    GroupScheduleBatchCreateRequest,
    GroupScheduleCreateRequest,
    GroupSeatCheckoutRequest,
    GroupSessionCreateRequest,
    GroupSessionDecisionRequest,
    MatchRequest,
    MatchResponse,
    MatchTraining,
    MatchingMetrics,
    MatchingSettings,
    MessageCreateRequest,
    MfaNicknameRequest,
    NotificationPreferenceUpdateRequest,
    OAuthUrlResponse,
    PackageCheckoutRequest,
    PackageCheckoutResponse,
    PackageBookingRequest,
    FeedbackReplyRequest, FeedbackSettings, MessageReceiptRequest,
    ProductFeedbackCreateRequest,
    ProductFeedbackStatus,
    ProductFeedbackUpdateRequest,
    ProfileUpdateRequest,
    RecoveryCodeVerifyRequest,
    ReferralClaimRequest,
    ReferralCodeUpdateRequest,
    ReferralSettingsUpdateRequest,
    ReportCreateRequest,
    RespondsNowRequest,
    ReviewReplyRequest,
    ReviewCreateRequest,
    ServiceCreateRequest,
    ServiceMode,
    SessionReportRequest,
    VerificationRequest,
    VideoReviewRequest,
    UserAccessRequest,
)
from .matching import rank_coaches
from .communications import process_communication_queue, publish_event, schedule_due_communications
from .group_sessions import (
    create_group_schedule,
    create_group_schedules_batch,
    create_group_seat_checkout,
    create_one_off_group_session,
    decide_group_session,
    delete_group_schedule,
    evaluate_due_group_sessions,
    get_admin_group_analytics,
    get_group_session_settings,
    handle_group_seat_cancelled,
    handle_group_seat_confirmed,
    list_coach_group_sessions,
    list_public_group_sessions,
    reconcile_pending_booking_checkouts,
    update_group_session_settings,
    validate_coach_group_cutoffs,
)
from .promo_studio import (
    PromoStudioConfigRequest,
    PromoStudioPhotoRequest,
    delete_coach_promo_photo,
    get_coach_promo_studio,
    save_coach_promo_studio_config,
    upload_coach_promo_photo,
)
from .recognition import (
    evaluate_and_persist_coach,
    evaluate_due_coaches,
    get_admin_recognition_overview,
    get_coach_recognition_dashboard,
    get_distinction_types,
    get_public_recognition_map,
    get_recognition_settings,
    reevaluate_coaches_with_distinction,
    revoke_coach_recognition_for_sanction,
)
from .referrals import (
    claim_referral_attribution,
    compute_partial_refund_credit_restoration,
    evaluate_invited_coach_referral,
    evaluate_referral_for_payment,
    get_admin_referrals_overview,
    get_my_referral_state,
    get_public_coach_referral_recognitions,
    revoke_referral_for_booking_or_payment,
    stripe_card_fingerprint,
    sync_pending_referral_qualifications,
    update_coach_commission_credit_preference,
    update_referral_settings,
    update_user_referral_code,
    validate_referral_code,
)
from .seed import CATEGORIES, COACHES
from .service_covers import (
    SERVICE_COVER_BUCKET,
    SERVICE_COVER_CACHE_CONTROL,
    SERVICE_COVER_MAX_BYTES,
    SERVICE_COVER_MAX_HEIGHT,
    SERVICE_COVER_MAX_WIDTH,
    SERVICE_COVER_MIN_HEIGHT,
    SERVICE_COVER_MIN_WIDTH,
    SERVICE_COVER_PAYLOAD_MAX_BYTES,
    SERVICE_THUMB_MAX_BYTES,
    SERVICE_THUMB_MAX_HEIGHT,
    SERVICE_THUMB_MAX_WIDTH,
    SERVICE_THUMB_MIN_HEIGHT,
    SERVICE_THUMB_MIN_WIDTH,
    attach_service_cover_urls,
    decode_base64_image,
    inspect_cover_image,
    remove_service_cover_assets,
    service_cover_url,
)
from .social_links import sanitize_public_social_links
from .stats_voting import (
    admin_create_poll,
    admin_delete_poll,
    admin_moderate_proposal,
    admin_update_poll,
    build_client_stats,
    build_coach_stats,
    cast_community_vote,
    get_admin_voting_overview,
    get_community_voting_board,
    remove_community_vote,
    submit_feature_proposal,
)
from .services import (
    LOYALTY_MIN_FEE_BPS,
    MAX_TOTP_FACTORS,
    SHOWCASE_FIXTURE_ACCOUNT,
    auth_admin_delete_user_factor,
    auth_admin_get_user_email,
    auth_admin_list_user_factors,
    auth_admin_list_users,
    auth_admin_set_user_ban_duration,
    auth_admin_set_user_access,
    assert_user_capability,
    accepts_booking_date,
    group_bookings_by_session,
    booking_notice_minutes,
    cancel_payment_intent,
    capture_payment_intent,
    client_reward_journey,
    client_reward_terms,
    create_checkout,
    create_package_checkout,
    db,
    exchange_oauth_code,
    generate_recovery_codes,
    notify_user,
    oauth_url,
    provision_meeting,
    refund_destination_payment,
    reconcile_checkout_holds,
    snapshot_service_location,
    storage_signed_url,
    storage_public_url,
    storage_remove,
    storage_upload,
    stripe_account_status,
    stripe_receipt_url,
    validate_booking_schedule,
    verify_recovery_code_hash,
)


logger = logging.getLogger(__name__)

SANCTION_DETAILS_FOR_USER = {
    "account": "el acceso a la cuenta",
    "messaging": "el uso de la mensajería",
    "training": "la participación en nuevos entrenamientos",
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    close_database = getattr(db, "close", None)
    if close_database is not None:
        await close_database()
    await close_auth_client()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="API funcional del marketplace CoachConnect.",
    lifespan=lifespan,
)

DEFAULT_LOCAL_FRONTEND_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}


def local_frontend_origins(frontend_url: str) -> set[str]:
    match = re.fullmatch(r"(https?://)(?:localhost|127\.0\.0\.1)(:[0-9]+)?", frontend_url.rstrip("/"))
    if not match:
        return DEFAULT_LOCAL_FRONTEND_ORIGINS
    scheme, port = match.groups(default="")
    return DEFAULT_LOCAL_FRONTEND_ORIGINS | {f"{scheme}{host}{port}" for host in ("localhost", "127.0.0.1")}


allowed_origins = {settings.frontend_url.rstrip("/")} | DEFAULT_LOCAL_FRONTEND_ORIGINS
if settings.environment in {"development", "test", "testing"}:
    allowed_origins |= local_frontend_origins(settings.frontend_url)

app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(allowed_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(client_profiles_router)
app.include_router(together_router)


def frontend_url_for_request(request: Request) -> str:
    """Keep local Checkout redirects on the origin that owns the auth session."""
    origin = request.headers.get("origin", "").rstrip("/")
    if settings.environment in {"development", "test", "testing"} and origin in local_frontend_origins(settings.frontend_url):
        return origin
    return settings.frontend_url.rstrip("/")


@app.get("/health", tags=["system"])
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "environment": settings.environment,
        "database": "configured" if db.ready else "demo",
        "stripe": "configured" if settings.stripe_secret_key else "demo",
    }


async def assert_participant(conversation_id: str, user_id: str) -> dict[str, Any]:
    rows = await db.select("conversations", id=f"eq.{conversation_id}")
    if not rows or user_id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Conversación no encontrada")
    return rows[0]


async def assert_not_blocked(first_user_id: str, second_user_id: str) -> None:
    direct, reverse = await asyncio.gather(
        db.select("blocked_users", blocker_id=f"eq.{first_user_id}", blocked_id=f"eq.{second_user_id}"),
        db.select("blocked_users", blocker_id=f"eq.{second_user_id}", blocked_id=f"eq.{first_user_id}"),
    )
    if direct or reverse:
        raise HTTPException(403, "No puedes contactar con este usuario")


async def admin_permission(user_id: str) -> dict[str, Any] | None:
    rows = await db.select("admin_permissions", user_id=f"eq.{user_id}")
    return rows[0] if rows else None


def admin_flags(permission: dict[str, Any] | None) -> dict[str, bool]:
    return {
        "admin_enabled": bool(permission),
        "admin_owner": bool(permission and permission.get("is_owner")),
        "admin_maximum": bool(permission and permission.get("is_maximum")),
    }


async def assert_admin(user_id: str) -> None:
    if not await admin_permission(user_id):
        raise HTTPException(403, "Acceso reservado al equipo de CoachConnect")


@app.post("/api/v1/product-feedback", tags=["feedback"])
async def submit_product_feedback(
    payload: ProductFeedbackCreateRequest,
    authorization: str | None = Header(default=None),
) -> dict[str, bool]:
    user = await current_user(authorization)
    if user.is_anonymous:
        raise HTTPException(401, "Inicia sesión con una cuenta para enviar feedback")
    result = await db.rpc("submit_account_feedback", {
        "p_author": user.id, "p_email": user.email, "p_submission": str(payload.submission_id),
        "p_kind": payload.kind, "p_message": payload.message,
    })
    if "retry_after" in result:
        seconds = max(1, int(result["retry_after"]))
        minutes = (seconds + 59) // 60
        wait = "1 minuto" if minutes == 1 else f"{minutes} minutos"
        raise HTTPException(429, f"Podrás enviar otro mensaje en {wait}.", headers={"Retry-After": str(seconds)})
    if not result.get("received"):
        raise HTTPException(409, "El identificador de envío ya se ha utilizado.")
    return {"received": True}


async def history_rows(table: str, *, order: str = "created_at.desc,id.desc", **filters: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    while True:
        page = await db.select(table, **filters, order=order, limit="100", offset=str(len(rows)))
        rows.extend(page)
        if len(page) < 100:
            return rows


async def history_related(table: str, fields: str, ids: list[str], key: str = "id") -> list[dict[str, Any]]:
    # Keep PostgREST filter URLs bounded even for long histories.
    rows = []
    for start in range(0, len(ids), 80):
        condition = {key: f"in.({','.join(ids[start:start + 80])})"}
        if key == "id":
            rows.extend(await db.select(table, select=fields, **condition))
        else:
            rows.extend(await history_rows(table, select=fields, **condition))
    return rows


@app.get("/api/v1/me/feedback", tags=["account"])
async def my_feedback(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    reviews_rows, product_feedback_rows = await asyncio.gather(
        history_rows(
            "reviews",
            select="id,booking_id,subject_id,target_role,rating,comment,revealed_at,created_at,review_replies(id,body,created_at)",
            author_id=f"eq.{user.id}",
        ),
        history_rows(
            "product_feedback",
            select="id,kind,message,status,linked_poll_id,created_at,reply,replied_at",
            author_id=f"eq.{user.id}",
        ),
    )
    subject_ids = sorted({row["subject_id"] for row in reviews_rows if row.get("subject_id")})
    booking_ids = sorted({row["booking_id"] for row in reviews_rows if row.get("booking_id")})
    subjects, bookings_rows = await asyncio.gather(
        history_related("profiles", "id,display_name", subject_ids),
        history_related("bookings", "id,starts_at,coach_services(name)", booking_ids),
    )
    subjects_by_id = {row["id"]: row for row in subjects}
    bookings_by_id = {row["id"]: row for row in bookings_rows}
    formatted_reviews: list[dict[str, Any]] = []
    for row in reviews_rows:
        replies = row.get("review_replies")
        if isinstance(replies, dict):
            replies = [replies]
        first_reply = replies[0] if isinstance(replies, list) and replies else None
        booking_info = bookings_by_id.get(row.get("booking_id"), {})
        service_info = booking_info.get("coach_services") if isinstance(booking_info.get("coach_services"), dict) else {}
        subject_info = subjects_by_id.get(row.get("subject_id"), {})
        formatted_reviews.append({
            "id": row["id"],
            "booking_id": row.get("booking_id"),
            "target_role": row.get("target_role"),
            "rating": row.get("rating"),
            "comment": row.get("comment") or "",
            "revealed_at": row.get("revealed_at"),
            "created_at": row.get("created_at"),
            "subject_name": subject_info.get("display_name") or "Entrenador",
            "service_name": service_info.get("name") or "Sesión de entrenamiento",
            "session_starts_at": booking_info.get("starts_at"),
            "reply": first_reply,
        })
    return {
        "reviews": formatted_reviews,
        "product_feedback": product_feedback_rows,
    }


@app.get("/api/v1/me/incidents", tags=["account"])
async def my_incidents(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    reports_rows, session_report_rows, active_disputed_bookings, resolved_disputed_bookings = await asyncio.gather(
        history_rows(
            "reports",
            select="id,reported_user_id,conversation_id,reason,details,status,created_at",
            reporter_id=f"eq.{user.id}",
        ),
        history_rows(
            "session_reports",
            select="id,booking_id,outcome,circumstances,note,created_at",
            author_id=f"eq.{user.id}",
            outcome="neq.attended",
        ),
        history_rows(
            "bookings",
            select="id,consumer_id,coach_id,status,outcome_status,starts_at,dispute_opened_at,dispute_deadline_at,dispute_ruling,dispute_resolution_type,dispute_resolution_note,dispute_resolved_at,coach_services(name)",
            or_=f"(consumer_id.eq.{user.id},coach_id.eq.{user.id})",
            status="eq.disputed",
            order="starts_at.desc,id.desc",
        ),
        history_rows(
            "bookings",
            select="id,consumer_id,coach_id,status,outcome_status,starts_at,dispute_opened_at,dispute_deadline_at,dispute_ruling,dispute_resolution_type,dispute_resolution_note,dispute_resolved_at,coach_services(name)",
            or_=f"(consumer_id.eq.{user.id},coach_id.eq.{user.id})",
            dispute_resolved_at="not.is.null",
            order="starts_at.desc,id.desc",
        ),
    )
    disputed_map: dict[str, dict[str, Any]] = {}
    for row in active_disputed_bookings:
        disputed_map[row["id"]] = row
    for row in resolved_disputed_bookings:
        if row.get("dispute_resolved_at") and row["id"] not in disputed_map:
            disputed_map[row["id"]] = row
    disputed_bookings = list(disputed_map.values())
    reported_booking_ids = sorted({
        row["booking_id"] for row in session_report_rows if row.get("booking_id")
    } - {row["id"] for row in disputed_bookings})
    extra_bookings = await history_related(
        "bookings", "id,consumer_id,coach_id,status,outcome_status,starts_at,dispute_opened_at,dispute_deadline_at,dispute_ruling,dispute_resolution_type,dispute_resolution_note,dispute_resolved_at,coach_services(name)", reported_booking_ids,
    )
    bookings_by_id = {row["id"]: row for row in [*disputed_bookings, *extra_bookings]}
    profile_ids = sorted({
        *(row["reported_user_id"] for row in reports_rows if row.get("reported_user_id")),
        *(
            booking["coach_id"] if booking.get("consumer_id") == user.id else booking["consumer_id"]
            for booking in bookings_by_id.values()
            if booking.get("coach_id") and booking.get("consumer_id")
        ),
    })
    profiles = await history_related("profiles", "id,display_name", profile_ids)
    profiles_by_id = {row["id"]: row.get("display_name") for row in profiles}

    formatted_reports = [
        {
            "id": row["id"],
            "reason": row.get("reason") or "",
            "details": row.get("details") or "",
            "status": row.get("status") or "open",
            "created_at": row.get("created_at"),
            "conversation_id": row.get("conversation_id"),
            "reported_user_name": profiles_by_id.get(row.get("reported_user_id")),
        }
        for row in reports_rows
    ]

    seen_booking_ids: set[str] = set()
    formatted_incidents: list[dict[str, Any]] = []
    for row in session_report_rows:
        booking_id = row.get("booking_id")
        if booking_id:
            seen_booking_ids.add(booking_id)
        booking = bookings_by_id.get(booking_id, {})
        service_info = booking.get("coach_services") if isinstance(booking.get("coach_services"), dict) else {}
        counterparty_id = (
            booking.get("coach_id") if booking.get("consumer_id") == user.id else booking.get("consumer_id")
        )
        formatted_incidents.append({
            "id": row["id"],
            "booking_id": booking_id,
            "outcome": row.get("outcome") or "attended_with_issues",
            "circumstances": row.get("circumstances") or [],
            "note": row.get("note") or "",
            "created_at": row.get("created_at"),
            "booking_status": booking.get("status") or "completed",
            "outcome_status": booking.get("outcome_status"),
            "service_name": service_info.get("name") or "Sesión de entrenamiento",
            "counterparty_name": profiles_by_id.get(counterparty_id) or "Participante",
            "session_starts_at": booking.get("starts_at"),
            "dispute_deadline_at": booking.get("dispute_deadline_at"),
            "dispute_resolution_type": booking.get("dispute_resolution_type"),
            "dispute_ruling": booking.get("dispute_ruling"),
            "dispute_resolution_note": booking.get("dispute_resolution_note"),
            "dispute_resolved_at": booking.get("dispute_resolved_at"),
            "role": "coach" if booking.get("coach_id") == user.id else "consumer",
        })
    for booking in disputed_bookings:
        if booking["id"] in seen_booking_ids:
            continue
        service_info = booking.get("coach_services") if isinstance(booking.get("coach_services"), dict) else {}
        counterparty_id = (
            booking.get("coach_id") if booking.get("consumer_id") == user.id else booking.get("consumer_id")
        )
        formatted_incidents.append({
            "id": f"dispute-{booking['id']}",
            "booking_id": booking["id"],
            "outcome": booking.get("outcome_status") or "disputed",
            "circumstances": [],
            "note": "",
            "created_at": booking.get("dispute_opened_at") or booking.get("starts_at"),
            "booking_status": booking.get("status") or "disputed",
            "outcome_status": booking.get("outcome_status"),
            "service_name": service_info.get("name") or "Sesión de entrenamiento",
            "counterparty_name": profiles_by_id.get(counterparty_id) or "Participante",
            "session_starts_at": booking.get("starts_at"),
            "dispute_deadline_at": booking.get("dispute_deadline_at"),
            "dispute_resolution_type": booking.get("dispute_resolution_type"),
            "dispute_ruling": booking.get("dispute_ruling"),
            "dispute_resolution_note": booking.get("dispute_resolution_note"),
            "dispute_resolved_at": booking.get("dispute_resolved_at"),
            "role": "coach" if booking.get("coach_id") == user.id else "consumer",
        })

    return {
        "reports": formatted_reports,
        "session_incidents": sorted(formatted_incidents, key=lambda row: row["created_at"] or "", reverse=True),
    }


CATEGORY_IMAGE_BUCKET = "category-images"
CATEGORY_IMAGE_LIMIT = 3 * 1024 * 1024


def category_image_url(row: dict[str, Any]) -> str | None:
    path = row.get("image_path")
    return storage_public_url(CATEGORY_IMAGE_BUCKET, path) if path else None


@app.get("/api/v1/categories", response_model=list[Category], tags=["catalog"])
async def list_categories() -> list[Category]:
    if not db.ready:
        return CATEGORIES
    rows = await db.select("categories", active="eq.true", order="sort_order.asc,name_es.asc")
    children: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        if row["parent_id"]:
            children.setdefault(row["parent_id"], []).append(row)
    return [
        Category(
            id=row["slug"], name=row["name_es"], name_en=row["name_en"],
            icon_key=row.get("icon_key"),
            subcategories=[item["name_es"] for item in children.get(row["id"], [])],
            subcategories_en=[item["name_en"] for item in children.get(row["id"], [])],
            subcategory_icons=[item.get("icon_key") for item in children.get(row["id"], [])],
            image_url=category_image_url(row), image_hidden=row.get("image_hidden", False),
        )
        for row in rows if row["parent_id"] is None
    ]


PUBLIC_COACH_SELECT = (
    "user_id,headline,bio,city,mode,verification_status,responds_now,rating,review_count,min_booking_notice_minutes,"
    "languages,public_venue,preferred_video_provider,profiles(display_name,avatar_url),"
    "coach_services(id,category_id,name,description,mode,duration_minutes,price_cents,regular_price_cents,package_size,active,"
    "offer_type,booking_mode,expiry_days,cadence_weeks,acceptance_window_hours,request_booking_notice_minutes,"
    "public_area_label,public_area,public_city,location_policy,excluded_weeks,booking_start_date,booking_end_date,"
    "booking_window_days,available_weekdays,available_start_time,available_end_time,recurring_schedule_mode,"
    "service_format,min_participants,max_participants,group_min_check_hours,group_final_confirm_hours,"
    "cover_image_path,cover_thumb_path,"
    "categories(id,slug,name_es,parent_id,icon_key))"
)


async def remote_coaches() -> list[CoachSummary]:
    if not db.ready:
        if settings.demo_mode and settings.environment in {"development", "test", "testing"}:
            return COACHES
        raise HTTPException(503, "La base de datos no está configurada")
    now_iso = datetime.now(timezone.utc).isoformat()
    rows, category_rows, upcoming_group_rows = await asyncio.gather(
        db.select(
            "coach_profiles",
            select=(f"{PUBLIC_COACH_SELECT},latitude,longitude,matching_metrics_for_coach("
                    "first_verified_at,completed_sessions,reliability_percent,median_response_minutes)"),
            verification_status="eq.verified",
        ),
        db.select("categories", select="id,slug,parent_id", active="eq.true"),
        db.select(
            "group_sessions",
            select="id,service_id,starts_at,max_participants,status",
            status="in.(open,awaiting_coach_decision,confirmed,confirmed_reduced)",
            starts_at=f"gt.{now_iso}",
            order="starts_at.asc",
        ),
    )
    upcoming_group_ids = [item["id"] for item in upcoming_group_rows]
    active_group_bookings = (
        await group_bookings_by_session(
            db, upcoming_group_ids,
            select="group_session_id",
            status="in.(pending_payment,confirmed)",
        )
        if upcoming_group_ids
        else []
    )
    seats_by_group_session: dict[str, int] = {}
    for b in active_group_bookings:
        gid = b.get("group_session_id")
        if gid:
            seats_by_group_session[gid] = seats_by_group_session.get(gid, 0) + 1
    groups_by_service: dict[str, list[dict[str, Any]]] = {}
    for gs in upcoming_group_rows:
        groups_by_service.setdefault(gs["service_id"], []).append(gs)

    categories_by_id = {item["id"]: item for item in category_rows}
    recognition_by_coach = await get_public_recognition_map([row["user_id"] for row in rows], database=db)

    result: list[CoachSummary] = []
    for row in rows:
        rec = recognition_by_coach.get(row["user_id"]) or {}
        metrics = MatchingMetrics.model_validate(row.get("matching_metrics_for_coach") or {})
        services = [item for item in row.get("coach_services", []) if item.get("active")]
        # Keep the cheapest offer first when several offers from this coach fit equally well.
        services.sort(key=lambda item: (item["price_cents"] / (item.get("package_size") or 1), item["price_cents"], item["id"]))
        for service in services:
            category = service.get("categories") or {}
            parent = categories_by_id.get(category.get("parent_id"))
            package_size = service.get("package_size") or 1
            service_format = service.get("service_format") or "individual"
            service_groups = [
                group for group in groups_by_service.get(service["id"], [])
                if accepts_booking_date(service, datetime.fromisoformat(group["starts_at"]).astimezone(ZoneInfo("Europe/Madrid")).date())
            ]
            point = service.get("public_area") or (row.get("public_venue") or {}).get("point")
            if not point and not service.get("public_city") and row.get("latitude") is not None and row.get("longitude") is not None:
                point = {"latitude": round(float(row["latitude"]), 2), "longitude": round(float(row["longitude"]), 2)}
            next_group = next(
                (gs for gs in service_groups if seats_by_group_session.get(gs["id"], 0) < int(gs["max_participants"])),
                service_groups[0] if service_groups else None,
            )
            next_group_seats_left = (
                max(0, int(next_group["max_participants"]) - seats_by_group_session.get(next_group["id"], 0))
                if next_group
                else None
            )
            training = MatchTraining(
                id=service["id"],
                name=service["name"],
                discipline=category.get("name_es"),
                icon_key=category.get("icon_key"),
                duration_minutes=service.get("duration_minutes"),
                price_cents=service["price_cents"],
                package_size=package_size,
                offer_type=service.get("offer_type") or ("flex_pack" if package_size > 1 else "single"),
                service_format="group" if service_format == "group" else "individual",
                min_participants=service.get("min_participants"),
                max_participants=service.get("max_participants"),
                next_group_session_at=next_group["starts_at"] if next_group else None,
                next_group_seats_left=next_group_seats_left,
                upcoming_group_sessions_count=len(service_groups),
                recurring_schedule_mode=service.get("recurring_schedule_mode"),
                cadence_weeks=service.get("cadence_weeks"),
                cover_url=service_cover_url(service.get("cover_image_path")),
                cover_thumb_url=service_cover_url(service.get("cover_thumb_path")),
            )
            result.append(CoachSummary(
                id=row["user_id"],
                area=point,
                name=(row.get("profiles") or {}).get("display_name", "Entrenador CoachConnect"),
                avatar_url=(row.get("profiles") or {}).get("avatar_url"),
                specialty=row["headline"] or training.name,
                category=(parent or category).get("slug", "fitness"),
                mode=service.get("mode") or row["mode"],
                city=service.get("public_city") or row.get("city") or "Online",
                rating=float(row["rating"]),
                reviews=row["review_count"],
                price_from=training.price_cents / (100 * package_size),
                next_slot="Consulta su agenda",
                responds_now=row["responds_now"],
                verified=row["verification_status"] == "verified",
                featured=bool(rec.get("featured")),
                featured_icon=rec.get("featured_icon") or "award",
                rising_star=bool(rec.get("rising_star")),
                rising_star_icon=rec.get("rising_star_icon") or "sprout",
                public_milestones=rec.get("public_milestones") or [],
                languages=row.get("languages") or ["es"],
                specialties=[value for value in (training.name, service.get("description"), training.discipline, category.get("slug")) if value],
                training=training,
                matching_metrics=metrics,
            ))
    return result


async def get_matching_settings() -> MatchingSettings:
    if not db.ready:
        return MatchingSettings()
    rows = await db.select("matching_settings", select=",".join(MatchingSettings.model_fields), id="eq.1")
    return MatchingSettings.model_validate(rows[0]) if rows else MatchingSettings()


@app.post("/api/v1/matching/search", response_model=MatchResponse, tags=["matching"])
async def match_coaches(request: MatchRequest) -> MatchResponse:
    coaches, config = await asyncio.gather(remote_coaches(), get_matching_settings())
    return rank_coaches(coaches, request, config)


@app.post("/api/v1/admin/matching/search", tags=["admin"], include_in_schema=False)
async def admin_match_coaches(
    request: MatchRequest,
    response: Response,
    user: AuthUser = Depends(current_user),
) -> AdminMatchResponse:
    await assert_admin(user.id)
    result = await match_coaches(request)
    response.headers["Cache-Control"] = "private, no-store"
    return AdminMatchResponse(
        items=result.items,
        relaxed_filter=result.relaxed_filter,
        scores=result.internal_scores,
        breakdowns=result.internal_breakdowns,
    )


@lru_cache(maxsize=512)
def showcase_connect_ready(account_id: str, interval: int) -> bool:
    if account_id == SHOWCASE_FIXTURE_ACCOUNT:
        return settings.environment == "development" and settings.showcase_fixtures_enabled
    # Each account is checked at most once per five-minute interval.
    return stripe_account_status(account_id)["ready"]


@app.get("/api/v1/home/showcases", tags=["catalog"])
async def home_showcases(session_seed: UUID, city: str = Query("", max_length=120),
                         category: str = Query("", max_length=100)) -> dict[str, Any]:
    if not db.ready:
        return {"items": []}
    skip_services: set[str] = set()
    skip_coaches: set[str] = set()
    checked: set[str] = set()
    while True:
        selection = await db.rpc("home_showcases", {
            "p_session": str(session_seed), "p_city": city.strip(), "p_category": category.strip(),
            "p_skip_services": list(skip_services), "p_skip_coaches": list(skip_coaches),
        })
        items = selection["items"]
        candidates = {item["service_id"]: item for item in items if item["service_id"] not in checked}

        async def check(item: dict[str, Any]) -> None:
            ready = await asyncio.to_thread(showcase_connect_ready, item["stripe_account_id"], int(monotonic() // 300))
            if not ready:
                skip_coaches.add(item["coach_id"])
            elif item["offer_type"] != "flex_pack":
                slots = await coach_slots(item["coach_id"], item["service_id"], days=None)
                minimum = item["package_size"] if item.get("flexible_plan") else 1
                if len(slots["items"]) < minimum:
                    skip_services.add(item["service_id"])
            checked.add(item["service_id"])

        await asyncio.gather(*(check(item) for item in candidates.values()))
        if all(item["coach_id"] not in skip_coaches and item["service_id"] not in skip_services for item in items):
            private_keys = {"stripe_account_id", "offer_type", "package_size", "flexible_plan"}
            return {"items": [{key: value for key, value in item.items() if key not in private_keys} for item in items]}


@app.post("/api/v1/home/showcases/events", tags=["catalog"])
async def showcase_event(payload: ShowcaseEvent) -> dict[str, bool]:
    column = "impression_at" if payload.event == "impression" else "profile_at"
    await db.update("showcase_placements", {column: datetime.now(timezone.utc).isoformat()},
                    session_key=f"eq.{payload.session_key}", kind=f"eq.{payload.kind}",
                    coach_id=f"eq.{payload.coach_id}", **{column: "is.null"})
    return {"ok": True}


@app.get("/api/v1/admin/showcases", tags=["admin"], include_in_schema=False)
async def admin_showcases(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    config, metrics = await asyncio.gather(db.select("showcase_settings", id="eq.1"), db.select("showcase_metrics"))
    return {"settings": config[0], "metrics": metrics}


@app.put("/api/v1/admin/showcases", tags=["admin"], include_in_schema=False)
async def save_showcases(payload: ShowcaseSettings, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return (await db.update("showcase_settings", {**payload.model_dump(), "updated_by": user.id}, id="eq.1"))[0]


@app.get("/api/v1/admin/loyalty", tags=["admin"], include_in_schema=False)
async def admin_loyalty(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    config, metrics = await asyncio.gather(db.select("loyalty_settings", id="eq.1"), db.select("loyalty_retention"))
    return {"settings": config[0], "metrics": metrics}


@app.put("/api/v1/admin/loyalty", tags=["admin"], include_in_schema=False)
async def save_loyalty(payload: LoyaltySettings, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return (await db.update("loyalty_settings", {**payload.model_dump(), "updated_by": user.id}, id="eq.1"))[0]


@app.get("/api/v1/loyalty", tags=["payments"])
async def loyalty_journey(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await client_reward_journey(user.id)


@app.get("/api/v1/loyalty/quote/{service_id}", tags=["payments"])
async def loyalty_quote(service_id: UUID, user: AuthUser = Depends(current_user)) -> dict[str, int]:
    from .recognition import effective_platform_fee_terms
    services = await db.select("coach_services", select="coach_id,price_cents", id=f"eq.{service_id}", active="eq.true")
    if not services:
        raise HTTPException(404, "Servicio no disponible")
    service = services[0]
    price = service["price_cents"]
    wallet, terms = await asyncio.gather(client_reward_terms(user.id), effective_platform_fee_terms(user.id, service["coach_id"], price))
    floor = (price * max(LOYALTY_MIN_FEE_BPS, terms["min_fee_floor_bps"]) + 9999) // 10000
    return {"credit_cents": max(0, min(wallet["balance_cents"], terms["platform_fee_cents"] - floor)), "price_cents": price}


@app.get("/api/v1/referrals/validate", tags=["referrals"])
async def check_referral_code(code: str = Query(..., min_length=1, max_length=64)) -> dict[str, Any]:
    return await validate_referral_code(code, database=db)


@app.get("/api/v1/referrals/me", tags=["referrals"])
async def my_referrals(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await get_my_referral_state(user.id, database=db)


@app.patch("/api/v1/referrals/code", tags=["referrals"])
async def update_my_referral_code(
    payload: ReferralCodeUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await update_user_referral_code(
        user.id,
        payload.code,
        program=payload.program,
        database=db,
    )


@app.patch("/api/v1/referrals/coach-credit-toggle", tags=["referrals"])
async def toggle_coach_commission_credit(
    payload: CoachCommissionCreditToggleRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, bool]:
    return await update_coach_commission_credit_preference(
        user.id,
        payload.apply_commission_credit,
        database=db,
    )


@app.get("/api/v1/admin/referrals", tags=["admin"], include_in_schema=False)
async def admin_referrals(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return await get_admin_referrals_overview(database=db)


@app.put("/api/v1/admin/referrals", tags=["admin"], include_in_schema=False)
async def save_admin_referrals(
    payload: ReferralSettingsUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    saved = await update_referral_settings(payload.model_dump(), user.id, database=db)
    return {"settings": saved}


@app.post("/api/v1/referrals/claim", tags=["referrals"])
async def claim_my_referral(
    payload: ReferralClaimRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await claim_referral_attribution(
        invited_user_id=user.id,
        invited_email=user.email,
        raw_code=payload.code,
        source=payload.source,
        landing_path=payload.landing_path,
        landing_kind=payload.landing_kind,
        referrer_program=payload.referrer_program,
        captured_at=payload.captured_at,
        post_signup_manual=payload.post_signup_manual,
        referrer_email_lookup=auth_admin_get_user_email,
        database=db,
    )


@app.get("/api/v1/coaches/{coach_id}", tags=["catalog"])
async def coach_detail(coach_id: str) -> dict[str, Any]:
    if db.ready:
        rows = await db.select(
            "coach_profiles",
            select=f"{PUBLIC_COACH_SELECT},social_links,video_path,video_status",
            user_id=f"eq.{coach_id}",
            verification_status="eq.verified",
        )
        if rows:
            row = rows[0]
            video_path = row.pop("video_path", None)
            video_status = row.pop("video_status", None)
            row["social_links"] = sanitize_public_social_links(row.get("social_links"))
            row["coach_services"] = [
                attach_service_cover_urls(service)
                for service in row.get("coach_services", [])
                if service.get("active")
            ]
            row["presentation_video_url"] = (
                await storage_signed_url("coach-videos", video_path, expires_in=3600)
                if video_path and video_status == "approved"
                else None
            )
            recognition_map, referral_recognition_map = await asyncio.gather(
                get_public_recognition_map([coach_id], database=db),
                get_public_coach_referral_recognitions([coach_id], database=db),
            )
            row["recognition"] = recognition_map.get(coach_id) or {
                "featured": False,
                "featured_icon": "award",
                "rising_star": False,
                "rising_star_icon": "sprout",
                "public_milestones": [],
            }
            row["referral_recognitions"] = referral_recognition_map.get(coach_id, [])
            return row
    if db.ready:
        raise HTTPException(404, "Entrenador no encontrado")
    demo = next((coach for coach in COACHES if coach.id == coach_id), None)
    if not demo:
        raise HTTPException(404, "Entrenador no encontrado")
    return demo.model_dump()


@app.get("/api/v1/coaches/{coach_id}/slots", tags=["catalog"])
async def coach_slots(coach_id: str, service_id: str, days: int | None = Query(default=None, ge=1, le=731)) -> dict[str, Any]:
    services = await db.select("coach_services", id=f"eq.{service_id}", coach_id=f"eq.{coach_id}", active="eq.true")
    if not services:
        raise HTTPException(404, "Servicio no encontrado")
    service = services[0]
    if service.get("service_format") == "group":
        group_data = await list_public_group_sessions(coach_id, service_id=service_id, database=db)
        return {
            "items": [
                {"starts_at": item["starts_at"], "ends_at": item["ends_at"], "group_session_id": item["id"]}
                for item in group_data["items"]
                if item.get("seats_remaining", 0) > 0
            ]
        }
    now = datetime.now(timezone.utc)
    today = now.astimezone(ZoneInfo("Europe/Madrid")).date()
    service_horizon_days = int(service.get("booking_window_days") or 31)
    if service.get("booking_end_date"):
        service_horizon_days = min(732, (date.fromisoformat(service["booking_end_date"]) - today).days + 1)
        if service_horizon_days <= 0:
            return {"items": []}
    requested_days = min(days or service_horizon_days, service_horizon_days)
    service_weekdays = set(service.get("available_weekdays") or range(7))
    service_start_time = datetime_time.fromisoformat(service.get("available_start_time") or "00:00")
    service_end_time = datetime_time.fromisoformat(service.get("available_end_time") or "23:59:59")
    duration = timedelta(minutes=service["duration_minutes"])
    anchor_horizon = now + timedelta(days=requested_days)
    horizon = anchor_horizon
    rules, coach_profiles, exceptions, reservations, group_sessions = await asyncio.gather(
        db.select("availability_rules", select="weekday,starts_at,ends_at,timezone", coach_id=f"eq.{coach_id}"),
        db.select("coach_profiles", select="min_booking_notice_minutes", user_id=f"eq.{coach_id}"),
        db.select(
            "availability_exceptions",
            select="starts_at,ends_at,available",
            coach_id=f"eq.{coach_id}",
            ends_at=f"gte.{now.isoformat()}",
            starts_at=f"lte.{horizon.isoformat()}",
        ),
        db.select(
            "bookings",
            select="id,starts_at,ends_at,status",
            coach_id=f"eq.{coach_id}",
            ends_at=f"gte.{now.isoformat()}",
            starts_at=f"lte.{horizon.isoformat()}",
            status="in.(pending_payment,confirmed)",
        ),
        db.select(
            "group_sessions",
            select="starts_at,ends_at",
            coach_id=f"eq.{coach_id}",
            ends_at=f"gte.{now.isoformat()}",
            starts_at=f"lte.{horizon.isoformat()}",
            status="in.(open,awaiting_coach_decision,confirmed,confirmed_reduced)",
        ),
    )

    pending_res_ids = [item["id"] for item in reservations if item.get("status") == "pending_payment" and item.get("id")]
    if pending_res_ids and await reconcile_pending_booking_checkouts(pending_res_ids, database=db):
        reservations = await db.select(
            "bookings",
            select="id,starts_at,ends_at,status",
            coach_id=f"eq.{coach_id}",
            ends_at=f"gte.{now.isoformat()}",
            starts_at=f"lte.{horizon.isoformat()}",
            status="in.(pending_payment,confirmed)",
        )

    blocked = [
        (
            datetime.fromisoformat(item["starts_at"].replace("Z", "+00:00")),
            datetime.fromisoformat(item["ends_at"].replace("Z", "+00:00")),
        )
        for item in [*reservations, *group_sessions, *(item for item in exceptions if not item["available"])]
    ]
    windows: list[tuple[datetime, datetime]] = []
    for offset in range(requested_days + 1):
        target = today + timedelta(days=offset)
        if target.weekday() not in service_weekdays or not accepts_booking_date(service, target):
            continue
        for rule in rules:
            if target.weekday() != rule["weekday"]:
                continue
            zone = ZoneInfo(rule.get("timezone") or "Europe/Madrid")
            start = datetime.combine(target, max(datetime_time.fromisoformat(rule["starts_at"]), service_start_time), tzinfo=zone).astimezone(timezone.utc)
            end = datetime.combine(target, min(datetime_time.fromisoformat(rule["ends_at"]), service_end_time), tzinfo=zone).astimezone(timezone.utc)
            if end <= start:
                continue
            windows.append((start, end))
    exception_zone = ZoneInfo("Europe/Madrid")
    for item in exceptions:
        if not item["available"]:
            continue
        exception_start = datetime.fromisoformat(item["starts_at"].replace("Z", "+00:00"))
        exception_end = datetime.fromisoformat(item["ends_at"].replace("Z", "+00:00"))
        local_start = exception_start.astimezone(exception_zone)
        if local_start.weekday() not in service_weekdays or not accepts_booking_date(service, local_start.date()):
            continue
        service_window_start = datetime.combine(local_start.date(), service_start_time, tzinfo=exception_zone).astimezone(timezone.utc)
        service_window_end = datetime.combine(local_start.date(), service_end_time, tzinfo=exception_zone).astimezone(timezone.utc)
        window_start = max(exception_start, service_window_start)
        window_end = min(exception_end, service_window_end)
        if window_end > window_start:
            windows.append((window_start, window_end))

    items: list[dict[str, str]] = []
    coach_profile = coach_profiles[0] if coach_profiles else {"min_booking_notice_minutes": 30}
    notice_minutes = booking_notice_minutes(service, coach_profile)
    earliest = now + timedelta(minutes=notice_minutes)
    for window_start, window_end in sorted(windows):
        cursor = max(window_start, earliest)
        cursor = cursor.replace(second=0, microsecond=0)
        remainder = cursor.minute % 30
        if remainder:
            cursor += timedelta(minutes=30 - remainder)
        while cursor + duration <= window_end:
            slot_end = cursor + duration
            if not any(cursor < blocked_end and slot_end > blocked_start for blocked_start, blocked_end in blocked):
                items.append({"starts_at": cursor.isoformat(), "ends_at": slot_end.isoformat()})
            cursor += timedelta(minutes=30)
    if service.get("offer_type") == "recurring_plan" and service.get("recurring_schedule_mode", "fixed") == "fixed":
        timezone_name = rules[0].get("timezone") if rules else "Europe/Madrid"
        zone = ZoneInfo(timezone_name or "Europe/Madrid")
        available_starts = {item["starts_at"] for item in items}
        cadence = int(service.get("cadence_weeks") or 1)
        count = int(service.get("package_size") or 1)
        anchors: list[dict[str, Any]] = []
        for item in items:
            anchor = datetime.fromisoformat(item["starts_at"])
            if anchor > anchor_horizon:
                continue
            local_anchor = anchor.astimezone(zone)
            occurrences = [
                (local_anchor + timedelta(weeks=index * cadence)).astimezone(timezone.utc).isoformat()
                for index in range(count)
            ]
            if all(start in available_starts for start in occurrences):
                anchors.append({**item, "occurrences": occurrences})
        return {"items": anchors}
    return {"items": [item for item in items if datetime.fromisoformat(item["starts_at"]) <= anchor_horizon]}


@app.get("/api/v1/me", tags=["account"])
async def me(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows, permission = await asyncio.gather(
        db.select("profiles", id=f"eq.{user.id}"), admin_permission(user.id),
    )
    profile = rows[0] if rows else {
        "id": user.id,
        "display_name": (user.email or "Usuario").split("@")[0],
        "role": "consumer",
    }
    return {
        **profile, "email": user.email, **admin_flags(permission),
        "admin_maximum_available": bool(permission and "is_maximum" in permission),
    }


def _summarize_recovery_codes(rows: list[dict[str, Any]]) -> dict[str, Any]:
    remaining = sum(1 for row in rows if not row.get("used_at"))
    used = len(rows) - remaining
    created_at = max((row.get("created_at") for row in rows if row.get("created_at")), default=None)
    return {
        "total": len(rows),
        "remaining": remaining,
        "used": used,
        "created_at": created_at,
    }


@app.get("/api/v1/me/mfa/recovery-codes", tags=["account"])
async def my_mfa_recovery_codes(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.select(
        "mfa_recovery_codes",
        select="id,created_at,used_at",
        user_id=f"eq.{user.id}",
        order="created_at.desc",
    )
    return _summarize_recovery_codes(rows)


@app.post("/api/v1/me/mfa/recovery-codes/regenerate", tags=["account"])
async def regenerate_my_mfa_recovery_codes(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    factors = await auth_admin_list_user_factors(user.id)
    verified_totp = [
        item for item in factors
        if item.get("factor_type") == "totp" and item.get("status") == "verified"
    ]
    if not verified_totp:
        raise HTTPException(409, "Activa al menos una app autenticadora antes de generar códigos de seguridad")

    await db.delete("mfa_recovery_codes", user_id=f"eq.{user.id}")
    display_codes, hashes = generate_recovery_codes()
    created_at = datetime.now(timezone.utc).isoformat()
    await db.insert_many(
        "mfa_recovery_codes",
        [{"user_id": user.id, "code_hash": code_hash, "created_at": created_at} for code_hash in hashes],
    )
    return {
        "codes": display_codes,
        "total": len(display_codes),
        "remaining": len(display_codes),
        "used": 0,
        "created_at": created_at,
    }


@app.post("/api/v1/me/mfa/recovery-codes/verify", tags=["account"])
async def verify_my_mfa_recovery_code(
    payload: RecoveryCodeVerifyRequest,
    auth_session: tuple[AuthUser, str | None] = Depends(current_user_pending_mfa),
) -> dict[str, Any]:
    user, session_id = auth_session
    if not session_id:
        raise HTTPException(400, "No se pudo identificar la sesión actual")
    try:
        UUID(session_id)
    except ValueError as exc:
        raise HTTPException(400, "No se pudo identificar la sesión actual") from exc

    rows = await db.select(
        "mfa_recovery_codes",
        select="id,code_hash,used_at",
        user_id=f"eq.{user.id}",
        used_at="is.null",
    )
    matched = next((row for row in rows if verify_recovery_code_hash(payload.code, row["code_hash"])), None)
    if not matched:
        raise HTTPException(400, "El código de seguridad no es válido o ya se ha utilizado")

    now_iso = datetime.now(timezone.utc).isoformat()
    claimed = await db.request(
        "PATCH",
        "mfa_recovery_codes",
        params={"id": f"eq.{matched['id']}", "used_at": "is.null"},
        json={"used_at": now_iso},
    )
    if not claimed:
        raise HTTPException(400, "El código de seguridad no es válido o ya se ha utilizado")

    await db.upsert(
        "mfa_recovery_sessions",
        {"session_id": session_id, "user_id": user.id, "recovery_code_id": matched["id"], "verified_at": now_iso},
        on_conflict="session_id",
    )
    remaining = max(0, len(rows) - 1)
    return {"verified": True, "remaining": remaining}


@app.get("/api/v1/me/mfa/nicknames", tags=["account"])
async def my_mfa_nicknames(
    auth_session: tuple[AuthUser, str | None] = Depends(current_user_pending_mfa),
) -> dict[str, dict[str, str]]:
    user, _ = auth_session
    rows = await db.select(
        "mfa_factor_nicknames",
        select="factor_id,nickname",
        user_id=f"eq.{user.id}",
    )
    return {"nicknames": {row["factor_id"]: row["nickname"] for row in rows if row.get("factor_id") and row.get("nickname")}}


@app.put("/api/v1/me/mfa/factors/{factor_id}/nickname", tags=["account"])
async def set_my_mfa_factor_nickname(
    factor_id: UUID,
    payload: MfaNicknameRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    factor_key = str(factor_id)
    factors = await auth_admin_list_user_factors(user.id)
    if not any(item.get("id") == factor_key for item in factors):
        raise HTTPException(404, "No se encontró ese autenticador en tu cuenta")

    cleaned = payload.nickname.strip()
    if not cleaned:
        await db.delete("mfa_factor_nicknames", factor_id=f"eq.{factor_key}", user_id=f"eq.{user.id}")
        return {"factor_id": factor_key, "nickname": None}

    updated_at = datetime.now(timezone.utc).isoformat()
    await db.upsert(
        "mfa_factor_nicknames",
        {"factor_id": factor_key, "user_id": user.id, "nickname": cleaned, "updated_at": updated_at},
        on_conflict="factor_id",
    )
    return {"factor_id": factor_key, "nickname": cleaned}


@app.delete("/api/v1/me/mfa/factors/{factor_id}/nickname", tags=["account"])
async def delete_my_mfa_factor_nickname(
    factor_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, bool]:
    await db.delete("mfa_factor_nicknames", factor_id=f"eq.{factor_id}", user_id=f"eq.{user.id}")
    return {"deleted": True}


@app.patch("/api/v1/me", tags=["account"])
async def update_me(payload: ProfileUpdateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    try:
        ZoneInfo(payload.timezone)
    except Exception as exc:
        raise HTTPException(422, "Zona horaria no válida") from exc
    if payload.avatar_url:
        expected_prefix = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/public/avatars/{user.id}/"
        if db.ready and not payload.avatar_url.startswith(expected_prefix):
            raise HTTPException(422, "La foto de perfil debe pertenecer al usuario")
    updated_at = datetime.now(timezone.utc).isoformat()
    profile_payload = {
        "display_name": payload.display_name.strip(),
        "city": payload.city.strip() if payload.city else None,
        "avatar_url": payload.avatar_url,
        "timezone": payload.timezone,
        "updated_at": updated_at,
    }
    rows = await db.update("profiles", profile_payload, id=f"eq.{user.id}")
    if not rows:
        raise HTTPException(404, "Perfil no encontrado")
    if rows[0].get("role") == "coach":
        await db.update(
            "coach_profiles",
            {"city": profile_payload["city"], "updated_at": updated_at, "latitude": None, "longitude": None},
            user_id=f"eq.{user.id}", city=f"isdistinct.{profile_payload['city'] or 'null'}",
        )
    permission = await admin_permission(user.id)
    return {
        **rows[0], "email": user.email, **admin_flags(permission),
        "admin_maximum_available": bool(permission and "is_maximum" in permission),
    }


@app.post("/api/v1/coach/onboarding", tags=["coach"])
async def coach_onboarding(payload: CoachOnboardingRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await db.update(
        "profiles",
        {"display_name": payload.display_name, "city": payload.city, "role": "coach", "updated_at": datetime.now(timezone.utc).isoformat()},
        id=f"eq.{user.id}",
    )
    return await db.upsert(
        "coach_profiles",
        {
            "user_id": user.id,
            "headline": payload.headline,
            "public_venue": payload.public_venue.model_dump() if payload.public_venue and payload.mode.value != "online" else None,
            "latitude": round(payload.area.latitude, 2) if payload.area else None,
            "longitude": round(payload.area.longitude, 2) if payload.area else None,
            "bio": payload.bio,
            "city": payload.city,
            "mode": payload.mode.value,
            "years_experience": payload.years_experience,
            "languages": payload.languages,
            "social_links": payload.social_links.to_storage_dict(),
        },
        "user_id",
    )


@app.get("/api/v1/coach/profile", tags=["coach"])
async def my_coach_profile(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.select(
        "coach_profiles",
        select="*,profiles(display_name,avatar_url),coach_services(*,categories(slug,name_es)),availability_rules(*)",
        user_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Perfil profesional no encontrado")
    row = rows[0]
    private_locations = await db.select("service_private_locations", service_id=f"in.({','.join(service['id'] for service in row.get('coach_services', []))})") if row.get("coach_services") else []
    locations_by_service = {item["service_id"]: item for item in private_locations}
    for service in row.get("coach_services", []):
        service["private_location"] = locations_by_service.get(service["id"])
        attach_service_cover_urls(service, include_moderation=True)
    row["presentation_video_url"] = (
        await storage_signed_url("coach-videos", row["video_path"], expires_in=3600)
        if row.get("video_path")
        else None
    )
    return row


@app.get("/api/v1/coach/recognition", tags=["coach"])
async def coach_recognition(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await get_coach_recognition_dashboard(user.id)


@app.get("/api/v1/coach/promo-studio", tags=["coach"])
async def coach_promo_studio(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await get_coach_promo_studio(user.id)


@app.put("/api/v1/coach/promo-studio/config", tags=["coach"])
async def coach_promo_studio_save_config(
    payload: PromoStudioConfigRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await save_coach_promo_studio_config(user.id, payload)


@app.put("/api/v1/coach/promo-studio/photo", tags=["coach"])
async def coach_promo_studio_upload_photo(
    payload: PromoStudioPhotoRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await upload_coach_promo_photo(user.id, payload)


@app.delete("/api/v1/coach/promo-studio/photo", tags=["coach"])
async def coach_promo_studio_delete_photo(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await delete_coach_promo_photo(user.id)


def split_service_location(payload: ServiceCreateRequest) -> tuple[dict[str, Any], dict[str, Any]]:
    service_data = payload.model_dump(mode="json")
    point = service_data.pop("private_point") or {}
    private_location = {
        "latitude": point.get("latitude"),
        "longitude": point.get("longitude"),
        "address_line": service_data.pop("private_address_line"),
        "locality": service_data.pop("private_locality"),
        "postal_code": service_data.pop("private_postal_code"),
        "instructions": service_data.pop("private_location_instructions"),
    }
    return service_data, private_location


@app.post("/api/v1/coach/services", tags=["coach"])
async def create_service(payload: ServiceCreateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    profiles = await db.select(
        "coach_profiles", select="user_id,availability_rules(weekday)", user_id=f"eq.{user.id}",
        **{"availability_rules.limit": 1},
    )
    if not profiles:
        raise HTTPException(409, "Completa tu perfil de entrenador antes de crear un servicio.")
    if payload.service_format != "group" and not profiles[0].get("availability_rules"):
        raise HTTPException(409, "Guarda al menos una franja horaria en Agenda antes de crear un servicio individual.")
    if payload.service_format == "group":
        cfg = await get_group_session_settings(db)
        validate_coach_group_cutoffs(payload.group_min_check_hours, payload.group_final_confirm_hours, cfg)

    service_data, private_location = split_service_location(payload)
    # Keep single sessions, flexible packs and legacy fixed series compatible
    # until the optional flexible-schedule migration is deployed remotely.
    if payload.recurring_schedule_mode == "fixed":
        service_data.pop("recurring_schedule_mode", None)
    service = await db.insert("coach_services", {"coach_id": user.id, **service_data})
    if payload.location_policy == "fixed_private":
        await db.upsert("service_private_locations", {"service_id": service["id"], **private_location}, "service_id")
        service["private_location"] = {"service_id": service["id"], **private_location}
    return attach_service_cover_urls(service, include_moderation=True)


@app.get("/api/v1/coach/services", tags=["coach"])
async def my_services(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    services = await db.select("coach_services", coach_id=f"eq.{user.id}", active="eq.true", order="name.asc")
    service_ids = [service["id"] for service in services]
    private_locations = await db.select(
        "service_private_locations", service_id=f"in.({','.join(service_ids)})",
    ) if service_ids else []
    locations_by_service = {item["service_id"]: item for item in private_locations}
    for service in services:
        service["private_location"] = locations_by_service.get(service["id"])
        attach_service_cover_urls(service, include_moderation=True)
    return services


@app.put("/api/v1/coach/services/{service_id}", tags=["coach"])
async def update_service(service_id: str, payload: ServiceCreateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    if payload.service_format == "group":
        cfg = await get_group_session_settings(db)
        validate_coach_group_cutoffs(payload.group_min_check_hours, payload.group_final_confirm_hours, cfg)
    service_data, private_location = split_service_location(payload)
    private_location["updated_at"] = datetime.now(timezone.utc).isoformat()
    if payload.recurring_schedule_mode == "fixed":
        service_data.pop("recurring_schedule_mode", None)
    rows = await db.update(
        "coach_services",
        service_data,
        id=f"eq.{service_id}",
        coach_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Servicio no encontrado")
    if payload.location_policy == "fixed_private":
        await db.upsert("service_private_locations", {"service_id": service_id, **private_location}, "service_id")
        rows[0]["private_location"] = {"service_id": service_id, **private_location}
    else:
        await db.delete("service_private_locations", service_id=f"eq.{service_id}")
    return attach_service_cover_urls(rows[0], include_moderation=True)


@app.put("/api/v1/coach/services/{service_id}/cover", tags=["coach"])
async def upload_service_cover(
    service_id: UUID,
    request: Request,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    existing = await db.select(
        "coach_services",
        select="id,coach_id,active",
        id=f"eq.{service_id}",
        coach_id=f"eq.{user.id}",
    )
    if not existing:
        raise HTTPException(404, "Servicio no encontrado")
    if not existing[0].get("active", True):
        raise HTTPException(409, "No puedes subir portada a un servicio desactivado")

    raw_body = bytearray()
    async for chunk in request.stream():
        if len(raw_body) + len(chunk) > SERVICE_COVER_PAYLOAD_MAX_BYTES:
            raise HTTPException(413, "La portada supera el tamaño máximo permitido")
        raw_body.extend(chunk)

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(422, "Solicitud de portada no válida") from exc
    if not isinstance(payload, dict):
        raise HTTPException(422, "Solicitud de portada no válida")

    cover_b64 = payload.get("cover_base64")
    thumb_b64 = payload.get("thumb_base64")
    if not isinstance(cover_b64, str) or not isinstance(thumb_b64, str):
        raise HTTPException(422, "Envía la portada y su miniatura")

    cover_bytes = decode_base64_image(cover_b64, label="portada")
    thumb_bytes = decode_base64_image(thumb_b64, label="miniatura")

    cover_ext, cover_ct, _, _ = inspect_cover_image(
        cover_bytes,
        max_bytes=SERVICE_COVER_MAX_BYTES,
        min_width=SERVICE_COVER_MIN_WIDTH,
        min_height=SERVICE_COVER_MIN_HEIGHT,
        max_width=SERVICE_COVER_MAX_WIDTH,
        max_height=SERVICE_COVER_MAX_HEIGHT,
        label="portada",
    )
    thumb_ext, thumb_ct, _, _ = inspect_cover_image(
        thumb_bytes,
        max_bytes=SERVICE_THUMB_MAX_BYTES,
        min_width=SERVICE_THUMB_MIN_WIDTH,
        min_height=SERVICE_THUMB_MIN_HEIGHT,
        max_width=SERVICE_THUMB_MAX_WIDTH,
        max_height=SERVICE_THUMB_MAX_HEIGHT,
        label="miniatura",
    )

    token = uuid4().hex
    cover_path = f"{user.id}/{service_id}/{token}.{cover_ext}"
    thumb_path = f"{user.id}/{service_id}/{token}-thumb.{thumb_ext}"

    await storage_upload(
        SERVICE_COVER_BUCKET,
        cover_path,
        cover_bytes,
        cover_ct,
        cache_control=SERVICE_COVER_CACHE_CONTROL,
    )
    try:
        await storage_upload(
            SERVICE_COVER_BUCKET,
            thumb_path,
            thumb_bytes,
            thumb_ct,
            cache_control=SERVICE_COVER_CACHE_CONTROL,
        )
    except Exception:
        await remove_service_cover_assets([cover_path])
        raise

    try:
        result = await db.rpc("set_service_cover", {
            "actor_id": user.id,
            "target_service_id": str(service_id),
            "next_cover_path": cover_path,
            "next_thumb_path": thumb_path,
            "removed_by_admin": False,
            "removal_reason": None,
        })
    except HTTPException as error:
        if error.status_code < 500:
            await remove_service_cover_assets([cover_path, thumb_path])
        raise

    previous = [
        path for path in (result.get("previous_cover_path"), result.get("previous_thumb_path"))
        if path and path not in {cover_path, thumb_path}
    ]
    if previous:
        background.add_task(remove_service_cover_assets, previous)
    return attach_service_cover_urls(dict(result["service"]), include_moderation=True)


@app.delete("/api/v1/coach/services/{service_id}/cover", tags=["coach"])
async def delete_service_cover(
    service_id: UUID,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    result = await db.rpc("set_service_cover", {
        "actor_id": user.id,
        "target_service_id": str(service_id),
        "next_cover_path": None,
        "next_thumb_path": None,
        "removed_by_admin": False,
        "removal_reason": None,
    })
    previous = [
        path for path in (result.get("previous_cover_path"), result.get("previous_thumb_path"))
        if path
    ]
    if previous:
        background.add_task(remove_service_cover_assets, previous)
    return attach_service_cover_urls(dict(result["service"]), include_moderation=True)


@app.delete("/api/v1/coach/services/{service_id}", tags=["coach"])
async def delete_service(
    service_id: str,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, bool]:
    existing = await db.select(
        "coach_services",
        select="id,cover_image_path,cover_thumb_path",
        id=f"eq.{service_id}",
        coach_id=f"eq.{user.id}",
    )
    if not existing:
        raise HTTPException(404, "Servicio no encontrado")
    previous = [
        path for path in (existing[0].get("cover_image_path"), existing[0].get("cover_thumb_path"))
        if path
    ]
    rows = await db.update(
        "coach_services",
        {
            "active": False,
            "cover_image_path": None,
            "cover_thumb_path": None,
            "cover_updated_at": None,
        },
        id=f"eq.{service_id}",
        coach_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Servicio no encontrado")
    if previous:
        background.add_task(remove_service_cover_assets, previous)
    return {"deleted": True}


@app.get("/api/v1/coach/availability", tags=["coach"])
async def my_availability(user: AuthUser = Depends(current_user)) -> dict[str, list[dict[str, Any]]]:
    return {
        "rules": await db.select("availability_rules", coach_id=f"eq.{user.id}", order="weekday.asc"),
        "exceptions": await db.select("availability_exceptions", coach_id=f"eq.{user.id}", order="starts_at.asc"),
    }


async def enrich_session_details(rows: list[dict[str, Any]]) -> None:
    # Only use bookings already scoped to one of the participants.
    ids = [row["id"] for row in rows if row["status"] in {"confirmed", "completed"}]
    locations = {}
    for offset in range(0, len(ids), 80):
        batch = await db.select("booking_private_locations", booking_id=f"in.({','.join(ids[offset:offset+80])})")
        locations.update({item["booking_id"]: item for item in batch})
    for row in rows:
        row["private_location"] = locations.get(row["id"])
        if row.get("coach_services"):
            attach_service_cover_urls(row["coach_services"])


@app.get("/api/v1/coach/calendar", tags=["coach"])
async def coach_calendar(
    date_from: datetime = Query(alias="from"),
    date_to: datetime = Query(alias="to"),
    user: AuthUser = Depends(current_user),
    background: BackgroundTasks = None,
) -> dict[str, list[dict[str, Any]]]:
    if date_to <= date_from:
        raise HTTPException(422, "El final del calendario debe ser posterior al inicio")
    if date_to - date_from > timedelta(days=62):
        raise HTTPException(422, "El rango del calendario no puede superar 62 días")
    calendar_bookings = await db.select(
        "bookings",
        select="*,coach_services(name,description,duration_minutes,mode,service_format,location_policy,public_area_label,cover_image_path,cover_thumb_path),booking_reschedule_requests(*),profiles:profiles!bookings_consumer_id_fkey(display_name),session_reports(id,author_id,outcome,circumstances,note),reviews(id,author_id,revealed_at)",
        coach_id=f"eq.{user.id}",
        starts_at=f"lt.{date_to.isoformat()}",
        ends_at=f"gt.{date_from.isoformat()}",
        order="starts_at.asc",
    )
    pending_calendar_ids = [item["id"] for item in calendar_bookings if item.get("status") == "pending_payment"]
    if pending_calendar_ids and await reconcile_pending_booking_checkouts(pending_calendar_ids, database=db):
        if background:
            background.add_task(process_communication_queue)
        calendar_bookings = await db.select(
            "bookings",
            select="*,coach_services(name,description,duration_minutes,mode,service_format,location_policy,public_area_label,cover_image_path,cover_thumb_path),booking_reschedule_requests(*),profiles:profiles!bookings_consumer_id_fkey(display_name),session_reports(id,author_id,outcome,circumstances,note),reviews(id,author_id,revealed_at)",
            coach_id=f"eq.{user.id}",
            starts_at=f"lt.{date_to.isoformat()}",
            ends_at=f"gt.{date_from.isoformat()}",
            order="starts_at.asc",
        )
    await enrich_session_details(calendar_bookings)
    return {
        "bookings": calendar_bookings,
        "exceptions": await db.select(
            "availability_exceptions",
            coach_id=f"eq.{user.id}",
            starts_at=f"lt.{date_to.isoformat()}",
            ends_at=f"gt.{date_from.isoformat()}",
            order="starts_at.asc",
        ),
        "group_sessions": await db.select(
            "group_sessions",
            select="id,service_id,starts_at,ends_at,min_participants,max_participants,status,coach_services(name,mode)",
            coach_id=f"eq.{user.id}",
            starts_at=f"lt.{date_to.isoformat()}",
            ends_at=f"gt.{date_from.isoformat()}",
            order="starts_at.asc",
        ),
    }


@app.put("/api/v1/coach/availability", tags=["coach"])
async def replace_availability(payload: list[AvailabilityRuleRequest], user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await db.request("DELETE", "availability_rules", params={"coach_id": f"eq.{user.id}"})
    result = []
    for rule in payload:
        result.append(await db.insert("availability_rules", {"coach_id": user.id, **rule.model_dump()}))
    return result


@app.post("/api/v1/coach/availability/exceptions", tags=["coach"])
async def create_availability_exception(
    payload: AvailabilityExceptionRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await db.insert(
        "availability_exceptions",
        {"coach_id": user.id, **payload.model_dump(mode="json")},
    )


@app.delete("/api/v1/coach/availability/exceptions/{exception_id}", tags=["coach"])
async def delete_availability_exception(exception_id: str, user: AuthUser = Depends(current_user)) -> dict[str, bool]:
    rows = await db.request(
        "DELETE",
        "availability_exceptions",
        params={"id": f"eq.{exception_id}", "coach_id": f"eq.{user.id}"},
    )
    if not rows:
        raise HTTPException(404, "Excepción no encontrada")
    return {"deleted": True}


@app.patch("/api/v1/coach/responds-now", tags=["coach"])
async def set_responds_now(payload: RespondsNowRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.update(
        "coach_profiles",
        {"responds_now": payload.enabled, "updated_at": datetime.now(timezone.utc).isoformat()},
        user_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Completa primero tu perfil profesional")
    return rows[0]


@app.patch("/api/v1/coach/booking-settings", tags=["coach"])
async def update_booking_settings(payload: BookingSettingsRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.update(
        "coach_profiles",
        {
            "min_booking_notice_minutes": payload.min_booking_notice_minutes,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        user_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Perfil profesional no encontrado")
    return rows[0]


@app.post("/api/v1/coach/credentials", tags=["coach"])
async def record_credential(payload: CredentialCreateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    if not payload.storage_path.startswith(f"{user.id}/"):
        raise HTTPException(422, "La ruta del documento no pertenece al usuario")
    return await db.rpc("register_coach_credential", {
        "coach_id": user.id, "document_title": payload.title, "document_kind": payload.kind,
        "object_path": payload.storage_path,
    })


@app.post("/api/v1/coach/video", tags=["coach"])
async def record_coach_video(payload: CoachVideoRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    if not payload.storage_path.startswith(f"{user.id}/"):
        raise HTTPException(422, "La ruta del vídeo no pertenece al usuario")
    return await db.rpc("register_coach_video", {"coach_id": user.id, "object_path": payload.storage_path})


@app.get("/api/v1/coach/credentials/status", tags=["coach"])
async def credential_status(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    profiles = await db.select(
        "coach_profiles",
        select="verification_status,verification_note,video_path,video_status,video_review_note,updated_at",
        user_id=f"eq.{user.id}",
    )
    if not profiles:
        raise HTTPException(404, "Completa primero tu perfil profesional")
    documents = await db.select(
        "credential_documents",
        select="id,title,status,review_note,created_at,reviewed_at",
        coach_id=f"eq.{user.id}",
        order="created_at.desc",
        limit="1",
    )
    return {**profiles[0], "credential": documents[0] if documents else None}


@app.post("/api/v1/checkout", response_model=CheckoutResponse, tags=["payments"])
async def checkout(payload: CheckoutRequest, request: Request, user: AuthUser = Depends(current_user)) -> CheckoutResponse:
    return CheckoutResponse(
        **await create_checkout(
            user.id,
            payload.service_id,
            payload.starts_at,
            payload.notes,
            payload.meeting_provider,
            frontend_url_for_request(request),
            options=payload,
        )
    )


@app.post("/api/v1/packages/checkout", response_model=PackageCheckoutResponse, tags=["payments"])
async def package_checkout(
    payload: PackageCheckoutRequest,
    request: Request,
    user: AuthUser = Depends(current_user),
) -> PackageCheckoutResponse:
    return PackageCheckoutResponse(
        **await create_package_checkout(
            user.id,
            payload.service_id,
            frontend_url_for_request(request),
            payload.starts_at,
            payload.occurrences,
            payload.timezone,
            options=payload,
        )
    )


@app.get("/api/v1/packages", tags=["bookings"])
async def packages(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    return await db.select(
        "booking_packages",
        select="*,payments(promo_credit_cents,coach_commission_credit_cents),coach_services(name,duration_minutes,offer_type),coach_profiles(profiles(display_name)),session_credits(id,status,expires_at,booking_id)",
        consumer_id=f"eq.{user.id}",
        order="created_at.desc",
    )


async def ensure_package_credits(package: dict[str, Any]) -> None:
    existing = await db.select("session_credits", package_id=f"eq.{package['id']}")
    if existing:
        return
    expires_at = package.get("expires_at") or (datetime.now(timezone.utc) + timedelta(days=90)).isoformat()
    await db.insert_many("session_credits", [
        {
            "package_id": package["id"],
            "consumer_id": package["consumer_id"],
            "coach_id": package["coach_id"],
            "service_id": package["service_id"],
            "ordinal": ordinal,
            "status": "available",
            "expires_at": expires_at,
        }
        for ordinal in range(1, int(package["total_sessions"]) + 1)
    ])


async def advance_training_lifecycle() -> dict[str, Any]:
    if not getattr(db, "ready", False):
        return {}
    result = await db.rpc("advance_training_lifecycle", {})
    while True:
        job = await db.rpc("claim_lifecycle_job", {})
        if not job or not job.get("id"):
            break
        try:
            if job["kind"] != "cancel_authorization":
                raise RuntimeError(f"Trabajo de ciclo de vida desconocido: {job['kind']}")
            request_id = (job.get("payload") or {}).get("request_id")
            requests = await db.select("booking_requests", id=f"eq.{request_id}") if request_id else []
            if requests:
                booking_request = requests[0]
                payment_filter = (
                    {"package_id": f"eq.{booking_request['package_id']}"}
                    if booking_request.get("package_id")
                    else {"booking_id": f"eq.{booking_request['booking_id']}"}
                )
                payments = await db.select("payments", **payment_filter)
                payment = payments[0] if payments else None
                if payment and payment.get("stripe_payment_intent_id") and payment.get("status") in {"pending", "authorized"}:
                    cancel_payment_intent(payment["stripe_payment_intent_id"], f"request-expired:{request_id}")
                    await db.update("payments", {"status": "cancelled", "updated_at": datetime.now(timezone.utc).isoformat()}, id=f"eq.{payment['id']}")
                now_iso = datetime.now(timezone.utc).isoformat()
                if booking_request.get("booking_id"):
                    await db.update("bookings", {"status": "cancelled", "updated_at": now_iso}, id=f"eq.{booking_request['booking_id']}")
                elif booking_request.get("package_id"):
                    await db.update("booking_packages", {"status": "expired"}, id=f"eq.{booking_request['package_id']}")
                    if booking_request.get("series_id"):
                        await db.update("booking_series", {"status": "expired", "updated_at": now_iso}, id=f"eq.{booking_request['series_id']}")
                        await db.update("bookings", {"status": "cancelled", "updated_at": now_iso}, series_id=f"eq.{booking_request['series_id']}")
                await publish_event(
                    "booking.request_expired",
                    "booking_request",
                    booking_request["id"],
                    f"booking.request_expired:{booking_request['id']}",
                )
            await db.rpc("finish_lifecycle_job", {"p_job_id": job["id"], "p_error": None})
        except Exception as exc:
            logger.exception("No se pudo procesar el trabajo de ciclo de vida %s", job.get("id"))
            await db.rpc("finish_lifecycle_job", {"p_job_id": job["id"], "p_error": str(exc)[:1000]})
    if isinstance(result, dict) and int(result.get("finalized") or 0) > 0:
        try:
            await sync_pending_referral_qualifications(database=db)
        except Exception:
            logger.debug("No se pudieron sincronizar referidos tras lifecycle", exc_info=True)
    return result


@app.post("/api/v1/internal/lifecycle", tags=["internal"])
async def run_lifecycle(x_cron_secret: str = Header(default="")) -> dict[str, Any]:
    if not settings.internal_cron_secret or x_cron_secret != settings.internal_cron_secret:
        raise HTTPException(401, "Credencial interna no válida")
    lifecycle = await advance_training_lifecycle()
    group_sessions_summary = await evaluate_due_group_sessions()
    await reconcile_checkout_holds()
    recognition = await evaluate_due_coaches(force_monthly_cycle=False)
    scheduled = await schedule_due_communications()
    communication = await process_communication_queue()
    return {
        "lifecycle": lifecycle,
        "group_sessions": group_sessions_summary,
        "recognition": recognition,
        "scheduled": scheduled,
        "communication": communication,
    }


@app.post("/api/v1/packages/book", tags=["bookings"])
async def book_with_package(
    payload: PackageBookingRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    packages_found = await db.select(
        "booking_packages", id=f"eq.{payload.package_id}", consumer_id=f"eq.{user.id}", status="eq.active",
    )
    if not packages_found:
        raise HTTPException(409, "El bono no está activo")
    if packages_found[0]["coach_id"] == user.id:
        raise HTTPException(409, "No puedes reservar un entrenamiento contigo mismo")
    await asyncio.gather(
        assert_user_capability(user.id, "training", db),
        assert_user_capability(packages_found[0]["coach_id"], "training", db),
    )
    if packages_found[0].get("offer_type") == "recurring_plan":
        raise HTTPException(409, "Las fechas de este plan ya se reservaron al comprarlo")
    services_found = await db.select("coach_services", id=f"eq.{packages_found[0]['service_id']}", active="eq.true")
    coaches_found = await db.select("coach_profiles", user_id=f"eq.{packages_found[0]['coach_id']}")
    if not services_found or not coaches_found:
        raise HTTPException(409, "El servicio ya no está disponible")
    validate_booking_schedule(services_found[0], coaches_found[0], [payload.starts_at])
    await ensure_package_credits(packages_found[0])
    credits = await db.select(
        "session_credits", package_id=f"eq.{payload.package_id}", status="eq.available", order="ordinal.asc", limit="1",
    )
    if not credits:
        raise HTTPException(409, "No quedan sesiones disponibles en el bono")
    booking = await db.rpc(
        "create_package_booking",
        {
            "p_consumer_id": user.id,
            "p_package_id": payload.package_id,
            "p_starts_at": payload.starts_at.isoformat(),
            "p_meeting_provider": payload.meeting_provider,
        },
    )
    await db.update(
        "session_credits",
        {"status": "reserved", "booking_id": booking["id"], "updated_at": datetime.now(timezone.utc).isoformat()},
        id=f"eq.{credits[0]['id']}", status="eq.available",
    )
    if services_found[0].get("location_policy") == "fixed_private":
        await snapshot_service_location(booking["id"], services_found[0]["id"], packages_found[0]["coach_id"])
    await publish_event(
        "booking.credit_reserved", "booking", booking["id"], f"booking.credit_reserved:{booking['id']}", actor_id=user.id,
    )
    background.add_task(process_communication_queue)
    return booking


@app.get("/api/v1/bookings", tags=["bookings"])
async def bookings(
    background: BackgroundTasks,
    perspective: Literal["consumer", "coach", "all"] = Query(default="all"),
    user: AuthUser = Depends(current_user),
) -> list[dict[str, Any]]:
    await advance_training_lifecycle()
    await evaluate_due_group_sessions()
    role_filter = (
        {"consumer_id": f"eq.{user.id}"}
        if perspective == "consumer"
        else {"coach_id": f"eq.{user.id}"}
        if perspective == "coach"
        else {"or_": f"(consumer_id.eq.{user.id},coach_id.eq.{user.id})"}
    )
    bookings_select = "*,payments(promo_credit_cents,coach_commission_credit_cents,settlement_mode,transfer_status,stripe_fee_loss_cents),coach_services(name,description,duration_minutes,mode,location_policy,public_area_label,cover_image_path,cover_thumb_path,service_format,min_participants,max_participants),group_sessions(id,status,min_participants,max_participants,min_check_at,final_confirm_at,coach_decision,video_url),coach_profiles(headline,profiles(display_name)),profiles:profiles!bookings_consumer_id_fkey(display_name),session_reports(id,author_id,outcome,circumstances,note),reviews(id,author_id,revealed_at),booking_reschedule_requests(*)"
    rows = await db.select(
        "bookings",
        select=bookings_select,
        **role_filter,
        order="starts_at.desc",
    )
    pending_ids = [item["id"] for item in rows if item.get("status") == "pending_payment"]
    if pending_ids and await reconcile_pending_booking_checkouts(pending_ids, database=db):
        background.add_task(process_communication_queue)
        rows = await db.select(
            "bookings",
            select=bookings_select,
            **role_filter,
            order="starts_at.desc",
        )
    await enrich_session_details(rows)
    return rows


@app.post("/api/v1/bookings/{booking_id}/sync-checkout", tags=["payments"])
async def sync_booking_checkout(
    booking_id: UUID,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    found = await db.select("bookings", select="id,consumer_id,coach_id,status", id=f"eq.{booking_id}", limit="1")
    if not found:
        raise HTTPException(404, "Reserva no encontrada")
    booking = found[0]
    if user.id not in {booking["consumer_id"], booking["coach_id"]}:
        raise HTTPException(403, "No tienes permiso sobre esta reserva")
    reconciled = 0
    if booking.get("status") == "pending_payment":
        reconciled = await reconcile_pending_booking_checkouts([str(booking_id)], database=db)
    if reconciled:
        background.add_task(process_communication_queue)
    refreshed = await db.select("bookings", select="id,status", id=f"eq.{booking_id}", limit="1")
    return {"booking_id": str(booking_id), "status": refreshed[0]["status"] if refreshed else booking["status"], "reconciled": reconciled > 0}


@app.post("/api/v1/bookings/{booking_id}/abandon-checkout", tags=["payments"])
async def abandon_booking_checkout(
    booking_id: UUID,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    """Release an unpaid pending_payment checkout hold immediately when the client leaves Stripe Checkout."""
    found = await db.select("bookings", select="id,consumer_id,coach_id,status", id=f"eq.{booking_id}", limit="1")
    if not found:
        raise HTTPException(404, "Reserva no encontrada")
    booking = found[0]
    if user.id != booking["consumer_id"]:
        raise HTTPException(403, "Solo el cliente que inició el pago puede liberar este intento")
    if booking.get("status") != "pending_payment":
        return {"booking_id": str(booking_id), "status": booking.get("status"), "released": False}

    payments = await db.select(
        "payments",
        select="id,status,stripe_checkout_session_id",
        booking_id=f"eq.{booking_id}",
        status="eq.pending",
        limit="1",
    )
    payment = payments[0] if payments else None
    checkout_session_id = payment.get("stripe_checkout_session_id") if payment else None

    if checkout_session_id and settings.stripe_secret_key:
        stripe.api_key = settings.stripe_secret_key
        try:
            session = await asyncio.to_thread(stripe.checkout.Session.retrieve, checkout_session_id)
        except stripe.StripeError:
            session = None
        if session:
            session_status = session.get("status")
            payment_status = session.get("payment_status")
            if session_status == "complete" or payment_status in {"paid", "no_payment_required"}:
                reconciled = await reconcile_pending_booking_checkouts([str(booking_id)], database=db)
                if reconciled:
                    background.add_task(process_communication_queue)
                refreshed = await db.select("bookings", select="id,status", id=f"eq.{booking_id}", limit="1")
                return {
                    "booking_id": str(booking_id),
                    "status": refreshed[0]["status"] if refreshed else booking["status"],
                    "released": False,
                }
            if session_status == "open":
                try:
                    await asyncio.to_thread(stripe.checkout.Session.expire, checkout_session_id)
                except stripe.StripeError:
                    logger.warning("No se pudo expirar la sesión Stripe %s al abandonar pago", checkout_session_id)

    now_iso = datetime.now(timezone.utc).isoformat()
    if payment:
        try:
            await db.rpc("release_checkout_hold", {"p_payment_id": payment["id"]})
        except Exception:
            await db.update("payments", {"status": "failed", "updated_at": now_iso}, id=f"eq.{payment['id']}", status="eq.pending")
    await db.update(
        "bookings",
        {"status": "cancelled", "updated_at": now_iso},
        id=f"eq.{booking_id}",
        status="eq.pending_payment",
    )
    return {"booking_id": str(booking_id), "status": "cancelled", "released": True}


@app.post("/api/v1/packages/{package_id}/abandon-checkout", tags=["payments"])
async def abandon_package_checkout(
    package_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    """Release an unpaid package checkout hold when the client cancels or navigates back from Stripe."""
    found = await db.select("client_packages", select="id,consumer_id,status", id=f"eq.{package_id}", limit="1")
    if not found:
        raise HTTPException(404, "Bono no encontrado")
    pkg = found[0]
    if user.id != pkg["consumer_id"]:
        raise HTTPException(403, "Solo el cliente que inició el pago puede liberar este intento")
    if pkg.get("status") != "pending":
        return {"package_id": str(package_id), "status": pkg.get("status"), "released": False}

    payments = await db.select(
        "payments",
        select="id,status,stripe_checkout_session_id",
        package_id=f"eq.{package_id}",
        status="eq.pending",
        limit="1",
    )
    payment = payments[0] if payments else None
    checkout_session_id = payment.get("stripe_checkout_session_id") if payment else None
    if checkout_session_id and settings.stripe_secret_key:
        stripe.api_key = settings.stripe_secret_key
        try:
            session = await asyncio.to_thread(stripe.checkout.Session.retrieve, checkout_session_id)
        except stripe.StripeError:
            session = None
        if session:
            if session.get("status") == "complete" or session.get("payment_status") in {"paid", "no_payment_required"}:
                return {"package_id": str(package_id), "status": pkg.get("status"), "released": False}
            if session.get("status") == "open":
                try:
                    await asyncio.to_thread(stripe.checkout.Session.expire, checkout_session_id)
                except stripe.StripeError:
                    logger.warning("No se pudo expirar la sesión Stripe %s del bono %s", checkout_session_id, package_id)

    if payment:
        try:
            await db.rpc("release_checkout_hold", {"p_payment_id": payment["id"]})
        except Exception:
            await db.update("payments", {"status": "failed", "updated_at": datetime.now(timezone.utc).isoformat()}, id=f"eq.{payment['id']}", status="eq.pending")
    return {"package_id": str(package_id), "status": "cancelled", "released": True}


@app.get("/api/v1/feedback/pending", tags=["reviews"])
async def pending_feedback(
    perspective: Literal["consumer", "coach", "all"] = Query(default="all"),
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await advance_training_lifecycle()
    role_filter = (
        {"consumer_id": f"eq.{user.id}"}
        if perspective == "consumer"
        else {"coach_id": f"eq.{user.id}"}
        if perspective == "coach"
        else {"or_": f"(consumer_id.eq.{user.id},coach_id.eq.{user.id})"}
    )
    rows = await db.select(
        "bookings",
        select="*,coach_services(name,description,duration_minutes,mode,public_area_label,cover_image_path,cover_thumb_path),coach_profiles(profiles(display_name)),profiles:profiles!bookings_consumer_id_fkey(display_name),session_reports(id,author_id,outcome,circumstances,note),reviews(id,author_id,revealed_at)",
        status="in.(completed,disputed)",
        **role_filter,
        order="ends_at.desc",
    )
    await enrich_session_details(rows)
    now = datetime.now(timezone.utc)
    items: list[dict[str, Any]] = []
    for booking in rows:
        own_reports = [item for item in booking.get("session_reports") or [] if item.get("author_id") == user.id]
        own_reviews = [item for item in booking.get("reviews") or [] if item.get("author_id") == user.id]
        own_attended = bool(own_reports and own_reports[0].get("outcome") in {"attended", "attended_with_issues"})
        needs_outcome = (
            booking["status"] == "completed"
            and not booking.get("outcome_finalized_at")
            and not own_reports
        )
        deadline_anchor = booking.get("outcome_finalized_at") or booking["ends_at"]
        review_deadline = datetime.fromisoformat(deadline_anchor.replace("Z", "+00:00")) + timedelta(days=14)
        attended = booking.get("outcome_status") in {"attended", "attended_with_issues", "assumed_attended"}
        needs_review = (
            booking["status"] == "completed"
            and not own_reviews
            and review_deadline >= now
            and (attended or own_attended)
        )
        if not needs_outcome and not needs_review:
            continue
        booking_perspective = "consumer" if booking.get("consumer_id") == user.id else "coach"
        items.append({
            "booking": booking,
            "perspective": booking_perspective,
            "needs_outcome": needs_outcome,
            "needs_review": needs_review,
            "review_deadline": review_deadline.isoformat(),
            "action_url": (
                f"/reservas?booking={booking['id']}&feedback=1"
                if booking_perspective == "consumer"
                else f"/profesional?tab=reviews&booking={booking['id']}"
            ),
        })

    reward = await client_reward_terms(user.id)
    return {"items": items, "reward": reward}


async def mark_feedback_notification_read(booking_id: str, user_id: str) -> None:
    """Notification housekeeping must never prevent saving the user's feedback."""
    try:
        await db.update(
            "notifications",
            {"read_at": datetime.now(timezone.utc).isoformat()},
            dedupe_key=f"eq.training-feedback:{booking_id}:{user_id}",
        )
    except Exception:
        logger.warning("Could not mark feedback notification as read", exc_info=True)


@app.post("/api/v1/bookings/{booking_id}/cancel", tags=["bookings"])
async def cancel_booking(booking_id: str, payload: CancellationRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.select("bookings", id=f"eq.{booking_id}")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Reserva no encontrada")
    booking = rows[0]
    if booking["status"] not in {"pending_payment", "confirmed"}:
        raise HTTPException(409, "Esta sesión ya no se puede cancelar")
    if booking.get("group_session_id"):
        group_cancel = await handle_group_seat_cancelled(
            booking,
            cancelled_by=user.id,
            reason=payload.reason,
            database=db,
        )
        await advance_training_lifecycle()
        return group_cancel
    starts_at = datetime.fromisoformat(booking["starts_at"].replace("Z", "+00:00"))
    remaining = starts_at - datetime.now(timezone.utc)
    if remaining < timedelta(hours=24):
        raise HTTPException(409, "La cancelación se cierra 24 horas antes para ambas partes. Si hubo una incidencia, regístrala al finalizar la sesión")

    refund_cents = 0
    refund_id: str | None = None
    credits = await db.select("session_credits", booking_id=f"eq.{booking_id}")
    if credits:
        await db.update(
            "session_credits",
            {"status": "available", "booking_id": None, "updated_at": datetime.now(timezone.utc).isoformat()},
            id=f"eq.{credits[0]['id']}",
        )
        package_rows = await db.select("booking_packages", id=f"eq.{credits[0]['package_id']}") if credits[0].get("package_id") else []
        if package_rows:
            await db.update(
                "booking_packages",
                {"used_sessions": max(0, int(package_rows[0]["used_sessions"]) - 1), "status": "active"},
                id=f"eq.{package_rows[0]['id']}",
            )
    else:
        payments = await db.select("payments", booking_id=f"eq.{booking_id}", status="eq.paid")
        payment_intent_id = (payments[0].get("stripe_payment_intent_id") if payments else None) or booking.get("stripe_payment_intent_id")
        if payment_intent_id:
            refund = refund_destination_payment(payment_intent_id, f"booking-cancel:{booking_id}")
            refund_id = refund.get("id")
            refund_cents = int((payments[0] if payments else booking)["amount_cents"])
            if payments:
                pay = payments[0]
                refund_patch: dict[str, Any] = {"stripe_refund_id": refund_id}
                if refund.get("status") == "succeeded":
                    restored = compute_partial_refund_credit_restoration(
                        amount_cents=int(pay.get("amount_cents") or 0),
                        refunded_amount_cents=int(pay.get("amount_cents") or 0),
                        promo_credit_cents=int(pay.get("promo_credit_cents") or 0),
                        coach_commission_credit_cents=int(pay.get("coach_commission_credit_cents") or 0),
                        full_refund=True,
                    )
                    refund_patch.update({"status": "refunded", **restored})
                await db.update("payments", refund_patch, id=f"eq.{pay['id']}")
    await db.update("bookings", {"status": "cancelled", "updated_at": datetime.now(timezone.utc).isoformat()}, id=f"eq.{booking_id}")
    await revoke_referral_for_booking_or_payment(
        booking_id=booking_id,
        coach_id=booking.get("coach_id"),
        reason="booking_cancelled",
        database=db,
    )
    cancellation = await db.insert("cancellations", {"booking_id": booking_id, "cancelled_by": user.id, "reason": payload.reason, "refund_cents": refund_cents})
    await publish_event(
        "booking.cancelled", "booking", booking_id, f"booking.cancelled:{booking_id}", actor_id=user.id,
        payload={"credit_restored": bool(credits), "refund_id": refund_id},
    )
    await process_communication_queue()
    await advance_training_lifecycle()
    return {**cancellation, "credit_restored": bool(credits), "refund_id": refund_id}


@app.put("/api/v1/bookings/{booking_id}/location", tags=["bookings"])
async def confirm_booking_location(
    booking_id: str,
    payload: BookingLocationRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.select("bookings", select="*,coach_services(mode)", id=f"eq.{booking_id}", coach_id=f"eq.{user.id}")
    if not rows:
        raise HTTPException(404, "Reserva no encontrada")
    booking = rows[0]
    if booking["status"] != "confirmed":
        raise HTTPException(409, "La ubicación exacta solo se confirma en reservas confirmadas")
    if datetime.fromisoformat(booking["starts_at"]) <= datetime.now(timezone.utc):
        raise HTTPException(409, "La sesión ya ha empezado")
    if (booking.get("coach_services") or {}).get("mode") == "online":
        raise HTTPException(409, "Una sesión online no necesita ubicación física")
    location = await db.upsert(
        "booking_private_locations",
        {
            "booking_id": booking_id, "source": "coach_confirmed", "confirmed_by": user.id,
            "updated_at": datetime.now(timezone.utc).isoformat(), **payload.model_dump(),
        },
        "booking_id",
    )
    await publish_event(
        "booking.location_updated", "booking", booking_id,
        f"booking.location_updated:{booking_id}:{location.get('updated_at') or location.get('confirmed_at')}", actor_id=user.id,
    )
    background.add_task(process_communication_queue)
    return location


@app.post("/api/v1/bookings/{booking_id}/reschedule-requests", tags=["bookings"])
async def propose_booking_reschedule(
    booking_id: str,
    payload: BookingRescheduleCreateRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.select("bookings", id=f"eq.{booking_id}")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Reserva no encontrada")
    booking = rows[0]
    now = datetime.now(timezone.utc)
    original_start = datetime.fromisoformat(booking["starts_at"].replace("Z", "+00:00"))
    proposed_start = payload.starts_at if payload.starts_at.tzinfo else payload.starts_at.replace(tzinfo=timezone.utc)
    if booking["status"] != "confirmed" or min(original_start, proposed_start) <= now + timedelta(hours=24):
        raise HTTPException(409, "Los cambios deben proponerse con al menos 24 horas de antelación")
    services, coaches = await asyncio.gather(
        db.select("coach_services", id=f"eq.{booking['service_id']}", active="eq.true"),
        db.select("coach_profiles", user_id=f"eq.{booking['coach_id']}"),
    )
    if not services or not coaches:
        raise HTTPException(409, "El servicio ya no está disponible")
    validate_booking_schedule(services[0], coaches[0], [proposed_start])
    proposed_end = proposed_start + timedelta(minutes=int(services[0]["duration_minutes"]))
    expires_at = min(now + timedelta(hours=24), original_start - timedelta(hours=24), proposed_start - timedelta(hours=24))
    request_row = await db.insert(
        "booking_reschedule_requests",
        {
            "booking_id": booking_id, "proposed_by": user.id,
            "proposed_starts_at": proposed_start.isoformat(), "proposed_ends_at": proposed_end.isoformat(),
            "reason": payload.reason.strip(), "expires_at": expires_at.isoformat(),
        },
    )
    await publish_event(
        "booking.reschedule_proposed", "booking", booking_id,
        f"booking.reschedule_proposed:{request_row['id']}", actor_id=user.id,
        payload={"request_id": request_row["id"], "recipient_ids": [booking["coach_id"] if user.id == booking["consumer_id"] else booking["consumer_id"]]},
    )
    background.add_task(process_communication_queue)
    return request_row


@app.post("/api/v1/bookings/reschedule-requests/{request_id}/decision", tags=["bookings"])
async def decide_booking_reschedule(
    request_id: str,
    payload: BookingRescheduleDecisionRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    requests = await db.select("booking_reschedule_requests", id=f"eq.{request_id}")
    if not requests or requests[0]["status"] != "pending":
        raise HTTPException(409, "La propuesta ya no está pendiente")
    request_row = requests[0]
    bookings_found = await db.select("bookings", id=f"eq.{request_row['booking_id']}")
    if not bookings_found:
        raise HTTPException(404, "Reserva no encontrada")
    booking = bookings_found[0]
    if user.id not in {booking["consumer_id"], booking["coach_id"]} or user.id == request_row["proposed_by"]:
        raise HTTPException(403, "No puedes decidir esta propuesta")
    if payload.decision == "accept":
        result = await db.rpc("accept_booking_reschedule", {"p_request_id": request_id, "p_user_id": user.id})
        kind = "booking.reschedule_accepted"
    else:
        rows = await db.update(
            "booking_reschedule_requests",
            {"status": "rejected", "decided_by": user.id, "decided_at": datetime.now(timezone.utc).isoformat(), "updated_at": datetime.now(timezone.utc).isoformat()},
            id=f"eq.{request_id}", status="eq.pending",
        )
        if not rows:
            raise HTTPException(409, "La propuesta ya no está pendiente")
        result = rows[0]
        kind = "booking.reschedule_rejected"
    await publish_event(
        kind, "booking", booking["id"], f"{kind}:{request_id}", actor_id=user.id,
        payload={"request_id": request_id, "recipient_ids": [booking["consumer_id"], booking["coach_id"]]},
    )
    background.add_task(process_communication_queue)
    return result


@app.post("/api/v1/bookings/{booking_id}/outcome", tags=["bookings"])
async def report_booking_outcome(
    booking_id: str,
    payload: SessionReportRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.select("bookings", id=f"eq.{booking_id}")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Reserva no encontrada")
    booking = rows[0]
    if booking["status"] not in {"completed", "disputed"}:
        await advance_training_lifecycle()
        rows = await db.select("bookings", id=f"eq.{booking_id}")
        booking = rows[0] if rows else booking
    if booking["status"] not in {"completed", "disputed"}:
        raise HTTPException(409, "Podrás confirmar el resultado cuando termine la sesión")
    if booking.get("outcome_finalized_at"):
        raise HTTPException(409, "El resultado de esta sesión ya está cerrado")
    report = await db.upsert(
        "session_reports",
        {
            "booking_id": booking_id,
            "author_id": user.id,
            **payload.model_dump(),
            "response_due_at": (datetime.now(timezone.utc) + timedelta(hours=48)).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        "booking_id,author_id",
    )
    recipient_id = booking["coach_id"] if user.id == booking["consumer_id"] else booking["consumer_id"]
    await publish_event(
        "booking.outcome_required", "booking", booking_id,
        f"booking.outcome_required:{booking_id}:{report['id']}", actor_id=user.id,
        payload={"recipient_ids": [recipient_id]},
    )
    background.add_task(process_communication_queue)
    if payload.outcome not in {"attended", "attended_with_issues"}:
        await mark_feedback_notification_read(booking_id, user.id)
    await advance_training_lifecycle()
    refreshed_bookings = await db.select("bookings", id=f"eq.{booking_id}", limit="1")
    if refreshed_bookings:
        refreshed = refreshed_bookings[0]
        if (
            refreshed.get("status") == "completed"
            and refreshed.get("outcome_finalized_at")
            and refreshed.get("outcome_status") in {"attended", "attended_with_issues", "assumed_attended"}
        ):
            paid_rows = await db.select("payments", booking_id=f"eq.{booking_id}", status="eq.paid", limit="1")
            if not paid_rows and refreshed.get("package_id"):
                paid_rows = await db.select("payments", package_id=f"eq.{refreshed['package_id']}", status="eq.paid", limit="1")
            if paid_rows:
                await evaluate_referral_for_payment(
                    consumer_id=refreshed["consumer_id"],
                    payment_id=paid_rows[0]["id"],
                    booking_id=booking_id,
                    card_fingerprint=paid_rows[0].get("card_fingerprint"),
                    booking_completed=True,
                    database=db,
                )
            if refreshed.get("coach_id"):
                await evaluate_invited_coach_referral(refreshed["coach_id"], database=db)
        elif refreshed.get("status") == "disputed":
            await ensure_dispute_chat_notice(refreshed, actor_id=user.id)
    return report


async def ensure_dispute_chat_notice(booking: dict[str, Any], actor_id: str | None = None) -> None:
    """Post a single idempotent link to the dispute thread inside the normal conversation between client and coach."""
    if booking.get("status") != "disputed":
        return
    consumer_id = booking.get("consumer_id")
    coach_id = booking.get("coach_id")
    booking_id = booking.get("id")
    if not consumer_id or not coach_id or not booking_id:
        return
    try:
        convs = await db.select(
            "conversations",
            select="id",
            consumer_id=f"eq.{consumer_id}",
            coach_id=f"eq.{coach_id}",
            limit="1",
        )
        if convs:
            conv_id = convs[0]["id"]
        else:
            created_conv = await db.insert(
                "conversations",
                {"consumer_id": consumer_id, "coach_id": coach_id},
            )
            conv_id = created_conv["id"]
        marker = f"[[dispute:{booking_id}]]"
        existing = await db.select(
            "messages",
            select="id",
            conversation_id=f"eq.{conv_id}",
            body=f"like.{marker}*",
            limit="1",
        )
        if existing:
            return
        service_info = booking.get("coach_services") if isinstance(booking.get("coach_services"), dict) else None
        service_name = (service_info or {}).get("name")
        if not service_name and booking.get("service_id"):
            srv = await db.select("coach_services", select="name", id=f"eq.{booking['service_id']}", limit="1")
            service_name = srv[0].get("name") if srv else None
        service_label = service_name or "entrenamiento"
        sender = actor_id if actor_id in {consumer_id, coach_id} else consumer_id
        await db.insert(
            "messages",
            {
                "conversation_id": conv_id,
                "sender_id": sender,
                "body": f"{marker} Se ha abierto una incidencia en «{service_label}». Tenéis 48 horas para hablar y acordar una solución en el hilo de la disputa.",
            },
        )
    except Exception:
        logger.debug("No se pudo publicar el enlace de disputa en el chat normal para %s", booking_id, exc_info=True)


DISPUTE_AGREEMENT_LABELS: dict[str, str] = {
    "free_makeup_session": "Repetir la sesión gratis más adelante",
    "full_refund": "Reembolso íntegro al cliente",
    "partial_refund_50": "Reembolso parcial del 50 %",
    "keep_completed": "Dar la sesión por realizada sin compensación",
}


async def grant_free_makeup_credit(booking: dict[str, Any]) -> dict[str, Any] | None:
    if not booking.get("consumer_id") or not booking.get("coach_id") or not booking.get("service_id"):
        return None
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(days=90)).isoformat()
    package = await db.insert(
        "booking_packages",
        {
            "consumer_id": booking["consumer_id"],
            "coach_id": booking["coach_id"],
            "service_id": booking["service_id"],
            "total_sessions": 1,
            "used_sessions": 0,
            "amount_cents": 0,
            "status": "active",
            "offer_type": "flex_pack",
            "expires_at": expires_at,
        },
    )
    credit = await db.insert(
        "session_credits",
        {
            "package_id": package["id"],
            "consumer_id": booking["consumer_id"],
            "coach_id": booking["coach_id"],
            "service_id": booking["service_id"],
            "ordinal": 1,
            "status": "available",
            "expires_at": expires_at,
        },
    )
    return {"package_id": package["id"], "credit_id": credit["id"]}


async def apply_dispute_financial_action(
    booking: dict[str, Any],
    refund_mode: str,
    idempotency_prefix: str,
) -> dict[str, Any]:
    booking_id = booking["id"]
    credits = await db.select("session_credits", booking_id=f"eq.{booking_id}")
    refund_id: str | None = None
    refunded_cents = 0
    credit_restored = False
    makeup_credit: dict[str, Any] | None = None

    if refund_mode == "free_makeup_session":
        if credits:
            credit = credits[0]
            await db.update(
                "session_credits",
                {"status": "available", "booking_id": None, "updated_at": datetime.now(timezone.utc).isoformat()},
                id=f"eq.{credit['id']}",
            )
            if credit.get("package_id"):
                packages_found = await db.select("booking_packages", id=f"eq.{credit['package_id']}")
                if packages_found:
                    await db.update(
                        "booking_packages",
                        {"used_sessions": max(0, int(packages_found[0]["used_sessions"]) - 1), "status": "active"},
                        id=f"eq.{credit['package_id']}",
                    )
            credit_restored = True
        else:
            makeup_credit = await grant_free_makeup_credit(booking)
            credit_restored = bool(makeup_credit)
        return {
            "refund_id": None,
            "refunded_cents": 0,
            "credit_restored": credit_restored,
            "makeup_credit": makeup_credit,
        }

    if refund_mode in {"full", "partial_50"}:
        if credits:
            credit = credits[0]
            await db.update(
                "session_credits",
                {"status": "available", "booking_id": None, "updated_at": datetime.now(timezone.utc).isoformat()},
                id=f"eq.{credit['id']}",
            )
            if credit.get("package_id"):
                packages_found = await db.select("booking_packages", id=f"eq.{credit['package_id']}")
                if packages_found:
                    await db.update(
                        "booking_packages",
                        {"used_sessions": max(0, int(packages_found[0]["used_sessions"]) - 1), "status": "active"},
                        id=f"eq.{credit['package_id']}",
                    )
            credit_restored = True
        else:
            payments = await db.select("payments", booking_id=f"eq.{booking_id}", status="eq.paid")
            payment = payments[0] if payments else None
            payment_intent_id = (payment or {}).get("stripe_payment_intent_id") or booking.get("stripe_payment_intent_id")
            total_cents = int((payment or {}).get("amount_cents") or booking.get("amount_cents") or 0)
            target_cents = total_cents if refund_mode == "full" else max(1, total_cents // 2) if total_cents > 0 else 0
            if payment_intent_id and target_cents > 0:
                refund = refund_destination_payment(
                    payment_intent_id,
                    f"{idempotency_prefix}:{booking_id}:{refund_mode}",
                    amount_cents=None if refund_mode == "full" else target_cents,
                )
                refund_id = refund.get("id")
                refunded_cents = target_cents
                if payment:
                    refund_patch: dict[str, Any] = {
                        "stripe_refund_id": refund_id,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                    if refund.get("status") == "succeeded":
                        is_full = refund_mode == "full"
                        restored = compute_partial_refund_credit_restoration(
                            amount_cents=total_cents,
                            refunded_amount_cents=target_cents,
                            promo_credit_cents=int(payment.get("promo_credit_cents") or 0),
                            coach_commission_credit_cents=int(payment.get("coach_commission_credit_cents") or 0),
                            full_refund=is_full,
                        )
                        refund_patch.update({
                            "status": "refunded" if is_full else "partially_refunded",
                            **restored,
                        })
                    await db.update("payments", refund_patch, id=f"eq.{payment['id']}")
                    if refund.get("status") == "succeeded" and refund_mode == "full":
                        await revoke_referral_for_booking_or_payment(
                            booking_id=booking_id,
                            payment_id=payment["id"],
                            coach_id=booking.get("coach_id"),
                            reason="payment_refunded",
                            database=db,
                        )
    elif credits:
        credit = credits[0]
        await db.update(
            "session_credits",
            {"status": "consumed", "booking_id": booking_id, "updated_at": datetime.now(timezone.utc).isoformat()},
            id=f"eq.{credit['id']}",
        )

    return {
        "refund_id": refund_id,
        "refunded_cents": refunded_cents,
        "credit_restored": credit_restored,
        "makeup_credit": makeup_credit,
    }


def compute_dispute_window(booking: dict[str, Any]) -> tuple[str | None, float, bool]:
    deadline_raw = booking.get("dispute_deadline_at")
    if not deadline_raw and booking.get("status") == "disputed":
        opened = booking.get("dispute_opened_at") or booking.get("updated_at") or datetime.now(timezone.utc).isoformat()
        try:
            opened_dt = datetime.fromisoformat(str(opened).replace("Z", "+00:00"))
        except ValueError:
            opened_dt = datetime.now(timezone.utc)
        deadline_raw = (opened_dt + timedelta(hours=48)).isoformat()
    if not deadline_raw:
        return None, 0.0, False
    try:
        deadline_dt = datetime.fromisoformat(str(deadline_raw).replace("Z", "+00:00"))
    except ValueError:
        return str(deadline_raw), 0.0, False
    remaining_seconds = (deadline_dt - datetime.now(timezone.utc)).total_seconds()
    hours_remaining = max(0.0, round(remaining_seconds / 3600, 1))
    window_open = booking.get("status") == "disputed" and remaining_seconds > 0
    return str(deadline_raw), hours_remaining, window_open


@app.get("/api/v1/bookings/{booking_id}/dispute", tags=["bookings"])
async def get_booking_dispute(booking_id: str, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.select(
        "bookings",
        select="*,coach_services(name,duration_minutes,mode)",
        id=f"eq.{booking_id}",
        limit="1",
    )
    if not rows:
        raise HTTPException(404, "Reserva no encontrada")
    booking = rows[0]
    is_participant = user.id in {booking["consumer_id"], booking["coach_id"]}
    is_admin = False
    if not is_participant:
        try:
            await assert_admin(user.id)
            is_admin = True
        except HTTPException:
            raise HTTPException(404, "Reserva no encontrada")

    if booking.get("status") == "disputed" and is_participant:
        await ensure_dispute_chat_notice(booking, actor_id=user.id)

    reports, messages_rows, agreements, profiles, payments = await asyncio.gather(
        db.select("session_reports", booking_id=f"eq.{booking_id}", order="created_at.asc"),
        db.select("dispute_messages", booking_id=f"eq.{booking_id}", order="created_at.asc"),
        db.select("dispute_agreements", booking_id=f"eq.{booking_id}", order="created_at.desc"),
        db.select(
            "profiles",
            select="id,display_name,avatar_url,role",
            id=f"in.({','.join(sorted({booking['consumer_id'], booking['coach_id']}))})",
        ),
        db.select("payments", select="id,status,amount_cents,stripe_refund_id", booking_id=f"eq.{booking_id}", limit="1"),
    )
    profiles_by_id = {p["id"]: p for p in profiles}
    both_reported = (
        len({r["author_id"] for r in reports}) >= 2
        or booking["status"] == "disputed"
        or bool(booking.get("outcome_finalized_at"))
    )
    can_see_all_reports = is_admin or both_reported
    visible_reports = [
        {
            **report,
            "role": "coach" if report["author_id"] == booking["coach_id"] else "consumer",
            "author_name": (profiles_by_id.get(report["author_id"]) or {}).get("display_name")
            or ("Entrenador" if report["author_id"] == booking["coach_id"] else "Cliente"),
        }
        for report in reports
        if can_see_all_reports or report["author_id"] == user.id
    ]
    deadline_at, hours_remaining, window_open = compute_dispute_window(booking)
    formatted_messages = [
        {
            **msg,
            "sender_role": "coach" if msg["sender_id"] == booking["coach_id"] else "consumer",
            "sender_name": (profiles_by_id.get(msg["sender_id"]) or {}).get("display_name") or "Participante",
        }
        for msg in messages_rows
    ]
    formatted_agreements = [
        {
            **agr,
            "label": DISPUTE_AGREEMENT_LABELS.get(agr["agreement_type"], agr["agreement_type"]),
            "proposed_by_role": "coach" if agr["proposed_by"] == booking["coach_id"] else "consumer",
            "proposed_by_name": (profiles_by_id.get(agr["proposed_by"]) or {}).get("display_name") or "Participante",
        }
        for agr in agreements
    ]
    return {
        "booking": {
            "id": booking["id"],
            "status": booking["status"],
            "outcome_status": booking.get("outcome_status"),
            "starts_at": booking["starts_at"],
            "ends_at": booking["ends_at"],
            "amount_cents": booking.get("amount_cents") or 0,
            "service_name": (booking.get("coach_services") or {}).get("name") or "Sesión de entrenamiento",
            "consumer_id": booking["consumer_id"],
            "coach_id": booking["coach_id"],
            "consumer": profiles_by_id.get(booking["consumer_id"]),
            "coach": profiles_by_id.get(booking["coach_id"]),
            "dispute_opened_at": booking.get("dispute_opened_at"),
            "dispute_deadline_at": deadline_at,
            "dispute_ruling": booking.get("dispute_ruling"),
            "dispute_resolution_type": booking.get("dispute_resolution_type"),
            "dispute_resolution_note": booking.get("dispute_resolution_note"),
            "dispute_resolved_at": booking.get("dispute_resolved_at"),
            "payment": payments[0] if payments else None,
        },
        "viewer_role": "admin" if is_admin and not is_participant else ("coach" if user.id == booking["coach_id"] else "consumer"),
        "both_reported": both_reported,
        "awaiting_other_party": not both_reported and len(reports) == 1,
        "hours_remaining": hours_remaining,
        "window_open": window_open,
        "reports": visible_reports,
        "messages": formatted_messages if (can_see_all_reports or booking["status"] == "disputed") else [],
        "agreements": formatted_agreements if (can_see_all_reports or booking["status"] == "disputed") else [],
    }


@app.post("/api/v1/bookings/{booking_id}/dispute/messages", tags=["bookings"])
async def post_dispute_message(
    booking_id: str,
    payload: DisputeMessageCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.select("bookings", id=f"eq.{booking_id}", limit="1")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Incidencia no encontrada")
    booking = rows[0]
    if booking["status"] != "disputed":
        raise HTTPException(409, "El hilo solo está abierto mientras la incidencia está en disputa")
    _, _, window_open = compute_dispute_window(booking)
    if not window_open:
        raise HTTPException(409, "El plazo de 48 horas para dialogar ha terminado. Administración revisará el caso.")
    message = await db.insert(
        "dispute_messages",
        {
            "booking_id": booking_id,
            "sender_id": user.id,
            "body": payload.body.strip(),
        },
    )
    recipient_id = booking["coach_id"] if user.id == booking["consumer_id"] else booking["consumer_id"]
    recipient_is_coach = recipient_id == booking["coach_id"]
    dispute_action_url = (
        f"/profesional?tab=incidents&dispute={booking_id}"
        if recipient_is_coach
        else f"/cuenta/incidencias?dispute={booking_id}"
    )
    try:
        await db.insert(
            "notifications",
            {
                "user_id": recipient_id,
                "kind": "dispute.message",
                "title": "Nuevo mensaje en tu incidencia",
                "body": payload.body.strip()[:140],
                "action_url": dispute_action_url,
            },
        )
    except Exception:
        logger.debug("No se pudo guardar notificación de mensaje en disputa", exc_info=True)
    return {
        **message,
        "sender_role": "coach" if user.id == booking["coach_id"] else "consumer",
    }


@app.post("/api/v1/bookings/{booking_id}/dispute/agreement", tags=["bookings"])
async def propose_dispute_agreement(
    booking_id: str,
    payload: DisputeAgreementCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.select("bookings", id=f"eq.{booking_id}", limit="1")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Incidencia no encontrada")
    booking = rows[0]
    if booking["status"] != "disputed":
        raise HTTPException(409, "Solo puedes proponer acuerdos mientras la incidencia sigue abierta")
    _, _, window_open = compute_dispute_window(booking)
    if not window_open:
        raise HTTPException(409, "El plazo de 48 horas ha finalizado. Administración resolverá la incidencia.")
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.update(
        "dispute_agreements",
        {"status": "superseded", "updated_at": now_iso},
        booking_id=f"eq.{booking_id}",
        status="eq.pending",
    )
    agreement = await db.insert(
        "dispute_agreements",
        {
            "booking_id": booking_id,
            "proposed_by": user.id,
            "agreement_type": payload.agreement_type,
            "note": payload.note.strip(),
            "status": "pending",
        },
    )
    recipient_id = booking["coach_id"] if user.id == booking["consumer_id"] else booking["consumer_id"]
    label = DISPUTE_AGREEMENT_LABELS.get(payload.agreement_type, payload.agreement_type)
    try:
        await db.insert(
            "notifications",
            {
                "user_id": recipient_id,
                "kind": "dispute.agreement_proposed",
                "title": "Nueva propuesta de acuerdo en tu incidencia",
                "body": f"Propuesta recibida: {label}.",
                "action_url": f"/cuenta?tab=incidencias&dispute={booking_id}",
            },
        )
    except Exception:
        logger.debug("No se pudo guardar notificación de propuesta de acuerdo", exc_info=True)
    return {
        **agreement,
        "label": label,
        "proposed_by_role": "coach" if user.id == booking["coach_id"] else "consumer",
    }


@app.post("/api/v1/bookings/{booking_id}/dispute/agreement/{agreement_id}/respond", tags=["bookings"])
async def respond_dispute_agreement(
    booking_id: str,
    agreement_id: str,
    payload: DisputeAgreementRespondRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.select("bookings", id=f"eq.{booking_id}", limit="1")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Incidencia no encontrada")
    booking = rows[0]
    if booking["status"] != "disputed":
        raise HTTPException(409, "Esta incidencia ya fue resuelta")
    agreements = await db.select("dispute_agreements", id=f"eq.{agreement_id}", booking_id=f"eq.{booking_id}", limit="1")
    if not agreements:
        raise HTTPException(404, "Propuesta de acuerdo no encontrada")
    agreement = agreements[0]
    if agreement["status"] != "pending":
        raise HTTPException(409, "Esta propuesta ya fue respondida")
    if agreement["proposed_by"] == user.id:
        raise HTTPException(403, "La otra parte debe aceptar o rechazar tu propuesta")
    now_iso = datetime.now(timezone.utc).isoformat()
    if payload.decision == "reject":
        updated = await db.update(
            "dispute_agreements",
            {"status": "rejected", "responded_by": user.id, "responded_at": now_iso, "updated_at": now_iso},
            id=f"eq.{agreement_id}",
        )
        return updated[0] if updated else {**agreement, "status": "rejected"}

    agreement_type = agreement["agreement_type"]
    refund_mode = {
        "free_makeup_session": "free_makeup_session",
        "full_refund": "full",
        "partial_refund_50": "partial_50",
        "keep_completed": "none",
    }.get(agreement_type, "none")
    outcome_status = {
        "free_makeup_session": "mutually_rescheduled",
        "full_refund": "mutually_rescheduled",
        "partial_refund_50": "attended_with_issues",
        "keep_completed": "attended",
    }.get(agreement_type, "mutually_rescheduled")

    financial = await apply_dispute_financial_action(booking, refund_mode, f"dispute-agreement:{agreement_id}")
    await db.update(
        "dispute_agreements",
        {"status": "accepted", "responded_by": user.id, "responded_at": now_iso, "updated_at": now_iso},
        id=f"eq.{agreement_id}",
    )
    resolved_status = "refunded" if agreement_type == "full_refund" and financial.get("refund_id") else "completed"
    label = DISPUTE_AGREEMENT_LABELS.get(agreement_type, agreement_type)
    note_summary = f"Acuerdo mutuo: {label}" + (f". {agreement['note']}" if agreement.get("note") else "")
    resolved = await db.update(
        "bookings",
        {
            "status": resolved_status,
            "outcome_status": outcome_status,
            "outcome_finalized_at": now_iso,
            "dispute_ruling": "mutual",
            "dispute_resolution_type": agreement_type,
            "dispute_resolution_note": note_summary,
            "dispute_resolved_by": user.id,
            "dispute_resolved_at": now_iso,
            "updated_at": now_iso,
        },
        id=f"eq.{booking_id}",
        status="eq.disputed",
    )
    if not resolved:
        raise HTTPException(409, "La incidencia ya fue resuelta")
    await db.insert(
        "audit_logs",
        {
            "actor_id": user.id,
            "action": "booking.dispute.mutual_agreement",
            "entity_type": "booking",
            "entity_id": booking_id,
            "metadata": {
                "agreement_id": agreement_id,
                "agreement_type": agreement_type,
                **financial,
            },
        },
    )
    for recipient_id in (booking["consumer_id"], booking["coach_id"]):
        try:
            await db.insert(
                "notifications",
                {
                    "user_id": recipient_id,
                    "kind": "dispute.resolved",
                    "title": "Incidencia resuelta por acuerdo mutuo",
                    "body": note_summary[:180],
                    "action_url": f"/cuenta?tab=incidencias&dispute={booking_id}",
                },
            )
        except Exception:
            logger.debug("No se pudo guardar notificación de cierre de disputa", exc_info=True)
    background.add_task(process_communication_queue)
    return {
        "agreement": {**agreement, "status": "accepted", "responded_by": user.id, "responded_at": now_iso},
        "booking": resolved[0],
        **financial,
    }


@app.post("/api/v1/bookings/{booking_id}/review", tags=["reviews"])
async def create_review(booking_id: str, payload: ReviewCreateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await advance_training_lifecycle()
    rows = await db.select("bookings", id=f"eq.{booking_id}")
    if not rows or user.id not in {rows[0]["consumer_id"], rows[0]["coach_id"]}:
        raise HTTPException(404, "Reserva no encontrada")
    booking = rows[0]
    own_reports = await db.select(
        "session_reports", booking_id=f"eq.{booking_id}", author_id=f"eq.{user.id}", limit="1",
    )
    own_attendance_confirmed = bool(own_reports and own_reports[0].get("outcome") in {"attended", "attended_with_issues"})
    if booking["status"] != "completed" or (
        booking.get("outcome_status") not in {"attended", "attended_with_issues", "assumed_attended"}
        and not own_attendance_confirmed
    ):
        raise HTTPException(409, "Solo puedes valorar una sesión realizada y sin disputa")
    if booking.get("outcome_finalized_at") and datetime.fromisoformat(booking["outcome_finalized_at"].replace("Z", "+00:00")) < datetime.now(timezone.utc) - timedelta(days=14):
        raise HTTPException(409, "El plazo de valoración ha terminado")

    target_role = "coach" if user.id == booking["consumer_id"] else "consumer"
    subject_id = booking["coach_id"] if target_role == "coach" else booking["consumer_id"]
    if target_role == "coach" and any(getattr(payload, field) is None for field in ("quality", "personalization", "safety")):
        raise HTTPException(422, "La valoración del entrenador necesita calidad, personalización y seguridad")
    if target_role == "consumer" and payload.commitment is None:
        raise HTTPException(422, "La valoración del cliente necesita compromiso")
    review = await db.upsert(
        "reviews",
        {
            "booking_id": booking_id,
            "consumer_id": booking["consumer_id"],
            "coach_id": booking["coach_id"],
            "author_id": user.id,
            "subject_id": subject_id,
            "target_role": target_role,
            **payload.model_dump(),
            "reveal_after": ((datetime.fromisoformat((booking.get("outcome_finalized_at") or booking["ends_at"]).replace("Z", "+00:00"))) + timedelta(days=14)).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        "booking_id,author_id",
    )
    await mark_feedback_notification_read(booking_id, user.id)
    pair = await db.select("reviews", booking_id=f"eq.{booking_id}")
    if len(pair) >= 2:
        revealed_at = datetime.now(timezone.utc).isoformat()
        await db.update("reviews", {"revealed_at": revealed_at, "updated_at": revealed_at}, booking_id=f"eq.{booking_id}")
        review["revealed_at"] = revealed_at
    return review


@app.get("/api/v1/coaches/{coach_id}/reviews", tags=["reviews"])
async def public_coach_reviews(coach_id: str) -> dict[str, Any]:
    await advance_training_lifecycle()
    reviews = await db.select(
        "reviews",
        select="*,profiles!reviews_author_id_fkey(display_name,avatar_url),review_replies(id,body,created_at)",
        subject_id=f"eq.{coach_id}", target_role="eq.coach", published="eq.true",
        moderation_status="eq.visible", revealed_at="not.is.null", order="revealed_at.desc",
    )
    summary_rows = await db.select("reputation_summaries", profile_id=f"eq.{coach_id}")
    latest_by_author: dict[str, dict[str, Any]] = {}
    for review in reviews:
        if isinstance(review.get("review_replies"), dict):
            review["review_replies"] = [review["review_replies"]]
        latest_by_author.setdefault(review["author_id"], review)
    return {"summary": summary_rows[0] if summary_rows else None, "items": list(latest_by_author.values())}


@app.get("/api/v1/coach/reviews", tags=["reviews"])
async def coach_reviews(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    reviews = await db.select(
        "reviews",
        select="*,profiles!reviews_author_id_fkey(display_name,avatar_url),review_replies(id,body,created_at)",
        subject_id=f"eq.{user.id}", target_role="eq.coach", revealed_at="not.is.null", order="revealed_at.desc",
    )
    summary_rows = await db.select("reputation_summaries", profile_id=f"eq.{user.id}")
    for review in reviews:
        if isinstance(review.get("review_replies"), dict):
            review["review_replies"] = [review["review_replies"]]
    return {"summary": summary_rows[0] if summary_rows else None, "items": reviews}


@app.get("/api/v1/clients/{client_id}/reputation", tags=["reviews"])
async def client_reputation(client_id: str, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    allowed, _ = await check_coach_operational_access(user.id, client_id, database=db)
    if not allowed:
        raise HTTPException(403, "No tienes una solicitud pendiente ni una reserva activa o reciente con este cliente")
    profiles = await db.select("profiles", select="id,display_name,avatar_url", id=f"eq.{client_id}")
    summaries = await db.select("reputation_summaries", profile_id=f"eq.{client_id}")
    reviews = await db.select(
        "reviews", select="id,rating,comment,punctuality,communication,respect,commitment,revealed_at",
        subject_id=f"eq.{client_id}", target_role="eq.consumer", revealed_at="not.is.null",
        moderation_status="eq.visible", order="revealed_at.desc",
    )
    return {
        "profile": profiles[0] if profiles else None,
        "summary": summaries[0] if summaries else None,
        "items": reviews,
    }


@app.post("/api/v1/reviews/{review_id}/reply", tags=["reviews"])
async def reply_to_review(review_id: str, payload: ReviewReplyRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    reviews = await db.select(
        "reviews", id=f"eq.{review_id}", subject_id=f"eq.{user.id}", target_role="eq.coach", revealed_at="not.is.null",
    )
    if not reviews:
        raise HTTPException(404, "Reseña no encontrada")
    existing = await db.select("review_replies", review_id=f"eq.{review_id}")
    if existing:
        raise HTTPException(409, "Esta reseña ya tiene respuesta")
    return await db.insert("review_replies", {"review_id": review_id, "author_id": user.id, "body": payload.body.strip()})


@app.get("/api/v1/coach/booking-requests", tags=["bookings"])
async def coach_booking_requests(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await advance_training_lifecycle()
    rows = await db.select(
        "booking_requests",
        select=(
            "*,bookings(id,coach_id,consumer_id,service_id,starts_at,ends_at,status,amount_cents,"
            "notes,video_url,meeting_provider,outcome_status,outcome_finalized_at,request_expires_at,"
            "coach_services(name,description,duration_minutes,mode,price_cents,public_area_label,"
            "cover_image_path,cover_thumb_path),"
            "session_reports(id,author_id,outcome,circumstances,note),"
            "reviews(id,author_id,revealed_at),booking_reschedule_requests(*)),"
            "booking_packages(total_sessions,offer_type,coach_services(name,price_cents))"
        ),
        coach_id=f"eq.{user.id}", order="created_at.desc",
    )
    consumer_ids = sorted({row["consumer_id"] for row in rows})
    booking_ids = sorted({row["booking_id"] for row in rows if row.get("booking_id")})
    package_ids = sorted({row["package_id"] for row in rows if row.get("package_id")})
    linked_bookings = [
        row["bookings"] for row in rows
        if isinstance(row.get("bookings"), dict) and row["bookings"].get("id") and row["bookings"].get("status")
    ]
    profiles, summaries, rewards, booking_payments, package_payments, _ = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url", id=f"in.({','.join(consumer_ids)})") if consumer_ids else asyncio.sleep(0, result=[]),
        db.select("reputation_summaries", profile_id=f"in.({','.join(consumer_ids)})") if consumer_ids else asyncio.sleep(0, result=[]),
        db.select("client_rewards", consumer_id=f"in.({','.join(consumer_ids)})") if consumer_ids else asyncio.sleep(0, result=[]),
        db.select("payments", select="booking_id,amount_cents,platform_fee_cents,platform_fee_rate_bps,client_reward_tier", booking_id=f"in.({','.join(booking_ids)})") if booking_ids else asyncio.sleep(0, result=[]),
        db.select("payments", select="package_id,amount_cents,platform_fee_cents,platform_fee_rate_bps,client_reward_tier", package_id=f"in.({','.join(package_ids)})") if package_ids else asyncio.sleep(0, result=[]),
        enrich_session_details(linked_bookings) if linked_bookings else asyncio.sleep(0, result=None),
    )
    profiles_by_id = {item["id"]: item for item in profiles}
    summaries_by_id = {item["profile_id"]: item for item in summaries}
    rewards_by_id = {item["consumer_id"]: item for item in rewards}
    payments_by_booking = {item["booking_id"]: item for item in booking_payments}
    payments_by_package = {item["package_id"]: item for item in package_payments}
    for row in rows:
        if isinstance(row.get("bookings"), dict):
            row["bookings"]["profiles"] = profiles_by_id.get(row["consumer_id"])
    return [{
        **row,
        "client": profiles_by_id.get(row["consumer_id"]),
        "client_reputation": summaries_by_id.get(row["consumer_id"]),
        "client_reward": rewards_by_id.get(row["consumer_id"], {
            "qualifying_review_count": 0, "tier": "standard", "commission_discount_bps": 0,
        }),
        "payment_terms": payments_by_booking.get(row.get("booking_id")) or payments_by_package.get(row.get("package_id")),
    } for row in rows]


@app.post("/api/v1/coach/booking-requests/{request_id}/decision", tags=["bookings"])
async def decide_booking_request(
    request_id: str,
    payload: BookingDecisionRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    requests = await db.select("booking_requests", id=f"eq.{request_id}", coach_id=f"eq.{user.id}")
    if not requests or requests[0]["status"] != "awaiting_coach":
        raise HTTPException(409, "La solicitud ya no está pendiente")
    booking_request = requests[0]
    if datetime.fromisoformat(booking_request["expires_at"].replace("Z", "+00:00")) <= datetime.now(timezone.utc):
        raise HTTPException(409, "La solicitud ha caducado")
    payment_filter = {"package_id": f"eq.{booking_request['package_id']}"} if booking_request.get("package_id") else {"booking_id": f"eq.{booking_request['booking_id']}"}
    payments = await db.select("payments", **payment_filter)
    payment = payments[0] if payments else None
    intent_id = payment.get("stripe_payment_intent_id") if payment else None
    now_iso = datetime.now(timezone.utc).isoformat()

    if payload.decision == "accept":
        await asyncio.gather(
            assert_user_capability(user.id, "training", db),
            assert_user_capability(booking_request["consumer_id"], "training", db),
        )
        if intent_id:
            capture_payment_intent(intent_id, f"request-accept:{request_id}")
        await db.update("booking_requests", {"status": "accepted", "decided_at": now_iso, "reason_code": payload.reason_code}, id=f"eq.{request_id}")
        if payment:
            card_fp = stripe_card_fingerprint(intent_id)
            await db.update(
                "payments",
                {
                    "status": "paid",
                    "stripe_receipt_url": stripe_receipt_url(intent_id),
                    **({"card_fingerprint": card_fp} if card_fp else {}),
                    "updated_at": now_iso,
                },
                id=f"eq.{payment['id']}",
            )
            await evaluate_referral_for_payment(
                consumer_id=booking_request["consumer_id"],
                payment_id=payment["id"],
                booking_id=booking_request.get("booking_id"),
                card_fingerprint=card_fp,
                database=db,
            )
        if booking_request.get("booking_id"):
            await db.update("bookings", {"status": "confirmed", "request_expires_at": None, "updated_at": now_iso}, id=f"eq.{booking_request['booking_id']}")
            await publish_event(
                "booking.confirmed", "booking", booking_request["booking_id"],
                f"booking.confirmed:request:{request_id}", actor_id=user.id,
            )
        else:
            packages_found = await db.select("booking_packages", id=f"eq.{booking_request['package_id']}")
            if packages_found:
                await db.update("booking_packages", {"status": "active"}, id=f"eq.{booking_request['package_id']}")
                if packages_found[0].get("offer_type") == "flex_pack":
                    await ensure_package_credits({**packages_found[0], "status": "active"})
            if booking_request.get("series_id"):
                await db.update("booking_series", {"status": "confirmed", "updated_at": now_iso}, id=f"eq.{booking_request['series_id']}")
                series_bookings = await db.update("bookings", {"status": "confirmed", "updated_at": now_iso}, series_id=f"eq.{booking_request['series_id']}")
                for item in series_bookings:
                    await publish_event(
                        "booking.confirmed", "booking", item["id"], f"booking.confirmed:request:{request_id}:{item['id']}", actor_id=user.id,
                    )
            await publish_event(
                "package.activated", "package", booking_request["package_id"], f"package.activated:request:{request_id}", actor_id=user.id,
            )
        background.add_task(process_communication_queue)
    else:
        if intent_id:
            cancel_payment_intent(intent_id, f"request-reject:{request_id}")
        await db.update("booking_requests", {"status": "rejected", "decided_at": now_iso, "reason_code": payload.reason_code}, id=f"eq.{request_id}")
        if payment:
            await db.update("payments", {"status": "cancelled", "updated_at": now_iso}, id=f"eq.{payment['id']}")
        if booking_request.get("booking_id"):
            await db.update("bookings", {"status": "cancelled", "updated_at": now_iso}, id=f"eq.{booking_request['booking_id']}")
        else:
            await db.update("booking_packages", {"status": "cancelled"}, id=f"eq.{booking_request['package_id']}")
            if booking_request.get("series_id"):
                await db.update("booking_series", {"status": "cancelled", "updated_at": now_iso}, id=f"eq.{booking_request['series_id']}")
                await db.update("bookings", {"status": "cancelled", "updated_at": now_iso}, series_id=f"eq.{booking_request['series_id']}")
        await publish_event(
            "booking.request_rejected", "booking_request", request_id, f"booking.request_rejected:{request_id}", actor_id=user.id,
        )
        background.add_task(process_communication_queue)
    return {"id": request_id, "status": "accepted" if payload.decision == "accept" else "rejected"}


@app.get("/api/v1/conversations", tags=["chat"])
async def conversations(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    rows = await db.select(
        "conversations",
        or_=f"(consumer_id.eq.{user.id},coach_id.eq.{user.id})", order="last_message_at.desc",
    )
    participant_ids = sorted({participant_id for row in rows for participant_id in (row["consumer_id"], row["coach_id"])})
    profiles, own_blocks, incoming_blocks = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url,role", id=f"in.({','.join(participant_ids)})") if participant_ids else asyncio.sleep(0, result=[]),
        db.select("blocked_users", blocker_id=f"eq.{user.id}"),
        db.select("blocked_users", blocked_id=f"eq.{user.id}"),
    )
    profiles_by_id = {profile["id"]: profile for profile in profiles}
    own_blocked_ids = {item["blocked_id"] for item in own_blocks}
    incoming_blocker_ids = {item["blocker_id"] for item in incoming_blocks}
    for row in rows:
        row["consumer"] = profiles_by_id.get(row["consumer_id"])
        row["coach"] = profiles_by_id.get(row["coach_id"])
        other_user_id = row["coach_id"] if row["consumer_id"] == user.id else row["consumer_id"]
        row["blocked_by_me"] = other_user_id in own_blocked_ids
        row["blocked_me"] = other_user_id in incoming_blocker_ids
    return rows


async def hydrate_conversation_row(row: dict[str, Any], user_id: str) -> dict[str, Any]:
    participant_ids = sorted({row["consumer_id"], row["coach_id"]})
    other_user_id = row["coach_id"] if row["consumer_id"] == user_id else row["consumer_id"]
    profiles, own_blocks, incoming_blocks = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url,role", id=f"in.({','.join(participant_ids)})"),
        db.select("blocked_users", blocker_id=f"eq.{user_id}", blocked_id=f"eq.{other_user_id}", limit="1"),
        db.select("blocked_users", blocker_id=f"eq.{other_user_id}", blocked_id=f"eq.{user_id}", limit="1"),
    )
    profiles_by_id = {profile["id"]: profile for profile in profiles}
    return {
        **row,
        "consumer": profiles_by_id.get(row["consumer_id"]),
        "coach": profiles_by_id.get(row["coach_id"]),
        "blocked_by_me": bool(own_blocks),
        "blocked_me": bool(incoming_blocks),
    }


@app.post("/api/v1/conversations", tags=["chat"])
async def create_conversation(payload: ConversationCreateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_user_capability(user.id, "messaging", db)
    if payload.consumer_id:
        if payload.consumer_id == user.id:
            raise HTTPException(409, "No puedes abrir una conversación contigo mismo")
        await assert_not_blocked(user.id, payload.consumer_id)
        existing_convs, bookings_rel, requests_rel = await asyncio.gather(
            db.select("conversations", select="id", coach_id=f"eq.{user.id}", consumer_id=f"eq.{payload.consumer_id}", limit="1"),
            db.select("bookings", select="id", coach_id=f"eq.{user.id}", consumer_id=f"eq.{payload.consumer_id}", limit="1"),
            db.select("booking_requests", select="id", coach_id=f"eq.{user.id}", consumer_id=f"eq.{payload.consumer_id}", limit="1"),
        )
        if not (existing_convs or bookings_rel or requests_rel):
            raise HTTPException(403, "Solo puedes iniciar conversación con clientes que tengan una reserva o solicitud contigo")
        row = await db.upsert("conversations", {"consumer_id": payload.consumer_id, "coach_id": user.id}, "consumer_id,coach_id")
        return await hydrate_conversation_row(row, user.id)
    assert payload.coach_id
    if payload.coach_id == user.id:
        raise HTTPException(409, "No puedes abrir una conversación contigo mismo")
    await assert_not_blocked(user.id, payload.coach_id)
    coaches, bookings_rel, requests_rel = await asyncio.gather(
        db.select("coach_profiles", user_id=f"eq.{payload.coach_id}", verification_status="eq.verified", limit="1"),
        db.select("bookings", select="id", consumer_id=f"eq.{user.id}", coach_id=f"eq.{payload.coach_id}", limit="1"),
        db.select("booking_requests", select="id", consumer_id=f"eq.{user.id}", coach_id=f"eq.{payload.coach_id}", limit="1"),
    )
    if not (coaches or bookings_rel or requests_rel):
        raise HTTPException(409, "Solo puedes contactar con entrenadores verificados")
    row = await db.upsert("conversations", {"consumer_id": user.id, "coach_id": payload.coach_id}, "consumer_id,coach_id")
    return await hydrate_conversation_row(row, user.id)


@app.get("/api/v1/conversations/{conversation_id}/messages", tags=["chat"])
async def messages(conversation_id: str, user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    # Run authorization and message fetch together to avoid an extra Supabase
    # round trip; never return rows unless assert_participant succeeds.
    participant_result, rows_result = await asyncio.gather(
        assert_participant(conversation_id, user.id),
        db.select(
            "messages",
            conversation_id=f"eq.{conversation_id}",
            order="created_at.desc",
            limit="200",
        ),
        return_exceptions=True,
    )
    if isinstance(participant_result, BaseException):
        raise participant_result
    if isinstance(rows_result, BaseException):
        raise rows_result
    # Bound the payload as conversations grow. Fetch newest-first so the limit
    # never hides recent messages, then restore chronological display order.
    return list(reversed(rows_result))


@app.post("/api/v1/conversations/{conversation_id}/read", tags=["chat"])
async def mark_conversation_read(
    conversation_id: UUID, payload: MessageReceiptRequest, user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_participant(str(conversation_id), user.id)
    return await db.rpc("acknowledge_messages", {
        "p_conversation": str(conversation_id), "p_user": user.id,
        "p_ids": [str(item) for item in payload.message_ids], "p_read": payload.read,
    })


async def notify_message_recipient(
    recipient_id: str,
    kind: str,
    title: str,
    body: str,
    action_url: str,
    message_id: str,
) -> None:
    try:
        await notify_user(recipient_id, kind, title, body, action_url)
    except Exception as exc:
        # Delivery is ancillary: the durable message must remain successful.
        detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
        logger.warning("Mensaje %s guardado, pero la notificación falló: %s", message_id, detail)


async def schedule_chat_digest(
    conversation_id: str,
    recipient_id: str,
    sender_name: str,
    preview: str,
    message_created_at: str,
    message_id: str,
) -> None:
    """Keep delayed email scheduling outside the successful message path."""
    try:
        await publish_event(
            "chat.digest",
            "conversation",
            conversation_id,
            f"chat.digest:{conversation_id}:{recipient_id}:{message_id}",
            payload={
                "recipient_ids": [recipient_id], "conversation_id": conversation_id,
                "sender_name": sender_name, "preview": preview, "message_count": 1,
                "message_created_at": message_created_at,
            },
            available_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
    except Exception as exc:
        logger.warning("No se pudo programar el resumen de la conversación %s: %s", conversation_id, exc)


async def record_coach_response(conversation_id: str, user: AuthUser, conversation: dict, row: dict) -> None:
    try:
        previous_coach_messages, first_customer_messages = await asyncio.gather(
            db.select(
                "messages", select="id", conversation_id=f"eq.{conversation_id}", sender_id=f"eq.{user.id}",
                created_at=f"lt.{row['created_at']}", limit="1",
            ),
            db.select(
                "messages", select="created_at", conversation_id=f"eq.{conversation_id}", sender_id=f"eq.{conversation['consumer_id']}",
                order="created_at.asc", limit="1",
            ),
        )
        if not previous_coach_messages and first_customer_messages:
            first_at = datetime.fromisoformat(first_customer_messages[0]["created_at"].replace("Z", "+00:00"))
            response_at = datetime.fromisoformat(row["created_at"].replace("Z", "+00:00"))
            minutes = max(0, round((response_at - first_at).total_seconds() / 60))
            await db.upsert(
                "coach_response_samples",
                {
                    "conversation_id": conversation_id, "coach_id": user.id,
                    "first_customer_message_at": first_at.isoformat(), "first_coach_response_at": response_at.isoformat(),
                    "response_minutes": minutes,
                },
                "conversation_id",
            )
            samples = await db.select(
                "coach_response_samples", select="response_minutes", coach_id=f"eq.{user.id}",
                first_coach_response_at=f"gte.{(datetime.now(timezone.utc) - timedelta(days=90)).isoformat()}",
            )
            values = sorted(int(item["response_minutes"]) for item in samples)
            median = values[len(values) // 2] if len(values) % 2 else round((values[len(values) // 2 - 1] + values[len(values) // 2]) / 2)
            await db.upsert(
                "reputation_summaries",
                {"profile_id": user.id, "role": "coach", "median_response_minutes": median, "updated_at": datetime.now(timezone.utc).isoformat()},
                "profile_id",
            )
    except Exception as exc:
        logger.warning("No se pudo actualizar la rapidez de respuesta del entrenador %s: %s", user.id, exc)


@app.post("/api/v1/conversations/{conversation_id}/messages", tags=["chat"])
async def send_message(
    conversation_id: str,
    payload: MessageCreateRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    conversation = await assert_participant(conversation_id, user.id)
    other_user_id = conversation["coach_id"] if conversation["consumer_id"] == user.id else conversation["consumer_id"]
    if payload.service_id:
        if user.id != conversation["coach_id"]:
            raise HTTPException(403, "Solo el entrenador puede adjuntar entrenamientos")
        offers = await db.select("coach_services", select="id,name", id=f"eq.{payload.service_id}",
                                 coach_id=f"eq.{user.id}", active="eq.true", limit="1")
        if not offers:
            raise HTTPException(404, "El entrenamiento ya no está disponible")
        payload.body = offers[0]["name"]
    if payload.attachment_path and not payload.attachment_path.startswith(f"{conversation_id}/{user.id}/"):
        raise HTTPException(422, "La ruta del adjunto no pertenece a esta conversación")
    # These checks are independent. Running them together removes two network
    # round trips from the critical path while preserving all validations.
    _, _, existing_messages, sender_rows = await asyncio.gather(
        assert_not_blocked(user.id, other_user_id),
        assert_user_capability(user.id, "messaging", db),
        db.select("messages", select="id", conversation_id=f"eq.{conversation_id}", limit="1"),
        db.select("profiles", select="display_name", id=f"eq.{user.id}"),
    )
    message = {"conversation_id": conversation_id, "sender_id": user.id,
               "body": payload.body, "attachment_path": payload.attachment_path}
    if payload.service_id:
        message["service_id"] = str(payload.service_id)
    if payload.client_id:
        message_id = str(payload.client_id)
        rows = await db.request(
            "POST", "messages", json={**message, "id": message_id}, params={"on_conflict": "id"},
            prefer="resolution=ignore-duplicates,return=representation",
        )
        if not rows:
            prior = await db.select("messages", id=f"eq.{message_id}", conversation_id=f"eq.{conversation_id}", sender_id=f"eq.{user.id}")
            if not prior or any(prior[0].get(key) != value for key, value in message.items()):
                raise HTTPException(409, "No se pudo confirmar el envío.")
            return prior[0]
        row = rows[0]
    else:
        row = await db.insert("messages", message)
    if user.id == conversation["coach_id"]:
        background.add_task(record_coach_response, conversation_id, user, conversation, row)
    await db.update("conversations", {"last_message_at": row["created_at"]}, id=f"eq.{conversation_id}",
                    last_message_at=f"lt.{row['created_at']}")
    sender_name = sender_rows[0]["display_name"] if sender_rows else (user.email or "Alguien")
    title = "Nueva conversación" if not existing_messages else "Nuevo mensaje"
    preview = payload.body.strip()[:120] or "Te ha enviado un archivo."
    background.add_task(
        notify_message_recipient,
        other_user_id,
        "conversation_started" if not existing_messages else "message",
        title,
        f"{sender_name}: {preview}",
        f"/mensajes?conversation={conversation_id}",
        row["id"],
    )
    background.add_task(
        schedule_chat_digest,
        conversation_id,
        other_user_id,
        sender_name,
        preview,
        row["created_at"],
        row["id"],
    )
    return row


@app.get("/api/v1/notifications", tags=["notifications"])
async def notifications(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    return await db.select("notifications", user_id=f"eq.{user.id}", order="created_at.desc")


@app.get("/api/v1/notification-preferences", tags=["notifications"])
async def notification_preferences(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    existing = await db.select("notification_preferences", user_id=f"eq.{user.id}", order="category.asc")
    existing_by_category = {item["category"]: item for item in existing}
    result = []
    for category in ("chat", "reminders", "reviews", "summaries"):
        if category not in existing_by_category:
            existing_by_category[category] = await db.upsert(
                "notification_preferences",
                {"user_id": user.id, "category": category, "email_enabled": True, "in_app_enabled": True},
                "user_id,category",
            )
        result.append(existing_by_category[category])
    return result


@app.patch("/api/v1/notification-preferences", tags=["notifications"])
async def update_notification_preference(
    payload: NotificationPreferenceUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await db.upsert(
        "notification_preferences",
        {"user_id": user.id, **payload.model_dump(), "updated_at": datetime.now(timezone.utc).isoformat()},
        "user_id,category",
    )


@app.patch("/api/v1/notifications/{notification_id}/read", tags=["notifications"])
async def read_notification(notification_id: str, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.update(
        "notifications",
        {"read_at": datetime.now(timezone.utc).isoformat()},
        id=f"eq.{notification_id}",
        user_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Notificación no encontrada")
    return rows[0]


@app.post("/api/v1/reports", tags=["moderation"])
async def create_report(payload: ReportCreateRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    conversation_id = payload.conversation_id
    reported_user_id = payload.reported_user_id
    message_row: dict[str, Any] | None = None
    if payload.message_id:
        messages_found = await db.select("messages", id=f"eq.{payload.message_id}")
        if not messages_found:
            raise HTTPException(404, "Mensaje no encontrado")
        message_row = messages_found[0]
        conversation_id = message_row["conversation_id"]
    if conversation_id:
        conversation = await assert_participant(conversation_id, user.id)
        inferred_user_id = conversation["coach_id"] if conversation["consumer_id"] == user.id else conversation["consumer_id"]
        if message_row:
            if message_row["sender_id"] == user.id:
                raise HTTPException(422, "No puedes denunciar tu propio mensaje")
            inferred_user_id = message_row["sender_id"]
        if reported_user_id and reported_user_id != inferred_user_id:
            raise HTTPException(422, "El usuario denunciado no pertenece a este contenido")
        reported_user_id = inferred_user_id
    elif not reported_user_id:
        raise HTTPException(422, "Indica la conversación, mensaje o usuario denunciado")
    if reported_user_id == user.id:
        raise HTTPException(422, "No puedes denunciarte a ti mismo")
    profiles = await db.select("profiles", select="id", id=f"eq.{reported_user_id}")
    if not profiles:
        raise HTTPException(404, "Usuario denunciado no encontrado")
    report = await db.insert(
        "reports",
        {
            "reporter_id": user.id,
            "conversation_id": conversation_id,
            "message_id": payload.message_id,
            "reported_user_id": reported_user_id,
            "reason": payload.reason.strip(),
            "details": payload.details.strip(),
        },
    )
    if payload.message_id:
        await db.update("messages", {"reported_at": datetime.now(timezone.utc).isoformat()}, id=f"eq.{payload.message_id}")
    return report


@app.get("/api/v1/blocks", tags=["moderation"])
async def blocks(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    rows = await db.select("blocked_users", blocker_id=f"eq.{user.id}", order="created_at.desc")
    blocked_ids = [item["blocked_id"] for item in rows]
    profiles = await db.select(
        "profiles", select="id,display_name,avatar_url,role", id=f"in.({','.join(blocked_ids)})",
    ) if blocked_ids else []
    profiles_by_id = {item["id"]: item for item in profiles}
    return [{**item, "profile": profiles_by_id.get(item["blocked_id"])} for item in rows]


@app.post("/api/v1/blocks", tags=["moderation"])
async def block_user(payload: BlockUserRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    if payload.user_id == user.id:
        raise HTTPException(422, "No puedes bloquearte a ti mismo")
    profiles = await db.select("profiles", select="id,display_name,avatar_url,role", id=f"eq.{payload.user_id}")
    if not profiles:
        raise HTTPException(404, "Usuario no encontrado")
    row = await db.upsert(
        "blocked_users",
        {"blocker_id": user.id, "blocked_id": payload.user_id},
        "blocker_id,blocked_id",
    )
    return {**row, "profile": profiles[0]}


@app.delete("/api/v1/blocks/{blocked_user_id}", tags=["moderation"])
async def unblock_user(blocked_user_id: str, user: AuthUser = Depends(current_user)) -> dict[str, bool]:
    rows = await db.request(
        "DELETE",
        "blocked_users",
        params={"blocker_id": f"eq.{user.id}", "blocked_id": f"eq.{blocked_user_id}"},
    )
    if not rows:
        raise HTTPException(404, "Bloqueo no encontrado")
    return {"deleted": True}


@app.get("/api/v1/integrations/{provider}/oauth-url", response_model=OAuthUrlResponse, tags=["integrations"])
async def integration_url(provider: str, user: AuthUser = Depends(current_user)) -> OAuthUrlResponse:
    return OAuthUrlResponse(provider=provider, url=oauth_url(provider, user.id))


@app.get("/api/v1/integrations", tags=["integrations"])
async def my_integrations(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    connections = await db.select(
        "integration_connections", select="id,provider,expires_at,metadata,calendar_enabled,calendar_id,updated_at",
        user_id=f"eq.{user.id}", order="provider.asc",
    )
    return {"providers": connections}


@app.delete("/api/v1/integrations/{provider}", tags=["integrations"])
async def disconnect_integration(provider: str, user: AuthUser = Depends(current_user)) -> dict[str, bool]:
    if provider not in {"google", "zoom"}:
        raise HTTPException(404, "Integración no disponible")
    rows = await db.delete("integration_connections", user_id=f"eq.{user.id}", provider=f"eq.{provider}")
    if not rows:
        raise HTTPException(404, "Integración no conectada")
    return {"disconnected": True}


@app.patch("/api/v1/integrations/google/calendar", tags=["integrations"])
async def update_google_calendar_preference(
    payload: CalendarPreferenceUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    rows = await db.update(
        "integration_connections",
        {
            "calendar_enabled": payload.enabled,
            "calendar_id": payload.calendar_id.strip(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        user_id=f"eq.{user.id}",
        provider="eq.google",
    )
    if not rows:
        raise HTTPException(404, "Conecta primero tu cuenta de Google")
    return rows[0]


@app.get("/api/v1/coach/integrations", tags=["integrations"])
async def coach_integrations(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    coaches = await db.select("coach_profiles", user_id=f"eq.{user.id}")
    connections = await db.select("integration_connections", user_id=f"eq.{user.id}")
    stripe_state = stripe_account_status(coaches[0].get("stripe_account_id") if coaches else None)
    return {
        "stripe": stripe_state["ready"],
        "stripe_status": stripe_state["status"],
        "stripe_requirements_due": stripe_state["requirements_due"],
        "providers": [connection["provider"] for connection in connections],
        "connections": [
            {
                "provider": connection["provider"],
                "calendar_enabled": connection.get("calendar_enabled", False),
                "calendar_id": connection.get("calendar_id", "primary"),
            }
            for connection in connections
        ],
        "custom_video_url": coaches[0].get("custom_video_url") if coaches else None,
    }


@app.put("/api/v1/coach/custom-video-link", tags=["integrations"])
async def custom_video_link(payload: CustomVideoLinkRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    rows = await db.update(
        "coach_profiles",
        {"custom_video_url": payload.url, "preferred_video_provider": "custom"},
        user_id=f"eq.{user.id}",
    )
    if not rows:
        raise HTTPException(404, "Completa primero tu perfil profesional")
    return rows[0]


@app.get("/api/v1/integrations/{provider}/callback", tags=["integrations"])
async def integration_callback(provider: str, code: str = Query(...), state: str = Query(...)) -> RedirectResponse:
    await exchange_oauth_code(provider, code, state)
    return RedirectResponse(f"{settings.frontend_url}/cuenta?integration={provider}")


@app.post("/api/v1/stripe/connect", tags=["payments"])
async def stripe_connect(user: AuthUser = Depends(current_user)) -> dict[str, str]:
    if not settings.stripe_secret_key:
        raise HTTPException(503, "Stripe no está configurado")
    stripe.api_key = settings.stripe_secret_key
    coaches = await db.select("coach_profiles", user_id=f"eq.{user.id}")
    if not coaches:
        raise HTTPException(409, "Completa primero tu perfil profesional")
    account_id = coaches[0].get("stripe_account_id")
    if not account_id:
        account = stripe.Account.create(type="express", country="ES", email=user.email, capabilities={"card_payments": {"requested": True}, "transfers": {"requested": True}})
        account_id = account.id
        await db.update("coach_profiles", {"stripe_account_id": account_id}, user_id=f"eq.{user.id}")
    stripe_state = stripe_account_status(account_id)
    if stripe_state["status"] == "unavailable":
        raise HTTPException(502, "No se pudo consultar la cuenta de Stripe Connect")
    if stripe_state["ready"]:
        link = stripe.Account.create_login_link(account_id)
        return {"url": link.url}
    link = stripe.AccountLink.create(account=account_id, refresh_url=f"{settings.frontend_url}/profesional?stripe=refresh", return_url=f"{settings.frontend_url}/profesional?stripe=complete", type="account_onboarding")
    return {"url": link.url}


@app.post("/api/v1/webhooks/stripe", tags=["payments"])
async def stripe_webhook(request: Request, background: BackgroundTasks) -> dict[str, bool]:
    body = await request.body()
    signature = request.headers.get("stripe-signature", "")
    if not settings.stripe_webhook_secret:
        raise HTTPException(503, "Webhook de Stripe no configurado")
    try:
        event = stripe.Webhook.construct_event(body, signature, settings.stripe_webhook_secret)
    except (ValueError, stripe.error.SignatureVerificationError) as exc:
        raise HTTPException(400, "Firma de Stripe no válida") from exc
    event_id = event["id"]
    existing_events = await db.select("stripe_webhook_events", id=f"eq.{event_id}")
    if existing_events and existing_events[0]["status"] == "processed":
        return {"received": True}
    if not existing_events:
        await db.insert("stripe_webhook_events", {"id": event_id, "event_type": event["type"]})
    obj = event["data"]["object"]
    if event["type"] == "checkout.session.completed":
        metadata = obj.get("metadata", {})
        booking_id = metadata.get("booking_id")
        package_id = metadata.get("package_id")
        request_id = metadata.get("request_id")
        now_iso = datetime.now(timezone.utc).isoformat()
        if request_id:
            requests = await db.select("booking_requests", id=f"eq.{request_id}")
            if requests:
                booking_request = requests[0]
                await db.update("booking_requests", {"status": "awaiting_coach"}, id=f"eq.{request_id}")
                payment_filter = {"package_id": f"eq.{package_id}"} if package_id else {"booking_id": f"eq.{booking_id}"}
                await db.update(
                    "payments",
                    {"status": "authorized", "stripe_payment_intent_id": obj.get("payment_intent"), "updated_at": now_iso},
                    **payment_filter,
                )
                if booking_id:
                    await db.update(
                        "bookings",
                        {"status": "pending_payment", "stripe_payment_intent_id": obj.get("payment_intent"),
                         "request_expires_at": booking_request["expires_at"], "updated_at": now_iso},
                        id=f"eq.{booking_id}",
                    )
                else:
                    await db.update("booking_packages", {"status": "awaiting_coach"}, id=f"eq.{package_id}")
                    if booking_request.get("series_id"):
                        await db.update("booking_series", {"status": "awaiting_coach", "updated_at": now_iso}, id=f"eq.{booking_request['series_id']}")
                        await db.update(
                            "bookings",
                            {"status": "pending_payment", "request_expires_at": booking_request["expires_at"], "updated_at": now_iso},
                            series_id=f"eq.{booking_request['series_id']}",
                        )
                await publish_event(
                    "booking.request_submitted", "booking_request", request_id,
                    f"booking.request_submitted:{request_id}", actor_id=booking_request["consumer_id"],
                )
        elif booking_id:
            payment_intent = obj.get("payment_intent")
            card_fp = stripe_card_fingerprint(payment_intent)
            paid_payments = await db.update(
                "payments",
                {
                    "status": "paid",
                    "stripe_payment_intent_id": payment_intent,
                    "stripe_receipt_url": stripe_receipt_url(payment_intent),
                    **({"card_fingerprint": card_fp} if card_fp else {}),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                },
                booking_id=f"eq.{booking_id}",
                status="eq.pending",
            )
            await db.update(
                "bookings",
                {"status": "confirmed", "stripe_payment_intent_id": payment_intent, "updated_at": datetime.now(timezone.utc).isoformat()},
                id=f"eq.{booking_id}",
                status="eq.pending_payment",
            )
            if paid_payments:
                bookings_found = await db.select("bookings", id=f"eq.{booking_id}")
                if bookings_found:
                    if bookings_found[0].get("group_session_id"):
                        await handle_group_seat_confirmed(booking_id, database=db)
                    await evaluate_referral_for_payment(
                        consumer_id=bookings_found[0]["consumer_id"],
                        payment_id=paid_payments[0]["id"],
                        booking_id=booking_id,
                        card_fingerprint=card_fp,
                        database=db,
                    )
                    await publish_event(
                        "booking.confirmed", "booking", booking_id, f"booking.confirmed:{booking_id}",
                        actor_id=bookings_found[0]["consumer_id"], payload={"stripe_event_id": event_id},
                    )
        elif package_id:
            payment_intent = obj.get("payment_intent")
            card_fp = stripe_card_fingerprint(payment_intent)
            await db.update("booking_packages", {"status": "active"}, id=f"eq.{package_id}")
            paid_payments = await db.update(
                "payments",
                {
                    "status": "paid",
                    "stripe_payment_intent_id": payment_intent,
                    "stripe_receipt_url": stripe_receipt_url(payment_intent),
                    **({"card_fingerprint": card_fp} if card_fp else {}),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                },
                package_id=f"eq.{package_id}",
            )
            packages_found = await db.select("booking_packages", id=f"eq.{package_id}")
            if packages_found:
                package = packages_found[0]
                if paid_payments:
                    await evaluate_referral_for_payment(
                        consumer_id=package["consumer_id"],
                        payment_id=paid_payments[0]["id"],
                        card_fingerprint=card_fp,
                        database=db,
                    )
                if package.get("offer_type") == "recurring_plan":
                    series_found = await db.select("booking_series", package_id=f"eq.{package_id}")
                    if series_found:
                        await db.update("booking_series", {"status": "confirmed", "updated_at": now_iso}, id=f"eq.{series_found[0]['id']}")
                        series_bookings = await db.update("bookings", {"status": "confirmed", "updated_at": now_iso}, series_id=f"eq.{series_found[0]['id']}")
                        for item in series_bookings:
                            await publish_event(
                                "booking.confirmed", "booking", item["id"], f"booking.confirmed:stripe:{event_id}:{item['id']}",
                                actor_id=package["consumer_id"], payload={"stripe_event_id": event_id},
                            )
                else:
                    await ensure_package_credits(package)
                await publish_event(
                    "package.activated", "package", package_id, f"package.activated:stripe:{event_id}",
                    actor_id=package["consumer_id"], payload={"stripe_event_id": event_id},
                )
    elif event["type"] == "checkout.session.expired":
        metadata = obj.get("metadata", {})
        booking_id = metadata.get("booking_id")
        package_id = metadata.get("package_id")
        if booking_id:
            await db.update("bookings", {"status": "cancelled"}, id=f"eq.{booking_id}")
            await db.update("payments", {"status": "failed"}, booking_id=f"eq.{booking_id}")
        elif package_id:
            await db.update("booking_packages", {"status": "expired"}, id=f"eq.{package_id}")
            await db.update("payments", {"status": "failed"}, package_id=f"eq.{package_id}")
            series_found = await db.select("booking_series", package_id=f"eq.{package_id}")
            if series_found:
                await db.update("booking_series", {"status": "expired"}, id=f"eq.{series_found[0]['id']}")
                await db.update("bookings", {"status": "cancelled"}, series_id=f"eq.{series_found[0]['id']}")
        if metadata.get("request_id"):
            await db.update("booking_requests", {"status": "cancelled"}, id=f"eq.{metadata['request_id']}")
    elif event["type"] == "charge.refunded":
        payment_intent = obj.get("payment_intent")
        if payment_intent:
            charge_amount = int(obj.get("amount") or 0)
            charge_refunded = int(obj.get("amount_refunded") or 0)
            full = obj.get("refunded") is True or (charge_amount > 0 and charge_refunded >= charge_amount)
            refund_state = "refunded" if full else "partially_refunded"
            matching_payments = await db.select(
                "payments",
                stripe_payment_intent_id=f"eq.{payment_intent}",
                status="in.(paid,partially_refunded)",
            )
            for payment in matching_payments:
                restored = compute_partial_refund_credit_restoration(
                    amount_cents=charge_amount or int(payment.get("amount_cents") or 0),
                    refunded_amount_cents=charge_refunded if charge_refunded > 0 else (int(payment.get("amount_cents") or 0) if full else 0),
                    promo_credit_cents=int(payment.get("promo_credit_cents") or 0),
                    coach_commission_credit_cents=int(payment.get("coach_commission_credit_cents") or 0),
                    full_refund=full,
                )
                await db.update(
                    "payments",
                    {"status": refund_state, **restored, "updated_at": datetime.now(timezone.utc).isoformat()},
                    id=f"eq.{payment['id']}",
                    status="in.(paid,partially_refunded)",
                )
                if full:
                    await revoke_referral_for_booking_or_payment(
                        booking_id=payment.get("booking_id"),
                        payment_id=payment["id"],
                        coach_id=payment.get("coach_id"),
                        reason="payment_refunded",
                        database=db,
                    )
                if payment.get("booking_id"):
                    await publish_event(
                        "payment.refunded", "booking", payment["booking_id"], f"payment.refunded:{event_id}:{payment['id']}",
                        payload={"stripe_event_id": event_id, "full_refund": full},
                    )
    await db.update(
        "stripe_webhook_events",
        {"status": "processed", "processed_at": datetime.now(timezone.utc).isoformat()},
        id=f"eq.{event_id}",
    )
    background.add_task(process_communication_queue)
    return {"received": True}


@app.post("/api/v1/webhooks/resend", tags=["notifications"])
async def resend_webhook(request: Request) -> dict[str, bool]:
    if not settings.resend_webhook_secret:
        raise HTTPException(503, "Webhook de Resend no configurado")
    body = await request.body()
    webhook_id = request.headers.get("svix-id", "")
    timestamp = request.headers.get("svix-timestamp", "")
    signatures = request.headers.get("svix-signature", "")
    try:
        timestamp_value = int(timestamp)
    except ValueError as exc:
        raise HTTPException(400, "Firma de Resend no válida") from exc
    if abs(datetime.now(timezone.utc).timestamp() - timestamp_value) > 300:
        raise HTTPException(400, "Webhook de Resend caducado")
    secret = settings.resend_webhook_secret.removeprefix("whsec_")
    try:
        secret_bytes = base64.b64decode(secret)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(503, "Secreto de webhook de Resend no válido") from exc
    signed = webhook_id.encode() + b"." + timestamp.encode() + b"." + body
    expected = base64.b64encode(hmac.new(secret_bytes, signed, hashlib.sha256).digest()).decode()
    provided = [item.split(",", 1)[1] for item in signatures.split() if item.startswith("v1,")]
    if not any(hmac.compare_digest(expected, item) for item in provided):
        raise HTTPException(400, "Firma de Resend no válida")
    if await db.select("resend_webhook_events", id=f"eq.{webhook_id}"):
        return {"received": True}
    try:
        payload = json.loads(body)
    except (TypeError, ValueError) as exc:
        raise HTTPException(400, "Payload de Resend no válido") from exc
    event_type = payload.get("type", "unknown")
    await db.insert("resend_webhook_events", {"id": webhook_id, "event_type": event_type, "payload": payload})
    email_id = (payload.get("data") or {}).get("email_id")
    if email_id:
        deliveries = await db.select("communication_deliveries", provider_message_id=f"eq.{email_id}")
        if event_type == "email.delivered":
            await db.update("communication_deliveries", {"status": "delivered", "updated_at": datetime.now(timezone.utc).isoformat()}, provider_message_id=f"eq.{email_id}")
        elif event_type in {"email.bounced", "email.complained"}:
            await db.update("communication_deliveries", {"status": "dead", "last_error": event_type, "updated_at": datetime.now(timezone.utc).isoformat()}, provider_message_id=f"eq.{email_id}")
            for delivery in deliveries:
                if delivery.get("user_id"):
                    await db.upsert(
                        "email_suppressions",
                        {"user_id": delivery["user_id"], "reason": "complaint" if event_type == "email.complained" else "hard_bounce", "provider_event_id": webhook_id},
                        "user_id",
                    )
    await db.update("resend_webhook_events", {"processed_at": datetime.now(timezone.utc).isoformat()}, id=f"eq.{webhook_id}")
    return {"received": True}


@app.get("/api/v1/admin/validations", tags=["admin"], include_in_schema=False)
async def admin_validation_queue(
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    return await db.rpc("admin_validation_queue", {"page_limit": limit, "page_offset": offset})


@app.get("/api/v1/admin/coaches/{coach_id}/validation", tags=["admin"], include_in_schema=False)
async def admin_coach_validation(coach_id: UUID, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    coach_filter = f"eq.{coach_id}"
    submissions = "id,status,created_at,reviewed_at,review_note,reviewer:profiles!reviewed_by(display_name)"
    coaches, credentials, videos = await asyncio.gather(
        db.select(
            "coach_profiles", select="verification_status,verification_note,video_path,profiles(display_name)",
            user_id=coach_filter,
        ),
        db.select(
            "credential_documents", select=f"{submissions},title",
            coach_id=coach_filter, order="created_at.desc,id.desc",
        ),
        db.select(
            "coach_video_submissions", select=f"{submissions},storage_path",
            coach_id=coach_filter, order="created_at.desc.nullslast,id.desc",
        ),
    )
    if not coaches:
        raise HTTPException(404, "Entrenador no encontrado")

    coach = coaches[0]
    return {
        "display_name": (coach.get("profiles") or {}).get("display_name", "Entrenador"),
        "verification_status": coach["verification_status"],
        "verification_note": coach.get("verification_note"),
        "credentials": credentials,
        "videos": [
            {
                **{key: value for key, value in item.items() if key != "storage_path"},
                "current": item["storage_path"] == coach.get("video_path"),
            }
            for item in videos
        ],
    }


@app.get("/api/v1/admin/video-submissions/{submission_id}/download", tags=["admin"], include_in_schema=False)
async def admin_video_submission_download(submission_id: UUID, user: AuthUser = Depends(current_user)) -> dict[str, str]:
    await assert_admin(user.id)
    rows = await db.select("coach_video_submissions", select="storage_path", id=f"eq.{submission_id}")
    if not rows:
        raise HTTPException(404, "Vídeo no encontrado")
    return {"url": await storage_signed_url("coach-videos", rows[0]["storage_path"])}


@app.get("/api/v1/admin/credentials", tags=["admin"], include_in_schema=False)
async def admin_credentials(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    documents = await db.select("credential_documents", status="eq.pending", order="created_at.asc")
    coach_ids = sorted({item["coach_id"] for item in documents})
    profiles = await db.select(
        "profiles",
        select="id,display_name",
        id=f"in.({','.join(coach_ids)})",
    ) if coach_ids else []
    profiles_by_id = {item["id"]: item for item in profiles}
    return [{**item, "profile": profiles_by_id.get(item["coach_id"])} for item in documents]


@app.get("/api/v1/admin/credentials/{document_id}/download", tags=["admin"], include_in_schema=False)
async def admin_credential_download(document_id: str, user: AuthUser = Depends(current_user)) -> dict[str, str]:
    await assert_admin(user.id)
    rows = await db.select("credential_documents", id=f"eq.{document_id}")
    if not rows:
        raise HTTPException(404, "Documento no encontrado")
    return {"url": await storage_signed_url("credentials", rows[0]["storage_path"])}


@app.get("/api/v1/admin/videos", tags=["admin"], include_in_schema=False)
async def admin_videos(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    return await db.select(
        "coach_profiles",
        select="user_id,video_path,video_status,video_review_note,profiles(display_name)",
        video_status="eq.pending",
    )


@app.get("/api/v1/admin/videos/{coach_id}/download", tags=["admin"], include_in_schema=False)
async def admin_video_download(coach_id: str, user: AuthUser = Depends(current_user)) -> dict[str, str]:
    await assert_admin(user.id)
    rows = await db.select("coach_profiles", user_id=f"eq.{coach_id}")
    if not rows or not rows[0].get("video_path"):
        raise HTTPException(404, "Vídeo no encontrado")
    return {"url": await storage_signed_url("coach-videos", rows[0]["video_path"])}


@app.patch("/api/v1/admin/videos/{coach_id}", tags=["admin"], include_in_schema=False)
async def admin_review_video(
    coach_id: str,
    payload: VideoReviewRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    if payload.status not in {"approved", "rejected"}:
        raise HTTPException(422, "Estado de vídeo no válido")
    note = payload.note.strip()
    if payload.submission_id and payload.status == "rejected" and not note:
        raise HTTPException(422, "Indica qué debe corregir el entrenador")
    row = await db.rpc("review_coach_video", {
        "actor_id": user.id, "coach_id": coach_id, "decision": payload.status, "note": note,
        "submission_id": str(payload.submission_id) if payload.submission_id else None,
        "notification_body": note or ("Tu vídeo promocional se ha aprobado." if payload.status == "approved" else "Revisa y vuelve a enviar tu vídeo promocional."),
    })
    background.add_task(process_communication_queue)
    return row


@app.patch("/api/v1/admin/coaches/{coach_id}/verification", tags=["admin"], include_in_schema=False)
async def verify_coach(
    coach_id: str, payload: VerificationRequest, background: BackgroundTasks, user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    if payload.status not in {"under_review", "verified", "rejected", "suspended"}:
        raise HTTPException(422, "Estado de verificación no válido")
    note = payload.note.strip()
    if payload.submission_id and payload.status == "rejected" and not note:
        raise HTTPException(422, "Indica qué debe corregir el entrenador")
    row = await db.rpc("review_coach_credential", {
        "actor_id": user.id, "coach_id": coach_id, "decision": payload.status, "note": note,
        "submission_id": str(payload.submission_id) if payload.submission_id else None,
        "notification_body": note or ("Tu acreditación profesional se ha aprobado." if payload.status == "verified" else "Ha cambiado el estado de tu validación profesional."),
    })
    if payload.status == "suspended":
        await revoke_coach_recognition_for_sanction(coach_id, note or "Perfil profesional suspendido", user.id)
    elif payload.status == "verified":
        await evaluate_invited_coach_referral(coach_id, database=db)
    background.add_task(process_communication_queue)
    return row


@app.get("/api/v1/admin/users", tags=["admin"], include_in_schema=False)
async def admin_users(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    now_iso = datetime.now(timezone.utc).isoformat()
    profiles, coaches, auth_users, active_sanctions, permissions = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url,role,created_at,updated_at", order="created_at.desc"),
        db.select("coach_profiles", select="user_id,verification_status,verification_note"),
        auth_admin_list_users(),
        db.select(
            "moderation_sanctions",
            select="id,user_id,kind,reason,starts_at,expires_at,report_id,created_at",
            starts_at=f"lte.{now_iso}", expires_at=f"gt.{now_iso}", revoked_at="is.null",
            order="expires_at.asc",
        ),
        db.select("admin_permissions"),
    )
    permissions_by_user = {item["user_id"]: item for item in permissions}
    profiles_by_id = {item["id"]: item for item in profiles}
    coaches_by_id = {item["user_id"]: item for item in coaches}
    auth_by_id = {item["id"]: item for item in auth_users}
    sanctions_by_user: dict[str, list[dict[str, Any]]] = {}
    for sanction in active_sanctions:
        sanctions_by_user.setdefault(sanction["user_id"], []).append(sanction)
    ordered_ids = [item["id"] for item in auth_users]
    ordered_ids.extend(item["id"] for item in profiles if item["id"] not in auth_by_id)
    result = []
    for user_id in ordered_ids:
        profile = profiles_by_id.get(user_id, {})
        auth_user = auth_by_id.get(user_id, {})
        banned_until = auth_user.get("banned_until")
        access_enabled = True
        if banned_until:
            try:
                access_enabled = datetime.fromisoformat(banned_until.replace("Z", "+00:00")) <= datetime.now(timezone.utc)
            except ValueError:
                access_enabled = False
        result.append({
            "id": user_id,
            "display_name": profile.get("display_name") or auth_user.get("email") or "Usuario",
            "email": auth_user.get("email"),
            "role": profile.get("role", "consumer"),
            **admin_flags(permissions_by_user.get(user_id)),
            "account_confirmed": bool(auth_user.get("confirmed_at") or auth_user.get("email_confirmed_at") or auth_user.get("phone_confirmed_at")),
            "created_at": profile.get("created_at") or auth_user.get("created_at"),
            "last_sign_in_at": auth_user.get("last_sign_in_at"),
            "access_enabled": access_enabled and not any(item["kind"] == "account" for item in sanctions_by_user.get(user_id, [])),
            "coach": coaches_by_id.get(user_id),
            "active_sanctions": sanctions_by_user.get(user_id, []),
        })
    return result


@app.patch("/api/v1/admin/users/{target_user_id}/permission", tags=["admin"], include_in_schema=False)
async def admin_user_permission(
    target_user_id: UUID,
    payload: AdminPermissionRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    permission = await admin_permission(user.id)
    if not permission or not (permission.get("is_owner") or permission.get("is_maximum")):
        raise HTTPException(403, "Solo una cuenta propietaria o un administrador máximo puede gestionar administradores")

    arguments = {"actor_id": user.id, "target_id": str(target_user_id), "enabled": payload.enabled}
    if "is_maximum" in permission:
        return await db.rpc("set_admin_level", {**arguments, "maximum": payload.maximum})
    if payload.maximum is not None:
        raise HTTPException(503, "El nivel máximo aún no está disponible en esta base de datos")
    return await db.rpc("set_admin_permission", arguments)


@app.patch("/api/v1/admin/users/{target_user_id}/access", tags=["admin"], include_in_schema=False)
async def admin_user_access(
    target_user_id: str,
    payload: UserAccessRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    if not payload.enabled and (target_user_id == user.id or await admin_permission(target_user_id)):
        raise HTTPException(409, "Retira el permiso de administración antes de revocar el acceso")
    profiles = await db.select("profiles", select="id", id=f"eq.{target_user_id}")
    if not profiles:
        raise HTTPException(404, "Usuario no encontrado")
    await auth_admin_set_user_access(target_user_id, payload.enabled)
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "user.access.enabled" if payload.enabled else "user.access.revoked",
        "entity_type": "profile",
        "entity_id": target_user_id,
    })
    return {"id": target_user_id, "access_enabled": payload.enabled}


def _can_manage_target_mfa(
    actor_id: str,
    actor_perm: dict[str, Any] | None,
    target_user_id: str,
    target_perm: dict[str, Any] | None,
) -> tuple[bool, str | None]:
    if not actor_perm:
        return False, "Acceso reservado al equipo de CoachConnect"
    if not target_perm or actor_id == target_user_id:
        return True, None
    if target_perm.get("is_owner") and not actor_perm.get("is_owner"):
        return False, "Solo la cuenta propietaria puede gestionar el MFA de esta cuenta"
    if target_perm.get("is_maximum") and not actor_perm.get("is_owner"):
        return False, "Solo la cuenta propietaria puede gestionar el MFA de un administrador máximo"
    if not (actor_perm.get("is_owner") or actor_perm.get("is_maximum")):
        return False, "Solo la cuenta propietaria o un administrador máximo puede gestionar el MFA de otros administradores"
    return True, None


async def _build_admin_user_mfa_summary(actor_id: str, target_user_id: str) -> dict[str, Any]:
    actor_perm, target_perm, profiles, factors, recovery_rows, nickname_rows = await asyncio.gather(
        admin_permission(actor_id),
        admin_permission(target_user_id),
        db.select("profiles", select="id,display_name,role", id=f"eq.{target_user_id}"),
        auth_admin_list_user_factors(target_user_id),
        db.select(
            "mfa_recovery_codes",
            select="id,created_at,used_at",
            user_id=f"eq.{target_user_id}",
            order="created_at.desc",
        ),
        db.select(
            "mfa_factor_nicknames",
            select="factor_id,nickname",
            user_id=f"eq.{target_user_id}",
        ),
    )
    if not actor_perm:
        raise HTTPException(403, "Acceso reservado al equipo de CoachConnect")
    profile = profiles[0] if profiles else None
    can_manage, manage_reason = _can_manage_target_mfa(actor_id, actor_perm, target_user_id, target_perm)
    mfa_required = bool(target_perm or (profile and profile.get("role") == "admin"))
    nicknames_by_factor = {
        row["factor_id"]: row["nickname"]
        for row in nickname_rows
        if row.get("factor_id") and row.get("nickname")
    }
    formatted_factors = [
        {
            "id": item.get("id"),
            "nickname": nicknames_by_factor.get(item.get("id")),
            "friendly_name": nicknames_by_factor.get(item.get("id")) or item.get("friendly_name") or "",
            "factor_type": item.get("factor_type") or "totp",
            "status": item.get("status") or "unverified",
            "created_at": item.get("created_at"),
            "updated_at": item.get("updated_at"),
        }
        for item in factors
        if item.get("id")
    ]
    return {
        "user_id": target_user_id,
        "mfa_required": mfa_required,
        "can_manage": can_manage,
        "manage_reason": manage_reason,
        "max_factors": MAX_TOTP_FACTORS,
        "factors": formatted_factors,
        "recovery_codes": _summarize_recovery_codes(recovery_rows),
    }


@app.get("/api/v1/admin/users/{target_user_id}/mfa", tags=["admin"], include_in_schema=False)
async def admin_user_mfa(
    target_user_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await _build_admin_user_mfa_summary(user.id, str(target_user_id))


@app.delete("/api/v1/admin/users/{target_user_id}/mfa/factors/{factor_id}", tags=["admin"], include_in_schema=False)
async def admin_reset_user_mfa_factor(
    target_user_id: UUID,
    factor_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    target_id = str(target_user_id)
    actor_perm, target_perm = await asyncio.gather(admin_permission(user.id), admin_permission(target_id))
    can_manage, reason = _can_manage_target_mfa(user.id, actor_perm, target_id, target_perm)
    if not can_manage:
        raise HTTPException(403, reason or "No tienes permisos para modificar el MFA de esta cuenta")
    await auth_admin_delete_user_factor(target_id, str(factor_id))
    await db.delete("mfa_factor_nicknames", factor_id=f"eq.{factor_id}", user_id=f"eq.{target_id}")
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "user.mfa.factor_reset",
        "entity_type": "profile",
        "entity_id": target_id,
        "metadata": {"factor_id": str(factor_id)},
    })
    return await _build_admin_user_mfa_summary(user.id, target_id)


@app.delete("/api/v1/admin/users/{target_user_id}/mfa/recovery-codes", tags=["admin"], include_in_schema=False)
async def admin_reset_user_mfa_recovery_codes(
    target_user_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    target_id = str(target_user_id)
    actor_perm, target_perm = await asyncio.gather(admin_permission(user.id), admin_permission(target_id))
    can_manage, reason = _can_manage_target_mfa(user.id, actor_perm, target_id, target_perm)
    if not can_manage:
        raise HTTPException(403, reason or "No tienes permisos para modificar el MFA de esta cuenta")
    await asyncio.gather(
        db.delete("mfa_recovery_codes", user_id=f"eq.{target_id}"),
        db.delete("mfa_recovery_sessions", user_id=f"eq.{target_id}"),
    )
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "user.mfa.recovery_codes_reset",
        "entity_type": "profile",
        "entity_id": target_id,
    })
    return await _build_admin_user_mfa_summary(user.id, target_id)


def admin_category_row(row: dict[str, Any]) -> dict[str, Any]:
    return {**row, "image_url": category_image_url(row)}


def category_write_values(payload: CategoryWriteRequest) -> dict[str, Any]:
    values = payload.model_dump(mode="json")
    if "icon_key" not in payload.model_fields_set:
        values.pop("icon_key", None)
    return values


async def assert_main_category(parent_id: UUID) -> None:
    rows = await db.select(
        "categories", select="id", id=f"eq.{parent_id}", parent_id="is.null", active="eq.true",
    )
    if not rows:
        raise HTTPException(422, "Selecciona una categoría principal activa")


@app.post("/api/v1/admin/categories", tags=["admin"], include_in_schema=False)
async def admin_create_category(payload: CategoryWriteRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    if payload.parent_id:
        await assert_main_category(payload.parent_id)
    row = await db.insert("categories", category_write_values(payload))
    await db.insert("audit_logs", {"actor_id": user.id, "action": "category.created", "entity_type": "category", "entity_id": row["id"]})
    return admin_category_row(row)


@app.get("/api/v1/admin/categories", tags=["admin"], include_in_schema=False)
async def admin_categories(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    rows = await db.select("categories", order="sort_order.asc,name_es.asc")
    return [admin_category_row(row) for row in rows]


@app.put("/api/v1/admin/categories/{category_id}", tags=["admin"], include_in_schema=False)
async def admin_update_category(
    category_id: str,
    payload: CategoryWriteRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    if payload.parent_id:
        if str(payload.parent_id) == category_id:
            raise HTTPException(422, "Una categoría no puede depender de sí misma")
        current = await db.select("categories", select="*", id=f"eq.{category_id}")
        if not current:
            raise HTTPException(404, "Categoría no encontrada")
        changing_parent = current[0]["parent_id"] != str(payload.parent_id)
        if changing_parent or (payload.active and not current[0]["active"]):
            await assert_main_category(payload.parent_id)
        if changing_parent:
            if current[0].get("image_path"):
                raise HTTPException(422, "Quita la imagen antes de convertir la categoría principal en subcategoría")
            children = await db.select("categories", select="id", parent_id=f"eq.{category_id}", limit="1")
            if children:
                raise HTTPException(422, "Una categoría con subcategorías no puede pasar a ser una subcategoría")
    rows = await db.update("categories", category_write_values(payload), id=f"eq.{category_id}")
    if not rows:
        raise HTTPException(404, "Categoría no encontrada")
    await db.insert("audit_logs", {"actor_id": user.id, "action": "category.updated", "entity_type": "category", "entity_id": category_id})
    return admin_category_row(rows[0])


@app.delete("/api/v1/admin/categories/{category_id}", tags=["admin"], include_in_schema=False)
async def admin_archive_category(category_id: str, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    rows = await db.update("categories", {"active": False}, id=f"eq.{category_id}")
    if not rows:
        raise HTTPException(404, "Categoría no encontrada")
    await db.insert("audit_logs", {"actor_id": user.id, "action": "category.archived", "entity_type": "category", "entity_id": category_id})
    return admin_category_row(rows[0])


@app.patch("/api/v1/admin/categories/{category_id}/restore", tags=["admin"], include_in_schema=False)
async def admin_restore_category(category_id: UUID, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    categories = await db.select("categories", select="id,parent_id,active", id=f"eq.{category_id}")
    if not categories:
        raise HTTPException(404, "Categoría no encontrada")
    parent_id = categories[0]["parent_id"]
    if parent_id:
        await assert_main_category(UUID(parent_id))
    rows = await db.update("categories", {"active": True}, id=f"eq.{category_id}")
    if not rows:
        raise HTTPException(404, "Categoría no encontrada")
    if not categories[0]["active"]:
        await db.insert("audit_logs", {"actor_id": user.id, "action": "category.restored", "entity_type": "category", "entity_id": str(category_id)})
    return admin_category_row(rows[0])


async def remove_category_image_asset(path: str) -> None:
    try:
        await storage_remove(CATEGORY_IMAGE_BUCKET, path)
    except (HTTPException, httpx.HTTPError):
        logger.warning("No se pudo borrar un objeto del catálogo retirado de la base de datos")


@app.delete("/api/v1/admin/categories/{category_id}/permanent", tags=["admin"], include_in_schema=False)
async def admin_delete_category(
    category_id: UUID, background: BackgroundTasks, user: AuthUser = Depends(current_user),
) -> dict[str, bool]:
    await assert_admin(user.id)
    result = await db.rpc("delete_catalog_category", {"actor_id": user.id, "category_id": str(category_id)})
    if image_path := result.get("image_path"):
        background.add_task(remove_category_image_asset, image_path)
    return {"deleted": True}


async def save_category_image(category_id: UUID, actor_id: str, path: str | None, background: BackgroundTasks) -> dict[str, Any]:
    result = await db.rpc("set_category_image", {
        "actor_id": actor_id, "category_id": str(category_id), "object_path": path,
    })
    previous = result.get("previous_path")
    if previous and previous != path:
        background.add_task(remove_category_image_asset, previous)
    return admin_category_row(result["category"])


@app.put("/api/v1/admin/categories/{category_id}/image", tags=["admin"], include_in_schema=False)
async def admin_upload_category_image(
    category_id: UUID, request: Request, background: BackgroundTasks, user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    rows = await db.select("categories", select="id,parent_id", id=f"eq.{category_id}")
    if not rows:
        raise HTTPException(404, "Categoría no encontrada")
    if rows[0]["parent_id"] is not None:
        raise HTTPException(422, "Solo las categorías principales pueden tener imagen")

    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > CATEGORY_IMAGE_LIMIT:
            raise HTTPException(413, "La imagen debe pesar 3 MB como máximo")
        data.extend(chunk)
    if data.startswith(b"\xff\xd8\xff"):
        extension, content_type = "jpg", "image/jpeg"
    elif data.startswith(b"\x89PNG\r\n\x1a\n"):
        extension, content_type = "png", "image/png"
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        extension, content_type = "webp", "image/webp"
    else:
        raise HTTPException(415, "Elige una imagen JPG, PNG o WebP")
    path = f"{category_id}/{uuid4().hex}.{extension}"
    await storage_upload(CATEGORY_IMAGE_BUCKET, path, bytes(data), content_type)
    try:
        return await save_category_image(category_id, user.id, path, background)
    except HTTPException as error:
        if error.status_code < 500:
            await remove_category_image_asset(path)
        raise


@app.delete("/api/v1/admin/categories/{category_id}/image", tags=["admin"], include_in_schema=False)
async def admin_remove_category_image(
    category_id: UUID, background: BackgroundTasks, user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    return await save_category_image(category_id, user.id, None, background)


@app.get("/api/v1/admin/service-covers", tags=["admin"], include_in_schema=False)
async def admin_list_service_covers(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    rows = await db.select(
        "coach_services",
        select=(
            "id,coach_id,name,mode,cover_image_path,cover_thumb_path,cover_updated_at,"
            "categories(slug,name_es,icon_key),"
            "coach_profiles(profiles(display_name,avatar_url))"
        ),
        active="eq.true",
        cover_image_path="not.is.null",
        order="cover_updated_at.desc.nullslast",
        limit="100",
    )
    items: list[dict[str, Any]] = []
    for row in rows:
        category = row.get("categories") or {}
        coach_profile = (row.get("coach_profiles") or {}).get("profiles") or {}
        items.append({
            "service_id": row["id"],
            "service_name": row["name"],
            "mode": row.get("mode") or "online",
            "coach_id": row["coach_id"],
            "coach_name": coach_profile.get("display_name") or "Entrenador",
            "coach_avatar_url": coach_profile.get("avatar_url"),
            "discipline": category.get("name_es"),
            "icon_key": category.get("icon_key"),
            "cover_url": service_cover_url(row.get("cover_image_path")),
            "cover_thumb_url": service_cover_url(row.get("cover_thumb_path")),
            "cover_updated_at": row.get("cover_updated_at"),
        })
    return items


@app.delete("/api/v1/admin/services/{service_id}/cover", tags=["admin"], include_in_schema=False)
async def admin_remove_service_cover(
    service_id: UUID,
    background: BackgroundTasks,
    payload: AdminRemoveServiceCoverRequest | None = None,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    reason = payload.reason if payload else None
    result = await db.rpc("set_service_cover", {
        "actor_id": user.id,
        "target_service_id": str(service_id),
        "next_cover_path": None,
        "next_thumb_path": None,
        "removed_by_admin": True,
        "removal_reason": reason,
    })
    previous = [
        path for path in (result.get("previous_cover_path"), result.get("previous_thumb_path"))
        if path
    ]
    if previous:
        background.add_task(remove_service_cover_assets, previous)
    return {"removed": True, "service_id": str(service_id)}


@app.get("/api/v1/admin/product-feedback", tags=["admin"], include_in_schema=False)
async def admin_product_feedback(
    user: AuthUser = Depends(current_user),
    status: ProductFeedbackStatus | None = None,
    before: int | None = Query(default=None, ge=1),
) -> dict[str, Any]:
    await assert_admin(user.id)
    page_size = 30
    filters = {"order": "id.desc", "limit": str(page_size + 1)}
    if status is not None:
        filters["status"] = f"eq.{status}"
    if before is not None:
        filters["id"] = f"lt.{before}"
    rows = await db.select("product_feedback", select=(
        "id,kind,message,contact_email,status,linked_poll_id,created_at,author_id,reply,replied_at,"
        "author:profiles!product_feedback_author_id_fkey(display_name)"
    ), **filters)
    items = rows[:page_size]
    settings_rows = await db.select("feedback_settings", select="cooldown_minutes", id="eq.1")
    return {"items": items, "next_before": items[-1]["id"] if len(rows) > page_size else None,
            "cooldown_minutes": settings_rows[0]["cooldown_minutes"]}


@app.put("/api/v1/admin/feedback-settings", tags=["admin"], include_in_schema=False)
async def set_feedback_settings(payload: FeedbackSettings, user: AuthUser = Depends(current_user)) -> FeedbackSettings:
    await assert_admin(user.id)
    rows = await db.update("feedback_settings", payload.model_dump(), id="eq.1")
    if not rows:
        raise HTTPException(404, "Configuración no encontrada")
    return FeedbackSettings(**rows[0])


@app.post("/api/v1/admin/product-feedback/{feedback_id}/reply", tags=["admin"], include_in_schema=False)
async def reply_to_feedback(feedback_id: int, payload: FeedbackReplyRequest, user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    data = {"reply": payload.reply, "replied_at": datetime.now(timezone.utc).isoformat(), "replied_by": user.id}
    rows = await db.update("product_feedback", data, id=f"eq.{feedback_id}", author_id="not.is.null", reply="is.null")
    if not rows:
        raise HTTPException(409, "El mensaje ya tiene respuesta o no está vinculado a una cuenta.")
    return {"reply": rows[0]["reply"], "replied_at": rows[0]["replied_at"]}


@app.patch("/api/v1/admin/product-feedback/{feedback_id}", tags=["admin"], include_in_schema=False)
async def update_product_feedback(
    feedback_id: int,
    payload: ProductFeedbackUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, str]:
    await assert_admin(user.id)
    rows = await db.update("product_feedback", {"status": payload.status}, id=f"eq.{feedback_id}")
    if not rows:
        raise HTTPException(404, "Mensaje no encontrado")
    return {"status": rows[0]["status"]}


@app.get("/api/v1/admin/reports", tags=["admin"], include_in_schema=False)
async def admin_reports(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    reports = await history_rows("reports")
    profile_ids = sorted({profile_id for item in reports for profile_id in (item.get("reporter_id"), item.get("reported_user_id")) if profile_id})
    message_ids = sorted({item["message_id"] for item in reports if item.get("message_id")})
    report_ids = [item["id"] for item in reports]
    profiles, messages_found, sanctions = await asyncio.gather(
        history_related("profiles", "id,display_name,avatar_url,role", profile_ids),
        history_related("messages", "id,body,sender_id,created_at", message_ids),
        history_related("moderation_sanctions", "id,user_id,kind,reason,starts_at,expires_at,revoked_at,report_id",
                        report_ids, key="report_id"),
    )
    profiles_by_id = {item["id"]: item for item in profiles}
    messages_by_id = {item["id"]: item for item in messages_found}
    sanctions_by_report: dict[str, list[dict[str, Any]]] = {}
    for sanction in sanctions:
        if sanction.get("report_id"):
            sanctions_by_report.setdefault(sanction["report_id"], []).append(sanction)
    return [
        {
            **item,
            "reporter": profiles_by_id.get(item["reporter_id"]),
            "reported_user": profiles_by_id.get(item.get("reported_user_id")),
            "message": messages_by_id.get(item.get("message_id")),
            "sanctions": sanctions_by_report.get(item["id"], []),
        }
        for item in reports
    ]


@app.get("/api/v1/admin/sanctions", tags=["admin"], include_in_schema=False)
async def admin_sanctions(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    rows = await db.select("moderation_sanctions", order="created_at.desc")
    profile_ids = sorted({item["user_id"] for item in rows})
    profiles = await db.select(
        "profiles", select="id,display_name,avatar_url,role", id=f"in.({','.join(profile_ids)})",
    ) if profile_ids else []
    profiles_by_id = {item["id"]: item for item in profiles}
    return [{**item, "profile": profiles_by_id.get(item["user_id"])} for item in rows]


@app.post("/api/v1/admin/sanctions", tags=["admin"], include_in_schema=False)
async def admin_create_sanction(
    payload: AdminSanctionCreateRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    if payload.kind == "account" and (payload.user_id == user.id or await admin_permission(payload.user_id)):
        raise HTTPException(409, "Retira el permiso de administración antes de suspender el acceso")
    now = datetime.now(timezone.utc)
    profiles, reports_found, existing = await asyncio.gather(
        db.select("profiles", select="id,display_name", id=f"eq.{payload.user_id}"),
        db.select("reports", id=f"eq.{payload.report_id}") if payload.report_id else asyncio.sleep(0, result=[]),
        db.select(
            "moderation_sanctions", select="id", user_id=f"eq.{payload.user_id}", kind=f"eq.{payload.kind}",
            expires_at=f"gt.{now.isoformat()}", revoked_at="is.null", limit="1",
        ),
    )
    if not profiles:
        raise HTTPException(404, "Usuario no encontrado")
    if payload.report_id:
        if not reports_found:
            raise HTTPException(404, "Denuncia no encontrada")
        report = reports_found[0]
        if report.get("reported_user_id") != payload.user_id:
            raise HTTPException(422, "La sanción no corresponde al usuario denunciado")
        if report.get("archived_at") or report.get("status") not in {"open", "reviewing"}:
            raise HTTPException(409, "Reabre la denuncia antes de aplicar una medida")
    if existing:
        raise HTTPException(409, "Este usuario ya tiene una restricción activa de ese tipo")
    expires_at = now + timedelta(hours=payload.duration_hours)
    row = await db.insert(
        "moderation_sanctions",
        {
            "user_id": payload.user_id,
            "kind": payload.kind,
            "reason": payload.reason.strip(),
            "starts_at": now.isoformat(),
            "expires_at": expires_at.isoformat(),
            "report_id": payload.report_id,
            "imposed_by": user.id,
        },
    )
    if payload.kind == "account":
        try:
            await auth_admin_set_user_ban_duration(payload.user_id, payload.duration_hours)
        except Exception:
            await db.update(
                "moderation_sanctions",
                {"revoked_at": datetime.now(timezone.utc).isoformat(), "revoked_by": user.id, "revocation_reason": "No se pudo aplicar en Supabase Auth"},
                id=f"eq.{row['id']}",
            )
            raise
    await asyncio.gather(
        db.update("reports", {"status": "reviewing"}, id=f"eq.{payload.report_id}",
                  status="eq.open", archived_at="is.null") if payload.report_id else asyncio.sleep(0),
        db.insert("audit_logs", {
            "actor_id": user.id,
            "action": "moderation.sanction.created",
            "entity_type": "moderation_sanction",
            "entity_id": row["id"],
            "metadata": {"kind": payload.kind, "user_id": payload.user_id, "expires_at": expires_at.isoformat(), "report_id": payload.report_id},
        }),
        revoke_coach_recognition_for_sanction(payload.user_id, payload.reason.strip(), user.id),
        publish_event(
            "moderation.sanction", "moderation_sanction", row["id"], f"moderation.sanction:{row['id']}", actor_id=user.id,
            payload={
                "recipient_ids": [payload.user_id], "notify_operations": True,
                "body": f"CoachConnect ha restringido temporalmente {SANCTION_DETAILS_FOR_USER[payload.kind]} hasta el {expires_at.astimezone(ZoneInfo('Europe/Madrid')).strftime('%d/%m/%Y a las %H:%M')}.",
                "action_url": "/cuenta",
            },
        ),
    )
    background.add_task(process_communication_queue)
    return {**row, "profile": profiles[0]}


@app.patch("/api/v1/admin/sanctions/{sanction_id}/revoke", tags=["admin"], include_in_schema=False)
async def admin_revoke_sanction(
    sanction_id: str,
    payload: AdminSanctionRevokeRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    rows = await db.select("moderation_sanctions", id=f"eq.{sanction_id}")
    if not rows:
        raise HTTPException(404, "Restricción no encontrada")
    sanction = rows[0]
    if sanction.get("revoked_at"):
        raise HTTPException(409, "La restricción ya estaba revocada")
    if sanction["kind"] == "account":
        await auth_admin_set_user_ban_duration(sanction["user_id"], None)
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = await db.update(
        "moderation_sanctions",
        {"revoked_at": now_iso, "revoked_by": user.id, "revocation_reason": payload.reason.strip()},
        id=f"eq.{sanction_id}", revoked_at="is.null",
    )
    if not updated:
        raise HTTPException(409, "La restricción ya estaba revocada")
    await db.insert("audit_logs", {
        "actor_id": user.id, "action": "moderation.sanction.revoked",
        "entity_type": "moderation_sanction", "entity_id": sanction_id,
        "metadata": {"kind": sanction["kind"], "user_id": sanction["user_id"]},
    })
    return updated[0]


@app.get("/api/v1/admin/session-disputes", tags=["admin"], include_in_schema=False)
async def admin_session_disputes(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    await advance_training_lifecycle()
    active_disputes, resolved_disputes = await asyncio.gather(
        db.select(
            "bookings",
            select="*,coach_services(name,duration_minutes,mode),session_reports(id,author_id,outcome,circumstances,note,created_at)",
            status="eq.disputed",
            order="starts_at.desc",
        ),
        db.select(
            "bookings",
            select="*,coach_services(name,duration_minutes,mode),session_reports(id,author_id,outcome,circumstances,note,created_at)",
            dispute_resolved_at="not.is.null",
            order="dispute_resolved_at.desc",
            limit="30",
        ),
    )
    seen_ids: set[str] = set()
    disputes: list[dict[str, Any]] = []
    for item in [*active_disputes, *resolved_disputes]:
        if item["id"] not in seen_ids:
            seen_ids.add(item["id"])
            disputes.append(item)
    if not disputes:
        return []
    booking_ids = [item["id"] for item in disputes]
    profile_ids = sorted({profile_id for item in disputes for profile_id in (item["consumer_id"], item["coach_id"])})
    profiles, dispute_msgs, dispute_agreements, payments, sanctions = await asyncio.gather(
        db.select("profiles", select="id,display_name,avatar_url,role", id=f"in.({','.join(profile_ids)})") if profile_ids else asyncio.sleep(0, result=[]),
        db.select("dispute_messages", booking_id=f"in.({','.join(booking_ids)})", order="created_at.asc"),
        db.select("dispute_agreements", booking_id=f"in.({','.join(booking_ids)})", order="created_at.desc"),
        db.select("payments", select="id,booking_id,status,amount_cents,stripe_payment_intent_id,stripe_refund_id", booking_id=f"in.({','.join(booking_ids)})"),
        db.select(
            "moderation_sanctions",
            select="id,user_id,kind,reason,expires_at,revoked_at",
            user_id=f"in.({','.join(profile_ids)})",
            revoked_at="is.null",
            expires_at=f"gt.{datetime.now(timezone.utc).isoformat()}",
        ) if profile_ids else asyncio.sleep(0, result=[]),
    )
    profiles_by_id = {item["id"]: item for item in profiles}
    msgs_by_booking: dict[str, list[dict[str, Any]]] = {}
    for msg in dispute_msgs:
        msgs_by_booking.setdefault(msg["booking_id"], []).append({
            **msg,
            "sender_name": (profiles_by_id.get(msg["sender_id"]) or {}).get("display_name") or "Participante",
        })
    agreements_by_booking: dict[str, list[dict[str, Any]]] = {}
    for agr in dispute_agreements:
        agreements_by_booking.setdefault(agr["booking_id"], []).append({
            **agr,
            "label": DISPUTE_AGREEMENT_LABELS.get(agr["agreement_type"], agr["agreement_type"]),
            "proposed_by_name": (profiles_by_id.get(agr["proposed_by"]) or {}).get("display_name") or "Participante",
        })
    payment_by_booking = {p["booking_id"]: p for p in payments if p.get("booking_id")}
    sanctions_by_user: dict[str, list[dict[str, Any]]] = {}
    for s in sanctions:
        sanctions_by_user.setdefault(s["user_id"], []).append(s)

    result: list[dict[str, Any]] = []
    for item in disputes:
        deadline_at, hours_remaining, window_open = compute_dispute_window(item)
        result.append({
            **item,
            "dispute_deadline_at": deadline_at,
            "hours_remaining": hours_remaining,
            "window_open": window_open,
            "consumer": {
                **(profiles_by_id.get(item["consumer_id"]) or {"id": item["consumer_id"], "display_name": "Cliente"}),
                "active_sanctions": sanctions_by_user.get(item["consumer_id"], []),
            },
            "coach": {
                **(profiles_by_id.get(item["coach_id"]) or {"id": item["coach_id"], "display_name": "Entrenador"}),
                "active_sanctions": sanctions_by_user.get(item["coach_id"], []),
            },
            "payment": payment_by_booking.get(item["id"]),
            "dispute_messages": msgs_by_booking.get(item["id"], []),
            "dispute_agreements": agreements_by_booking.get(item["id"], []),
        })
    return result


@app.patch("/api/v1/admin/session-disputes/{booking_id}", tags=["admin"], include_in_schema=False)
async def admin_resolve_session_dispute(
    booking_id: str,
    payload: AdminOutcomeResolutionRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    rows = await db.select("bookings", id=f"eq.{booking_id}", status="eq.disputed")
    if not rows:
        raise HTTPException(404, "Incidencia de sesión no encontrada")
    booking = rows[0]
    if payload.refund_mode == "auto":
        effective_refund_mode = (
            "full"
            if payload.outcome in {"coach_no_show", "mutually_rescheduled", "technical_failure"}
            else "none"
        )
    else:
        effective_refund_mode = payload.refund_mode

    financial = await apply_dispute_financial_action(booking, effective_refund_mode, f"dispute-resolution:{booking_id}")
    sanction_created: dict[str, Any] | None = None
    if payload.sanction:
        target_id = payload.sanction.target_user_id
        if target_id not in {booking["consumer_id"], booking["coach_id"]}:
            raise HTTPException(422, "La sanción debe aplicarse al cliente o al entrenador de la sesión")
        if payload.sanction.kind == "account":
            target_admin = await db.select("admin_permissions", user_id=f"eq.{target_id}", active="eq.true", limit="1")
            if target_admin:
                raise HTTPException(409, "No se puede suspender una cuenta con permiso de administración")
        now_dt = datetime.now(timezone.utc)
        expires_at = (now_dt + timedelta(hours=payload.sanction.duration_hours)).isoformat()
        sanction_created = await db.insert(
            "moderation_sanctions",
            {
                "user_id": target_id,
                "kind": payload.sanction.kind,
                "reason": payload.sanction.reason.strip(),
                "starts_at": now_dt.isoformat(),
                "expires_at": expires_at,
                "created_by": user.id,
            },
        )
        await db.insert(
            "audit_logs",
            {
                "actor_id": user.id,
                "action": "moderation.sanction.created",
                "entity_type": "moderation_sanction",
                "entity_id": sanction_created["id"],
                "metadata": {
                    "target_user_id": target_id,
                    "booking_id": booking_id,
                    "kind": payload.sanction.kind,
                    "duration_hours": payload.sanction.duration_hours,
                },
            },
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    ruling = payload.ruling or (
        "client_favor"
        if payload.outcome == "coach_no_show" or effective_refund_mode in {"full", "free_makeup_session"}
        else "coach_favor"
        if payload.outcome in {"attended", "client_no_show"} and effective_refund_mode == "none"
        else "technical_failure"
        if payload.outcome == "technical_failure"
        else "mutual"
    )
    resolved_status = "refunded" if effective_refund_mode == "full" and financial.get("refund_id") else "completed"
    resolved = await db.update(
        "bookings",
        {
            "status": resolved_status,
            "outcome_status": payload.outcome,
            "outcome_finalized_at": now_iso,
            "dispute_ruling": ruling,
            "dispute_resolution_type": effective_refund_mode,
            "dispute_resolution_note": payload.note.strip(),
            "dispute_resolved_by": user.id,
            "dispute_resolved_at": now_iso,
            "updated_at": now_iso,
        },
        id=f"eq.{booking_id}",
        status="eq.disputed",
    )
    if not resolved:
        raise HTTPException(409, "La incidencia ya fue resuelta")
    if payload.outcome in {"attended", "attended_with_issues", "assumed_attended"} and effective_refund_mode != "full":
        paid_rows = await db.select("payments", booking_id=f"eq.{booking_id}", status="in.(paid,partially_refunded)", limit="1")
        if not paid_rows and booking.get("package_id"):
            paid_rows = await db.select("payments", package_id=f"eq.{booking['package_id']}", status="in.(paid,partially_refunded)", limit="1")
        if paid_rows:
            await evaluate_referral_for_payment(
                consumer_id=booking["consumer_id"],
                payment_id=paid_rows[0]["id"],
                booking_id=booking_id,
                card_fingerprint=paid_rows[0].get("card_fingerprint"),
                booking_completed=True,
                database=db,
            )
        if booking.get("coach_id"):
            await evaluate_invited_coach_referral(booking["coach_id"], database=db)
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "booking.dispute.resolved",
        "entity_type": "booking",
        "entity_id": booking_id,
        "metadata": {
            "outcome": payload.outcome,
            "ruling": ruling,
            "refund_mode": effective_refund_mode,
            "note": payload.note,
            "sanction_id": sanction_created["id"] if sanction_created else None,
            **financial,
        },
    })
    await publish_event(
        "booking.dispute_resolved", "booking", booking_id,
        f"booking.dispute_resolved:{booking_id}:{now_iso}", actor_id=user.id,
        payload={"notify_operations": True},
    )
    background.add_task(process_communication_queue)
    await advance_training_lifecycle()
    return {
        **resolved[0],
        "credit_restored": financial["credit_restored"],
        "refund_id": financial["refund_id"],
        "refunded_cents": financial["refunded_cents"],
        "sanction": sanction_created,
    }


@app.get("/api/v1/admin/bookings", tags=["admin"], include_in_schema=False)
async def admin_bookings(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    return await db.select("bookings", select="*,coach_services(name)", order="created_at.desc")


@app.get("/api/v1/admin/payments", tags=["admin"], include_in_schema=False)
async def admin_payments(user: AuthUser = Depends(current_user)) -> list[dict[str, Any]]:
    await assert_admin(user.id)
    return await db.select("payments", order="created_at.desc")


@app.patch("/api/v1/admin/reports/{report_id}", tags=["admin"], include_in_schema=False)
async def admin_resolve_report(
    report_id: str,
    payload: AdminReportUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    now_iso = datetime.now(timezone.utc).isoformat()
    update_payload: dict[str, Any] = {}
    if "resolution_note" in payload.model_fields_set:
        update_payload["resolution_note"] = payload.resolution_note.strip()
    if payload.status in {"archived", "restore"}:
        update_payload["archived_at"] = now_iso if payload.status == "archived" else None
    else:
        decided = payload.status in {"resolved", "dismissed"}
        update_payload.update(status=payload.status, archived_at=None,
                              resolved_by=user.id if decided else None, resolved_at=now_iso if decided else None)
    rows = await db.update("reports", update_payload, id=f"eq.{report_id}")
    if not rows:
        raise HTTPException(404, "Denuncia no encontrada")
    await db.insert("audit_logs", {"actor_id": user.id, "action": "report.updated", "entity_type": "report", "entity_id": report_id, "metadata": {"status": payload.status}})
    return rows[0]


@app.get("/api/v1/admin/matching/settings", tags=["admin"], include_in_schema=False)
async def admin_matching_settings(user: AuthUser = Depends(current_user)) -> MatchingSettings:
    await assert_admin(user.id)
    return await get_matching_settings()


@app.put("/api/v1/admin/matching/settings", tags=["admin"], include_in_schema=False)
async def admin_update_matching_settings(
    payload: MatchingSettings,
    user: AuthUser = Depends(current_user),
) -> MatchingSettings:
    await assert_admin(user.id)
    saved = await db.rpc("update_matching_settings", {"actor_id": user.id, "config": payload.model_dump(mode="json")})
    return MatchingSettings.model_validate(saved)


@app.get("/api/v1/admin/recognition", tags=["admin"], include_in_schema=False)
async def admin_recognition_overview(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return await get_admin_recognition_overview()


@app.put("/api/v1/admin/recognition/settings", tags=["admin"], include_in_schema=False)
async def admin_update_recognition_settings(
    payload: AdminRecognitionSettingsRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    now_iso = datetime.now(timezone.utc).isoformat()
    saved = await db.upsert(
        "coach_recognition_settings",
        {
            "id": 1,
            **payload.model_dump(mode="json"),
            "updated_at": now_iso,
            "updated_by": user.id,
        },
        "id",
    )
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "recognition.settings.updated",
        "entity_type": "coach_recognition_settings",
        "entity_id": "1",
        "metadata": {
            "base_fee_bps": payload.base_fee_bps,
            "destacado_s_fee_bps": payload.destacado_s_fee_bps,
            "destacado_ss_fee_bps": payload.destacado_ss_fee_bps,
            "destacado_sss_fee_bps": payload.destacado_sss_fee_bps,
            "min_fee_floor_bps": payload.min_fee_floor_bps,
        },
    })
    return saved


@app.post("/api/v1/admin/recognition/evaluate", tags=["admin"], include_in_schema=False)
async def admin_run_recognition_evaluation(
    payload: AdminRecognitionEvaluateRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    result = await evaluate_due_coaches(
        force_monthly_cycle=payload.force_monthly_cycle,
        coach_id=str(payload.coach_id) if payload.coach_id else None,
    )
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "recognition.evaluation.run",
        "entity_type": "coach_recognition_states",
        "entity_id": str(payload.coach_id) if payload.coach_id else "all",
        "metadata": {"force_monthly_cycle": payload.force_monthly_cycle, **result},
    })
    background.add_task(process_communication_queue)
    return {**result, "overview": await get_admin_recognition_overview()}


@app.get("/api/v1/admin/recognition/distinction-types", tags=["admin"], include_in_schema=False)
async def admin_list_distinction_types(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return {"items": await get_distinction_types(include_inactive=True)}


@app.post("/api/v1/admin/recognition/distinction-types", tags=["admin"], include_in_schema=False)
async def admin_create_distinction_type(
    payload: AdminDistinctionTypeWriteRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    cfg = await get_recognition_settings()
    if payload.custom_fees_enabled and payload.destacado_sss_fee_bps is not None:
        if payload.destacado_sss_fee_bps < cfg["min_fee_floor_bps"]:
            floor_pct = cfg["min_fee_floor_bps"] / 100
            raise HTTPException(422, f"La comisión mínima no puede bajar del suelo global ({floor_pct:g} %).")
    existing = await db.select("coach_distinction_types", select="code", code=f"eq.{payload.code}", limit="1")
    if existing:
        raise HTTPException(409, "Ya existe una distinción con ese código")
    now_iso = datetime.now(timezone.utc).isoformat()
    row = await db.insert(
        "coach_distinction_types",
        {
            **payload.model_dump(mode="json"),
            "updated_at": now_iso,
            "updated_by": user.id,
        },
    )
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "recognition.distinction_type.created",
        "entity_type": "coach_distinction_type",
        "entity_id": payload.code,
        "metadata": {
            "label": payload.label,
            "custom_fees_enabled": payload.custom_fees_enabled,
            "custom_progression_enabled": payload.custom_progression_enabled,
        },
    })
    return {**row, "holders_count": 0}


@app.put("/api/v1/admin/recognition/distinction-types/{code}", tags=["admin"], include_in_schema=False)
async def admin_update_distinction_type(
    code: str,
    payload: AdminDistinctionTypeWriteRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    if payload.code != code:
        raise HTTPException(400, "El código de la distinción no puede cambiarse")
    cfg = await get_recognition_settings()
    if payload.custom_fees_enabled and payload.destacado_sss_fee_bps is not None:
        if payload.destacado_sss_fee_bps < cfg["min_fee_floor_bps"]:
            floor_pct = cfg["min_fee_floor_bps"] / 100
            raise HTTPException(422, f"La comisión mínima no puede bajar del suelo global ({floor_pct:g} %).")
    existing = await db.select("coach_distinction_types", select="code", code=f"eq.{code}", limit="1")
    if not existing:
        raise HTTPException(404, "Distinción no encontrada")
    now_iso = datetime.now(timezone.utc).isoformat()
    update_data = {**payload.model_dump(mode="json"), "updated_at": now_iso, "updated_by": user.id}
    update_data.pop("code", None)
    rows = await db.update("coach_distinction_types", update_data, code=f"eq.{code}")
    updated = rows[0]
    # Sync visible metadata on active coach_distinctions holding this program
    await db.update(
        "coach_distinctions",
        {
            "label": payload.label,
            "description": payload.description,
            "icon_key": payload.icon_key,
        },
        code=f"eq.{code}",
        revoked_at="is.null",
    )
    affected = await reevaluate_coaches_with_distinction(code)
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "recognition.distinction_type.updated",
        "entity_type": "coach_distinction_type",
        "entity_id": code,
        "metadata": {
            "label": payload.label,
            "custom_fees_enabled": payload.custom_fees_enabled,
            "custom_progression_enabled": payload.custom_progression_enabled,
            "affected_coaches": affected,
        },
    })
    return {**updated, "affected_coaches": affected}


@app.patch("/api/v1/admin/recognition/distinction-types/{code}/status", tags=["admin"], include_in_schema=False)
async def admin_set_distinction_type_status(
    code: str,
    payload: AdminDistinctionTypeStatusRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    now_iso = datetime.now(timezone.utc).isoformat()
    rows = await db.update(
        "coach_distinction_types",
        {"active": payload.active, "updated_at": now_iso, "updated_by": user.id},
        code=f"eq.{code}",
    )
    if not rows:
        raise HTTPException(404, "Distinción no encontrada")
    affected = await reevaluate_coaches_with_distinction(code)
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "recognition.distinction_type.status_changed",
        "entity_type": "coach_distinction_type",
        "entity_id": code,
        "metadata": {"active": payload.active, "affected_coaches": affected},
    })
    return {**rows[0], "affected_coaches": affected}


@app.post("/api/v1/admin/coaches/{coach_id}/distinctions", tags=["admin"], include_in_schema=False)
async def admin_grant_coach_distinction(
    coach_id: UUID,
    payload: AdminCoachDistinctionCreateRequest,
    background: BackgroundTasks,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    coach_id_str = str(coach_id)
    coaches = await db.select("coach_profiles", select="user_id", user_id=f"eq.{coach_id_str}", limit="1")
    if not coaches:
        raise HTTPException(404, "Entrenador no encontrado")
    existing = await db.select(
        "coach_distinctions",
        select="id",
        coach_id=f"eq.{coach_id_str}",
        code=f"eq.{payload.code}",
        revoked_at="is.null",
        limit="1",
    )
    if existing:
        raise HTTPException(409, "Este entrenador ya tiene activa esa distinción")

    catalog_rows = await db.select("coach_distinction_types", code=f"eq.{payload.code}", limit="1")
    catalog_type = catalog_rows[0] if catalog_rows else None
    if catalog_type and not catalog_type.get("active", True):
        raise HTTPException(400, "Esta distinción está archivada; reactívala antes de asignarla.")

    resolved_label = (catalog_type or {}).get("label") or payload.label
    if not resolved_label:
        raise HTTPException(422, "Indica una distinción del catálogo o un nombre válido.")
    resolved_description = (
        payload.description
        if payload.description is not None and catalog_type is None
        else (catalog_type or {}).get("description", payload.description or "")
    )
    resolved_icon = (catalog_type or {}).get("icon_key") or payload.icon_key or "compass"

    row = await db.insert(
        "coach_distinctions",
        {
            "coach_id": coach_id_str,
            "code": payload.code,
            "label": resolved_label,
            "description": resolved_description,
            "icon_key": resolved_icon,
            "granted_by": user.id,
        },
    )
    updated_state = await evaluate_and_persist_coach(coach_id_str, is_monthly_review=False, notify=False)
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "coach.distinction.granted",
        "entity_type": "coach_distinction",
        "entity_id": row["id"],
        "metadata": {"coach_id": coach_id_str, "code": payload.code, "label": resolved_label},
    })
    await publish_event(
        "coach.recognition",
        "coach",
        coach_id_str,
        f"coach.distinction.granted:{row['id']}",
        actor_id=user.id,
        payload={
            "recipient_ids": [coach_id_str],
            "body": f"CoachConnect te ha otorgado la distinción «{resolved_label}».",
            "action_url": "/profesional?tab=recognition",
        },
    )
    background.add_task(process_communication_queue)
    return {
        **row,
        "coach_effective_fee_bps": updated_state.get("effective_fee_bps"),
        "coach_tier": updated_state.get("tier"),
    }


@app.delete("/api/v1/admin/coaches/{coach_id}/distinctions/{distinction_id}", tags=["admin"], include_in_schema=False)
async def admin_revoke_coach_distinction(
    coach_id: UUID,
    distinction_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    rows = await db.update(
        "coach_distinctions",
        {"revoked_at": datetime.now(timezone.utc).isoformat(), "revoked_by": user.id},
        id=f"eq.{distinction_id}",
        coach_id=f"eq.{coach_id}",
        revoked_at="is.null",
    )
    if not rows:
        raise HTTPException(404, "Distinción no encontrada o ya retirada")
    updated_state = await evaluate_and_persist_coach(str(coach_id), is_monthly_review=False, notify=False)
    await db.insert("audit_logs", {
        "actor_id": user.id,
        "action": "coach.distinction.revoked",
        "entity_type": "coach_distinction",
        "entity_id": str(distinction_id),
        "metadata": {"coach_id": str(coach_id), "code": rows[0].get("code")},
    })
    return {
        **rows[0],
        "coach_effective_fee_bps": updated_state.get("effective_fee_bps"),
        "coach_tier": updated_state.get("tier"),
    }


@app.get("/api/v1/client/stats", tags=["account"])
async def client_stats(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await build_client_stats(user.id)


@app.get("/api/v1/coach/stats", tags=["coach"])
async def coach_stats(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await build_coach_stats(user.id)


@app.get("/api/v1/community/voting", tags=["community"])
async def community_voting(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await get_community_voting_board(user.id)


@app.post("/api/v1/community/polls/{poll_id}/vote", tags=["community"])
async def community_vote(
    poll_id: UUID,
    payload: CommunityVoteRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await cast_community_vote(user.id, str(poll_id), str(payload.option_id))


@app.delete("/api/v1/community/polls/{poll_id}/vote", tags=["community"])
async def community_unvote(
    poll_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await remove_community_vote(user.id, str(poll_id))


@app.post("/api/v1/community/proposals", tags=["community"])
async def community_create_proposal(
    payload: CommunityProposalCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await submit_feature_proposal(user.id, payload.title, payload.description, payload.category_tag)


@app.get("/api/v1/admin/voting", tags=["admin"], include_in_schema=False)
async def admin_voting(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return await get_admin_voting_overview()


@app.post("/api/v1/admin/voting/polls", tags=["admin"], include_in_schema=False)
async def admin_voting_create_poll(
    payload: AdminCommunityPollCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    return await admin_create_poll(
        user.id,
        title=payload.title,
        description=payload.description,
        poll_type=payload.poll_type,
        status=payload.status,
        category_tag=payload.category_tag,
        closes_at=payload.closes_at.isoformat() if payload.closes_at else None,
        options=[opt.model_dump() for opt in payload.options] if payload.options is not None else None,
        source_proposal_id=str(payload.source_proposal_id) if payload.source_proposal_id else None,
        source_feedback_ids=payload.source_feedback_ids,
    )


@app.patch("/api/v1/admin/voting/polls/{poll_id}", tags=["admin"], include_in_schema=False)
async def admin_voting_update_poll(
    poll_id: UUID,
    payload: AdminCommunityPollUpdateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    patch = payload.model_dump(exclude_unset=True)
    if "closes_at" in patch and patch["closes_at"] is not None:
        patch["closes_at"] = payload.closes_at.isoformat() if payload.closes_at else None
    if "options" in patch and payload.options is not None:
        patch["options"] = [opt.model_dump() for opt in payload.options]
    return await admin_update_poll(user.id, str(poll_id), patch)


@app.delete("/api/v1/admin/voting/polls/{poll_id}", tags=["admin"], include_in_schema=False)
async def admin_voting_delete_poll(
    poll_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    return await admin_delete_poll(user.id, str(poll_id))


@app.patch("/api/v1/admin/voting/proposals/{proposal_id}", tags=["admin"], include_in_schema=False)
async def admin_voting_moderate_proposal(
    proposal_id: UUID,
    payload: AdminCommunityProposalModerateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    return await admin_moderate_proposal(
        user.id,
        str(proposal_id),
        status=payload.status,
        admin_note=payload.admin_note,
        create_poll=payload.create_poll,
        poll_type=payload.poll_type,
        poll_options=[opt.model_dump() for opt in payload.poll_options] if payload.poll_options is not None else None,
    )


# ---------------------------------------------------------------------------
# COA-55: Group Training Sessions
# ---------------------------------------------------------------------------


@app.get("/api/v1/group-sessions/settings", tags=["catalog"])
async def public_group_session_settings() -> dict[str, Any]:
    return await get_group_session_settings(db)


@app.get("/api/v1/coaches/{coach_id}/group-sessions", tags=["catalog"])
async def public_coach_group_sessions(
    coach_id: str,
    service_id: str | None = Query(default=None),
    user: AuthUser | None = Depends(optional_current_user),
) -> dict[str, Any]:
    return await list_public_group_sessions(
        coach_id,
        service_id=service_id,
        viewer_user_id=user.id if user else None,
        database=db,
    )


@app.post("/api/v1/group-sessions/{session_id}/checkout", response_model=CheckoutResponse, tags=["payments"])
async def group_session_checkout(
    session_id: UUID,
    payload: GroupSeatCheckoutRequest,
    request: Request,
    user: AuthUser = Depends(current_user),
) -> CheckoutResponse:
    return CheckoutResponse(
        **await create_group_seat_checkout(
            user.id,
            str(session_id),
            payload,
            frontend_url_for_request(request),
            database=db,
        )
    )


@app.get("/api/v1/coach/group-sessions", tags=["coach"])
async def coach_group_sessions(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    return await list_coach_group_sessions(user.id, database=db)


@app.post("/api/v1/coach/group-sessions", tags=["coach"])
async def coach_create_group_session(
    payload: GroupSessionCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await create_one_off_group_session(user.id, payload, database=db)


@app.post("/api/v1/coach/group-schedules", tags=["coach"])
async def coach_create_group_schedule(
    payload: GroupScheduleCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await create_group_schedule(user.id, payload, database=db)


@app.post("/api/v1/coach/group-schedules/batch", tags=["coach"])
async def coach_create_group_schedules_batch(
    payload: GroupScheduleBatchCreateRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await create_group_schedules_batch(user.id, payload, database=db)


@app.delete("/api/v1/coach/group-schedules/{schedule_id}", tags=["coach"])
async def coach_delete_group_schedule(
    schedule_id: UUID,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await delete_group_schedule(user.id, str(schedule_id), database=db)


@app.post("/api/v1/coach/group-sessions/{session_id}/decision", tags=["coach"])
async def coach_decide_group_session(
    session_id: UUID,
    payload: GroupSessionDecisionRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return await decide_group_session(user.id, str(session_id), payload, database=db)


@app.get("/api/v1/admin/group-sessions/settings", tags=["admin"], include_in_schema=False)
async def admin_group_sessions_settings(user: AuthUser = Depends(current_user)) -> dict[str, Any]:
    await assert_admin(user.id)
    return await get_admin_group_analytics(db)


@app.put("/api/v1/admin/group-sessions/settings", tags=["admin"], include_in_schema=False)
async def admin_save_group_sessions_settings(
    payload: AdminGroupSessionSettingsRequest,
    user: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    await assert_admin(user.id)
    updated = await update_group_session_settings(user.id, payload, db)
    analytics = await get_admin_group_analytics(db)
    return {**analytics, "settings": updated}
