-- COA-55: Group training sessions, capacity locking, deferred settlement,
-- minimum-participant deadlines, Stripe refund cost tracking, and 1-session
-- coach metrics aggregation.

-- 1. Admin-configurable global policy for group sessions
create table if not exists public.group_session_settings (
  id integer primary key default 1 check (id = 1),
  default_min_check_hours integer not null default 24 check (default_min_check_hours between 12 and 168),
  default_final_confirm_hours integer not null default 12 check (default_final_confirm_hours between 12 and 168),
  min_allowed_min_check_hours integer not null default 12 check (min_allowed_min_check_hours between 12 and 168),
  max_allowed_min_check_hours integer not null default 72 check (max_allowed_min_check_hours between 12 and 168),
  min_allowed_final_confirm_hours integer not null default 12 check (min_allowed_final_confirm_hours between 12 and 168),
  max_allowed_final_confirm_hours integer not null default 48 check (max_allowed_final_confirm_hours between 12 and 168),
  stripe_fee_percent_bps integer not null default 150 check (stripe_fee_percent_bps between 0 and 1000),
  stripe_fee_fixed_cents integer not null default 25 check (stripe_fee_fixed_cents between 0 and 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  constraint group_session_settings_bounds_check check (
    min_allowed_min_check_hours <= default_min_check_hours
    and default_min_check_hours <= max_allowed_min_check_hours
    and min_allowed_final_confirm_hours <= default_final_confirm_hours
    and default_final_confirm_hours <= max_allowed_final_confirm_hours
    and default_min_check_hours >= default_final_confirm_hours
    and min_allowed_final_confirm_hours >= 12
  )
);

insert into public.group_session_settings (id)
values (1)
on conflict (id) do nothing;

-- 2. Extend coach_services with format, capacity and group cutoff overrides
alter table public.coach_services
  add column if not exists service_format text not null default 'individual',
  add column if not exists min_participants integer,
  add column if not exists max_participants integer,
  add column if not exists group_min_check_hours integer,
  add column if not exists group_final_confirm_hours integer;

alter table public.coach_services
  drop constraint if exists coach_services_service_format_check,
  add constraint coach_services_service_format_check
    check (service_format in ('individual', 'group'));

alter table public.coach_services
  drop constraint if exists coach_services_group_capacity_check,
  add constraint coach_services_group_capacity_check check (
    (
      service_format = 'individual'
      and min_participants is null
      and max_participants is null
      and group_min_check_hours is null
      and group_final_confirm_hours is null
    )
    or (
      service_format = 'group'
      and offer_type = 'single'
      and package_size = 1
      and booking_mode = 'instant'
      and min_participants is not null
      and max_participants is not null
      and min_participants >= 2
      and max_participants >= min_participants
      and max_participants <= 100
      and (group_min_check_hours is null or group_min_check_hours between 12 and 168)
      and (group_final_confirm_hours is null or group_final_confirm_hours between 12 and 168)
      and (
        group_min_check_hours is null
        or group_final_confirm_hours is null
        or group_min_check_hours >= group_final_confirm_hours
      )
    )
  );

-- 3. Weekly recurring schedule rules for group services
create table if not exists public.group_session_schedules (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.coach_services(id) on delete cascade,
  coach_id uuid not null references public.coach_profiles(user_id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time without time zone not null,
  timezone text not null default 'Europe/Madrid',
  horizon_weeks smallint not null default 8 check (horizon_weeks between 1 and 26),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists group_session_schedules_unique_active_idx
  on public.group_session_schedules (service_id, weekday, starts_at)
  where active = true;

create index if not exists group_session_schedules_coach_idx
  on public.group_session_schedules (coach_id, active);

-- 4. Concrete group session occurrences (own temporal slot exclusion per coach)
create table if not exists public.group_sessions (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.coach_services(id) on delete cascade,
  coach_id uuid not null references public.coach_profiles(user_id) on delete cascade,
  schedule_id uuid references public.group_session_schedules(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  min_participants integer not null check (min_participants between 2 and 100),
  max_participants integer not null check (max_participants between 2 and 100 and max_participants >= min_participants),
  price_cents integer not null check (price_cents > 0),
  min_check_at timestamptz not null,
  final_confirm_at timestamptz not null,
  status text not null default 'open' check (
    status in (
      'open',
      'awaiting_coach_decision',
      'confirmed',
      'confirmed_reduced',
      'completed',
      'cancelled_min_not_met',
      'cancelled_by_coach'
    )
  ),
  coach_decision text check (coach_decision is null or coach_decision in ('proceed_reduced', 'cancel')),
  coach_decided_at timestamptz,
  meeting_provider text not null default 'meet' check (meeting_provider in ('meet', 'zoom', 'custom')),
  video_url text,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint group_sessions_valid_interval check (ends_at > starts_at),
  constraint group_sessions_deadlines_check check (
    min_check_at <= final_confirm_at
    and final_confirm_at <= starts_at - interval '12 hours'
  ),
  constraint group_sessions_no_overlapping_slots
    exclude using gist (
      coach_id with =,
      tstzrange(starts_at, ends_at, '[)') with &&
    ) where (status in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced'))
);

create index if not exists group_sessions_service_starts_idx
  on public.group_sessions (service_id, starts_at)
  where status in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced');

create index if not exists group_sessions_coach_starts_idx
  on public.group_sessions (coach_id, starts_at);

create index if not exists group_sessions_status_deadlines_idx
  on public.group_sessions (status, min_check_at, final_confirm_at)
  where status in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced');

-- 5. Link bookings to group sessions, opt-in reduced capacity, and scope slot exclusion
alter table public.bookings
  add column if not exists group_session_id uuid references public.group_sessions(id) on delete set null,
  add column if not exists accept_reduced_group boolean not null default false;

create index if not exists bookings_group_session_status_idx
  on public.bookings (group_session_id, status)
  where group_session_id is not null;

create unique index if not exists bookings_one_active_seat_per_consumer_group_idx
  on public.bookings (group_session_id, consumer_id)
  where group_session_id is not null and status in ('pending_payment', 'confirmed', 'completed', 'disputed');

alter table public.bookings
  drop constraint if exists bookings_no_overlapping_slots;

alter table public.bookings
  add constraint bookings_no_overlapping_slots
    exclude using gist (
      coach_id with =,
      tstzrange(starts_at, ends_at, '[)') with &&
    ) where (group_session_id is null and status in ('pending_payment', 'confirmed'));

-- Cross-table overlap guard between individual bookings and group sessions
create or replace function private.guard_booking_group_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_session public.group_sessions%rowtype;
begin
  if new.status not in ('pending_payment', 'confirmed') then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.coach_id::text, 55));

  if new.group_session_id is null then
    if exists (
      select 1
      from public.group_sessions gs
      where gs.coach_id = new.coach_id
        and gs.status in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced')
        and tstzrange(gs.starts_at, gs.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
    ) then
      raise exception 'Ese horario coincide con una sesión grupal del entrenador' using errcode = '23P01';
    end if;
  else
    select * into parent_session
    from public.group_sessions
    where id = new.group_session_id;

    if not found then
      raise exception 'Sesión grupal no encontrada' using errcode = 'P0002';
    end if;
    if parent_session.coach_id <> new.coach_id
      or parent_session.service_id <> new.service_id
      or parent_session.starts_at <> new.starts_at
      or parent_session.ends_at <> new.ends_at then
      raise exception 'La reserva no coincide con los datos de la sesión grupal' using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists bookings_guard_group_overlap on public.bookings;
create trigger bookings_guard_group_overlap
  before insert or update of coach_id, service_id, group_session_id, starts_at, ends_at, status
  on public.bookings
  for each row
  execute function private.guard_booking_group_overlap();

create or replace function private.guard_group_session_booking_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status not in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced') then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.coach_id::text, 55));

  if exists (
    select 1
    from public.bookings b
    where b.coach_id = new.coach_id
      and b.group_session_id is null
      and b.status in ('pending_payment', 'confirmed')
      and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
  ) then
    raise exception 'Ese horario solapa con otra reserva individual del entrenador' using errcode = '23P01';
  end if;

  return new;
end;
$$;

drop trigger if exists group_sessions_guard_booking_overlap on public.group_sessions;
create trigger group_sessions_guard_booking_overlap
  before insert or update of coach_id, starts_at, ends_at, status
  on public.group_sessions
  for each row
  execute function private.guard_group_session_booking_overlap();

revoke all on function private.guard_booking_group_overlap() from public, anon, authenticated, service_role;
revoke all on function private.guard_group_session_booking_overlap() from public, anon, authenticated, service_role;

-- 6. Cancellation classification (protects coach reliability on min-not-met cancellations)
alter table public.cancellations
  add column if not exists cancellation_kind text not null default 'standard';

alter table public.cancellations
  drop constraint if exists cancellations_kind_check,
  add constraint cancellations_kind_check check (
    cancellation_kind in ('standard', 'group_min_not_met', 'group_coach_cancelled', 'group_reduced_opt_out')
  );

-- 7. Deferred transfer & Stripe cancellation cost tracking on payments
alter table public.payments
  add column if not exists settlement_mode text not null default 'destination',
  add column if not exists transfer_status text not null default 'immediate',
  add column if not exists stripe_transfer_id text,
  add column if not exists transferred_at timestamptz,
  add column if not exists stripe_processing_fee_cents integer not null default 0,
  add column if not exists stripe_fee_loss_cents integer not null default 0,
  add column if not exists refund_reason text;

alter table public.payments
  drop constraint if exists payments_settlement_mode_check,
  add constraint payments_settlement_mode_check check (settlement_mode in ('destination', 'separate_transfer'));

alter table public.payments
  drop constraint if exists payments_transfer_status_check,
  add constraint payments_transfer_status_check check (transfer_status in ('immediate', 'pending', 'transferred', 'cancelled', 'failed'));

alter table public.payments
  drop constraint if exists payments_stripe_processing_fee_check,
  add constraint payments_stripe_processing_fee_check check (stripe_processing_fee_cents >= 0);

alter table public.payments
  drop constraint if exists payments_stripe_fee_loss_check,
  add constraint payments_stripe_fee_loss_check check (stripe_fee_loss_cents >= 0);

create index if not exists payments_separate_transfer_pending_idx
  on public.payments (transfer_status, status)
  where settlement_mode = 'separate_transfer';

-- 8. Guard individual create_pending_booking against group services
create or replace function public.create_pending_booking(
  p_consumer_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_notes text default '',
  p_meeting_provider text default 'meet',
  p_platform_fee_percent numeric default 15
)
returns public.bookings
language plpgsql
set search_path = ''
as $$
declare
  selected_service public.coach_services%rowtype;
  selected_coach public.coach_profiles%rowtype;
  created_booking public.bookings%rowtype;
  calculated_end timestamptz;
begin
  if p_starts_at <= now() then
    raise exception 'La reserva debe ser futura' using errcode = '22023';
  end if;
  if p_meeting_provider not in ('meet', 'zoom', 'custom') then
    raise exception 'Proveedor de videollamada no válido' using errcode = '22023';
  end if;
  if p_platform_fee_percent < 0 or p_platform_fee_percent > 100 then
    raise exception 'Comisión de plataforma no válida' using errcode = '22023';
  end if;

  select *
  into selected_service
  from public.coach_services
  where id = p_service_id and active = true;

  if not found then
    raise exception 'Servicio no encontrado' using errcode = 'P0002';
  end if;

  if selected_service.service_format = 'group' then
    raise exception 'Este servicio es grupal: reserva una plaza sobre una sesión programada' using errcode = 'P0001';
  end if;

  select *
  into selected_coach
  from public.coach_profiles
  where user_id = selected_service.coach_id;

  if not found or selected_coach.verification_status <> 'verified' then
    raise exception 'El entrenador no está verificado' using errcode = 'P0001';
  end if;
  if selected_coach.stripe_account_id is null then
    raise exception 'El entrenador no ha completado Stripe Connect' using errcode = 'P0001';
  end if;

  calculated_end := p_starts_at + make_interval(mins => selected_service.duration_minutes);

  insert into public.bookings (
    consumer_id,
    coach_id,
    service_id,
    starts_at,
    ends_at,
    amount_cents,
    platform_fee_cents,
    notes,
    meeting_provider
  )
  values (
    p_consumer_id,
    selected_service.coach_id,
    selected_service.id,
    p_starts_at,
    calculated_end,
    selected_service.price_cents,
    round(selected_service.price_cents * p_platform_fee_percent / 100),
    left(coalesce(p_notes, ''), 500),
    p_meeting_provider
  )
  returning * into created_booking;

  return created_booking;
exception
  when exclusion_violation then
    raise exception 'Ese horario acaba de ocuparse' using errcode = '23P01';
end;
$$;

-- 9. Atomic RPC for reserving a single seat in a group session (FOR UPDATE capacity lock)
create or replace function public.create_group_seat_booking(
  p_consumer_id uuid,
  p_group_session_id uuid,
  p_accept_reduced_group boolean default false,
  p_notes text default '',
  p_meeting_provider text default 'meet',
  p_platform_fee_percent numeric default 15
)
returns public.bookings
language plpgsql
set search_path = ''
as $$
declare
  target_session public.group_sessions%rowtype;
  selected_service public.coach_services%rowtype;
  selected_coach public.coach_profiles%rowtype;
  active_seats integer := 0;
  created_booking public.bookings%rowtype;
begin
  if p_meeting_provider not in ('meet', 'zoom', 'custom') then
    raise exception 'Proveedor de videollamada no válido' using errcode = '22023';
  end if;
  if p_platform_fee_percent < 0 or p_platform_fee_percent > 100 then
    raise exception 'Comisión de plataforma no válida' using errcode = '22023';
  end if;

  select *
  into target_session
  from public.group_sessions
  where id = p_group_session_id
  for update;

  if not found then
    raise exception 'Sesión grupal no encontrada' using errcode = 'P0002';
  end if;

  if target_session.coach_id = p_consumer_id then
    raise exception 'No puedes reservar una plaza en tu propia sesión grupal' using errcode = 'P0001';
  end if;

  if target_session.starts_at <= now() then
    raise exception 'Esta sesión grupal ya ha comenzado' using errcode = 'P0001';
  end if;

  if target_session.status not in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced') then
    raise exception 'Esta sesión grupal ya no admite reservas' using errcode = 'P0001';
  end if;

  select *
  into selected_service
  from public.coach_services
  where id = target_session.service_id and active = true;

  if not found or selected_service.service_format <> 'group' then
    raise exception 'El servicio grupal ya no está disponible' using errcode = 'P0002';
  end if;

  select *
  into selected_coach
  from public.coach_profiles
  where user_id = target_session.coach_id;

  if not found or selected_coach.verification_status <> 'verified' then
    raise exception 'El entrenador no está verificado' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.bookings b
    where b.group_session_id = target_session.id
      and b.consumer_id = p_consumer_id
      and b.status in ('pending_payment', 'confirmed', 'completed', 'disputed')
  ) then
    raise exception 'Ya tienes una plaza reservada en esta sesión grupal' using errcode = '23505';
  end if;

  select count(*)::integer
  into active_seats
  from public.bookings b
  where b.group_session_id = target_session.id
    and b.status in ('pending_payment', 'confirmed');

  if active_seats >= target_session.max_participants then
    raise exception 'No quedan plazas disponibles en esta sesión grupal' using errcode = 'P0001';
  end if;

  insert into public.bookings (
    consumer_id,
    coach_id,
    service_id,
    group_session_id,
    accept_reduced_group,
    starts_at,
    ends_at,
    amount_cents,
    platform_fee_cents,
    notes,
    meeting_provider,
    video_url
  )
  values (
    p_consumer_id,
    target_session.coach_id,
    target_session.service_id,
    target_session.id,
    coalesce(p_accept_reduced_group, false),
    target_session.starts_at,
    target_session.ends_at,
    target_session.price_cents,
    round(target_session.price_cents * p_platform_fee_percent / 100),
    left(coalesce(p_notes, ''), 500),
    coalesce(target_session.meeting_provider, p_meeting_provider),
    target_session.video_url
  )
  returning * into created_booking;

  return created_booking;
exception
  when unique_violation then
    raise exception 'Ya tienes una plaza reservada en esta sesión grupal' using errcode = '23505';
end;
$$;

revoke all on function public.create_group_seat_booking(uuid, uuid, boolean, text, text, numeric) from public, anon, authenticated;
grant execute on function public.create_group_seat_booking(uuid, uuid, boolean, text, text, numeric) to service_role;

-- 10. Count 1 session per group_session_id for coach reliability & matching metrics,
--     and exclude min-not-met group cancellations from coach reliability penalties.
create or replace function private.refresh_reliability()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.reputation_summaries(
    profile_id, role, reliability_percent, completed_sessions, late_cancellations, no_shows, updated_at
  )
  select cp.user_id, 'coach'::public.user_role,
    case when stats.completed + stats.late_cancelled + stats.no_show = 0 then null
      else round(100.0 * stats.completed / (stats.completed + stats.late_cancelled + stats.no_show), 2) end,
    stats.completed, stats.late_cancelled, stats.no_show, now()
  from public.coach_profiles cp
  cross join lateral (
    select
      count(distinct coalesce(b.group_session_id, b.id)) filter (
        where b.status = 'completed' and b.outcome_status in ('attended', 'attended_with_issues', 'assumed_attended')
      )::integer as completed,
      count(distinct coalesce(b.group_session_id, b.id)) filter (
        where b.outcome_status = 'coach_no_show'
      )::integer as no_show,
      count(distinct coalesce(b.group_session_id, b.id)) filter (
        where c.cancelled_by = cp.user_id
          and c.created_at > b.starts_at - interval '24 hours'
          and coalesce(c.cancellation_kind, 'standard') not in ('group_min_not_met', 'group_reduced_opt_out')
      )::integer as late_cancelled
    from public.bookings b
    left join public.cancellations c on c.booking_id = b.id
    where b.coach_id = cp.user_id and b.starts_at >= now() - interval '12 months'
  ) stats
  on conflict (profile_id) do update set
    role = excluded.role,
    reliability_percent = excluded.reliability_percent,
    completed_sessions = excluded.completed_sessions,
    late_cancellations = excluded.late_cancellations,
    no_shows = excluded.no_shows,
    updated_at = now();

  insert into public.reputation_summaries(
    profile_id, role, reliability_percent, completed_sessions, late_cancellations, no_shows, updated_at
  )
  select p.id, 'consumer'::public.user_role,
    case when stats.completed + stats.no_show = 0 then null
      else round(100.0 * stats.completed / (stats.completed + stats.no_show), 2) end,
    stats.completed, 0, stats.no_show, now()
  from public.profiles p
  cross join lateral (
    select
      count(*) filter (where b.status = 'completed' and b.outcome_status in ('attended', 'attended_with_issues', 'assumed_attended'))::integer as completed,
      count(*) filter (where b.outcome_status = 'client_no_show')::integer as no_show
    from public.bookings b
    where b.consumer_id = p.id and b.starts_at >= now() - interval '12 months'
  ) stats
  where p.role = 'consumer'
  on conflict (profile_id) do update set
    role = excluded.role,
    reliability_percent = excluded.reliability_percent,
    completed_sessions = excluded.completed_sessions,
    late_cancellations = excluded.late_cancellations,
    no_shows = excluded.no_shows,
    updated_at = now();
end;
$$;

create or replace view public.matching_coach_metrics
with (security_invoker = true) as
select
  cp.user_id as coach_id,
  cp.first_verified_at,
  coalesce((
    select count(*)::integer
    from (
      select distinct coalesce(b.group_session_id, b.id) as session_key
      from public.bookings b
      where b.coach_id = cp.user_id
        and b.status = 'completed'::public.booking_status
        and b.outcome_status in ('attended', 'attended_with_issues', 'assumed_attended')
      limit 1000
    ) attended
  ), 0) as completed_sessions,
  rs.reliability_percent,
  rs.median_response_minutes
from public.coach_profiles cp
left join public.reputation_summaries rs on rs.profile_id = cp.user_id
where cp.verification_status = 'verified'::public.verification_status;

-- 11. Mark past confirmed group sessions as completed during training lifecycle
create or replace function public.advance_training_lifecycle()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  completed_count integer := 0;
  completed_groups_count integer := 0;
  finalized_count integer := 0;
  revealed_count integer := 0;
  expired_count integer := 0;
begin
  with changed as (
    update public.bookings
    set status = 'completed', completed_at = coalesce(completed_at, ends_at),
        outcome_status = coalesce(outcome_status, 'assumed_attended'),
        outcome_window_ends_at = coalesce(outcome_window_ends_at, ends_at + interval '48 hours'),
        updated_at = now()
    where status = 'confirmed' and ends_at <= now()
    returning id
  ) select count(*) into completed_count from changed;

  with changed_groups as (
    update public.group_sessions
    set status = 'completed', updated_at = now()
    where status in ('confirmed', 'confirmed_reduced') and ends_at <= now()
    returning id
  ) select count(*) into completed_groups_count from changed_groups;

  with changed as (
    update public.bookings b
    set outcome_status = reports.only_outcome,
        outcome_finalized_at = now(), updated_at = now()
    from (
      select booking_id, count(*) as report_count, min(outcome) as only_outcome,
        bool_and(outcome = first_value) as reports_agree
      from (
        select booking_id, outcome, first_value(outcome) over (partition by booking_id order by created_at) as first_value
        from public.session_reports
      ) report_rows
      group by booking_id
    ) reports
    where b.id = reports.booking_id and b.status = 'completed' and b.outcome_finalized_at is null
      and ((reports.report_count = 2 and reports.reports_agree)
        or (reports.report_count = 1 and exists (
          select 1 from public.session_reports sr where sr.booking_id = b.id and sr.response_due_at <= now()
        )))
    returning b.id
  ) select count(*) into finalized_count from changed;

  with defaults as (
    update public.bookings
    set outcome_status = 'attended', outcome_finalized_at = now(), updated_at = now()
    where status = 'completed' and outcome_finalized_at is null and outcome_window_ends_at <= now()
      and not exists (select 1 from public.session_reports sr where sr.booking_id = bookings.id)
    returning id
  ) select finalized_count + count(*) into finalized_count from defaults;

  update public.bookings b set outcome_status = 'disputed', status = 'disputed', updated_at = now()
  where b.status = 'completed' and b.outcome_finalized_at is null
    and exists (
      select 1 from public.session_reports a join public.session_reports c
        on c.booking_id = a.booking_id and c.author_id <> a.author_id and c.outcome <> a.outcome
      where a.booking_id = b.id
    );

  with changed as (
    update public.reviews r set revealed_at = now(), updated_at = now()
    where revealed_at is null and (
      reveal_after <= now() or (
        select count(*) from public.reviews pair where pair.booking_id = r.booking_id
      ) >= 2
    )
    returning subject_id
  ) select count(*) into revealed_count from changed;

  with expired as (
    update public.booking_requests set status = 'expired'
    where status = 'awaiting_coach' and expires_at <= now()
    returning id
  ) select count(*) into expired_count from expired;

  insert into public.lifecycle_jobs(kind, entity_id, payload)
  select 'cancel_authorization', coalesce(br.package_id, br.booking_id), jsonb_build_object('request_id', br.id)
  from public.booking_requests br
  where br.status = 'expired'
  on conflict (kind, entity_id) do nothing;

  perform private.refresh_reliability();

  return jsonb_build_object(
    'completed', completed_count,
    'completed_groups', completed_groups_count,
    'finalized', finalized_count,
    'revealed', revealed_count,
    'expired_requests', expired_count
  );
end;
$$;

-- 12. RLS and grants (all mutations go through FastAPI service_role)
alter table public.group_session_settings enable row level security;
alter table public.group_session_schedules enable row level security;
alter table public.group_sessions enable row level security;

drop policy if exists "group_session_settings_public_read" on public.group_session_settings;
create policy "group_session_settings_public_read"
  on public.group_session_settings
  for select
  to anon, authenticated
  using (true);

drop policy if exists "group_session_schedules_read_own_or_public" on public.group_session_schedules;
create policy "group_session_schedules_read_own_or_public"
  on public.group_session_schedules
  for select
  to anon, authenticated
  using (
    active = true
    and exists (
      select 1 from public.coach_profiles cp
      where cp.user_id = group_session_schedules.coach_id
        and cp.verification_status = 'verified'
    )
    or (select auth.uid()) = coach_id
  );

drop policy if exists "group_sessions_read_own_enrolled_or_public" on public.group_sessions;
create policy "group_sessions_read_own_enrolled_or_public"
  on public.group_sessions
  for select
  to anon, authenticated
  using (
    (
      status in ('open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced')
      and exists (
        select 1 from public.coach_profiles cp
        where cp.user_id = group_sessions.coach_id
          and cp.verification_status = 'verified'
      )
    )
    or (select auth.uid()) = coach_id
    or exists (
      select 1 from public.bookings b
      where b.group_session_id = group_sessions.id
        and b.consumer_id = (select auth.uid())
    )
  );

-- Never expose group video_url directly to anon/authenticated via PostgREST;
-- FastAPI exposes video_url only to the coach and confirmed attendees.
revoke all on public.group_sessions from anon, authenticated;

grant select on public.group_session_settings, public.group_session_schedules to anon, authenticated;
grant select (
  id, service_id, coach_id, schedule_id, starts_at, ends_at,
  min_participants, max_participants, price_cents, min_check_at, final_confirm_at,
  status, coach_decision, coach_decided_at, meeting_provider, notes, created_at, updated_at
) on public.group_sessions to anon, authenticated;
grant all on public.group_session_settings, public.group_session_schedules, public.group_sessions to service_role;
