-- Bilateral session dispute thread (48h negotiation window), mutual agreement proposals,
-- and richer admin dispute resolution tracking.

alter table public.bookings
  add column if not exists dispute_opened_at timestamptz,
  add column if not exists dispute_deadline_at timestamptz,
  add column if not exists dispute_ruling text,
  add column if not exists dispute_resolution_type text,
  add column if not exists dispute_resolution_note text,
  add column if not exists dispute_resolved_by uuid references public.profiles(id) on delete set null,
  add column if not exists dispute_resolved_at timestamptz;

update public.bookings
set
  dispute_opened_at = coalesce(dispute_opened_at, updated_at, now()),
  dispute_deadline_at = coalesce(dispute_deadline_at, coalesce(updated_at, now()) + interval '48 hours')
where status = 'disputed'
  and (dispute_opened_at is null or dispute_deadline_at is null);

create table if not exists public.dispute_messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists dispute_messages_booking_idx
  on public.dispute_messages (booking_id, created_at asc);

create table if not exists public.dispute_agreements (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  proposed_by uuid not null references public.profiles(id) on delete cascade,
  agreement_type text not null check (
    agreement_type in ('free_makeup_session', 'full_refund', 'partial_refund_50', 'keep_completed')
  ),
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'superseded')),
  responded_by uuid references public.profiles(id) on delete set null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dispute_agreements_booking_idx
  on public.dispute_agreements (booking_id, created_at desc);

alter table public.dispute_messages enable row level security;
alter table public.dispute_agreements enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'dispute_messages' and policyname = 'dispute_messages participants read'
  ) then
    create policy "dispute_messages participants read"
      on public.dispute_messages
      for select
      to authenticated
      using (
        exists (
          select 1 from public.bookings b
          where b.id = dispute_messages.booking_id
            and (b.consumer_id = auth.uid() or b.coach_id = auth.uid())
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'dispute_agreements' and policyname = 'dispute_agreements participants read'
  ) then
    create policy "dispute_agreements participants read"
      on public.dispute_agreements
      for select
      to authenticated
      using (
        exists (
          select 1 from public.bookings b
          where b.id = dispute_agreements.booking_id
            and (b.consumer_id = auth.uid() or b.coach_id = auth.uid())
        )
      );
  end if;
end $$;

grant select on public.dispute_messages, public.dispute_agreements to authenticated;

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

  update public.bookings b
  set
    outcome_status = 'disputed',
    status = 'disputed',
    dispute_opened_at = coalesce(b.dispute_opened_at, now()),
    dispute_deadline_at = coalesce(b.dispute_deadline_at, now() + interval '48 hours'),
    updated_at = now()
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

revoke all on function public.advance_training_lifecycle() from public, anon, authenticated;
grant execute on function public.advance_training_lifecycle() to service_role;
