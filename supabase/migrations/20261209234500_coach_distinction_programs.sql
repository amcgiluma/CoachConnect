-- Reusable distinction programs (e.g. Pionero, Embajador, Mentor, or custom admin groups)
-- with optional custom commission ladders and progression months per group.

create table if not exists public.coach_distinction_types (
  code text primary key check (code ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and length(code) <= 48),
  label text not null check (char_length(btrim(label)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  icon_key text not null default 'compass' check (icon_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and length(icon_key) <= 64),
  custom_fees_enabled boolean not null default false,
  base_fee_bps integer check (base_fee_bps is null or base_fee_bps between 100 and 5000),
  destacado_s_fee_bps integer check (destacado_s_fee_bps is null or destacado_s_fee_bps between 100 and 5000),
  destacado_ss_fee_bps integer check (destacado_ss_fee_bps is null or destacado_ss_fee_bps between 100 and 5000),
  destacado_sss_fee_bps integer check (destacado_sss_fee_bps is null or destacado_sss_fee_bps between 100 and 5000),
  custom_progression_enabled boolean not null default false,
  ss_consecutive_months integer check (ss_consecutive_months is null or ss_consecutive_months between 1 and 24),
  sss_consecutive_months integer check (sss_consecutive_months is null or sss_consecutive_months between 2 and 36),
  active boolean not null default true,
  sort_order integer not null default 100 check (sort_order between 0 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  check (
    not custom_fees_enabled
    or (
      base_fee_bps is not null
      and destacado_s_fee_bps is not null
      and destacado_ss_fee_bps is not null
      and destacado_sss_fee_bps is not null
      and destacado_sss_fee_bps <= destacado_ss_fee_bps
      and destacado_ss_fee_bps <= destacado_s_fee_bps
      and destacado_s_fee_bps <= base_fee_bps
    )
  ),
  check (
    not custom_progression_enabled
    or (
      ss_consecutive_months is not null
      and sss_consecutive_months is not null
      and sss_consecutive_months > ss_consecutive_months
    )
  )
);

-- Seed editable starter distinction types (admin can edit rates, months, icons, or add new ones).
insert into public.coach_distinction_types (
  code, label, description, icon_key,
  custom_fees_enabled, base_fee_bps, destacado_s_fee_bps, destacado_ss_fee_bps, destacado_sss_fee_bps,
  custom_progression_enabled, ss_consecutive_months, sss_consecutive_months,
  sort_order
)
values
  (
    'pionero',
    'Pionero',
    'Primeros entrenadores invitados a lanzar CoachConnect.',
    'compass',
    true, 1200, 1100, 1000, 900,
    true, 2, 4,
    10
  ),
  (
    'embajador',
    'Embajador',
    'Referente activo de la comunidad de entrenadores.',
    'handshake',
    false, null, null, null, null,
    false, null, null,
    20
  ),
  (
    'mentor',
    'Mentor',
    'Colabora en la mejora de la calidad en la plataforma.',
    'lightbulb',
    false, null, null, null, null,
    false, null, null,
    30
  )
on conflict (code) do nothing;

-- Backfill any custom distinction code already assigned to coaches.
insert into public.coach_distinction_types (code, label, description, icon_key, sort_order)
select distinct on (d.code) d.code, d.label, d.description, d.icon_key, 100
from public.coach_distinctions d
where not exists (select 1 from public.coach_distinction_types t where t.code = d.code)
on conflict (code) do nothing;

-- RLS defense in depth: public catalog readable for icons/labels; custom fee rules are exposed
-- only through API to admins and the coach who holds the distinction.
alter table public.coach_distinction_types enable row level security;

drop policy if exists "distinction types admin or holder read" on public.coach_distinction_types;
create policy "distinction types admin or holder read" on public.coach_distinction_types
  for select to authenticated
  using (
    exists (select 1 from public.admin_permissions where user_id = (select auth.uid()))
    or exists (
      select 1 from public.coach_distinctions d
      where d.code = coach_distinction_types.code
        and d.coach_id = (select auth.uid())
        and d.revoked_at is null
    )
  );

revoke all on public.coach_distinction_types from public, anon, authenticated;
grant select on public.coach_distinction_types to authenticated;
grant select, insert, update, delete on public.coach_distinction_types to service_role;

notify pgrst, 'reload schema';
