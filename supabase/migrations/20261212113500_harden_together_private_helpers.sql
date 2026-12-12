-- Move RLS helper functions to private schema and restrict public SECURITY DEFINER RPCs to service_role
-- so authenticated users cannot probe arbitrary UUID relationships via PostgREST /rest/v1/rpc.

create schema if not exists private;

create or replace function private.are_together_friends(p_user_a uuid, p_user_b uuid)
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

create or replace function private.is_active_together_group_member(p_group_id uuid, p_user_id uuid)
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

create or replace function private.is_together_group_visible_to(p_group_id uuid, p_user_id uuid)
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

revoke all on function private.are_together_friends(uuid, uuid) from public;
grant execute on function private.are_together_friends(uuid, uuid) to authenticated, service_role;

revoke all on function private.is_active_together_group_member(uuid, uuid) from public;
grant execute on function private.is_active_together_group_member(uuid, uuid) to authenticated, service_role;

revoke all on function private.is_together_group_visible_to(uuid, uuid) from public;
grant execute on function private.is_together_group_visible_to(uuid, uuid) to authenticated, service_role;

-- Update RLS policies to use private.* helpers
drop policy if exists "Members read visible together groups" on public.together_groups;
create policy "Members read visible together groups"
  on public.together_groups
  for select
  to authenticated
  using (private.is_together_group_visible_to(id, (select auth.uid())));

drop policy if exists "Members read group memberships" on public.together_group_members;
create policy "Members read group memberships"
  on public.together_group_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_active_together_group_member(group_id, (select auth.uid()))
  );

drop policy if exists "Active members read group challenges" on public.together_challenges;
create policy "Active members read group challenges"
  on public.together_challenges
  for select
  to authenticated
  using (private.is_active_together_group_member(group_id, (select auth.uid())));

drop policy if exists "Active members read group wrapped editions" on public.together_wrapped_editions;
create policy "Active members read group wrapped editions"
  on public.together_wrapped_editions
  for select
  to authenticated
  using (private.is_active_together_group_member(group_id, (select auth.uid())));

-- Remove unneeded public RLS helper functions and restrict operational RPCs to service_role
drop function if exists public.are_together_friends(uuid, uuid);
drop function if exists public.is_active_together_group_member(uuid, uuid);
drop function if exists public.is_together_group_visible_to(uuid, uuid);

revoke execute on function public.coach_has_operational_client_access(uuid, uuid) from authenticated, anon;
grant execute on function public.coach_has_operational_client_access(uuid, uuid) to service_role;

-- Update get_client_operational_profile so service_role passes p_viewer_id explicitly
-- and authenticated users cannot bypass via unvalidated RPC calls.
drop function if exists public.get_client_operational_profile(uuid);

create or replace function public.get_client_operational_profile(p_viewer_id uuid, p_client_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_profile record;
  v_summary record;
  v_attended_count integer := 0;
  v_completed integer := 0;
  v_late_cancels integer := 0;
  v_no_shows integer := 0;
  v_history_state text := 'no_history';
  v_dims record;
begin
  if p_viewer_id is null or p_client_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_viewer_id <> p_client_id and not public.coach_has_operational_client_access(p_viewer_id, p_client_id) then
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

revoke all on function public.get_client_operational_profile(uuid, uuid) from public, authenticated, anon;
grant execute on function public.get_client_operational_profile(uuid, uuid) to service_role;
