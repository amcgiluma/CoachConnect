from __future__ import annotations

import asyncio
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from statistics import median
from typing import Any

from fastapi import HTTPException

from .services import client_reward_terms, db

ATTENDED_OUTCOMES = {"attended", "attended_with_issues", "assumed_attended"}

SPANISH_MONTHS_SHORT = (
    "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
)

SPANISH_WEEKDAYS_SHORT = ("Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom")

SPANISH_QUARTER_RANGES = {
    1: "Ene–Mar",
    2: "Abr–Jun",
    3: "Jul–Sep",
    4: "Oct–Dic",
}

YES_NO_DEFAULT_OPTIONS = (
    {
        "label": "Sí, quiero implementarla",
        "description": "Me aporta valor y la priorizaría en próximas versiones.",
    },
    {
        "label": "No es prioritaria ahora",
        "description": "Prefiero que el equipo dedique ese esfuerzo a otras mejoras.",
    },
)


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _booking_duration_minutes(booking: dict[str, Any]) -> int:
    start = _parse_iso(booking.get("starts_at"))
    end = _parse_iso(booking.get("ends_at"))
    if start and end and end > start:
        return max(1, round((end - start).total_seconds() / 60))
    service = booking.get("coach_services") or {}
    return max(0, int(service.get("duration_minutes") or 60))


def _month_keys_last_n(now: datetime, count: int = 12) -> list[tuple[int, int, str, str]]:
    year = now.year
    month = now.month
    items: list[tuple[int, int, str, str]] = []
    for _ in range(count):
        items.append((year, month, f"{year:04d}-{month:02d}", SPANISH_MONTHS_SHORT[month - 1]))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    items.reverse()
    return items


def _iso_week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _compute_weekly_streaks(session_dates: list[date], today: date) -> dict[str, Any]:
    active_weeks = sorted({_iso_week_start(d) for d in session_dates})
    active_week_set = set(active_weeks)

    best_weeks = 0
    running = 0
    prev_week: date | None = None
    for week in active_weeks:
        if prev_week is not None and (week - prev_week).days == 7:
            running += 1
        else:
            running = 1
        best_weeks = max(best_weeks, running)
        prev_week = week

    current_week = _iso_week_start(today)
    anchor = current_week if current_week in active_week_set else current_week - timedelta(days=7)
    current_weeks = 0
    while anchor in active_week_set:
        current_weeks += 1
        anchor -= timedelta(days=7)

    # Monthly consistency streak
    active_months = sorted({(d.year, d.month) for d in session_dates})
    active_month_set = set(active_months)
    m_year, m_month = today.year, today.month
    if (m_year, m_month) not in active_month_set:
        m_month -= 1
        if m_month == 0:
            m_month = 12
            m_year -= 1
    active_months_streak = 0
    while (m_year, m_month) in active_month_set:
        active_months_streak += 1
        m_month -= 1
        if m_month == 0:
            m_month = 12
            m_year -= 1

    counts_by_week = Counter(_iso_week_start(d) for d in session_dates)
    weekly_activity: list[dict[str, Any]] = []
    for offset in range(11, -1, -1):
        wk = current_week - timedelta(days=offset * 7)
        sessions = counts_by_week.get(wk, 0)
        weekly_activity.append({
            "week_start": wk.isoformat(),
            "week_label": f"{wk.day} {SPANISH_MONTHS_SHORT[wk.month - 1]}",
            "sessions": sessions,
            "active": sessions > 0,
        })

    return {
        "current_weeks": current_weeks,
        "best_weeks": best_weeks,
        "active_months_streak": active_months_streak,
        "weekly_activity": weekly_activity,
    }


def _wrapped_archetype(total_sessions: int, total_hours: float, unique_disciplines: int, best_streak: int) -> tuple[str, str]:
    if best_streak >= 8:
        return ("Imparable", "Tu constancia semanal te coloca entre los perfiles más disciplinados de la comunidad.")
    if unique_disciplines >= 3:
        return ("Explorador completo", "Combinas varias disciplinas para entrenar de forma equilibrada durante todo el año.")
    if total_hours >= 20 or total_sessions >= 20:
        return ("Atleta constante", "Acumulas un volumen sólido de entrenamiento con hábitos muy estables.")
    if total_sessions >= 5:
        return ("En racha ascendente", "Ya has convertido el entrenamiento acompañado en parte de tu rutina.")
    return ("Primeros pasos", "Cada sesión completada construye la base de tu historia en CoachConnect.")


def compute_client_stats_payload(
    reward_terms: dict[str, Any],
    attended_bookings: list[dict[str, Any]],
    benchmarks: dict[str, Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Pure computation of COA-43 client personal statistics & Wrapped respecting COA-9 unlock tiers."""
    now = now or datetime.now(timezone.utc)
    today = now.date()

    qualifying_reviews = int(reward_terms.get("qualifying_review_count") or 0)
    review_milestone = int(reward_terms.get("review_milestone") or 0)
    effective_reviews = max(qualifying_reviews, review_milestone)
    unlocked_advanced = review_milestone >= 1
    unlocked_elite = review_milestone >= 15
    level = 2 if unlocked_elite else 1 if unlocked_advanced else 0

    next_unlock_at = 1 if not unlocked_advanced else 15 if not unlocked_elite else None
    remaining_for_next = max(0, next_unlock_at - effective_reviews) if next_unlock_at is not None else 0

    # Normalize real attended bookings only
    valid_bookings: list[dict[str, Any]] = []
    for item in attended_bookings:
        if item.get("status") != "completed":
            continue
        if not item.get("outcome_finalized_at"):
            continue
        if item.get("outcome_status") not in ATTENDED_OUTCOMES:
            continue
        dt = _parse_iso(item.get("starts_at"))
        if not dt:
            continue
        service = item.get("coach_services") or {}
        category = service.get("categories") or {}
        coach_profile = item.get("coach_profiles") or {}
        coach_user = coach_profile.get("profiles") or {}
        duration_min = _booking_duration_minutes(item)
        valid_bookings.append({
            "id": item.get("id"),
            "starts_at": item.get("starts_at"),
            "dt": dt,
            "duration_minutes": duration_min,
            "service_name": service.get("name") or "Sesión de entrenamiento",
            "mode": service.get("mode") or "online",
            "category_name": category.get("name_es") or "Entrenamiento",
            "category_icon": category.get("icon_key") or "dumbbell",
            "coach_id": item.get("coach_id"),
            "coach_name": coach_user.get("display_name") or "Entrenador",
        })

    valid_bookings.sort(key=lambda b: b["dt"], reverse=True)

    total_sessions = len(valid_bookings)
    total_minutes = sum(b["duration_minutes"] for b in valid_bookings)
    total_hours = round(total_minutes / 60.0, 1)

    unique_coaches = len({b["coach_id"] for b in valid_bookings if b["coach_id"]})
    unique_disciplines = len({b["category_name"] for b in valid_bookings})

    # Discipline breakdown
    discipline_map: dict[str, dict[str, Any]] = {}
    for b in valid_bookings:
        key = b["category_name"]
        entry = discipline_map.setdefault(
            key,
            {"name": key, "icon_key": b["category_icon"], "sessions": 0, "minutes": 0},
        )
        entry["sessions"] += 1
        entry["minutes"] += b["duration_minutes"]

    disciplines = [
        {
            "name": entry["name"],
            "icon_key": entry["icon_key"],
            "sessions": entry["sessions"],
            "hours": round(entry["minutes"] / 60.0, 1) if unlocked_advanced else None,
            "share_percent": round((entry["sessions"] / total_sessions) * 100) if total_sessions else 0,
        }
        for entry in sorted(discipline_map.values(), key=lambda x: (-x["sessions"], x["name"]))
    ]

    history = [
        {
            "id": b["id"],
            "starts_at": b["starts_at"],
            "service_name": b["service_name"],
            "coach_name": b["coach_name"],
            "category_name": b["category_name"],
            "category_icon": b["category_icon"],
            "mode": b["mode"],
            "duration_minutes": b["duration_minutes"],
        }
        for b in valid_bookings[:500]
    ]

    access_tiers = [
        {
            "level": 0,
            "threshold": 0,
            "label": "Base",
            "rank_label": "Inicio",
            "unlocked": True,
            "features": ["Historial de entrenamientos", "Sesiones completadas"],
        },
        {
            "level": 1,
            "threshold": 1,
            "label": "Estadísticas avanzadas",
            "rank_label": "Primera aportación",
            "unlocked": unlocked_advanced,
            "features": ["Horas totales entrenadas", "Gráficas mensuales", "Récords personales", "Rachas de constancia"],
        },
        {
            "level": 2,
            "threshold": 15,
            "label": "Wrapped e informes",
            "rank_label": "Colaborador destacado",
            "unlocked": unlocked_elite,
            "features": ["Comparativas anónimas", "CoachConnect Wrapped", "Informes trimestrales y anuales"],
        },
    ]

    advanced_section: dict[str, Any] | None = None
    elite_section: dict[str, Any] | None = None

    if unlocked_advanced:
        cutoff_90d = now - timedelta(days=90)
        month_buckets = _month_keys_last_n(now, 12)
        month_sessions: dict[str, int] = defaultdict(int)
        month_minutes: dict[str, int] = defaultdict(int)
        all_month_sessions: dict[str, int] = defaultdict(int)
        all_month_minutes: dict[str, int] = defaultdict(int)
        weekday_counts = [0] * 7
        weekday_counts_90d = [0] * 7
        coach_counts: Counter[str] = Counter()

        for b in valid_bookings:
            mk = f"{b['dt'].year:04d}-{b['dt'].month:02d}"
            month_sessions[mk] += 1
            month_minutes[mk] += b["duration_minutes"]
            all_month_sessions[mk] += 1
            all_month_minutes[mk] += b["duration_minutes"]
            weekday_counts[b["dt"].weekday()] += 1
            if b["dt"] >= cutoff_90d:
                weekday_counts_90d[b["dt"].weekday()] += 1
            coach_counts[b["coach_name"]] += 1

        monthly_series = [
            {
                "month_key": mk,
                "label": label,
                "year": yr,
                "sessions": month_sessions.get(mk, 0),
                "hours": round(month_minutes.get(mk, 0) / 60.0, 1),
            }
            for (yr, _mo, mk, label) in month_buckets
        ]

        total_weekday_all = sum(weekday_counts)
        total_weekday_90d = sum(weekday_counts_90d)
        weekday_distribution = [
            {
                "day": SPANISH_WEEKDAYS_SHORT[idx],
                "sessions": weekday_counts[idx],
                "share_percent": round((weekday_counts[idx] / total_weekday_all) * 100) if total_weekday_all else 0,
            }
            for idx in range(7)
        ]
        weekday_distribution_90d = [
            {
                "day": SPANISH_WEEKDAYS_SHORT[idx],
                "sessions": weekday_counts_90d[idx],
                "share_percent": round((weekday_counts_90d[idx] / total_weekday_90d) * 100) if total_weekday_90d else 0,
            }
            for idx in range(7)
        ]

        best_month_key = max(all_month_sessions, key=lambda k: (all_month_sessions[k], all_month_minutes[k])) if all_month_sessions else None
        if best_month_key:
            bm_year, bm_month = map(int, best_month_key.split("-"))
            best_month_label = f"{SPANISH_MONTHS_SHORT[bm_month - 1]} {bm_year}"
            best_month_sessions = all_month_sessions[best_month_key]
            best_month_hours = round(all_month_minutes[best_month_key] / 60.0, 1)
        else:
            best_month_label = None
            best_month_sessions = 0
            best_month_hours = 0.0

        top_coach_name, top_coach_sessions = coach_counts.most_common(1)[0] if coach_counts else (None, 0)
        longest_session = max((b["duration_minutes"] for b in valid_bookings), default=0)
        streaks = _compute_weekly_streaks([b["dt"].date() for b in valid_bookings], today)

        advanced_section = {
            "total_hours": total_hours,
            "avg_session_minutes": round(total_minutes / total_sessions) if total_sessions else 0,
            "monthly_series": monthly_series,
            "weekday_distribution": weekday_distribution,
            "weekday_distribution_90d": weekday_distribution_90d,
            "records": {
                "longest_session_minutes": longest_session,
                "best_month_label": best_month_label,
                "best_month_sessions": best_month_sessions,
                "best_month_hours": best_month_hours,
                "top_discipline": disciplines[0]["name"] if disciplines else None,
                "top_coach_name": top_coach_name,
                "top_coach_sessions": top_coach_sessions,
            },
            "streaks": streaks,
        }

        if unlocked_elite:
            bench = benchmarks or {}
            sample_size = int(bench.get("sample_size") or 0)
            comparisons = {
                "sample_size": sample_size,
                "avg_sessions": float(bench.get("avg_sessions") or 0),
                "avg_hours": float(bench.get("avg_hours") or 0),
                "avg_categories": float(bench.get("avg_categories") or 0),
                "sessions_percentile": int(bench.get("sessions_percentile") or 0),
                "hours_percentile": int(bench.get("hours_percentile") or 0),
                "user_sessions": total_sessions,
                "user_hours": total_hours,
                "user_categories": unique_disciplines,
            }

            # Quarterly reports (latest up to 8 quarters with data or current year quarters)
            quarters: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
            years_map: dict[int, list[dict[str, Any]]] = defaultdict(list)
            for b in valid_bookings:
                q = (b["dt"].month - 1) // 3 + 1
                quarters[(b["dt"].year, q)].append(b)
                years_map[b["dt"].year].append(b)

            sorted_quarter_keys = sorted(quarters.keys())
            quarterly_reports: list[dict[str, Any]] = []
            prev_q_sessions: int | None = None
            for yr, q in sorted_quarter_keys:
                q_items = quarters[(yr, q)]
                q_sessions = len(q_items)
                q_hours = round(sum(x["duration_minutes"] for x in q_items) / 60.0, 1)
                q_top_disc = Counter(x["category_name"] for x in q_items).most_common(1)[0][0]
                q_active_weeks = len({_iso_week_start(x["dt"].date()) for x in q_items})
                delta_pct = (
                    round(((q_sessions - prev_q_sessions) / prev_q_sessions) * 100)
                    if prev_q_sessions and prev_q_sessions > 0
                    else None
                )
                quarterly_reports.append({
                    "period_key": f"{yr}-Q{q}",
                    "label": f"{SPANISH_QUARTER_RANGES[q]} {yr}",
                    "short_label": SPANISH_QUARTER_RANGES[q],
                    "year": yr,
                    "quarter": q,
                    "sessions": q_sessions,
                    "hours": q_hours,
                    "top_discipline": q_top_disc,
                    "active_weeks": q_active_weeks,
                    "delta_sessions_pct": delta_pct,
                })
                prev_q_sessions = q_sessions
            quarterly_reports.reverse()

            annual_reports: list[dict[str, Any]] = []
            for yr in sorted(years_map.keys(), reverse=True):
                y_items = years_map[yr]
                y_sessions = len(y_items)
                y_hours = round(sum(x["duration_minutes"] for x in y_items) / 60.0, 1)
                y_coaches = len({x["coach_id"] for x in y_items if x["coach_id"]})
                y_disc = Counter(x["category_name"] for x in y_items).most_common(1)[0][0]
                y_month_counts = Counter(x["dt"].month for x in y_items)
                y_best_month = SPANISH_MONTHS_SHORT[y_month_counts.most_common(1)[0][0] - 1]
                active_months_count = max(1, len(y_month_counts))
                annual_reports.append({
                    "year": yr,
                    "sessions": y_sessions,
                    "hours": y_hours,
                    "unique_coaches": y_coaches,
                    "top_discipline": y_disc,
                    "best_month": f"{y_best_month} {yr}",
                    "avg_monthly_sessions": round(y_sessions / active_months_count, 1),
                })

            wrapped_year = annual_reports[0]["year"] if annual_reports else now.year
            wrapped_items = years_map.get(wrapped_year, valid_bookings)
            w_sessions = len(wrapped_items)
            w_hours = round(sum(x["duration_minutes"] for x in wrapped_items) / 60.0, 1)
            w_disciplines = Counter(x["category_name"] for x in wrapped_items)
            w_coaches = Counter(x["coach_name"] for x in wrapped_items)
            w_months = Counter(x["dt"].month for x in wrapped_items)
            w_top_disc = w_disciplines.most_common(1)[0][0] if w_disciplines else "Sin definir"
            w_top_disc_sessions = w_disciplines.most_common(1)[0][1] if w_disciplines else 0
            w_top_coach = w_coaches.most_common(1)[0][0] if w_coaches else "Sin definir"
            w_top_coach_sessions = w_coaches.most_common(1)[0][1] if w_coaches else 0
            w_best_month = (
                f"{SPANISH_MONTHS_SHORT[w_months.most_common(1)[0][0] - 1]} {wrapped_year}"
                if w_months
                else "—"
            )
            w_discipline_mix = [
                {
                    "name": d_name,
                    "sessions": d_count,
                    "share_percent": round((d_count / w_sessions) * 100) if w_sessions else 0,
                }
                for d_name, d_count in w_disciplines.most_common(5)
            ]
            archetype, archetype_copy = _wrapped_archetype(
                w_sessions, w_hours, len(w_disciplines), streaks["best_weeks"]
            )

            wrapped = {
                "year": wrapped_year,
                "archetype": archetype,
                "headline": archetype_copy,
                "total_sessions": w_sessions,
                "total_hours": w_hours,
                "favorite_discipline": w_top_disc,
                "favorite_discipline_sessions": w_top_disc_sessions,
                "favorite_coach": w_top_coach,
                "favorite_coach_sessions": w_top_coach_sessions,
                "best_month": w_best_month,
                "best_streak_weeks": streaks["best_weeks"],
                "sessions_percentile": comparisons["sessions_percentile"],
                "disciplines": w_discipline_mix,
                "slides": [
                    {
                        "id": "volume",
                        "eyebrow": f"Tu {wrapped_year} en movimiento",
                        "metric": f"{w_sessions} sesiones",
                        "secondary": f"{w_hours} h acumuladas",
                        "copy": f"Has entrenado {w_hours} horas en {wrapped_year}.",
                    },
                    {
                        "id": "favorite",
                        "eyebrow": "Tu disciplina protagonista",
                        "metric": w_top_disc,
                        "secondary": f"Entrenador habitual: {w_top_coach}",
                        "copy": f"Tu mes más activo fue {w_best_month}.",
                    },
                    {
                        "id": "consistency",
                        "eyebrow": "Tu mejor racha",
                        "metric": f"{streaks['best_weeks']} sem.",
                        "secondary": f"{len(w_disciplines)} disciplinas distintas",
                        "copy": archetype_copy,
                    },
                ],
            }

            elite_section = {
                "comparisons": comparisons,
                "wrapped": wrapped,
                "quarterly_reports": quarterly_reports[:8],
                "annual_reports": annual_reports[:5],
            }

    return {
        "access": {
            "level": level,
            "tier": reward_terms.get("tier") or "standard",
            "attended_sessions": int(reward_terms.get("attended_sessions") or total_sessions),
            "qualifying_review_count": qualifying_reviews,
            "review_milestone": review_milestone,
            "next_unlock_at": next_unlock_at,
            "remaining_reviews_for_next": remaining_for_next,
            "tiers": access_tiers,
        },
        "summary": {
            "completed_sessions": total_sessions,
            "unique_coaches": unique_coaches,
            "unique_disciplines": unique_disciplines,
            "first_session_at": valid_bookings[-1]["starts_at"] if valid_bookings else None,
            "last_session_at": valid_bookings[0]["starts_at"] if valid_bookings else None,
        },
        "disciplines": disciplines,
        "history": history,
        "advanced": advanced_section,
        "elite": elite_section,
    }


async def build_client_stats(user_id: str) -> dict[str, Any]:
    reward_terms, bookings = await asyncio.gather(
        client_reward_terms(user_id),
        db.select(
            "bookings",
            select=(
                "id,consumer_id,coach_id,service_id,starts_at,ends_at,status,outcome_status,outcome_finalized_at,"
                "coach_services(id,name,duration_minutes,mode,category_id,categories(id,name_es,slug,icon_key)),"
                "coach_profiles(user_id,profiles(display_name,avatar_url))"
            ),
            consumer_id=f"eq.{user_id}",
            status="eq.completed",
            order="starts_at.desc",
        ),
    )
    benchmarks: dict[str, Any] | None = None
    if int(reward_terms.get("review_milestone") or 0) >= 15:
        try:
            benchmarks = await db.rpc("client_stats_benchmarks", {"p_consumer_id": user_id})
        except HTTPException:
            benchmarks = None
    return compute_client_stats_payload(reward_terms, bookings, benchmarks=benchmarks)


def compute_coach_stats_payload(
    bookings: list[dict[str, Any]],
    payments: list[dict[str, Any]],
    response_samples: list[dict[str, Any]],
    reviews: list[dict[str, Any]],
    now: datetime | None = None,
) -> dict[str, Any]:
    """Pure computation of COA-45 informative coach metrics, separated from COA-11 recognition requirements."""
    now = now or datetime.now(timezone.utc)
    cutoff_90d = now - timedelta(days=90)

    attended: list[dict[str, Any]] = []
    for item in bookings:
        if item.get("status") != "completed":
            continue
        if not item.get("outcome_finalized_at"):
            continue
        if item.get("outcome_status") not in ATTENDED_OUTCOMES:
            continue
        dt = _parse_iso(item.get("starts_at"))
        if not dt:
            continue
        service = item.get("coach_services") or {}
        category = service.get("categories") or {}
        attended.append({
            "id": item.get("id"),
            "session_key": str(item.get("group_session_id") or item.get("id") or ""),
            "consumer_id": item.get("consumer_id"),
            "dt": dt,
            "duration_minutes": _booking_duration_minutes(item),
            "service_name": service.get("name") or "Servicio",
            "category_name": category.get("name_es") or "Entrenamiento",
            "category_icon": category.get("icon_key") or "dumbbell",
            "amount_cents": int(item.get("amount_cents") or 0),
            "platform_fee_cents": int(item.get("platform_fee_cents") or 0),
        })

    # Repeat client calculations (90d and all-time)
    clients_90d: Counter[str] = Counter()
    clients_all: Counter[str] = Counter()
    seen_client_all: set[tuple[str, str]] = set()
    seen_client_90d: set[tuple[str, str]] = set()
    for b in attended:
        cid = b["consumer_id"]
        if not cid:
            continue
        if (cid, b["session_key"]) not in seen_client_all:
            seen_client_all.add((cid, b["session_key"]))
            clients_all[cid] += 1
        if b["dt"] >= cutoff_90d and (cid, b["session_key"]) not in seen_client_90d:
            seen_client_90d.add((cid, b["session_key"]))
            clients_90d[cid] += 1

    unique_clients_90d = len(clients_90d)
    repeat_clients_90d = sum(1 for c in clients_90d.values() if c >= 2)
    repeat_rate_90d = round((repeat_clients_90d / unique_clients_90d) * 100, 1) if unique_clients_90d else None

    unique_clients_all = len(clients_all)
    repeat_clients_all = sum(1 for c in clients_all.values() if c >= 2)
    repeat_rate_all = round((repeat_clients_all / unique_clients_all) * 100, 1) if unique_clients_all else None

    # Payments (paid or partially_refunded)
    month_buckets = _month_keys_last_n(now, 12)
    month_sessions: dict[str, int] = defaultdict(int)
    month_minutes: dict[str, int] = defaultdict(int)
    month_clients: dict[str, set[str]] = defaultdict(set)
    month_client_counts: dict[str, Counter[str]] = defaultdict(Counter)
    month_gross: dict[str, int] = defaultdict(int)
    month_net: dict[str, int] = defaultdict(int)
    month_responses: dict[str, list[int]] = defaultdict(list)

    weekday_counts = [0] * 7
    weekday_counts_90d = [0] * 7
    service_map: dict[str, dict[str, Any]] = {}
    unique_sessions_by_key: dict[str, dict[str, Any]] = {}

    for b in attended:
        mk = f"{b['dt'].year:04d}-{b['dt'].month:02d}"
        s_key = b["session_key"]
        if b["consumer_id"]:
            month_clients[mk].add(b["consumer_id"])
            month_client_counts[mk][b["consumer_id"]] += 1

        s_entry = service_map.setdefault(
            b["service_name"],
            {
                "name": b["service_name"],
                "category_name": b["category_name"],
                "icon_key": b["category_icon"],
                "sessions": 0,
                "hours": 0.0,
                "net_cents": 0,
                "_minutes": 0,
            },
        )
        s_entry["net_cents"] += max(0, b["amount_cents"] - b["platform_fee_cents"])

        if s_key not in unique_sessions_by_key:
            unique_sessions_by_key[s_key] = b
            month_sessions[mk] += 1
            month_minutes[mk] += b["duration_minutes"]
            weekday_counts[b["dt"].weekday()] += 1
            if b["dt"] >= cutoff_90d:
                weekday_counts_90d[b["dt"].weekday()] += 1
            s_entry["sessions"] += 1
            s_entry["_minutes"] += b["duration_minutes"]

    gross_90d = 0
    net_90d = 0
    total_gross = 0
    total_net = 0
    paid_count = 0
    for pay in payments:
        if pay.get("status") not in {"paid", "partially_refunded"}:
            continue
        dt = _parse_iso(pay.get("created_at"))
        amount = int(pay.get("amount_cents") or 0)
        fee = int(pay.get("platform_fee_cents") or 0)
        net = max(0, amount - fee)
        total_gross += amount
        total_net += net
        paid_count += 1
        if dt:
            mk = f"{dt.year:04d}-{dt.month:02d}"
            month_gross[mk] += amount
            month_net[mk] += net
            if dt >= cutoff_90d:
                gross_90d += amount
                net_90d += net

    # Response times
    responses_90d: list[int] = []
    for sample in response_samples:
        mins = sample.get("response_minutes")
        dt = _parse_iso(sample.get("first_coach_response_at") or sample.get("created_at"))
        if mins is None or dt is None:
            continue
        val = max(0, int(mins))
        mk = f"{dt.year:04d}-{dt.month:02d}"
        month_responses[mk].append(val)
        if dt >= cutoff_90d:
            responses_90d.append(val)

    median_response_90d = round(float(median(responses_90d)), 1) if responses_90d else None

    # Ratings 90d
    ratings_90d = [
        int(r["rating"])
        for r in reviews
        if r.get("published")
        and r.get("moderation_status", "visible") == "visible"
        and r.get("rating") is not None
        and (_parse_iso(r.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc)) >= cutoff_90d
    ]
    avg_rating_90d = round(sum(ratings_90d) / len(ratings_90d), 2) if ratings_90d else None

    monthly_series = [
        {
            "month_key": mk,
            "label": label,
            "year": yr,
            "sessions": month_sessions.get(mk, 0),
            "hours": round(month_minutes.get(mk, 0) / 60.0, 1),
            "gross_cents": month_gross.get(mk, 0),
            "net_cents": month_net.get(mk, 0),
            "unique_clients": len(month_clients.get(mk, set())),
            "repeat_clients": sum(1 for c in month_client_counts.get(mk, Counter()).values() if c >= 2),
            "median_response_minutes": round(float(median(month_responses[mk])), 1) if month_responses.get(mk) else None,
        }
        for (yr, _mo, mk, label) in month_buckets
    ]

    unique_sessions = list(unique_sessions_by_key.values())
    total_sessions = len(unique_sessions)
    total_hours = round(sum(b["duration_minutes"] for b in unique_sessions) / 60.0, 1)
    hours_90d = round(sum(b["duration_minutes"] for b in unique_sessions if b["dt"] >= cutoff_90d) / 60.0, 1)

    service_breakdown = [
        {
            "name": entry["name"],
            "category_name": entry["category_name"],
            "icon_key": entry["icon_key"],
            "sessions": entry["sessions"],
            "hours": round(entry["_minutes"] / 60.0, 1),
            "net_cents": entry["net_cents"],
            "share_percent": round((entry["sessions"] / total_sessions) * 100) if total_sessions else 0,
        }
        for entry in sorted(service_map.values(), key=lambda x: (-x["sessions"], -x["net_cents"]))[:8]
    ]

    total_coach_wk_all = sum(weekday_counts)
    total_coach_wk_90d = sum(weekday_counts_90d)
    weekday_distribution = [
        {
            "day": SPANISH_WEEKDAYS_SHORT[idx],
            "sessions": weekday_counts[idx],
            "share_percent": round((weekday_counts[idx] / total_coach_wk_all) * 100) if total_coach_wk_all else 0,
        }
        for idx in range(7)
    ]
    weekday_distribution_90d = [
        {
            "day": SPANISH_WEEKDAYS_SHORT[idx],
            "sessions": weekday_counts_90d[idx],
            "share_percent": round((weekday_counts_90d[idx] / total_coach_wk_90d) * 100) if total_coach_wk_90d else 0,
        }
        for idx in range(7)
    ]

    # Retention buckets (how loyal are clients)
    one_session = sum(1 for c in clients_all.values() if c == 1)
    two_three = sum(1 for c in clients_all.values() if 2 <= c <= 3)
    four_plus = sum(1 for c in clients_all.values() if c >= 4)
    retention_buckets = [
        {"label": "1 sola sesión", "clients": one_session},
        {"label": "2–3 sesiones", "clients": two_three},
        {"label": "4 o más sesiones", "clients": four_plus},
    ]

    # Informative progression path (visual journey mirroring ClientRewards & Reconocimiento)
    progression_steps = [
        {"threshold": 5, "label": "Primeros clientes", "detail": "5 sesiones completadas", "reached": total_sessions >= 5},
        {"threshold": 20, "label": "Ritmo estable", "detail": "20 sesiones completadas", "reached": total_sessions >= 20},
        {"threshold": 50, "label": "Cartera consolidada", "detail": "50 sesiones completadas", "reached": total_sessions >= 50},
        {"threshold": 100, "label": "Referente consolidado", "detail": "100 sesiones completadas", "reached": total_sessions >= 100},
    ]

    return {
        "informative_only": True,
        "note": "Estas métricas son orientativas para ayudarte a entender tu actividad y fidelización. No condicionan ni bloquean tu nivel en Reconocimiento.",
        "summary": {
            "total_sessions": total_sessions,
            "sessions_90d": sum(1 for b in unique_sessions if b["dt"] >= cutoff_90d),
            "total_hours": total_hours,
            "hours_90d": hours_90d,
            "unique_clients": unique_clients_all,
            "unique_clients_90d": unique_clients_90d,
            "repeat_clients_90d": repeat_clients_90d,
            "repeat_rate_90d": repeat_rate_90d,
            "repeat_rate_all_time": repeat_rate_all,
            "gross_revenue_cents_90d": gross_90d,
            "net_revenue_cents_90d": net_90d,
            "total_gross_revenue_cents": total_gross,
            "total_net_revenue_cents": total_net,
            "avg_ticket_cents": round(total_gross / paid_count) if paid_count else 0,
            "median_response_minutes_90d": median_response_90d,
            "avg_rating_90d": avg_rating_90d,
            "reviews_count_90d": len(ratings_90d),
        },
        "progression": {
            "current_sessions": total_sessions,
            "steps": progression_steps,
        },
        "monthly_series": monthly_series,
        "service_breakdown": service_breakdown,
        "weekday_distribution": weekday_distribution,
        "weekday_distribution_90d": weekday_distribution_90d,
        "retention_buckets": retention_buckets,
    }


async def build_coach_stats(user_id: str) -> dict[str, Any]:
    coaches = await db.select("coach_profiles", select="user_id", user_id=f"eq.{user_id}", limit="1")
    if not coaches:
        raise HTTPException(404, "Todavía no tienes un perfil profesional creado")

    bookings, payments, response_samples, reviews = await asyncio.gather(
        db.select(
            "bookings",
            select=(
                "id,consumer_id,coach_id,service_id,group_session_id,starts_at,ends_at,status,outcome_status,outcome_finalized_at,"
                "amount_cents,platform_fee_cents,"
                "coach_services(id,name,duration_minutes,mode,category_id,categories(id,name_es,icon_key))"
            ),
            coach_id=f"eq.{user_id}",
            status="eq.completed",
            order="starts_at.desc",
        ),
        db.select(
            "payments",
            select="id,amount_cents,platform_fee_cents,status,created_at",
            coach_id=f"eq.{user_id}",
            order="created_at.desc",
        ),
        db.select(
            "coach_response_samples",
            select="response_minutes,first_coach_response_at,created_at",
            coach_id=f"eq.{user_id}",
        ),
        db.select(
            "reviews",
            select="id,rating,published,moderation_status,created_at",
            coach_id=f"eq.{user_id}",
            target_role="eq.coach",
        ),
    )
    return compute_coach_stats_payload(bookings, payments, response_samples, reviews)


# ---------------------------------------------------------------------------
# COA-44: Community Voting & Feature Proposals
# ---------------------------------------------------------------------------


def compute_voting_eligibility(reward_terms: dict[str, Any]) -> dict[str, Any]:
    milestone = int(reward_terms.get("review_milestone") or 0)
    review_count = int(reward_terms.get("qualifying_review_count") or 0)
    effective = max(milestone, review_count)
    vote_weight = 2.0 if milestone >= 25 else 1.5 if milestone >= 15 else 1.0 if milestone >= 5 else 0.0
    can_vote = milestone >= 5
    can_propose = milestone >= 75

    if milestone >= 75:
        rank_label = "Embajador de élite"
    elif milestone >= 25:
        rank_label = "Embajador"
    elif milestone >= 15:
        rank_label = "Colaborador destacado"
    elif milestone >= 5:
        rank_label = "Colaborador"
    else:
        rank_label = "Modo lectura"

    thresholds = [5, 15, 25, 75]
    next_threshold = next((t for t in thresholds if t > milestone), None)
    remaining = max(0, next_threshold - effective) if next_threshold is not None else 0

    return {
        "qualifying_review_count": review_count,
        "review_milestone": milestone,
        "can_vote": can_vote,
        "vote_weight": vote_weight,
        "can_propose": can_propose,
        "rank_label": rank_label,
        "next_threshold": next_threshold,
        "remaining_reviews": remaining,
        "ladder": [
            {"threshold": 5, "rank": "Colaborador", "benefit": "Voto ×1", "reached": milestone >= 5},
            {"threshold": 15, "rank": "Colaborador destacado", "benefit": "Voto ×1,5", "reached": milestone >= 15},
            {"threshold": 25, "rank": "Embajador", "benefit": "Voto ×2", "reached": milestone >= 25},
            {"threshold": 75, "rank": "Embajador de élite", "benefit": "Enviar propuestas", "reached": milestone >= 75},
        ],
    }


def _enrich_polls(
    polls: list[dict[str, Any]],
    options: list[dict[str, Any]],
    votes: list[dict[str, Any]],
    viewer_id: str | None = None,
) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    options_by_poll: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for opt in options:
        options_by_poll[opt["poll_id"]].append(opt)

    votes_by_poll: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for v in votes:
        votes_by_poll[v["poll_id"]].append(v)

    status_rank = {"open": 0, "draft": 1, "implemented": 2, "closed": 3}
    enriched: list[dict[str, Any]] = []

    for poll in polls:
        pid = poll["id"]
        poll_votes = votes_by_poll.get(pid, [])
        weighted_by_opt: dict[str, float] = defaultdict(float)
        raw_by_opt: dict[str, int] = defaultdict(int)
        my_option_id: str | None = None
        my_weight: float | None = None

        for v in poll_votes:
            oid = v["option_id"]
            w = float(v.get("vote_weight") or 1.0)
            weighted_by_opt[oid] += w
            raw_by_opt[oid] += 1
            if viewer_id and v.get("voter_id") == viewer_id:
                my_option_id = oid
                my_weight = w

        total_weighted = round(sum(weighted_by_opt.values()), 1)
        total_voters = len(poll_votes)

        poll_opts = sorted(
            options_by_poll.get(pid, []),
            key=lambda o: (int(o.get("sort_order") or 0), o.get("created_at") or ""),
        )
        formatted_options: list[dict[str, Any]] = []
        for opt in poll_opts:
            oid = opt["id"]
            w_total = round(weighted_by_opt.get(oid, 0.0), 1)
            r_total = raw_by_opt.get(oid, 0)
            share = round((w_total / total_weighted) * 100, 1) if total_weighted > 0 else 0.0
            formatted_options.append({
                "id": oid,
                "label": opt["label"],
                "description": opt.get("description") or "",
                "sort_order": int(opt.get("sort_order") or 0),
                "weighted_votes": w_total,
                "raw_votes": r_total,
                "share_percent": share,
                "is_user_choice": oid == my_option_id,
            })

        closes_at_dt = _parse_iso(poll.get("closes_at"))
        is_expired = bool(closes_at_dt and closes_at_dt <= now)
        effective_status = "closed" if poll["status"] == "open" and is_expired else poll["status"]

        enriched.append({
            "id": pid,
            "title": poll["title"],
            "description": poll.get("description") or "",
            "poll_type": poll["poll_type"],
            "status": effective_status,
            "stored_status": poll["status"],
            "category_tag": poll.get("category_tag") or "Producto",
            "opens_at": poll.get("opens_at"),
            "closes_at": poll.get("closes_at"),
            "implemented_at": poll.get("implemented_at"),
            "source_proposal_id": poll.get("source_proposal_id"),
            "source_feedback_ids": poll.get("source_feedback_ids") or [],
            "created_at": poll.get("created_at"),
            "updated_at": poll.get("updated_at"),
            "total_weighted_votes": total_weighted,
            "total_voters": total_voters,
            "my_vote_option_id": my_option_id,
            "my_vote_weight": my_weight,
            "options": formatted_options,
        })

    enriched.sort(key=lambda p: (status_rank.get(p["status"], 9), p.get("created_at") or ""), reverse=False)
    # Within same status, newest first:
    enriched.sort(key=lambda p: p.get("created_at") or "", reverse=True)
    enriched.sort(key=lambda p: status_rank.get(p["status"], 9))
    return enriched


async def _attach_proposal_authors(proposals: list[dict[str, Any]]) -> list[dict[str, Any]]:
    author_ids = sorted({p["author_id"] for p in proposals if p.get("author_id")})
    profiles_by_id: dict[str, dict[str, Any]] = {}
    if author_ids:
        rows = await db.select(
            "profiles",
            select="id,display_name",
            id=f"in.({','.join(author_ids)})",
        )
        profiles_by_id = {row["id"]: row for row in rows}
    return [
        {
            **p,
            "author_name": (profiles_by_id.get(p["author_id"]) or {}).get("display_name") or "Miembro de la comunidad",
        }
        for p in proposals
    ]


async def get_community_voting_board(user_id: str) -> dict[str, Any]:
    reward_terms, polls, proposals = await asyncio.gather(
        client_reward_terms(user_id),
        db.select(
            "community_polls",
            status="in.(open,closed,implemented)",
            order="created_at.desc",
        ),
        db.select(
            "community_feature_proposals",
            or_=f"(author_id.eq.{user_id},status.in.(approved_for_voting,implemented))",
            order="created_at.desc",
        ),
    )
    eligibility = compute_voting_eligibility(reward_terms)

    poll_ids = [p["id"] for p in polls]
    if poll_ids:
        id_filter = f"in.({','.join(poll_ids)})"
        options, votes = await asyncio.gather(
            db.select("community_poll_options", poll_id=id_filter, order="sort_order.asc,created_at.asc"),
            db.select("community_poll_votes", poll_id=id_filter),
        )
    else:
        options, votes = [], []

    enriched_polls = _enrich_polls(polls, options, votes, viewer_id=user_id)
    enriched_proposals = await _attach_proposal_authors(proposals)
    # Hide internal admin notes on other users' proposals
    sanitized_proposals = [
        {
            **p,
            "is_mine": p["author_id"] == user_id,
            "admin_note": p.get("admin_note") if p["author_id"] == user_id else "",
        }
        for p in enriched_proposals
    ]

    return {
        "eligibility": eligibility,
        "polls": enriched_polls,
        "proposals": sanitized_proposals,
    }


async def cast_community_vote(user_id: str, poll_id: str, option_id: str) -> dict[str, Any]:
    reward_terms, polls, options = await asyncio.gather(
        client_reward_terms(user_id),
        db.select("community_polls", id=f"eq.{poll_id}", limit="1"),
        db.select("community_poll_options", poll_id=f"eq.{poll_id}", order="sort_order.asc,created_at.asc"),
    )
    eligibility = compute_voting_eligibility(reward_terms)
    if not eligibility["can_vote"] or eligibility["vote_weight"] <= 0:
        raise HTTPException(
            403,
            "Necesitas al menos 5 reseñas verificadas (Colaborador) para votar en la comunidad.",
        )
    if not polls:
        raise HTTPException(404, "Votación no encontrada")

    poll = polls[0]
    closes_at_dt = _parse_iso(poll.get("closes_at"))
    if poll["status"] != "open" or (closes_at_dt and closes_at_dt <= datetime.now(timezone.utc)):
        raise HTTPException(409, "Esta votación ya no está abierta")

    if not any(opt["id"] == option_id for opt in options):
        raise HTTPException(400, "La opción seleccionada no pertenece a esta votación")

    now_iso = datetime.now(timezone.utc).isoformat()
    existing = await db.select(
        "community_poll_votes",
        select="id,option_id",
        poll_id=f"eq.{poll_id}",
        voter_id=f"eq.{user_id}",
        limit="1",
    )
    if existing:
        await db.update(
            "community_poll_votes",
            {
                "option_id": option_id,
                "vote_weight": eligibility["vote_weight"],
                "review_milestone_at_vote": eligibility["review_milestone"],
                "updated_at": now_iso,
            },
            poll_id=f"eq.{poll_id}",
            voter_id=f"eq.{user_id}",
        )
    else:
        await db.upsert(
            "community_poll_votes",
            {
                "poll_id": poll_id,
                "option_id": option_id,
                "voter_id": user_id,
                "vote_weight": eligibility["vote_weight"],
                "review_milestone_at_vote": eligibility["review_milestone"],
                "updated_at": now_iso,
            },
            on_conflict="poll_id,voter_id",
        )

    votes = await db.select("community_poll_votes", poll_id=f"eq.{poll_id}")
    enriched = _enrich_polls([poll], options, votes, viewer_id=user_id)[0]
    return {"poll": enriched, "eligibility": eligibility}


async def remove_community_vote(user_id: str, poll_id: str) -> dict[str, Any]:
    reward_terms, polls, options = await asyncio.gather(
        client_reward_terms(user_id),
        db.select("community_polls", id=f"eq.{poll_id}", limit="1"),
        db.select("community_poll_options", poll_id=f"eq.{poll_id}", order="sort_order.asc,created_at.asc"),
    )
    eligibility = compute_voting_eligibility(reward_terms)
    if not polls:
        raise HTTPException(404, "Votación no encontrada")

    poll = polls[0]
    closes_at_dt = _parse_iso(poll.get("closes_at"))
    if poll["status"] != "open" or (closes_at_dt and closes_at_dt <= datetime.now(timezone.utc)):
        raise HTTPException(409, "Esta votación ya no está abierta")

    await db.delete("community_poll_votes", poll_id=f"eq.{poll_id}", voter_id=f"eq.{user_id}")
    votes = await db.select("community_poll_votes", poll_id=f"eq.{poll_id}")
    enriched = _enrich_polls([poll], options, votes, viewer_id=user_id)[0]
    return {"poll": enriched, "eligibility": eligibility}


async def submit_feature_proposal(
    user_id: str,
    title: str,
    description: str,
    category_tag: str,
) -> dict[str, Any]:
    reward_terms = await client_reward_terms(user_id)
    eligibility = compute_voting_eligibility(reward_terms)
    if not eligibility["can_propose"]:
        raise HTTPException(
            403,
            "Necesitas 75 reseñas verificadas (Embajador de élite) para enviar propuestas de funcionalidades.",
        )

    created = await db.insert(
        "community_feature_proposals",
        {
            "author_id": user_id,
            "title": title.strip(),
            "description": description.strip(),
            "category_tag": category_tag.strip() or "Producto",
            "status": "pending",
        },
    )
    enriched = (await _attach_proposal_authors([created]))[0]
    return {**enriched, "is_mine": True}


async def get_admin_voting_overview() -> dict[str, Any]:
    polls, proposals, feedback = await asyncio.gather(
        db.select("community_polls", order="created_at.desc"),
        db.select("community_feature_proposals", order="created_at.desc"),
        db.select(
            "product_feedback",
            select="id,kind,message,contact_email,status,linked_poll_id,created_at",
            kind="eq.suggestion",
            order="created_at.desc",
            limit="60",
        ),
    )
    poll_ids = [p["id"] for p in polls]
    if poll_ids:
        id_filter = f"in.({','.join(poll_ids)})"
        options, votes = await asyncio.gather(
            db.select("community_poll_options", poll_id=id_filter, order="sort_order.asc,created_at.asc"),
            db.select("community_poll_votes", poll_id=id_filter),
        )
    else:
        options, votes = [], []

    enriched_polls = _enrich_polls(polls, options, votes)
    enriched_proposals = await _attach_proposal_authors(proposals)
    return {
        "polls": enriched_polls,
        "proposals": enriched_proposals,
        "feedback_suggestions": feedback,
    }


def _resolve_poll_options(poll_type: str, raw_options: list[dict[str, str]] | None) -> list[dict[str, str]]:
    cleaned = [
        {"label": (opt.get("label") or "").strip(), "description": (opt.get("description") or "").strip()}
        for opt in (raw_options or [])
        if (opt.get("label") or "").strip()
    ]
    if poll_type == "yes_no":
        if len(cleaned) == 2:
            return cleaned
        return [dict(item) for item in YES_NO_DEFAULT_OPTIONS]
    if len(cleaned) < 2:
        raise HTTPException(422, "Una votación de opciones múltiples necesita al menos 2 opciones")
    if len(cleaned) > 8:
        raise HTTPException(422, "Puedes añadir un máximo de 8 opciones por votación")
    return cleaned


async def admin_create_poll(
    admin_id: str,
    *,
    title: str,
    description: str,
    poll_type: str,
    status: str,
    category_tag: str,
    closes_at: str | None,
    options: list[dict[str, str]] | None,
    source_proposal_id: str | None = None,
    source_feedback_ids: list[int] | None = None,
) -> dict[str, Any]:
    resolved_options = _resolve_poll_options(poll_type, options)
    now_iso = datetime.now(timezone.utc).isoformat()
    poll_row = await db.insert(
        "community_polls",
        {
            "title": title.strip(),
            "description": description.strip(),
            "poll_type": poll_type,
            "status": status,
            "category_tag": category_tag.strip() or "Producto",
            "closes_at": closes_at,
            "implemented_at": now_iso if status == "implemented" else None,
            "created_by": admin_id,
            "updated_by": admin_id,
            "source_proposal_id": source_proposal_id,
            "source_feedback_ids": source_feedback_ids or [],
        },
    )
    poll_id = poll_row["id"]
    option_rows = await db.insert_many(
        "community_poll_options",
        [
            {
                "poll_id": poll_id,
                "label": opt["label"],
                "description": opt["description"],
                "sort_order": idx + 1,
            }
            for idx, opt in enumerate(resolved_options)
        ],
    )

    if source_proposal_id:
        updated_props = await db.update(
            "community_feature_proposals",
            {
                "status": "approved_for_voting",
                "linked_poll_id": poll_id,
                "reviewed_by": admin_id,
                "reviewed_at": now_iso,
                "updated_at": now_iso,
            },
            id=f"eq.{source_proposal_id}",
        )
        if updated_props:
            author_id = updated_props[0].get("author_id")
            if author_id:
                await db.insert(
                    "notifications",
                    {
                        "user_id": author_id,
                        "kind": "community_voting",
                        "title": "Tu propuesta ya está en votación",
                        "body": f"Administración ha aprobado «{updated_props[0]['title']}» y la comunidad ya puede votarla.",
                        "action_url": "/cuenta/votaciones",
                    },
                )

    if source_feedback_ids:
        ids_csv = ",".join(str(fid) for fid in source_feedback_ids)
        await db.update(
            "product_feedback",
            {"linked_poll_id": poll_id, "status": "reviewing"},
            id=f"in.({ids_csv})",
        )

    await db.insert(
        "audit_logs",
        {
            "actor_id": admin_id,
            "action": "community.poll.created",
            "entity_type": "community_poll",
            "entity_id": poll_id,
            "metadata": {
                "title": poll_row["title"],
                "poll_type": poll_type,
                "status": status,
                "source_proposal_id": source_proposal_id,
                "source_feedback_ids": source_feedback_ids or [],
            },
        },
    )
    return _enrich_polls([poll_row], option_rows, [])[0]


async def admin_update_poll(
    admin_id: str,
    poll_id: str,
    patch: dict[str, Any],
) -> dict[str, Any]:
    existing = await db.select("community_polls", id=f"eq.{poll_id}", limit="1")
    if not existing:
        raise HTTPException(404, "Votación no encontrada")
    current = existing[0]
    now_iso = datetime.now(timezone.utc).isoformat()

    update_fields: dict[str, Any] = {"updated_by": admin_id, "updated_at": now_iso}
    for field in ("title", "description", "category_tag", "status", "closes_at"):
        if field in patch and patch[field] is not None:
            val = patch[field]
            update_fields[field] = val.strip() if isinstance(val, str) else val
    if "clear_closes_at" in patch and patch["clear_closes_at"]:
        update_fields["closes_at"] = None
    if update_fields.get("status") == "implemented" and not current.get("implemented_at"):
        update_fields["implemented_at"] = now_iso

    updated_rows = await db.update("community_polls", update_fields, id=f"eq.{poll_id}")
    updated_poll = updated_rows[0]

    # Optional option updates (only rename existing or add new; never silently drop options with votes)
    if patch.get("options") is not None:
        new_opts = _resolve_poll_options(updated_poll["poll_type"], patch["options"])
        existing_opts, existing_votes = await asyncio.gather(
            db.select("community_poll_options", poll_id=f"eq.{poll_id}", order="sort_order.asc"),
            db.select("community_poll_votes", poll_id=f"eq.{poll_id}"),
        )
        if existing_votes and len(new_opts) != len(existing_opts):
            raise HTTPException(
                409,
                "Esta votación ya tiene votos; puedes renombrar las opciones existentes pero no añadir ni eliminar opciones.",
            )
        if not existing_votes:
            await db.delete("community_poll_options", poll_id=f"eq.{poll_id}")
            await db.insert_many(
                "community_poll_options",
                [
                    {
                        "poll_id": poll_id,
                        "label": opt["label"],
                        "description": opt["description"],
                        "sort_order": idx + 1,
                    }
                    for idx, opt in enumerate(new_opts)
                ],
            )
        else:
            for existing_opt, next_opt in zip(existing_opts, new_opts):
                await db.update(
                    "community_poll_options",
                    {"label": next_opt["label"], "description": next_opt["description"]},
                    id=f"eq.{existing_opt['id']}",
                )

    if updated_poll["status"] == "implemented" and updated_poll.get("source_proposal_id"):
        prop_rows = await db.update(
            "community_feature_proposals",
            {"status": "implemented", "updated_at": now_iso},
            id=f"eq.{updated_poll['source_proposal_id']}",
        )
        if prop_rows and prop_rows[0].get("author_id"):
            await db.insert(
                "notifications",
                {
                    "user_id": prop_rows[0]["author_id"],
                    "kind": "community_voting",
                    "title": "Tu propuesta ya está implementada",
                    "body": f"La funcionalidad «{updated_poll['title']}» ya forma parte de CoachConnect.",
                    "action_url": "/cuenta/votaciones",
                },
            )

    options, votes = await asyncio.gather(
        db.select("community_poll_options", poll_id=f"eq.{poll_id}", order="sort_order.asc,created_at.asc"),
        db.select("community_poll_votes", poll_id=f"eq.{poll_id}"),
    )
    await db.insert(
        "audit_logs",
        {
            "actor_id": admin_id,
            "action": "community.poll.updated",
            "entity_type": "community_poll",
            "entity_id": poll_id,
            "metadata": {"status": updated_poll["status"], "title": updated_poll["title"]},
        },
    )
    return _enrich_polls([updated_poll], options, votes)[0]


async def admin_delete_poll(admin_id: str, poll_id: str) -> dict[str, Any]:
    rows = await db.delete("community_polls", id=f"eq.{poll_id}")
    if not rows:
        raise HTTPException(404, "Votación no encontrada")
    await db.insert(
        "audit_logs",
        {
            "actor_id": admin_id,
            "action": "community.poll.deleted",
            "entity_type": "community_poll",
            "entity_id": poll_id,
            "metadata": {"title": rows[0].get("title")},
        },
    )
    return {"deleted": True, "id": poll_id}


async def admin_moderate_proposal(
    admin_id: str,
    proposal_id: str,
    *,
    status: str,
    admin_note: str,
    create_poll: bool = False,
    poll_type: str = "yes_no",
    poll_options: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    existing = await db.select("community_feature_proposals", id=f"eq.{proposal_id}", limit="1")
    if not existing:
        raise HTTPException(404, "Propuesta no encontrada")
    prop = existing[0]
    now_iso = datetime.now(timezone.utc).isoformat()

    created_poll: dict[str, Any] | None = None
    if create_poll and status == "approved_for_voting" and not prop.get("linked_poll_id"):
        created_poll = await admin_create_poll(
            admin_id,
            title=prop["title"],
            description=prop["description"],
            poll_type=poll_type,
            status="open",
            category_tag=prop.get("category_tag") or "Producto",
            closes_at=None,
            options=poll_options,
            source_proposal_id=proposal_id,
        )

    updated = await db.update(
        "community_feature_proposals",
        {
            "status": status,
            "admin_note": admin_note.strip(),
            "reviewed_by": admin_id,
            "reviewed_at": now_iso,
            "updated_at": now_iso,
            **({"linked_poll_id": created_poll["id"]} if created_poll else {}),
        },
        id=f"eq.{proposal_id}",
    )

    if not created_poll and status in {"approved_for_voting", "implemented", "rejected"} and prop.get("author_id"):
        title_map = {
            "approved_for_voting": "Tu propuesta ha sido aprobada",
            "implemented": "Tu propuesta ya está implementada",
            "rejected": "Actualización sobre tu propuesta",
        }
        body_map = {
            "approved_for_voting": f"«{prop['title']}» ha pasado a revisión para votación comunitaria.",
            "implemented": f"«{prop['title']}» ya se ha marcado como implementada.",
            "rejected": f"Administración ha revisado «{prop['title']}». {admin_note.strip() or 'Puedes ver el estado en Votaciones.'}",
        }
        await db.insert(
            "notifications",
            {
                "user_id": prop["author_id"],
                "kind": "community_voting",
                "title": title_map[status],
                "body": body_map[status],
                "action_url": "/cuenta/votaciones",
            },
        )

    enriched = (await _attach_proposal_authors(updated))[0]
    return {"proposal": enriched, "poll": created_poll}
