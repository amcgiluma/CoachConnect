-- Coach recognition progression (Verificado -> Destacado S / SS / SSS),
-- configurable thresholds and fees, 30-day grace notices, manual distinctions
-- (such as Pionero), and payment savings tracking.

create table if not exists public.coach_recognition_settings (
  id smallint primary key default 1 check (id = 1),
  base_fee_bps integer not null default 1500 check (base_fee_bps between 100 and 5000),
  destacado_s_fee_bps integer not null default 1300 check (destacado_s_fee_bps between 100 and 5000),
  destacado_ss_fee_bps integer not null default 1200 check (destacado_ss_fee_bps between 100 and 5000),
  destacado_sss_fee_bps integer not null default 1000 check (destacado_sss_fee_bps between 100 and 5000),
  min_fee_floor_bps integer not null default 800 check (min_fee_floor_bps between 100 and 5000),
  evaluation_window_days integer not null default 90 check (evaluation_window_days between 30 and 365),
  grace_period_days integer not null default 30 check (grace_period_days between 7 and 90),
  ss_consecutive_months integer not null default 3 check (ss_consecutive_months between 2 and 24),
  sss_consecutive_months integer not null default 6 check (sss_consecutive_months between 3 and 36),
  min_sessions_90d integer not null default 8 check (min_sessions_90d between 1 and 200),
  min_rating_90d numeric(3,2) not null default 4.70 check (min_rating_90d between 3.00 and 5.00),
  min_unique_reviewers_90d integer not null default 3 check (min_unique_reviewers_90d between 1 and 100),
  min_reliability_percent numeric(5,2) not null default 95.00 check (min_reliability_percent between 50.00 and 100.00),
  max_median_response_minutes integer not null default 240 check (max_median_response_minutes between 15 and 2880),
  rising_star_window_days integer not null default 60 check (rising_star_window_days between 14 and 180),
  rising_star_max_sessions integer not null default 10 check (rising_star_max_sessions between 2 and 50),
  rising_star_min_good_sessions integer not null default 2 check (rising_star_min_good_sessions between 1 and 10),
  rising_star_min_rating numeric(3,2) not null default 4.50 check (rising_star_min_rating between 3.00 and 5.00),
  featured_badge_icon text not null default 'award' check (featured_badge_icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(featured_badge_icon) <= 64),
  rising_star_icon text not null default 'sprout' check (rising_star_icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(rising_star_icon) <= 64),
  pioneer_icon text not null default 'compass' check (pioneer_icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(pioneer_icon) <= 64),
  rank_s_icon text not null default 'rank-s' check (rank_s_icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(rank_s_icon) <= 64),
  rank_ss_icon text not null default 'rank-ss' check (rank_ss_icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(rank_ss_icon) <= 64),
  rank_sss_icon text not null default 'rank-sss' check (rank_sss_icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(rank_sss_icon) <= 64),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  check (
    min_fee_floor_bps <= destacado_sss_fee_bps
    and destacado_sss_fee_bps <= destacado_ss_fee_bps
    and destacado_ss_fee_bps <= destacado_s_fee_bps
    and destacado_s_fee_bps <= base_fee_bps
  ),
  check (sss_consecutive_months > ss_consecutive_months),
  check (rising_star_min_good_sessions <= rising_star_max_sessions)
);

insert into public.coach_recognition_settings (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.coach_recognition_states (
  coach_id uuid primary key references public.coach_profiles(user_id) on delete cascade,
  tier text not null default 'verified' check (tier in ('verified', 'destacado_s', 'destacado_ss', 'destacado_sss')),
  consecutive_months integer not null default 0 check (consecutive_months >= 0),
  effective_fee_bps integer not null default 1500 check (effective_fee_bps between 100 and 5000),
  grace_started_at timestamptz,
  grace_ends_at timestamptz,
  grace_reasons jsonb not null default '[]'::jsonb,
  rising_star_active boolean not null default false,
  verified_since timestamptz,
  last_evaluated_at timestamptz,
  next_review_at timestamptz,
  revoked_by_sanction_at timestamptz,
  sessions_90d integer not null default 0 check (sessions_90d >= 0),
  rating_90d numeric(3,2),
  unique_reviewers_90d integer not null default 0 check (unique_reviewers_90d >= 0),
  reliability_90d numeric(5,2),
  median_response_minutes_90d integer,
  repeat_clients_90d integer not null default 0 check (repeat_clients_90d >= 0),
  unique_clients_90d integer not null default 0 check (unique_clients_90d >= 0),
  repeat_rate_90d numeric(5,2),
  completed_sessions_total integer not null default 0 check (completed_sessions_total >= 0),
  lifetime_fee_savings_cents integer not null default 0 check (lifetime_fee_savings_cents >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.coach_distinctions (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.coach_profiles(user_id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(code) <= 48),
  label text not null check (char_length(btrim(label)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  icon_key text not null default 'compass' check (icon_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(icon_key) <= 64),
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null
);

create unique index if not exists coach_distinctions_active_code_idx
  on public.coach_distinctions(coach_id, code)
  where revoked_at is null;
create index if not exists coach_distinctions_coach_idx
  on public.coach_distinctions(coach_id, granted_at desc);

create table if not exists public.coach_recognition_events (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.coach_profiles(user_id) on delete cascade,
  event_type text not null check (event_type in (
    'promoted', 'maintained', 'grace_started', 'grace_recovered',
    'demoted', 'sanction_revoked', 'recalculated'
  )),
  previous_tier text not null check (previous_tier in ('verified', 'destacado_s', 'destacado_ss', 'destacado_sss')),
  new_tier text not null check (new_tier in ('verified', 'destacado_s', 'destacado_ss', 'destacado_sss')),
  reason text not null default '' check (char_length(reason) <= 500),
  metrics_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists coach_recognition_events_coach_idx
  on public.coach_recognition_events(coach_id, created_at desc);
create index if not exists coach_recognition_states_tier_idx
  on public.coach_recognition_states(tier, next_review_at);

alter table public.payments
  add column if not exists coach_recognition_tier text not null default 'verified',
  add column if not exists base_platform_fee_rate_bps integer not null default 1500,
  add column if not exists coach_fee_savings_cents integer not null default 0,
  add column if not exists fee_funding_source text not null default 'standard';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'payments_coach_recognition_tier_check') then
    alter table public.payments add constraint payments_coach_recognition_tier_check
      check (coach_recognition_tier in ('verified', 'destacado_s', 'destacado_ss', 'destacado_sss'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'payments_base_fee_rate_bps_check') then
    alter table public.payments add constraint payments_base_fee_rate_bps_check
      check (base_platform_fee_rate_bps between 0 and 10000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'payments_coach_fee_savings_cents_check') then
    alter table public.payments add constraint payments_coach_fee_savings_cents_check
      check (coach_fee_savings_cents >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'payments_fee_funding_source_check') then
    alter table public.payments add constraint payments_fee_funding_source_check
      check (fee_funding_source in ('standard', 'coach_recognition', 'client_reward'));
  end if;
end $$;

-- Seed baseline recognition state rows for existing coaches.
insert into public.coach_recognition_states (coach_id, verified_since)
select cp.user_id, case when cp.verification_status = 'verified' then cp.updated_at else null end
from public.coach_profiles cp
on conflict (coach_id) do nothing;

-- RLS defense in depth. Subranks (S / SS / SSS) remain private to the coach and admins.
alter table public.coach_recognition_settings enable row level security;
alter table public.coach_recognition_states enable row level security;
alter table public.coach_distinctions enable row level security;
alter table public.coach_recognition_events enable row level security;

drop policy if exists "recognition settings readable" on public.coach_recognition_settings;
create policy "recognition settings readable" on public.coach_recognition_settings
  for select to anon, authenticated using (true);

drop policy if exists "recognition state own or admin read" on public.coach_recognition_states;
create policy "recognition state own or admin read" on public.coach_recognition_states
  for select to authenticated
  using (
    coach_id = (select auth.uid())
    or exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
  );

drop policy if exists "active distinctions public read" on public.coach_distinctions;
create policy "active distinctions public read" on public.coach_distinctions
  for select to anon, authenticated
  using (
    revoked_at is null
    or coach_id = (select auth.uid())
    or exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
  );

drop policy if exists "recognition events own or admin read" on public.coach_recognition_events;
create policy "recognition events own or admin read" on public.coach_recognition_events
  for select to authenticated
  using (
    coach_id = (select auth.uid())
    or exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
  );

revoke all on public.coach_recognition_settings, public.coach_recognition_states,
  public.coach_distinctions, public.coach_recognition_events from public, anon, authenticated;

grant select on public.coach_recognition_settings, public.coach_distinctions to anon, authenticated;
grant select on public.coach_recognition_states, public.coach_recognition_events to authenticated;
grant select, insert, update, delete on public.coach_recognition_settings, public.coach_recognition_states,
  public.coach_distinctions, public.coach_recognition_events to service_role;

notify pgrst, 'reload schema';
