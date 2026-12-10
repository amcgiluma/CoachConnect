create or replace function public.advance_training_lifecycle()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  completed_count integer := 0;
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

  return jsonb_build_object('completed', completed_count, 'finalized', finalized_count,
    'revealed', revealed_count, 'expired_requests', expired_count);
end;
$$;

revoke all on function public.advance_training_lifecycle() from public, anon, authenticated;
grant execute on function public.advance_training_lifecycle() to service_role;
