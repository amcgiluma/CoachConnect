create table public.mfa_factor_nicknames (
  factor_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 60),
  updated_at timestamptz not null default now()
);

create index mfa_factor_nicknames_user_idx
  on public.mfa_factor_nicknames (user_id);

alter table public.mfa_factor_nicknames enable row level security;
revoke all on table public.mfa_factor_nicknames from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.mfa_factor_nicknames to service_role;
