alter table public.client_rewards drop constraint client_rewards_tier_check,
  add constraint client_rewards_tier_check check (tier in ('standard','bronze','silver','gold','platinum'));
alter table public.payments drop constraint payments_client_reward_tier_check,
  add constraint payments_client_reward_tier_check check (client_reward_tier in ('standard','bronze','silver','gold','platinum'));

alter table public.loyalty_settings
  alter column sessions_10 set default 500,
  alter column sessions_25 set default 1000,
  alter column sessions_50 set default 2000,
  alter column sessions_100 set default 4000;

-- Convert zero-value pilot milestones only where the corresponding pilot setting is still zero.
with defaults(milestone, amount_cents, previous_amount) as (
  select v.* from public.loyalty_settings s cross join lateral (values
    (10,500,s.sessions_10),(25,1000,s.sessions_25),(50,2000,s.sessions_50),(100,4000,s.sessions_100)
  ) v where s.id=1
)
update public.loyalty_awards a set amount_cents=d.amount_cents
from defaults d
where a.source='sessions' and a.milestone=d.milestone and a.amount_cents=0 and d.previous_amount=0;

update public.loyalty_settings set
  sessions_10=coalesce(nullif(sessions_10,0),500),
  sessions_25=coalesce(nullif(sessions_25,0),1000),
  sessions_50=coalesce(nullif(sessions_50,0),2000),
  sessions_100=coalesce(nullif(sessions_100,0),4000)
where id=1;

create or replace function private.refresh_client_reward(p_consumer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sessions integer;
  reviews integer;
  lifetime_sessions integer;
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
  select greatest(sessions, coalesce(max(milestone), 0)) into lifetime_sessions
    from public.loyalty_awards where consumer_id=p_consumer_id and source='sessions';
  insert into public.client_rewards(consumer_id,attended_sessions,qualifying_review_count,tier,commission_discount_bps)
    values(p_consumer_id,sessions,reviews,case when lifetime_sessions >= 100 then 'platinum' when lifetime_sessions >= 50 then 'gold'
      when lifetime_sessions >= 25 then 'silver' when lifetime_sessions >= 10 then 'bronze' else 'standard' end,0)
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
-- Reconcile existing tiers from the permanent attendance milestones.
update public.client_rewards r set tier=case a.milestone
  when 100 then 'platinum' when 50 then 'gold' when 25 then 'silver' when 10 then 'bronze' else r.tier end
from (
  select consumer_id, max(milestone) as milestone from public.loyalty_awards
  where source='sessions' group by consumer_id
) a where r.consumer_id=a.consumer_id;
