create table public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create index mfa_recovery_codes_user_unused_idx
  on public.mfa_recovery_codes (user_id)
  where used_at is null;

alter table public.mfa_recovery_codes enable row level security;
revoke all on table public.mfa_recovery_codes from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.mfa_recovery_codes to service_role;

create table public.mfa_recovery_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  recovery_code_id uuid references public.mfa_recovery_codes(id) on delete set null,
  verified_at timestamptz not null default now()
);

create index mfa_recovery_sessions_user_idx
  on public.mfa_recovery_sessions (user_id);

alter table public.mfa_recovery_sessions enable row level security;
revoke all on table public.mfa_recovery_sessions from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.mfa_recovery_sessions to service_role;

-- Update MFA status check to recognize both AAL2 and single-session recovery code verification.
create or replace function private.account_mfa_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  raw_session_id text := auth.jwt()->>'session_id';
  current_session_id uuid;
  has_totp boolean;
  is_administrator boolean;
  session_verified boolean := false;
begin
  if account_id is null then
    return jsonb_build_object('state', 'verify', 'required', false);
  end if;

  select exists (
    select 1 from public.profiles where id = account_id and role = 'admin'
  ) into is_administrator;

  if not is_administrator and to_regclass('public.admin_permissions') is not null then
    execute 'select exists (select 1 from public.admin_permissions where user_id = $1)'
      into is_administrator using account_id;
  end if;

  select exists (
    select 1 from auth.mfa_factors
    where user_id = account_id and factor_type = 'totp' and status = 'verified'
  ) into has_totp;

  if (auth.jwt()->>'aal') = 'aal2' then
    session_verified := true;
  elsif raw_session_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    current_session_id := raw_session_id::uuid;
    select exists (
      select 1 from public.mfa_recovery_sessions
      where session_id = current_session_id and user_id = account_id
    ) into session_verified;
  end if;

  return jsonb_build_object('required', is_administrator, 'state', case
    when is_administrator and not has_totp then 'enroll'
    when has_totp and not session_verified then 'verify'
    else 'ready'
  end);
end;
$$;

-- Ensure admin_permissions also carries the restrictive MFA policy when created after the base migration.
do $$
begin
  if to_regclass('public.admin_permissions') is not null and not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'admin_permissions' and policyname = 'account_mfa_required'
  ) then
    execute
      'create policy account_mfa_required on public.admin_permissions as restrictive for all to authenticated '
      'using ((select private.account_mfa_status()->>''state'') = ''ready'')';
  end if;
end;
$$;
