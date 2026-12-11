alter table public.matching_settings
  add column prior_rating numeric not null default 4.2 check (prior_rating between 1 and 5),
  add column prior_reviews integer not null default 8 check (prior_reviews between 1 and 100),
  add column missing_reliability_percent numeric not null default 50 check (missing_reliability_percent between 0 and 100),
  add column missing_response_percent numeric not null default 50 check (missing_response_percent between 0 and 100);

create or replace function public.update_matching_settings(actor_id uuid, config jsonb)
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
    'prior_rating', next_settings.prior_rating,
    'prior_reviews', next_settings.prior_reviews,
    'missing_reliability_percent', next_settings.missing_reliability_percent,
    'missing_response_percent', next_settings.missing_response_percent,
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
      prior_rating = next_settings.prior_rating,
      prior_reviews = next_settings.prior_reviews,
      missing_reliability_percent = next_settings.missing_reliability_percent,
      missing_response_percent = next_settings.missing_response_percent,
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

