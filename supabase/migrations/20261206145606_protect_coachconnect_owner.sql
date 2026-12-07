alter table public.admin_permissions add column is_owner boolean not null default false;
create unique index admin_permissions_one_owner_idx on public.admin_permissions (is_owner) where is_owner;

-- The backend can add ordinary administrators. The protected permission is
-- assigned only by the verified identity checks below.
revoke insert on public.admin_permissions from service_role;
grant insert (user_id) on public.admin_permissions to service_role;

create or replace function public.set_admin_permission(actor_id uuid, target_id uuid, enabled boolean)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(1875410321);
  if actor_id is not null and (
    not exists (select 1 from public.admin_permissions where user_id = actor_id and is_owner)
    or not private.admin_account_available(actor_id)
  ) then
    raise sqlstate 'PT403' using message = 'Solo la cuenta propietaria puede gestionar administradores';
  end if;
  if not exists (select 1 from public.profiles where id = target_id) then
    raise sqlstate 'PT404' using message = 'Usuario no encontrado';
  end if;

  if enabled then
    if not private.admin_account_available(target_id) then
      raise sqlstate 'PT409' using message = 'La cuenta debe estar confirmada y tener acceso activo';
    end if;
    insert into public.admin_permissions (user_id) values (target_id) on conflict do nothing;
  else
    delete from public.admin_permissions where user_id = target_id;
    if found and not exists (
      select 1 from public.admin_permissions p where private.admin_account_available(p.user_id)
    ) then
      raise sqlstate 'PT409' using message = 'Debe quedar una cuenta administradora con acceso activo';
    end if;
  end if;

  if found then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id)
    values (actor_id, case when enabled then 'user.admin.granted' else 'user.admin.revoked' end, 'profile', target_id::text);
  end if;
  return jsonb_build_object('id', target_id, 'admin_enabled', enabled);
end;
$$;

create function private.prevent_owner_removal()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_schema = 'auth' then
    if exists (select 1 from public.admin_permissions where user_id = old.id and is_owner) then
      raise sqlstate 'PT409' using message = 'La cuenta propietaria está protegida';
    end if;
    return new;
  end if;

  if old.is_owner then
    raise sqlstate 'PT409' using message = 'El permiso de la cuenta propietaria está protegido';
  end if;
  return old;
end;
$$;
revoke all on function private.prevent_owner_removal() from public, anon, authenticated;

create trigger prevent_owner_permission_removal before delete on public.admin_permissions
  for each row when (old.is_owner) execute function private.prevent_owner_removal();

create trigger prevent_owner_soft_deletion before update of deleted_at on auth.users
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.prevent_owner_removal();

create function private.assign_coachconnect_owner(account_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  owner_email constant text := 'juanminator4000@gmail.com';
begin
  if not exists (
    select 1 from auth.users u
    join auth.identities i on i.user_id = u.id
    where u.id = account_id and u.email_confirmed_at is not null
      and lower(u.email) = owner_email and i.provider = 'google'
      and lower(i.email) = owner_email and i.identity_data->>'email_verified' = 'true'
  ) then
    return;
  end if;

  -- Bind ownership once to the account UUID. A later identity or email change
  -- cannot silently replace the established owner.
  perform pg_advisory_xact_lock(1875410321);
  if exists (select 1 from public.admin_permissions where is_owner)
    or not private.admin_account_available(account_id)
    or not exists (select 1 from public.profiles where id = account_id) then
    return;
  end if;

  insert into public.admin_permissions (user_id, is_owner) values (account_id, true)
  on conflict (user_id) do update set is_owner = excluded.is_owner;

  insert into public.audit_logs (action, entity_type, entity_id)
  values ('user.admin.owner_assigned', 'profile', account_id::text);
end;
$$;
revoke all on function private.assign_coachconnect_owner(uuid) from public, anon, authenticated;

create function private.assign_coachconnect_owner_from_auth()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'identities' then
    perform private.assign_coachconnect_owner(new.user_id);
  else
    perform private.assign_coachconnect_owner(new.id);
  end if;
  return new;
end;
$$;
revoke all on function private.assign_coachconnect_owner_from_auth() from public, anon, authenticated;

-- Supabase Auth can store the verified identity and confirm its email in
-- either order. The existing sign-in flow can create the owner in both cases.
create trigger assign_owner_from_google_identity after insert or update of identity_data on auth.identities
  for each row when (new.provider = 'google') execute function private.assign_coachconnect_owner_from_auth();

create trigger assign_owner_on_email_confirmation after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is distinct from new.email_confirmed_at and new.email_confirmed_at is not null)
  execute function private.assign_coachconnect_owner_from_auth();

select private.assign_coachconnect_owner(id)
from auth.users
where lower(email) = 'juanminator4000@gmail.com';
