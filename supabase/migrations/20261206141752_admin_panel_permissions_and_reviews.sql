create table public.admin_permissions (
  user_id uuid primary key references public.profiles(id) on delete cascade
);

alter table public.admin_permissions enable row level security;
revoke all on public.admin_permissions from public, anon, authenticated, service_role;
grant select on public.admin_permissions to authenticated;
grant select, insert, delete on public.admin_permissions to service_role;
create policy "read own admin permission" on public.admin_permissions
  for select to authenticated using (user_id = (select auth.uid()));

insert into public.admin_permissions (user_id)
select id from public.profiles where role = 'admin';

update public.profiles p
set role = case when exists (select 1 from public.coach_profiles c where c.user_id = p.id)
  then 'coach'::public.user_role else 'consumer'::public.user_role end
where p.role = 'admin';

alter policy "audit admin read" on public.audit_logs using (
  exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
);
alter policy "moderation sanctions admin read" on public.moderation_sanctions using (
  exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
);
alter policy "reports own or admin read" on public.reports using (
  reporter_id = (select auth.uid())
  or exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
);

-- Keep the Auth lookup behind a service-only function in the unexposed schema.
create function private.admin_account_available(account_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = account_id and u.deleted_at is null and u.confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
  ) and not exists (
    select 1 from public.moderation_sanctions s
    where s.user_id = account_id and s.kind = 'account' and s.revoked_at is null
      and s.expires_at > now()
  );
$$;

grant usage on schema private to service_role;
revoke all on function private.admin_account_available(uuid) from public, anon, authenticated;
grant execute on function private.admin_account_available(uuid) to service_role;

create function public.set_admin_permission(actor_id uuid, target_id uuid, enabled boolean)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
begin
  -- Role changes and account restrictions must agree on who can still sign in.
  perform pg_advisory_xact_lock(1875410321);
  if actor_id is not null and (
    not exists (select 1 from public.admin_permissions where user_id = actor_id)
    or not private.admin_account_available(actor_id)
  ) then
    raise sqlstate 'PT403' using message = 'Acceso reservado al equipo de CoachConnect';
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
    if actor_id = target_id then
      raise sqlstate 'PT409' using message = 'Otra cuenta administradora debe retirar tu permiso';
    end if;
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
revoke all on function public.set_admin_permission(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_admin_permission(uuid, uuid, boolean) to service_role;

create function private.protect_admin_account()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid;
begin
  if tg_table_schema = 'auth' then
    if new.banned_until is null or new.banned_until <= now() then
      return new;
    end if;
    account_id := new.id;
  else
    if new.kind <> 'account' or new.revoked_at is not null or new.expires_at <= now() then
      return new;
    end if;
    account_id := new.user_id;
  end if;

  perform pg_advisory_xact_lock(1875410321);
  if exists (select 1 from public.admin_permissions where user_id = account_id) then
    raise sqlstate 'PT409' using message = 'Retira el permiso de administración antes de suspender el acceso';
  end if;
  return new;
end;
$$;

revoke all on function private.protect_admin_account() from public, anon, authenticated;
create trigger protect_admin_auth_ban before update of banned_until on auth.users
  for each row when (old.banned_until is distinct from new.banned_until)
  execute function private.protect_admin_account();
create trigger protect_admin_account_sanction before insert or update of kind, user_id, expires_at, revoked_at
  on public.moderation_sanctions for each row execute function private.protect_admin_account();

alter table public.credential_documents add column reviewed_by uuid references public.profiles(id) on delete set null;
create index credential_documents_reviewed_by_idx on public.credential_documents (reviewed_by);
create index credential_documents_pending_idx on public.credential_documents (coach_id, created_at) where status = 'pending';

create table public.coach_video_submissions (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.coach_profiles(user_id) on delete cascade,
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz default clock_timestamp(),
  review_note text,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  unique (coach_id, storage_path)
);

create index coach_video_submissions_reviewed_by_idx on public.coach_video_submissions (reviewed_by);
create index coach_video_submissions_pending_idx on public.coach_video_submissions (coach_id, created_at) where status = 'pending';
alter table public.coach_video_submissions enable row level security;
revoke all on public.coach_video_submissions from public, anon, authenticated, service_role;
grant select, insert, update on public.coach_video_submissions to service_role;

-- Only the current video is recoverable from old profiles. Keep its known
-- upload date from Storage, leaving it empty if the object is absent.
insert into public.coach_video_submissions (coach_id, storage_path, status, created_at, review_note)
select c.user_id, c.video_path, case when c.video_status = 'not_submitted' then 'pending' else c.video_status end,
  o.created_at, c.video_review_note
from public.coach_profiles c
left join storage.objects o on o.bucket_id = 'coach-videos' and o.name = c.video_path
where c.video_path is not null;

create function public.admin_validation_queue(page_limit integer, page_offset integer)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with pending as (
    select coach_id, created_at, true as credential_pending, false as video_pending
    from public.credential_documents where status = 'pending'
    union all
    select v.coach_id, v.created_at, false, true
    from public.coach_video_submissions v
    join public.coach_profiles c on c.user_id = v.coach_id and c.video_path = v.storage_path
    where v.status = 'pending'
  ), grouped as (
    select coach_id, min(created_at) as submitted_at, bool_or(credential_pending) as credential_pending,
      bool_or(video_pending) as video_pending
    from pending group by coach_id
  ), page as (
    select g.*, p.display_name, c.verification_status
    from grouped g
    join public.profiles p on p.id = g.coach_id
    join public.coach_profiles c on c.user_id = g.coach_id
    order by g.submitted_at asc nulls last, g.coach_id
    limit page_limit offset page_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from grouped),
    'items', coalesce(
      (select jsonb_agg(to_jsonb(page) order by submitted_at asc nulls last, coach_id) from page), '[]'::jsonb
    )
  );
$$;

create function public.register_coach_credential(coach_id uuid, document_title text, document_kind text, object_path text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  coach_status public.verification_status;
  document public.credential_documents;
begin
  select verification_status into coach_status from public.coach_profiles where user_id = coach_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Completa primero tu perfil profesional';
  end if;
  select d.* into document from public.credential_documents d
    where d.coach_id = register_coach_credential.coach_id and d.storage_path = object_path;
  if found then
    return to_jsonb(document);
  end if;
  if coach_status = 'suspended' then
    raise sqlstate 'PT409' using message = 'El equipo de CoachConnect debe revisar un perfil suspendido';
  end if;
  update public.credential_documents d
    set status = 'rejected', review_note = 'Sustituido por un nuevo documento enviado por el entrenador', reviewed_at = now()
    where d.coach_id = register_coach_credential.coach_id and d.status = 'pending';

  insert into public.credential_documents (coach_id, title, kind, storage_path, created_at)
    values (register_coach_credential.coach_id, document_title, document_kind, object_path, clock_timestamp())
    returning * into document;
  update public.coach_profiles set verification_status = 'credentials_submitted', verification_note = null, updated_at = now()
    where user_id = coach_id;
  return to_jsonb(document);
end;
$$;

create function public.register_coach_video(coach_id uuid, object_path text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  coach public.coach_profiles;
begin
  select * into coach from public.coach_profiles where user_id = coach_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Completa primero tu perfil profesional';
  end if;
  insert into public.coach_video_submissions (coach_id, storage_path)
    values (register_coach_video.coach_id, object_path)
    on conflict on constraint coach_video_submissions_coach_id_storage_path_key do nothing;
  if found then
    update public.coach_profiles set video_path = object_path, video_status = 'pending', video_review_note = null
      where user_id = register_coach_video.coach_id returning * into coach;
  end if;
  return to_jsonb(coach);
end;
$$;

create function public.review_coach_credential(
  actor_id uuid, coach_id uuid, decision public.verification_status, note text, submission_id uuid, notification_body text
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  coach public.coach_profiles;
  review_id bigint;
begin
  select * into coach from public.coach_profiles where user_id = coach_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Entrenador no encontrado';
  end if;
  if submission_id is not null and not exists (
    select 1 from public.credential_documents d where d.id = submission_id
      and d.coach_id = review_coach_credential.coach_id and d.status = 'pending'
  ) then
    raise sqlstate 'PT409' using message = 'El envío ha cambiado o ya se ha revisado. Actualiza la ficha';
  end if;

  if decision in ('verified', 'rejected') then
    update public.credential_documents d
    set status = case when decision = 'verified' then 'approved' else 'rejected' end,
      review_note = note, reviewed_at = now(), reviewed_by = actor_id
    where d.coach_id = review_coach_credential.coach_id and d.status = 'pending'
      and (submission_id is null or d.id = submission_id);
  end if;
  update public.coach_profiles set verification_status = decision, verification_note = note, updated_at = now()
    where user_id = coach_id returning * into coach;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (actor_id, 'coach.verification.updated', 'coach_profile', coach_id::text,
    jsonb_build_object('status', decision, 'submission_id', submission_id)) returning id into review_id;
  insert into public.communication_events (kind, aggregate_type, aggregate_id, actor_id, payload, idempotency_key)
  values ('coach.verification', 'coach', coach_id, actor_id,
    jsonb_build_object('recipient_ids', jsonb_build_array(coach_id), 'body', notification_body, 'action_url', '/profesional?tab=validation'),
    'coach.review:' || review_id);
  return to_jsonb(coach);
end;
$$;

create function public.review_coach_video(actor_id uuid, coach_id uuid, decision text, note text, submission_id uuid, notification_body text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  coach public.coach_profiles;
  review_id bigint;
  reviewed_submission_id uuid;
begin
  select * into coach from public.coach_profiles where user_id = coach_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Entrenador no encontrado';
  end if;
  update public.coach_video_submissions v
  set status = decision, review_note = note, reviewed_at = now(), reviewed_by = actor_id
  where v.coach_id = review_coach_video.coach_id and v.storage_path = coach.video_path
    and (submission_id is null or (v.id = submission_id and v.status = 'pending'))
  returning v.id into reviewed_submission_id;
  if not found then
    raise sqlstate 'PT409' using message = 'El envío ha cambiado o ya se ha revisado. Actualiza la ficha';
  end if;
  update public.coach_profiles set video_status = decision, video_review_note = note
    where user_id = coach_id returning * into coach;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (actor_id, 'coach.video.reviewed', 'coach_profile', coach_id::text,
    jsonb_build_object('status', decision, 'submission_id', reviewed_submission_id)) returning id into review_id;
  insert into public.communication_events (kind, aggregate_type, aggregate_id, actor_id, payload, idempotency_key)
  values ('coach.verification', 'coach', coach_id, actor_id,
    jsonb_build_object('recipient_ids', jsonb_build_array(coach_id), 'body', notification_body, 'action_url', '/profesional?tab=validation'),
    'coach.review:' || review_id);
  return to_jsonb(coach);
end;
$$;

revoke all on function public.admin_validation_queue(integer, integer),
  public.register_coach_credential(uuid, text, text, text), public.register_coach_video(uuid, text),
  public.review_coach_credential(uuid, uuid, public.verification_status, text, uuid, text),
  public.review_coach_video(uuid, uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_validation_queue(integer, integer),
  public.register_coach_credential(uuid, text, text, text), public.register_coach_video(uuid, text),
  public.review_coach_credential(uuid, uuid, public.verification_status, text, uuid, text),
  public.review_coach_video(uuid, uuid, text, text, uuid, text) to service_role;
