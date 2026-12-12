-- COA-52: Coach Promo Studio persistent configuration and custom uploaded photo storage.
-- Stores each verified coach's visual preferences and optional custom photo path
-- for generating PNG/PDF promotional materials without altering public coach profiles.

create table if not exists public.coach_promo_studio_configs (
  coach_id uuid primary key references public.coach_profiles(user_id) on delete cascade,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  custom_photo_path text check (
    custom_photo_path is null
    or custom_photo_path ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.(webp|jpg)$'
  ),
  updated_at timestamptz not null default now()
);

alter table public.coach_promo_studio_configs enable row level security;

drop policy if exists "Coaches can view own promo studio config" on public.coach_promo_studio_configs;
create policy "Coaches can view own promo studio config"
  on public.coach_promo_studio_configs
  for select
  to authenticated
  using ((select auth.uid()) = coach_id);

drop policy if exists "Coaches can insert own promo studio config" on public.coach_promo_studio_configs;
create policy "Coaches can insert own promo studio config"
  on public.coach_promo_studio_configs
  for insert
  to authenticated
  with check ((select auth.uid()) = coach_id);

drop policy if exists "Coaches can update own promo studio config" on public.coach_promo_studio_configs;
create policy "Coaches can update own promo studio config"
  on public.coach_promo_studio_configs
  for update
  to authenticated
  using ((select auth.uid()) = coach_id)
  with check ((select auth.uid()) = coach_id);

drop policy if exists "Coaches can delete own promo studio config" on public.coach_promo_studio_configs;
create policy "Coaches can delete own promo studio config"
  on public.coach_promo_studio_configs
  for delete
  to authenticated
  using ((select auth.uid()) = coach_id);

-- Public read bucket for custom promotional photos uploaded via the advanced kit.
-- Only the API using service_role uploads, replaces, or removes files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'coach-promo-assets',
  'coach-promo-assets',
  true,
  1572864,
  array['image/webp', 'image/jpeg']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

grant select, insert, update, delete on table public.coach_promo_studio_configs to authenticated, service_role;

notify pgrst, 'reload schema';
