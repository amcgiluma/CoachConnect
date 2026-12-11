-- COA-43, COA-44, COA-45: Community voting polls, weighted votes, feature proposals,
-- anonymous client statistics benchmarks, and milestone unlock notifications.

create table public.community_polls (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  poll_type text not null check (poll_type in ('multi_choice', 'yes_no')),
  status text not null default 'open' check (status in ('draft', 'open', 'closed', 'implemented')),
  category_tag text not null default 'Producto' check (char_length(btrim(category_tag)) between 1 and 60),
  opens_at timestamptz not null default now(),
  closes_at timestamptz,
  implemented_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  source_feedback_ids bigint[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index community_polls_status_created_idx on public.community_polls (status, created_at desc);

create table public.community_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.community_polls(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 140),
  description text not null default '' check (char_length(description) <= 600),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, poll_id)
);

create index community_poll_options_poll_sort_idx on public.community_poll_options (poll_id, sort_order, created_at);

create table public.community_poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.community_polls(id) on delete cascade,
  option_id uuid not null,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  vote_weight numeric(3,1) not null check (vote_weight in (1.0, 1.5, 2.0)),
  review_milestone_at_vote integer not null check (review_milestone_at_vote >= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (poll_id, voter_id),
  foreign key (option_id, poll_id) references public.community_poll_options(id, poll_id) on delete cascade
);

create index community_poll_votes_poll_option_idx on public.community_poll_votes (poll_id, option_id);
create index community_poll_votes_voter_idx on public.community_poll_votes (voter_id, updated_at desc);

create table public.community_feature_proposals (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 4 and 140),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  category_tag text not null default 'Producto' check (char_length(btrim(category_tag)) between 1 and 60),
  status text not null default 'pending' check (status in ('pending', 'approved_for_voting', 'rejected', 'implemented')),
  admin_note text not null default '' check (char_length(admin_note) <= 1000),
  linked_poll_id uuid references public.community_polls(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index community_feature_proposals_status_idx on public.community_feature_proposals (status, created_at desc);
create index community_feature_proposals_author_idx on public.community_feature_proposals (author_id, created_at desc);

alter table public.community_polls
  add column source_proposal_id uuid references public.community_feature_proposals(id) on delete set null;

alter table public.product_feedback
  add column linked_poll_id uuid references public.community_polls(id) on delete set null;

create index product_feedback_linked_poll_idx on public.product_feedback (linked_poll_id) where linked_poll_id is not null;

alter table public.community_polls enable row level security;
alter table public.community_poll_options enable row level security;
alter table public.community_poll_votes enable row level security;
alter table public.community_feature_proposals enable row level security;

revoke all on
  public.community_polls,
  public.community_poll_options,
  public.community_poll_votes,
  public.community_feature_proposals
from public, anon, authenticated;

grant select, insert, update, delete on
  public.community_polls,
  public.community_poll_options,
  public.community_poll_votes,
  public.community_feature_proposals
to service_role;

-- Update client reward notifications so unlocked milestones notify and link straight to Stats / Voting.
create or replace function private.refresh_client_reward(p_consumer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sessions integer;
  reviews integer;
  lifetime_sessions integer;
  cfg public.loyalty_settings;
  award record;
  notif_title text;
  notif_body text;
  notif_url text;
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
    if award.source = 'reviews' and award.milestone = 1 then
      notif_title := 'Estadísticas personales desbloqueadas';
      notif_body := 'Has alcanzado 1 reseña verificada. Ya puedes consultar horas entrenadas, gráficas mensuales, récords y rachas.';
      notif_url := '/cuenta/estadisticas';
    elsif award.source = 'reviews' and award.milestone = 5 then
      notif_title := 'Ya puedes votar próximas funcionalidades';
      notif_body := 'Has alcanzado 5 reseñas verificadas (Colaborador). Entra en Votaciones para decidir las siguientes mejoras con peso ×1.';
      notif_url := '/cuenta/votaciones';
    elsif award.source = 'reviews' and award.milestone = 15 then
      notif_title := 'CoachConnect Wrapped y voto ×1,5 activos';
      notif_body := 'Has alcanzado 15 reseñas verificadas. Ya tienes acceso a tu Wrapped, comparativas, informes y voto ×1,5.';
      notif_url := '/cuenta/estadisticas';
    elsif award.source = 'reviews' and award.milestone = 25 then
      notif_title := 'Nivel Embajador: voto ×2 y 10 € de saldo';
      notif_body := 'Has alcanzado 25 reseñas verificadas. Has ganado 10 € de saldo y tu voto en la comunidad vale ×2.';
      notif_url := '/cuenta/votaciones';
    elsif award.source = 'reviews' and award.milestone = 75 then
      notif_title := 'Ya puedes proponer nuevas funcionalidades';
      notif_body := 'Has alcanzado 75 reseñas verificadas (Embajador de élite). Envía tus ideas desde Votaciones para que pasen a revisión.';
      notif_url := '/cuenta/votaciones';
    else
      notif_title := award.milestone::text || case award.source when 'sessions' then ' sesiones asistidas' else ' reseñas verificadas' end;
      notif_body := case when award.amount_cents > 0 then 'Has ganado ' || trim_scale(award.amount_cents / 100.0)::text || ' € de saldo.'
        else 'Puedes ver tu progreso en Mi cuenta.' end;
      notif_url := '/cuenta/recompensas';
    end if;

    insert into public.notifications(user_id,kind,title,body,action_url)
    values (p_consumer_id,'client_reward',notif_title,notif_body,notif_url);
  end loop;
end;
$$;

-- Anonymous, strictly aggregated peer comparisons for COA-43 (never returns individual third-party data).
create or replace function public.client_stats_benchmarks(p_consumer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
with attended as (
  select
    b.consumer_id,
    count(*)::numeric as sessions,
    coalesce(sum(greatest(0, extract(epoch from (b.ends_at - b.starts_at)) / 3600.0)), 0)::numeric as hours,
    count(distinct cs.category_id)::numeric as categories
  from public.bookings b
  left join public.coach_services cs on cs.id = b.service_id
  where b.status = 'completed'
    and b.outcome_finalized_at is not null
    and b.outcome_status in ('attended','attended_with_issues','assumed_attended')
  group by b.consumer_id
),
me as (
  select
    coalesce((select sessions from attended where consumer_id = p_consumer_id), 0) as sessions,
    coalesce((select hours from attended where consumer_id = p_consumer_id), 0) as hours,
    coalesce((select categories from attended where consumer_id = p_consumer_id), 0) as categories
),
summary as (
  select
    count(*)::integer as sample_size,
    coalesce(round(avg(sessions), 1), 0) as avg_sessions,
    coalesce(round(avg(hours), 1), 0) as avg_hours,
    coalesce(round(avg(categories), 1), 0) as avg_categories,
    case when count(*) = 0 then 0
      else round((count(*) filter (where sessions <= (select sessions from me))::numeric / count(*)::numeric) * 100)::integer
    end as sessions_percentile,
    case when count(*) = 0 then 0
      else round((count(*) filter (where hours <= (select hours from me))::numeric / count(*)::numeric) * 100)::integer
    end as hours_percentile
  from attended
)
select jsonb_build_object(
  'sample_size', sample_size,
  'avg_sessions', avg_sessions,
  'avg_hours', avg_hours,
  'avg_categories', avg_categories,
  'sessions_percentile', sessions_percentile,
  'hours_percentile', hours_percentile
) from summary;
$$;

revoke all on function public.client_stats_benchmarks(uuid) from public, anon, authenticated;
grant execute on function public.client_stats_benchmarks(uuid) to service_role;

-- Seed two initial open community polls only when no polls exist yet so the feature is immediately usable.
do $$
declare
  multi_poll_id uuid;
  yes_no_poll_id uuid;
begin
  if not exists (select 1 from public.community_polls) then
    insert into public.community_polls (title, description, poll_type, status, category_tag)
    values (
      '¿Qué mejora priorizamos en las próximas semanas?',
      'Elige la funcionalidad que más te ayudaría a planificar tus entrenamientos y seguir tu evolución en CoachConnect.',
      'multi_choice',
      'open',
      'Entrenamientos'
    ) returning id into multi_poll_id;

    insert into public.community_poll_options (poll_id, label, description, sort_order) values
      (multi_poll_id, 'Rutinas y notas compartidas tras cada sesión', 'Resumen estructurado del entrenador con ejercicios, cargas y objetivos para la siguiente cita.', 1),
      (multi_poll_id, 'Sincronización con Apple Health y Google Fit', 'Importa duración, pulso y actividad semanal para enriquecer tus estadísticas personales.', 2),
      (multi_poll_id, 'Entrenamientos en pareja o grupo reducido', 'Reserva una misma sesión compartiendo coste con un amigo o familiar.', 3);

    insert into public.community_polls (title, description, poll_type, status, category_tag)
    values (
      '¿Añadimos recordatorios automáticos por WhatsApp antes de cada sesión?',
      'Estamos valorando activar avisos opcionales por WhatsApp 2 horas antes del entrenamiento además del correo y las notificaciones en la app.',
      'yes_no',
      'open',
      'Notificaciones'
    ) returning id into yes_no_poll_id;

    insert into public.community_poll_options (poll_id, label, description, sort_order) values
      (yes_no_poll_id, 'Sí, quiero implementarla', 'Me resultaría útil recibir avisos rápidos por WhatsApp antes de entrenar.', 1),
      (yes_no_poll_id, 'No es prioritaria ahora', 'Prefiero que el equipo dedique ese esfuerzo a otras mejoras.', 2);
  end if;
end;
$$;

notify pgrst, 'reload schema';
