create table public.loyalty_settings (
  id smallint primary key check (id = 1),
  sessions_10 integer not null default 0 check (sessions_10 between 0 and 100000),
  sessions_25 integer not null default 0 check (sessions_25 between 0 and 100000),
  sessions_50 integer not null default 0 check (sessions_50 between 0 and 100000),
  sessions_100 integer not null default 0 check (sessions_100 between 0 and 100000),
  pilot_started_at timestamptz not null default now()
);
insert into public.loyalty_settings(id) values (1);
create table public.loyalty_awards (
  consumer_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('sessions','reviews')),
  milestone integer not null,
  amount_cents integer not null check (amount_cents >= 0),
  earned_at timestamptz not null default now(),
  primary key (consumer_id,source,milestone)
);
alter table public.loyalty_settings enable row level security;
alter table public.loyalty_awards enable row level security;
revoke all on public.loyalty_settings, public.loyalty_awards from public, anon, authenticated;
grant select,update on public.loyalty_settings to service_role;
grant select on public.loyalty_awards to service_role;
alter table public.client_rewards add column attended_sessions integer not null default 0;
alter table public.coach_services add column regular_price_cents integer
  check (regular_price_cents between price_cents + 1 and 100000);
alter table public.payments add column promo_credit_cents integer not null default 0 check (promo_credit_cents >= 0);

create or replace function private.refresh_client_reward(p_consumer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sessions integer;
  reviews integer;
  cfg public.loyalty_settings;
  award record;
begin
  if not exists (select from public.profiles where id = p_consumer_id) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_consumer_id::text,9));
  select count(*) into sessions from public.bookings b where b.consumer_id = p_consumer_id
    and b.status = 'completed' and b.outcome_finalized_at is not null
    and b.outcome_status in ('attended','attended_with_issues','assumed_attended');
  select count(distinct r.booking_id) into reviews from public.reviews r
    join public.bookings b on b.id = r.booking_id and b.consumer_id = r.author_id
    where r.author_id = p_consumer_id and r.target_role = 'coach' and r.published
      and r.moderation_status = 'visible' and b.status = 'completed' and b.outcome_finalized_at is not null
      and b.outcome_status in ('attended','attended_with_issues','assumed_attended');
  insert into public.client_rewards(consumer_id,attended_sessions,qualifying_review_count,tier,commission_discount_bps)
    values(p_consumer_id,sessions,reviews,case when sessions >= 50 then 'gold' when sessions >= 25 then 'silver'
      when sessions >= 10 then 'bronze' else 'standard' end,0)
    on conflict (consumer_id) do update set attended_sessions = excluded.attended_sessions,
      qualifying_review_count = excluded.qualifying_review_count, tier = excluded.tier, commission_discount_bps = 0, updated_at = now();
  select * into strict cfg from public.loyalty_settings where id = 1;
  for award in
    insert into public.loyalty_awards(consumer_id,source,milestone,amount_cents)
    select p_consumer_id, source, milestone, amount from (values
      ('sessions',10,cfg.sessions_10),('sessions',25,cfg.sessions_25),('sessions',50,cfg.sessions_50),('sessions',100,cfg.sessions_100),
      ('reviews',1,0),('reviews',5,0),('reviews',10,500),('reviews',15,0),('reviews',25,1000),('reviews',50,1500),
      ('reviews',75,0),('reviews',100,2500)) v(source,milestone,amount)
    where milestone <= case source when 'sessions' then sessions else reviews end
    on conflict do nothing returning *
  loop
    insert into public.notifications(user_id,kind,title,body,action_url)
    values (p_consumer_id,'client_reward',
      award.milestone::text || case award.source when 'sessions' then ' sesiones asistidas' else ' reseñas verificadas' end,
      case when award.amount_cents > 0 then 'Has ganado ' || trim_scale(award.amount_cents / 100.0)::text || ' € de saldo.'
        else 'Puedes ver tu progreso en Mi cuenta.' end,'/cuenta#cliente-rewards');
  end loop;
end;
$$;
create function private.refresh_attendance_rewards() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then perform private.refresh_client_reward(old.consumer_id);
  elsif new.status = 'completed' or (tg_op = 'UPDATE' and old.status = 'completed') then
    perform private.refresh_client_reward(new.consumer_id);
  end if;
  return null;
end;
$$;
create trigger bookings_loyalty after insert or update of status,outcome_status,outcome_finalized_at or delete on public.bookings
for each row execute function private.refresh_attendance_rewards();
revoke all on function private.refresh_attendance_rewards() from public,anon,authenticated;
select private.refresh_client_reward(id) from public.profiles where id in
  (select consumer_id from public.client_rewards union select consumer_id from public.bookings where status = 'completed');

create index payments_consumer_promo_idx on public.payments(consumer_id) where promo_credit_cents > 0;
create function public.loyalty_balance(p_consumer uuid) returns integer language sql stable security invoker set search_path = '' as $$
  select (coalesce((select sum(amount_cents) from public.loyalty_awards where consumer_id=p_consumer),0)
    - coalesce((select sum(promo_credit_cents) from public.payments where consumer_id=p_consumer and promo_credit_cents > 0
      and status in ('pending','authorized','paid','partially_refunded')),0))::integer;
$$;
revoke all on function public.loyalty_balance(uuid) from public,anon,authenticated;
grant execute on function public.loyalty_balance(uuid) to service_role;

create function private.cancel_unpaid_checkout(p_booking uuid,p_package uuid) returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.booking_requests set status='cancelled' where (booking_id=p_booking or package_id=p_package)
    and status='awaiting_payment';
  update public.booking_packages set status='expired' where id=p_package and status='pending';
  update public.booking_series set status='expired' where package_id=p_package and status='holding';
  update public.bookings set status='cancelled' where (id=p_booking or package_id=p_package) and status='pending_payment';
end;
$$;
revoke all on function private.cancel_unpaid_checkout(uuid,uuid) from public,anon,authenticated;
grant execute on function private.cancel_unpaid_checkout(uuid,uuid) to service_role;

-- Reserve credit and create the payment in one transaction. Terminal payment states release it.
create function public.prepare_loyalty_payment(p_payment jsonb, p_requested_credit integer, p_floor_bps integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item public.payments;
  credit integer := 0;
  saved public.payments;
begin
  item := jsonb_populate_record(null::public.payments,p_payment);
  perform pg_advisory_xact_lock(hashtextextended(item.consumer_id::text,9));
  if p_requested_credit > 0 then
    credit := greatest(0, least(p_requested_credit, public.loyalty_balance(item.consumer_id),
      item.platform_fee_cents - ceil(item.amount_cents::numeric * p_floor_bps / 10000)::integer));
  end if;
  if credit <> p_requested_credit then
    perform private.cancel_unpaid_checkout(item.booking_id,item.package_id);
    return jsonb_build_object('credit_changed',true);
  end if;
  if not exists (select from public.showcase_placements s where s.session_key=item.showcase_session
      and s.kind=item.showcase_kind and s.coach_id=item.coach_id and s.profile_at is not null) then
    item.showcase_session := null; item.showcase_kind := null;
  end if;
  insert into public.payments(consumer_id,coach_id,booking_id,package_id,amount_cents,platform_fee_cents,
    promo_credit_cents,platform_fee_rate_bps,base_platform_fee_rate_bps,coach_recognition_tier,
    coach_fee_savings_cents,fee_funding_source,client_reward_tier,capture_method,authorization_expires_at,
    idempotency_key,showcase_session,showcase_kind)
  values(item.consumer_id,item.coach_id,item.booking_id,item.package_id,item.amount_cents-credit,item.platform_fee_cents-credit,
    credit,item.platform_fee_rate_bps,item.base_platform_fee_rate_bps,item.coach_recognition_tier,item.coach_fee_savings_cents,
    item.fee_funding_source,item.client_reward_tier,item.capture_method,item.authorization_expires_at,item.idempotency_key,
    item.showcase_session,item.showcase_kind) returning * into saved;
  if item.booking_id is not null then
    update public.bookings set amount_cents=saved.amount_cents,platform_fee_cents=saved.platform_fee_cents where id=item.booking_id;
  else
    update public.booking_packages set amount_cents=saved.amount_cents where id=item.package_id;
  end if;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.prepare_loyalty_payment(jsonb,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_loyalty_payment(jsonb,integer,integer) to service_role;

create view public.loyalty_wallets with (security_invoker = true) as
select p.id as consumer_id,coalesce(r.attended_sessions,0) as attended_sessions,
  coalesce(r.qualifying_review_count,0) as qualifying_review_count,coalesce(r.tier,'standard') as tier,
  public.loyalty_balance(p.id) as balance_cents,
  coalesce((select max(a.milestone) from public.loyalty_awards a where a.consumer_id=p.id and a.source='reviews'),0) as review_milestone,
  case when coalesce(r.attended_sessions,0) < 10 then cfg.sessions_10 when r.attended_sessions < 25 then cfg.sessions_25
    when r.attended_sessions < 50 then cfg.sessions_50 when r.attended_sessions < 100 then cfg.sessions_100 else 0 end as next_session_credit_cents
from public.profiles p left join public.client_rewards r on r.consumer_id=p.id cross join public.loyalty_settings cfg;
revoke all on public.loyalty_wallets from public,anon,authenticated;
grant select on public.loyalty_wallets to service_role;

-- Compare the second paid purchase within 30 days of a client's first purchase.
create view public.loyalty_retention with (security_invoker = true) as
with purchases as (
  select consumer_id,created_at,row_number() over(partition by consumer_id order by created_at,id) as n
  from public.payments where status='paid'
), cohorts as (
  select a.consumer_id, a.created_at >= s.pilot_started_at as pilot,
    b.created_at <= a.created_at + interval '30 days' as repeated
  from purchases a cross join public.loyalty_settings s left join purchases b on b.consumer_id=a.consumer_id and b.n=2
  where a.n=1 and a.created_at <= now()-interval '30 days'
    and (a.created_at >= s.pilot_started_at or a.created_at + interval '30 days' <= s.pilot_started_at)
)
select pilot,count(*) as clients,count(*) filter(where repeated) as repeat_clients from cohorts group by pilot;
revoke all on public.loyalty_retention from public,anon,authenticated;
grant select on public.loyalty_retention to service_role;
notify pgrst,'reload schema';

alter table public.loyalty_settings add column updated_by uuid references public.profiles(id);
create trigger audit_loyalty_settings after update on public.loyalty_settings for each row execute function private.audit_pilot_settings();

create function public.release_checkout_hold(p_payment_id uuid) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  payment public.payments;
begin
  update public.payments set status='failed',updated_at=now() where id=p_payment_id and status='pending' returning * into payment;
  if not found then return jsonb_build_object('released',false); end if;
  perform private.cancel_unpaid_checkout(payment.booking_id,payment.package_id);
  return jsonb_build_object('released',true);
end;
$$;
revoke all on function public.release_checkout_hold(uuid) from public,anon,authenticated;
grant execute on function public.release_checkout_hold(uuid) to service_role;
