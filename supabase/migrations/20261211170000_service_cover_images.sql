alter table public.coach_services
  add column cover_image_path text,
  add column cover_thumb_path text,
  add column cover_updated_at timestamptz,
  add column cover_removed_by_admin_at timestamptz,
  add column cover_removal_reason text check (
    cover_removal_reason is null or length(cover_removal_reason) <= 300
  ),
  add constraint coach_services_cover_paths_paired check (
    (cover_image_path is null) = (cover_thumb_path is null)
  );

create index coach_services_active_covers_idx
  on public.coach_services (cover_updated_at desc)
  where cover_image_path is not null and active;

-- Public bucket for active training covers (16:9 WebP/JPEG + 640x360 thumbnail).
-- Only the API using service_role can upload, replace, or remove objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'service-covers',
  'service-covers',
  true,
  1048576,
  array['image/webp', 'image/jpeg']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.set_service_cover(
  actor_id uuid,
  target_service_id uuid,
  next_cover_path text,
  next_thumb_path text,
  removed_by_admin boolean default false,
  removal_reason text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  svc public.coach_services;
  prev_cover text;
  prev_thumb text;
  clean_reason text;
begin
  select * into svc from public.coach_services where id = target_service_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Servicio no encontrado';
  end if;

  if removed_by_admin then
    if not exists (select 1 from public.admin_permissions where user_id = actor_id) then
      raise sqlstate 'PT403' using message = 'Acceso reservado al equipo de CoachConnect';
    end if;
    if next_cover_path is not null or next_thumb_path is not null then
      raise sqlstate 'PT422' using message = 'Administración solo puede retirar portadas existentes';
    end if;
  else
    if svc.coach_id <> actor_id then
      raise sqlstate 'PT403' using message = 'No puedes modificar la portada de este entrenamiento';
    end if;
    if next_cover_path is not null and not svc.active then
      raise sqlstate 'PT409' using message = 'No puedes subir portada a un servicio desactivado';
    end if;
  end if;

  if (next_cover_path is null) <> (next_thumb_path is null) then
    raise sqlstate 'PT422' using message = 'La portada y su miniatura deben actualizarse juntas';
  end if;

  if next_cover_path is not null then
    if next_cover_path !~ ('^' || svc.coach_id::text || '/' || svc.id::text || '/[0-9a-f]{32}\.(webp|jpg)$') then
      raise sqlstate 'PT422' using message = 'Ruta de portada no válida';
    end if;
    if next_thumb_path !~ ('^' || svc.coach_id::text || '/' || svc.id::text || '/[0-9a-f]{32}-thumb\.(webp|jpg)$') then
      raise sqlstate 'PT422' using message = 'Ruta de miniatura no válida';
    end if;
  end if;

  prev_cover := svc.cover_image_path;
  prev_thumb := svc.cover_thumb_path;
  clean_reason := nullif(btrim(coalesce(removal_reason, '')), '');
  if clean_reason is not null and length(clean_reason) > 300 then
    raise sqlstate 'PT422' using message = 'El motivo no puede superar 300 caracteres';
  end if;

  update public.coach_services
    set cover_image_path = next_cover_path,
        cover_thumb_path = next_thumb_path,
        cover_updated_at = case when next_cover_path is not null then now() else null end,
        cover_removed_by_admin_at = case when removed_by_admin and prev_cover is not null then now() else null end,
        cover_removal_reason = case when removed_by_admin and prev_cover is not null then clean_reason else null end
  where id = target_service_id
  returning * into svc;

  if removed_by_admin and prev_cover is not null then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (
      actor_id,
      'service.cover.removed_by_admin',
      'coach_service',
      target_service_id::text,
      jsonb_build_object(
        'coach_id', svc.coach_id,
        'service_name', svc.name,
        'reason', clean_reason
      )
    );
  end if;

  return jsonb_build_object(
    'service', to_jsonb(svc),
    'previous_cover_path', prev_cover,
    'previous_thumb_path', prev_thumb
  );
end;
$$;

revoke all on function public.set_service_cover(uuid, uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.set_service_cover(uuid, uuid, text, text, boolean, text) to service_role;
