alter table public.admin_permissions add column is_maximum boolean not null default false;

create function private.change_admin_level(actor_id uuid, target_id uuid, enabled boolean, maximum boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_is_owner boolean := false;
  target_permission public.admin_permissions%rowtype;
  target_is_admin boolean;
  next_maximum boolean := false;
  audit_action text;
begin
  if enabled is null or (not enabled and maximum is not null) then
    raise sqlstate 'PT422' using message = 'Indica un cambio de permiso válido';
  end if;
  perform pg_advisory_xact_lock(1875410321);
  if actor_id is not null then
    select is_owner into actor_is_owner
    from public.admin_permissions where user_id = actor_id and (is_owner or is_maximum);
    if not found or not private.admin_account_available(actor_id) then
      raise sqlstate 'PT403' using message = 'Solo una cuenta propietaria o un administrador máximo puede gestionar administradores';
    end if;
  elsif maximum is not null then
    raise sqlstate 'PT403' using message = 'El nivel máximo requiere la autorización de una cuenta administradora';
  end if;

  if not exists (select 1 from public.profiles where id = target_id) then
    raise sqlstate 'PT404' using message = 'Usuario no encontrado';
  end if;
  select * into target_permission from public.admin_permissions where user_id = target_id;
  target_is_admin := found;

  if target_permission.is_owner then
    if enabled and maximum is null then
      return jsonb_build_object('id', target_id, 'admin_enabled', true, 'admin_maximum', false);
    end if;
    raise sqlstate 'PT409' using message = 'El permiso de la cuenta propietaria está protegido';
  end if;
  if target_permission.is_maximum and (not enabled or maximum is false) and not actor_is_owner then
    raise sqlstate 'PT403' using message = 'Solo la cuenta propietaria puede retirar el nivel máximo';
  end if;
  if actor_id = target_id and not enabled then
    raise sqlstate 'PT409' using message = 'Otra cuenta administradora debe retirar tu permiso';
  end if;

  if enabled then
    if not private.admin_account_available(target_id) then
      raise sqlstate 'PT409' using message = 'La cuenta debe estar confirmada y tener acceso activo';
    end if;
    next_maximum := coalesce(maximum, target_permission.is_maximum, false);
    if not target_is_admin or next_maximum is distinct from target_permission.is_maximum then
      insert into public.admin_permissions (user_id, is_maximum) values (target_id, next_maximum)
      on conflict (user_id) do update set is_maximum = excluded.is_maximum;
      audit_action := case
        when next_maximum then 'user.admin.maximum_granted'
        when target_permission.is_maximum then 'user.admin.maximum_revoked'
        else 'user.admin.granted'
      end;
    end if;
  elsif target_is_admin then
    delete from public.admin_permissions where user_id = target_id;
    if not exists (
      select 1 from public.admin_permissions p where private.admin_account_available(p.user_id)
    ) then
      raise sqlstate 'PT409' using message = 'Debe quedar una cuenta administradora con acceso activo';
    end if;
    audit_action := 'user.admin.revoked';
  end if;

  if audit_action is not null then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id)
    values (actor_id, audit_action, 'profile', target_id::text);
  end if;
  return jsonb_build_object('id', target_id, 'admin_enabled', enabled, 'admin_maximum', next_maximum);
end;
$$;
revoke all on function private.change_admin_level(uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function private.change_admin_level(uuid, uuid, boolean, boolean) to service_role;

create function public.set_admin_level(actor_id uuid, target_id uuid, enabled boolean, maximum boolean)
returns jsonb
language sql security invoker set search_path = ''
as $$
  select private.change_admin_level(actor_id, target_id, enabled, maximum);
$$;
revoke all on function public.set_admin_level(uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.set_admin_level(uuid, uuid, boolean, boolean) to service_role;

create or replace function public.set_admin_permission(actor_id uuid, target_id uuid, enabled boolean)
returns jsonb
language sql security invoker set search_path = ''
as $$
  select private.change_admin_level(actor_id, target_id, enabled, null) - 'admin_maximum';
$$;
