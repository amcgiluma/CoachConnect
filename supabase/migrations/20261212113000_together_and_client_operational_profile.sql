-- COA-59 (client operational profile access control) & COA-51 (CoachConnect Together)
-- Independent tables, strict RLS policies, and database-level access guards.

create table if not exists public.together_friend_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint together_friend_codes_format check (code ~ '^AMIGO-[A-Z0-9]{4,16}$')
);

create table if not exists public.together_privacy_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  share_sessions boolean not null default true,
  share_hours boolean not null default true,
  share_disciplines boolean not null default true,
  share_consistency boolean not null default true,
  share_achievements boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.together_friendships (
  id uuid primary key default gen_random_uuid(),
  user_low_id uuid not null references public.profiles(id) on delete cascade,
  user_high_id uuid not null references public.profiles(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'revoked')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint together_friendships_distinct check (user_low_id < user_high_id),
  constraint together_friendships_requester_member check (requester_id in (user_low_id, user_high_id)),
  constraint together_friendships_pair_unique unique (user_low_id, user_high_id)
);

create index if not exists idx_together_friendships_low_status
  on public.together_friendships (user_low_id, status);
create index if not exists idx_together_friendships_high_status
  on public.together_friendships (user_high_id, status);
create index if not exists idx_together_friendships_requester
  on public.together_friendships (requester_id);

create table if not exists public.together_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_together_groups_created_by
  on public.together_groups (created_by);

create table if not exists public.together_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.together_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid references public.profiles(id) on delete set null,
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null default 'invited' check (status in ('invited', 'active', 'declined', 'left', 'removed')),
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint together_group_members_unique unique (group_id, user_id)
);

create index if not exists idx_together_group_members_user_status
  on public.together_group_members (user_id, status);
create index if not exists idx_together_group_members_group_status
  on public.together_group_members (group_id, status);
create index if not exists idx_together_group_members_invited_by
  on public.together_group_members (invited_by);

create table if not exists public.together_challenges (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.together_groups(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 80),
  mode text not null check (mode in ('team', 'individual')),
  metric text not null check (metric in ('sessions', 'hours', 'streak_weeks')),
  target_value numeric(8, 1) not null check (target_value > 0),
  start_date date not null,
  end_date date not null,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint together_challenges_date_range check (end_date >= start_date and (end_date - start_date) <= 365)
);

create index if not exists idx_together_challenges_group_status
  on public.together_challenges (group_id, status);
create index if not exists idx_together_challenges_created_by
  on public.together_challenges (created_by);

create table if not exists public.together_wrapped_editions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.together_groups(id) on delete cascade,
  generated_by uuid not null references public.profiles(id) on delete cascade,
  period_label text not null check (char_length(trim(period_label)) between 2 and 60),
  period_start date not null,
  period_end date not null,
  created_at timestamptz not null default now(),
  constraint together_wrapped_editions_date_range check (period_end >= period_start and (period_end - period_start) <= 366)
);

create index if not exists idx_together_wrapped_editions_group_created
  on public.together_wrapped_editions (group_id, created_at desc);
create index if not exists idx_together_wrapped_editions_generated_by
  on public.together_wrapped_editions (generated_by);

-- Access helper functions (database-enforced guards)

create or replace function public.are_together_friends(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.together_friendships f
    where f.user_low_id = least(p_user_a, p_user_b)
      and f.user_high_id = greatest(p_user_a, p_user_b)
      and f.status = 'accepted'
  );
$$;

create or replace function public.is_active_together_group_member(p_group_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.together_group_members m
    where m.group_id = p_group_id
      and m.user_id = p_user_id
      and m.status = 'active'
  );
$$;

create or replace function public.is_together_group_visible_to(p_group_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.together_group_members m
    where m.group_id = p_group_id
      and m.user_id = p_user_id
      and m.status in ('active', 'invited')
  );
$$;

-- COA-59: Legitimate coach access to a client's operational profile.
-- Granted when:
--  1. Caller is a coach (exists in coach_profiles), AND
--  2. Has an active pending booking request (awaiting_coach & not expired), OR
--     an active/upcoming booking (pending_payment, awaiting_coach, confirmed, disputed), OR
--     a completed booking finished within the last 30 days.
-- Denied after rejection, expiration, or cancellation prior to completion.
create or replace function public.coach_has_operational_client_access(p_coach_id uuid, p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_coach_id is not null
    and p_client_id is not null
    and exists (
      select 1
      from public.coach_profiles cp
      where cp.user_id = p_coach_id
    )
    and (
      exists (
        select 1
        from public.booking_requests br
        where br.coach_id = p_coach_id
          and br.consumer_id = p_client_id
          and br.status = 'awaiting_coach'
          and br.expires_at > now()
      )
      or exists (
        select 1
        from public.bookings b
        where b.coach_id = p_coach_id
          and b.consumer_id = p_client_id
          and b.status in ('confirmed', 'disputed')
      )
      or exists (
        select 1
        from public.bookings b
        where b.coach_id = p_coach_id
          and b.consumer_id = p_client_id
          and b.status = 'completed'
          and coalesce(b.completed_at, b.ends_at) >= now() - interval '30 days'
      )
    );
$$;

-- COA-59: Direct DB RPC returning ONLY authorized operational fields for a client.
-- Prevents direct PostgREST queries from bypassing access rules or leaking non-operational data.
create or replace function public.get_client_operational_profile(p_client_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_profile record;
  v_summary record;
  v_attended_count integer := 0;
  v_completed integer := 0;
  v_late_cancels integer := 0;
  v_no_shows integer := 0;
  v_history_state text := 'no_history';
  v_dims record;
begin
  if v_caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_caller <> p_client_id and not public.coach_has_operational_client_access(v_caller, p_client_id) then
    raise exception 'Access denied to client operational profile' using errcode = '42501';
  end if;

  select p.id, p.display_name, p.avatar_url, p.created_at
  into v_profile
  from public.profiles p
  where p.id = p_client_id;

  if not found then
    return null;
  end if;

  select
    rs.completed_sessions,
    rs.reliability_percent,
    rs.late_cancellations,
    rs.no_shows,
    rs.star_rating,
    rs.unique_reviewers,
    rs.review_count
  into v_summary
  from public.reputation_summaries rs
  where rs.profile_id = p_client_id;

  select count(*)::integer
  into v_attended_count
  from public.bookings b
  where b.consumer_id = p_client_id
    and b.status = 'completed'
    and b.outcome_finalized_at is not null
    and b.outcome_status in ('attended', 'attended_with_issues', 'assumed_attended');

  v_completed := greatest(coalesce(v_summary.completed_sessions, 0), v_attended_count);
  v_late_cancels := coalesce(v_summary.late_cancellations, 0);
  v_no_shows := coalesce(v_summary.no_shows, 0);

  if v_late_cancels > 0 or v_no_shows > 0 then
    v_history_state := 'has_incidents';
  elsif v_completed > 0 then
    v_history_state := 'clean';
  else
    v_history_state := 'no_history';
  end if;

  select
    round(avg(r.punctuality)::numeric, 1) as punctuality,
    round(avg(r.communication)::numeric, 1) as communication,
    round(avg(r.respect)::numeric, 1) as respect,
    round(avg(r.commitment)::numeric, 1) as commitment
  into v_dims
  from public.reviews r
  where r.subject_id = p_client_id
    and r.target_role = 'consumer'
    and r.revealed_at is not null
    and r.moderation_status = 'visible';

  return jsonb_build_object(
    'client_id', v_profile.id,
    'display_name', v_profile.display_name,
    'avatar_url', v_profile.avatar_url,
    'member_since', v_profile.created_at,
    'history_state', v_history_state,
    'completed_sessions', v_completed,
    'reliability_percent', v_summary.reliability_percent,
    'late_cancellations', v_late_cancels,
    'no_shows', v_no_shows,
    'rating_visible', coalesce(v_summary.unique_reviewers, 0) >= 3,
    'star_rating', case when coalesce(v_summary.unique_reviewers, 0) >= 3 then v_summary.star_rating else null end,
    'unique_reviewers', coalesce(v_summary.unique_reviewers, 0),
    'review_count', coalesce(v_summary.review_count, 0),
    'conduct_dimensions', case
      when coalesce(v_summary.unique_reviewers, 0) >= 3 then jsonb_build_object(
        'punctuality', v_dims.punctuality,
        'communication', v_dims.communication,
        'respect', v_dims.respect,
        'commitment', v_dims.commitment
      )
      else null
    end
  );
end;
$$;

revoke all on function public.coach_has_operational_client_access(uuid, uuid) from public;
grant execute on function public.coach_has_operational_client_access(uuid, uuid) to authenticated, service_role;

revoke all on function public.get_client_operational_profile(uuid) from public;
grant execute on function public.get_client_operational_profile(uuid) to authenticated, service_role;

revoke all on function public.are_together_friends(uuid, uuid) from public;
grant execute on function public.are_together_friends(uuid, uuid) to authenticated, service_role;

revoke all on function public.is_active_together_group_member(uuid, uuid) from public;
grant execute on function public.is_active_together_group_member(uuid, uuid) to authenticated, service_role;

revoke all on function public.is_together_group_visible_to(uuid, uuid) from public;
grant execute on function public.is_together_group_visible_to(uuid, uuid) to authenticated, service_role;

-- Row Level Security

alter table public.together_friend_codes enable row level security;
alter table public.together_privacy_settings enable row level security;
alter table public.together_friendships enable row level security;
alter table public.together_groups enable row level security;
alter table public.together_group_members enable row level security;
alter table public.together_challenges enable row level security;
alter table public.together_wrapped_editions enable row level security;

-- together_friend_codes: user can read/manage only their own code
drop policy if exists "Users read own friend code" on public.together_friend_codes;
drop policy if exists "Users manage own friend code" on public.together_friend_codes;
create policy "Users manage own friend code"
  on public.together_friend_codes
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- together_privacy_settings: user can read/update only their own privacy settings
drop policy if exists "Users manage own together privacy" on public.together_privacy_settings;
create policy "Users manage own together privacy"
  on public.together_privacy_settings
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- together_friendships: participants can read their own connections only
drop policy if exists "Users read own friendships" on public.together_friendships;
create policy "Users read own friendships"
  on public.together_friendships
  for select
  to authenticated
  using (user_low_id = (select auth.uid()) or user_high_id = (select auth.uid()));

-- together_groups: visible only to active or invited members
drop policy if exists "Members read visible together groups" on public.together_groups;
create policy "Members read visible together groups"
  on public.together_groups
  for select
  to authenticated
  using (public.is_together_group_visible_to(id, (select auth.uid())));

-- together_group_members: visible to self or active members of the same group
drop policy if exists "Members read group memberships" on public.together_group_members;
create policy "Members read group memberships"
  on public.together_group_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_active_together_group_member(group_id, (select auth.uid()))
  );

-- together_challenges: visible only to active group members
drop policy if exists "Active members read group challenges" on public.together_challenges;
create policy "Active members read group challenges"
  on public.together_challenges
  for select
  to authenticated
  using (public.is_active_together_group_member(group_id, (select auth.uid())));

-- together_wrapped_editions: visible only to active group members
drop policy if exists "Active members read group wrapped editions" on public.together_wrapped_editions;
create policy "Active members read group wrapped editions"
  on public.together_wrapped_editions
  for select
  to authenticated
  using (public.is_active_together_group_member(group_id, (select auth.uid())));
