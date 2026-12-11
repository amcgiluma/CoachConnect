-- COA-10 + COA-12: Referral reward settings, unified reward ledger (client promo balance
-- and coach commission credits), coach commission credit toggle, proportional partial refund
-- accounting, and atomic combined checkout fee floor enforcement.

create table if not exists public.referral_settings (
  id smallint primary key check (id = 1),
  client_to_client_referrer_cents integer not null default 500 check (client_to_client_referrer_cents between 0 and 100000),
  client_to_client_invited_cents integer not null default 500 check (client_to_client_invited_cents between 0 and 100000),
  client_to_coach_referrer_cents integer not null default 1000 check (client_to_coach_referrer_cents between 0 and 100000),
  client_to_coach_invited_cents integer not null default 1000 check (client_to_coach_invited_cents between 0 and 100000),
  coach_to_client_referrer_cents integer not null default 500 check (coach_to_client_referrer_cents between 0 and 100000),
  coach_to_client_invited_cents integer not null default 500 check (coach_to_client_invited_cents between 0 and 100000),
  coach_to_coach_referrer_cents integer not null default 1000 check (coach_to_coach_referrer_cents between 0 and 100000),
  coach_to_coach_invited_cents integer not null default 1000 check (coach_to_coach_invited_cents between 0 and 100000),
  client_milestone_5_cents integer not null default 1000 check (client_milestone_5_cents between 0 and 100000),
  client_milestone_25_cents integer not null default 2500 check (client_milestone_25_cents between 0 and 100000),
  client_milestone_50_cents integer not null default 5000 check (client_milestone_50_cents between 0 and 250000),
  coach_milestone_5_cents integer not null default 1500 check (coach_milestone_5_cents between 0 and 100000),
  coach_milestone_10_cents integer not null default 2500 check (coach_milestone_10_cents between 0 and 100000),
  coach_milestone_10_label text not null default '' check (char_length(coach_milestone_10_label) <= 160),
  coach_milestone_25_cents integer not null default 5000 check (coach_milestone_25_cents between 0 and 250000),
  coach_milestone_50_cents integer not null default 10000 check (coach_milestone_50_cents between 0 and 500000),
  coach_milestone_50_label text not null default '' check (char_length(coach_milestone_50_label) <= 160),
  coach_qualifying_min_sessions integer not null default 3 check (coach_qualifying_min_sessions between 1 and 50),
  coach_qualifying_min_clients integer not null default 2 check (coach_qualifying_min_clients between 1 and 50),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.referral_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.referral_reward_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  wallet_type text not null check (wallet_type in ('client_promo', 'coach_commission')),
  entry_kind text not null check (
    entry_kind in ('referral_referrer', 'referral_invited', 'client_milestone', 'coach_milestone')
  ),
  program text not null check (program in ('client', 'coach')),
  attribution_id uuid references public.referral_attributions(id) on delete set null,
  milestone integer check (milestone is null or milestone in (1, 3, 5, 10, 25, 50)),
  amount_cents integer not null check (amount_cents >= 0),
  status text not null default 'active' check (status in ('active', 'revoked')),
  revoked_at timestamptz,
  revoked_reason text,
  created_at timestamptz not null default now()
);

create unique index if not exists referral_reward_ledger_attr_uidx
  on public.referral_reward_ledger (user_id, entry_kind, attribution_id)
  where attribution_id is not null;

create unique index if not exists referral_reward_ledger_milestone_uidx
  on public.referral_reward_ledger (user_id, program, entry_kind, milestone)
  where milestone is not null;

create index if not exists referral_reward_ledger_user_wallet_idx
  on public.referral_reward_ledger (user_id, wallet_type, status);

create index if not exists referral_reward_ledger_attr_idx
  on public.referral_reward_ledger (attribution_id)
  where attribution_id is not null;

alter table public.coach_profiles
  add column if not exists apply_commission_credit boolean not null default true;

alter table public.payments
  add column if not exists coach_commission_credit_cents integer not null default 0 check (coach_commission_credit_cents >= 0),
  add column if not exists refunded_amount_cents integer not null default 0 check (refunded_amount_cents >= 0),
  add column if not exists promo_credit_refunded_cents integer not null default 0 check (promo_credit_refunded_cents >= 0),
  add column if not exists coach_commission_credit_refunded_cents integer not null default 0 check (coach_commission_credit_refunded_cents >= 0);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'payments_promo_credit_refunded_le_used'
  ) then
    alter table public.payments
      add constraint payments_promo_credit_refunded_le_used
      check (promo_credit_refunded_cents <= promo_credit_cents);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'payments_coach_credit_refunded_le_used'
  ) then
    alter table public.payments
      add constraint payments_coach_credit_refunded_le_used
      check (coach_commission_credit_refunded_cents <= coach_commission_credit_cents);
  end if;
end $$;

create index if not exists payments_coach_commission_credit_idx
  on public.payments (coach_id)
  where coach_commission_credit_cents > 0;

-- Unified client promotional balance: loyalty awards (COA-9) + active client referral rewards (COA-10),
-- minus net consumed promotional credit (failed/cancelled/fully refunded payments release credit;
-- partial refunds restore proportional credit via promo_credit_refunded_cents).
create or replace function public.loyalty_balance(p_consumer uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select greatest(
    0,
    coalesce((select sum(amount_cents) from public.loyalty_awards where consumer_id = p_consumer), 0)
    + coalesce((
      select sum(amount_cents)
      from public.referral_reward_ledger
      where user_id = p_consumer
        and wallet_type = 'client_promo'
        and status = 'active'
    ), 0)
    - coalesce((
      select sum(
        case
          when status = 'partially_refunded' then greatest(0, promo_credit_cents - promo_credit_refunded_cents)
          else promo_credit_cents
        end
      )
      from public.payments
      where consumer_id = p_consumer
        and promo_credit_cents > 0
        and status in ('pending', 'authorized', 'paid', 'partially_refunded')
    ), 0)
  )::integer;
$$;

revoke all on function public.loyalty_balance(uuid) from public, anon, authenticated;
grant execute on function public.loyalty_balance(uuid) to service_role;

-- Coach commission credit balance (COA-12): active coach referral & milestone credits minus net consumed.
create or replace function public.coach_commission_credit_balance(p_coach uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select greatest(
    0,
    coalesce((
      select sum(amount_cents)
      from public.referral_reward_ledger
      where user_id = p_coach
        and wallet_type = 'coach_commission'
        and status = 'active'
    ), 0)
    - coalesce((
      select sum(
        case
          when status = 'partially_refunded'
            then greatest(0, coach_commission_credit_cents - coach_commission_credit_refunded_cents)
          else coach_commission_credit_cents
        end
      )
      from public.payments
      where coach_id = p_coach
        and coach_commission_credit_cents > 0
        and status in ('pending', 'authorized', 'paid', 'partially_refunded')
    ), 0)
  )::integer;
$$;

revoke all on function public.coach_commission_credit_balance(uuid) from public, anon, authenticated;
grant execute on function public.coach_commission_credit_balance(uuid) to service_role;

-- Reserve client promo credit (priority 1) and coach commission credit (priority 2, when toggle enabled)
-- within one transaction, enforcing the joint profitability floor (p_floor_bps, default 8%).
create or replace function public.prepare_loyalty_payment(
  p_payment jsonb,
  p_requested_credit integer,
  p_floor_bps integer
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item public.payments;
  first_lock text;
  second_lock text;
  floor_cents integer := 0;
  client_credit integer := 0;
  coach_credit integer := 0;
  coach_credit_enabled boolean := true;
  margin_remaining integer := 0;
  saved public.payments;
begin
  item := jsonb_populate_record(null::public.payments, p_payment);

  -- Acquire advisory locks in deterministic order across consumer & coach to prevent deadlocks.
  first_lock := least(item.consumer_id::text, item.coach_id::text);
  second_lock := greatest(item.consumer_id::text, item.coach_id::text);
  perform pg_advisory_xact_lock(hashtextextended(first_lock, 9));
  if second_lock <> first_lock then
    perform pg_advisory_xact_lock(hashtextextended(second_lock, 9));
  end if;

  floor_cents := ceil(item.amount_cents::numeric * p_floor_bps / 10000)::integer;

  if p_requested_credit > 0 then
    client_credit := greatest(
      0,
      least(
        p_requested_credit,
        public.loyalty_balance(item.consumer_id),
        item.platform_fee_cents - floor_cents
      )
    );
  end if;

  if client_credit <> p_requested_credit then
    perform private.cancel_unpaid_checkout(item.booking_id, item.package_id);
    return jsonb_build_object('credit_changed', true);
  end if;

  select coalesce(cp.apply_commission_credit, true)
    into coach_credit_enabled
  from public.coach_profiles cp
  where cp.user_id = item.coach_id;

  margin_remaining := greatest(0, (item.platform_fee_cents - client_credit) - floor_cents);
  if coalesce(coach_credit_enabled, true) and margin_remaining > 0 then
    coach_credit := greatest(
      0,
      least(
        public.coach_commission_credit_balance(item.coach_id),
        margin_remaining
      )
    );
  end if;

  if not exists (
    select from public.showcase_placements s
    where s.session_key = item.showcase_session
      and s.kind = item.showcase_kind
      and s.coach_id = item.coach_id
      and s.profile_at is not null
  ) then
    item.showcase_session := null;
    item.showcase_kind := null;
  end if;

  insert into public.payments (
    consumer_id,
    coach_id,
    booking_id,
    package_id,
    amount_cents,
    platform_fee_cents,
    promo_credit_cents,
    coach_commission_credit_cents,
    platform_fee_rate_bps,
    base_platform_fee_rate_bps,
    coach_recognition_tier,
    coach_fee_savings_cents,
    fee_funding_source,
    client_reward_tier,
    capture_method,
    authorization_expires_at,
    idempotency_key,
    showcase_session,
    showcase_kind
  )
  values (
    item.consumer_id,
    item.coach_id,
    item.booking_id,
    item.package_id,
    item.amount_cents - client_credit,
    item.platform_fee_cents - client_credit - coach_credit,
    client_credit,
    coach_credit,
    item.platform_fee_rate_bps,
    item.base_platform_fee_rate_bps,
    item.coach_recognition_tier,
    item.coach_fee_savings_cents,
    item.fee_funding_source,
    item.client_reward_tier,
    item.capture_method,
    item.authorization_expires_at,
    item.idempotency_key,
    item.showcase_session,
    item.showcase_kind
  )
  returning * into saved;

  if item.booking_id is not null then
    update public.bookings
    set amount_cents = saved.amount_cents,
        platform_fee_cents = saved.platform_fee_cents
    where id = item.booking_id;
  else
    update public.booking_packages
    set amount_cents = saved.amount_cents
    where id = item.package_id;
  end if;

  return to_jsonb(saved);
end;
$$;

revoke all on function public.prepare_loyalty_payment(jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.prepare_loyalty_payment(jsonb, integer, integer) to service_role;

alter table public.referral_settings enable row level security;
alter table public.referral_reward_ledger enable row level security;

revoke all on public.referral_settings, public.referral_reward_ledger
  from public, anon, authenticated;

grant select, insert, update, delete on public.referral_settings, public.referral_reward_ledger
  to service_role;

notify pgrst, 'reload schema';
