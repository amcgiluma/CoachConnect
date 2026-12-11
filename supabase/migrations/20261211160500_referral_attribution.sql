-- COA-50: Referral codes, single definitive referral attributions, Stripe card fingerprint
-- anti-fraud tracking, and traceable hooks for COA-10 / COA-12 rewards.

create table if not exists public.referral_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null check (
    char_length(code) between 4 and 24
    and code ~ '^[A-Z0-9][A-Z0-9_-]{2,22}[A-Z0-9]$'
  ),
  is_custom boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists referral_codes_code_upper_idx
  on public.referral_codes (upper(code));

create table if not exists public.referral_attributions (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references public.profiles(id) on delete cascade,
  invited_user_id uuid not null unique references public.profiles(id) on delete cascade,
  referral_code_used text not null check (char_length(referral_code_used) between 4 and 24),
  attribution_source text not null check (attribution_source in ('manual', 'link', 'metadata')),
  referrer_program text not null default 'client' check (referrer_program in ('client', 'coach')),
  invited_role text not null default 'client' check (invited_role in ('client', 'coach')),
  landing_path text not null default '' check (char_length(landing_path) <= 500),
  landing_kind text not null default 'generic' check (
    landing_kind in ('coach_profile', 'training', 'group_training', 'search', 'discipline', 'generic')
  ),
  landing_coach_id uuid references public.coach_profiles(user_id) on delete set null,
  landing_service_id uuid references public.coach_services(id) on delete set null,
  status text not null default 'attributed' check (
    status in ('attributed', 'qualified', 'reward_blocked', 'revoked')
  ),
  qualifying_booking_id uuid references public.bookings(id) on delete set null,
  qualifying_payment_id uuid references public.payments(id) on delete set null,
  qualified_at timestamptz,
  blocked_reason text,
  blocked_notice text,
  revoked_at timestamptz,
  revoked_reason text,
  reward_ledger_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint referral_attributions_no_self check (referrer_user_id <> invited_user_id)
);

create index if not exists referral_attributions_referrer_idx
  on public.referral_attributions (referrer_user_id, created_at desc);

create index if not exists referral_attributions_booking_idx
  on public.referral_attributions (qualifying_booking_id)
  where qualifying_booking_id is not null;

create index if not exists referral_attributions_payment_idx
  on public.referral_attributions (qualifying_payment_id)
  where qualifying_payment_id is not null;

alter table public.payments
  add column if not exists card_fingerprint text;

create index if not exists payments_card_fingerprint_idx
  on public.payments (card_fingerprint)
  where card_fingerprint is not null;

alter table public.referral_codes enable row level security;
alter table public.referral_attributions enable row level security;

revoke all on public.referral_codes, public.referral_attributions
  from public, anon, authenticated;

grant select, insert, update, delete on public.referral_codes, public.referral_attributions
  to service_role;

notify pgrst, 'reload schema';
