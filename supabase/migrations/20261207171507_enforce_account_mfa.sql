-- Keep the role and verified factors in the database, so changes apply to existing sessions.
create function private.account_mfa_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  has_totp boolean;
  is_administrator boolean;
begin
  if account_id is null then
    return jsonb_build_object('state', 'verify', 'required', false);
  end if;

  select exists (
    select 1 from public.profiles where id = account_id and role = 'admin'
  ) into is_administrator;

  -- The administration panel can grant access independently of the profile role.
  if not is_administrator and to_regclass('public.admin_permissions') is not null then
    execute 'select exists (select 1 from public.admin_permissions where user_id = $1)'
      into is_administrator using account_id;
  end if;

  select exists (
    select 1 from auth.mfa_factors
    where user_id = account_id and factor_type = 'totp' and status = 'verified'
  ) into has_totp;

  return jsonb_build_object('required', is_administrator, 'state', case
    when is_administrator and not has_totp then 'enroll'
    when has_totp and (auth.jwt()->>'aal') is distinct from 'aal2' then 'verify'
    else 'ready'
  end);
end;
$$;

revoke all on function private.account_mfa_status() from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.account_mfa_status() to authenticated;

-- Expose only the calling account's status, even before its second step is complete.
create function public.account_mfa_status()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.account_mfa_status(); $$;

revoke all on function public.account_mfa_status() from public, anon, authenticated, service_role;
grant execute on function public.account_mfa_status() to authenticated;

do $$
declare
  protected_table text;
begin
  foreach protected_table in array array[
    'public.admin_permissions', 'public.availability_exceptions', 'public.availability_rules',
    'public.blocked_users', 'public.booking_packages', 'public.booking_requests',
    'public.booking_reschedule_requests', 'public.booking_series', 'public.bookings',
    'public.cancellations', 'public.client_rewards', 'public.coach_profiles', 'public.coach_services',
    'public.conversation_read_states', 'public.conversations', 'public.credential_documents',
    'public.integration_connections', 'public.messages', 'public.moderation_sanctions',
    'public.notification_preferences', 'public.notifications', 'public.payments', 'public.profiles',
    'public.reports', 'public.review_replies', 'public.reviews', 'public.session_credits',
    'public.session_reports', 'storage.objects'
  ] loop
    if to_regclass(protected_table) is not null then
      execute format(
        'create policy account_mfa_required on %s as restrictive for all to authenticated '
        'using ((select private.account_mfa_status()->>''state'') = ''ready'')',
        to_regclass(protected_table)
      );
    end if;
  end loop;
end;
$$;
