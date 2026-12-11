-- COA-54: Voluntary social media and personal website links for coach profiles.
-- Stored as a validated jsonb object on coach_profiles and never read by matching.

create or replace function public.is_valid_coach_social_links(payload jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    payload is not null
    and jsonb_typeof(payload) = 'object'
    and not exists (
      select 1
      from jsonb_each(payload) as entry(k, v)
      where entry.k not in ('instagram', 'tiktok', 'youtube', 'linkedin', 'website')
        or jsonb_typeof(entry.v) <> 'string'
        or char_length(entry.v #>> '{}') > 300
        or (entry.v #>> '{}') !~ '^https://'
    );
$$;

alter table public.coach_profiles
  add column if not exists social_links jsonb not null default '{}'::jsonb;

alter table public.coach_profiles
  drop constraint if exists coach_profiles_social_links_valid;

alter table public.coach_profiles
  add constraint coach_profiles_social_links_valid
  check (public.is_valid_coach_social_links(social_links));

notify pgrst, 'reload schema';
