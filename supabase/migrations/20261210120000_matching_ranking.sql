alter table public.matching_settings
  add column fit_weight smallint not null default 65 check (fit_weight between 51 and 100),
  add column quality_weight smallint not null default 18 check (quality_weight between 0 and 49),
  add column reliability_weight smallint not null default 12 check (reliability_weight between 0 and 49),
  add column response_weight smallint not null default 5 check (response_weight between 0 and 49),
  add column boost_points numeric not null default 2 check (boost_points between 0 and 10),
  add column boost_days smallint not null default 60 check (boost_days between 1 and 365),
  add column boost_sessions smallint not null default 10 check (boost_sessions between 1 and 1000),
  add column rotation_margin numeric not null default 0.5 check (rotation_margin between 0 and 5),
  add constraint matching_ranking_weights_sum check (
    fit_weight + quality_weight + reliability_weight + response_weight = 100
  );

create function public.update_matching_settings(actor_id uuid, config jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  previous public.matching_settings;
  next_settings public.matching_settings;
  before_config jsonb;
  after_config jsonb;
begin
  select * into strict previous from public.matching_settings where id = 1 for update;
  next_settings := jsonb_populate_record(previous, config);
  before_config := to_jsonb(previous) - array[
    'id', 'updated_at', 'specialty_weight', 'goal_weight', 'mode_weight', 'availability_weight', 'reputation_weight'
  ];
  after_config := jsonb_build_object(
    'fit_weight', next_settings.fit_weight,
    'quality_weight', next_settings.quality_weight,
    'reliability_weight', next_settings.reliability_weight,
    'response_weight', next_settings.response_weight,
    'boost_points', next_settings.boost_points,
    'boost_days', next_settings.boost_days,
    'boost_sessions', next_settings.boost_sessions,
    'rotation_margin', next_settings.rotation_margin
  );

  if before_config = after_config then
    return before_config;
  end if;

  update public.matching_settings
  set fit_weight = next_settings.fit_weight,
      quality_weight = next_settings.quality_weight,
      reliability_weight = next_settings.reliability_weight,
      response_weight = next_settings.response_weight,
      boost_points = next_settings.boost_points,
      boost_days = next_settings.boost_days,
      boost_sessions = next_settings.boost_sessions,
      rotation_margin = next_settings.rotation_margin,
      updated_at = clock_timestamp()
  where id = 1;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    actor_id, 'matching.settings.updated', 'matching_settings', '1',
    jsonb_build_object('before', before_config, 'after', after_config)
  );
  return after_config;
end;
$$;

revoke all on function public.update_matching_settings(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_matching_settings(uuid, jsonb) to service_role;

alter table public.coach_profiles add column first_verified_at timestamptz;

-- Historical profile edit times are not verification dates.
with recorded_verifications as (
  select al.entity_id as coach_id, al.created_at as verified_at
  from public.audit_logs al
  where al.action = 'coach.verification.updated' and al.entity_type = 'coach_profile'
    and al.metadata->>'status' = 'verified'
  union all
  select cd.coach_id::text, cd.reviewed_at
  from public.credential_documents cd
  where cd.status = 'approved' and cd.reviewed_at is not null
), first_verifications as (
  select coach_id, min(verified_at) as verified_at from recorded_verifications group by coach_id
)
update public.coach_profiles cp
set first_verified_at = fv.verified_at
from first_verifications fv
where cp.user_id::text = fv.coach_id;

create function private.record_first_coach_verification()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.first_verified_at := old.first_verified_at;
    if old.verification_status = 'verified' then
      return new;
    end if;
  else
    new.first_verified_at := null;
  end if;
  if new.verification_status = 'verified' and new.first_verified_at is null then
    new.first_verified_at := now();
  end if;
  return new;
end;
$$;

create trigger coach_profiles_record_first_verification
before insert or update of verification_status, first_verified_at on public.coach_profiles
for each row execute function private.record_first_coach_verification();

create index bookings_attended_by_coach_idx on public.bookings (coach_id)
where status = 'completed' and outcome_status in ('attended', 'attended_with_issues', 'assumed_attended');

create view public.matching_coach_metrics with (security_invoker = true) as
select cp.user_id as coach_id, cp.first_verified_at,
  coalesce((
    select count(*)::integer from (
      select 1 from public.bookings b
      where b.coach_id = cp.user_id and b.status = 'completed'
        and b.outcome_status in ('attended', 'attended_with_issues', 'assumed_attended')
      limit 1000 -- The largest configurable boost threshold.
    ) attended
  ), 0) as completed_sessions,
  rs.reliability_percent, rs.median_response_minutes
from public.coach_profiles cp
left join public.reputation_summaries rs on rs.profile_id = cp.user_id
where cp.verification_status = 'verified';

revoke all on public.matching_coach_metrics from public, anon, authenticated;
grant select on public.matching_coach_metrics to service_role;

create function public.matching_metrics_for_coach(coach public.coach_profiles)
returns setof public.matching_coach_metrics rows 1
language sql stable security invoker set search_path = ''
as $$
  select m.* from public.matching_coach_metrics m where m.coach_id = coach.user_id;
$$;

revoke all on function public.matching_metrics_for_coach(public.coach_profiles) from public, anon, authenticated;
grant execute on function public.matching_metrics_for_coach(public.coach_profiles) to service_role;
