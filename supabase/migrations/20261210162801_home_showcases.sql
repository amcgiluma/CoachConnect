create table public.showcase_settings (
  id smallint primary key check (id = 1),
  featured_count smallint not null default 3 check (featured_count between 0 and 12),
  rising_count smallint not null default 3 check (rising_count between 0 and 12),
  rotation_days smallint not null default 7 check (rotation_days between 1 and 90),
  exposure_days smallint not null default 28 check (exposure_days between 1 and 365),
  relevance_percent smallint not null default 55 check (relevance_percent between 0 and 100),
  broaden boolean not null default true
);
insert into public.showcase_settings (id) values (1);

create table public.showcase_placements (
  session_key uuid not null,
  kind text not null check (kind in ('featured','rising')),
  coach_id uuid not null references public.coach_profiles(user_id) on delete cascade,
  position integer not null,
  impression_at timestamptz,
  profile_at timestamptz,
  primary key (session_key, kind, coach_id)
);
create index showcase_exposure_idx on public.showcase_placements(kind, coach_id, impression_at)
  where impression_at is not null;

alter table public.payments add column showcase_session uuid, add column showcase_kind text
  check (showcase_kind in ('featured','rising'));
alter table public.showcase_settings enable row level security;
alter table public.showcase_placements enable row level security;
revoke all on public.showcase_settings, public.showcase_placements from public, anon, authenticated;
grant select, update on public.showcase_settings to service_role;
grant select, insert, update on public.showcase_placements to service_role;

-- Freeze each tab's selection while rechecking verification, sanctions and services on every read.
create function public.home_showcases(p_session uuid, p_city text, p_category text, p_skip_services uuid[], p_skip_coaches uuid[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  cfg public.showcase_settings;
  answer jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_session::text, 42));
  select * into strict cfg from public.showcase_settings where id = 1;
  with candidates as (
    select cp.user_id as coach_id, k.kind, p.display_name as name, p.avatar_url, cp.city, cp.stripe_account_id,
      svc.offer_type, svc.flexible_plan, svc.package_size, svc.id as service_id, svc.name as service_name, svc.mode, svc.discipline, svc.icon_key,
      svc.relevance, old.position as previous_position,
      coalesce(exposure.views,0) as views, exposure.last_seen,
      md5(cp.user_id::text || k.kind || p_session::text ||
        floor((current_date - date '2024-01-01')::numeric / cfg.rotation_days)::text) as tie
    from public.coach_profiles cp
    join public.profiles p on p.id = cp.user_id
    join public.coach_recognition_states rs on rs.coach_id = cp.user_id
    cross join public.coach_recognition_settings recognition
    cross join (values ('featured'),('rising')) k(kind)
    cross join lateral (
      select s.id, s.name, s.mode, s.offer_type, s.package_size, (s.offer_type = 'recurring_plan' and s.recurring_schedule_mode = 'flexible') as flexible_plan, coalesce(parent.slug,c.slug) as discipline, c.icon_key,
        ((case when p_category <> '' and p_category in (c.slug,parent.slug) then 2 else 0 end)
         + (case when p_city = '' then 0 when lower(cp.city) = lower(p_city) and s.mode <> 'online'
             then 2 when s.mode <> 'presencial' then 1 else 0 end)) as relevance
      from public.coach_services s
      join public.categories c on c.id = s.category_id and c.active
      left join public.categories parent on parent.id = c.parent_id
      where s.coach_id = cp.user_id and not (s.id = any(p_skip_services)) and s.active and coalesce(parent.active,true)
      order by relevance desc, s.id limit 1
    ) svc
    left join public.showcase_placements old on old.session_key = p_session and old.kind = k.kind and old.coach_id = cp.user_id
    left join lateral (
      select count(*) as views, max(e.impression_at) as last_seen from public.showcase_placements e
      where e.kind = k.kind and e.coach_id = cp.user_id
        and e.impression_at >= current_date - cfg.exposure_days
    ) exposure on true
    where not (cp.user_id = any(p_skip_coaches)) and cp.verification_status = 'verified' and nullif(cp.stripe_account_id,'') is not null
      and (cfg.broaden or (p_category = '' and p_city = '') or svc.relevance > 0)
      and not exists (select 1 from public.moderation_sanctions m where m.user_id = cp.user_id
        and m.kind in ('account','training') and m.revoked_at is null and now() between m.starts_at and m.expires_at)
      and rs.last_evaluated_at >= current_date - recognition.evaluation_window_days
      and ((k.kind = 'featured' and rs.tier in ('destacado_s','destacado_ss','destacado_sss')
             and (rs.grace_ends_at is null or rs.grace_ends_at > now()))
        or (k.kind = 'rising' and rs.rising_star_active
            and rs.verified_since >= current_date - recognition.rising_star_window_days
            and rs.completed_sessions_total <= recognition.rising_star_max_sessions))
  ), scored as (
    select *, relevance / 4.0 * cfg.relevance_percent +
      (100 - cfg.relevance_percent) / (1.0 + views) as score from candidates
  ), diverse as (
    select *, row_number() over (partition by kind,discipline order by score desc,last_seen nulls first,tie) as discipline_rank,
      row_number() over (partition by kind,lower(city) order by score desc,last_seen nulls first,tie) as city_rank
    from scored
  ), ranked as (
    select *, row_number() over (partition by kind order by previous_position nulls last,
      score - (discipline_rank + city_rank - 2) * 8 desc,last_seen nulls first,tie) as slot from diverse
  ), chosen as (
    select * from ranked where slot <= case kind when 'featured' then cfg.featured_count else cfg.rising_count end
  ), remember as (
    insert into public.showcase_placements(session_key,kind,coach_id,position)
    select p_session,kind,coach_id,slot from chosen on conflict do nothing
  )
  select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object(
    'kind',kind,'coach_id',coach_id,'name',name,'avatar_url',avatar_url,'city',city,
    'stripe_account_id',stripe_account_id,'offer_type',offer_type,'flexible_plan',flexible_plan,'package_size',package_size,
    'service_id',service_id,'service_name',service_name,'mode',mode,'discipline',discipline,'icon_key',icon_key)
    order by kind,slot),'[]'::jsonb)) into answer from chosen;
  return answer;
end;
$$;
revoke all on function public.home_showcases(uuid,text,text,uuid[],uuid[]) from public, anon, authenticated;
grant execute on function public.home_showcases(uuid,text,text,uuid[],uuid[]) to service_role;

create view public.showcase_metrics with (security_invoker = true) as
select kind, count(impression_at) as impressions, count(profile_at) as visits,
  (select count(*) from public.payments p where p.showcase_kind = s.kind and p.status = 'paid') as bookings
from public.showcase_placements s group by kind;
revoke all on public.showcase_metrics from public, anon, authenticated;
grant select on public.showcase_metrics to service_role;

alter table public.showcase_settings add column updated_by uuid references public.profiles(id);
create function private.audit_pilot_settings() returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(new.updated_by,tg_table_name || '.updated',tg_table_name,'1',
    jsonb_build_object('before',to_jsonb(old)-'updated_by','after',to_jsonb(new)-'updated_by'));
  return new;
end;
$$;
create trigger audit_showcase_settings after update on public.showcase_settings for each row execute function private.audit_pilot_settings();
