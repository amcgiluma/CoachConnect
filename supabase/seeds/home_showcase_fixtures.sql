-- Run explicitly on a test database. Local API needs SHOWCASE_FIXTURES_ENABLED=true.
begin;

create temporary table showcase_fixtures on commit drop as
select
  ('c0420000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid as id,
  ('c0420001-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid as service_id,
  ('coach-demo-' || n || '@example.invalid') as email,
  first_name || ' ' || family_name || ' (demo)' as name,
  n, city, category, subcategory, service, avatar
from (values
 (1,'Diego','Ortiz','Madrid','fitness','funcional','Fuerza funcional','diego-ortiz'),
 (2,'Inés','Martín','Barcelona','mobility','movilidad','Movilidad para deportistas','ines-martin'),
 (3,'Laura','Cano','Valencia','running','running-road','Prepara tu primer 10K','laura-cano'),
 (4,'Marcos','Sanz','Bilbao','sport','rendimiento','Rendimiento en pista','marcos-sanz'),
 (5,'Clara','Vidal','Sevilla','dance','contemporaneo','Danza contemporánea',null),
 (6,'Álvaro','Paz','Málaga','martial','boxeo','Fundamentos de boxeo',null),
 (7,'Nerea','Costa','Zaragoza','outdoor','grupo','Fuerza al aire libre',null),
 (8,'Pablo','Luna','Alicante','wellbeing','habitos','Movimiento y bienestar',null),
 (9,'Sara','Mena','Madrid','fitness','musculacion','Fuerza y técnica',null),
 (10,'Javier','Ríos','Barcelona','running','running-road','Plan de media maratón',null),
 (11,'Noa','Campos','Valencia','mobility','flexibilidad','Movilidad y recuperación',null),
 (12,'David','Soto','Sevilla','sport','rendimiento','Preparación para competición',null),
 (13,'Alba','Torres','Madrid','martial','muay-thai','Iniciación a muay thai',null),
 (14,'Hugo','Rey','Barcelona','fitness','calistenia','Calistenia desde cero',null),
 (15,'Eva','Romero','Valencia','outdoor','parque','Circuito en el parque',null),
 (16,'Martín','Sol','Bilbao','running','running-road','Técnica de carrera',null),
 (17,'Lucía','Ferrer','Sevilla','dance','danza-urbana','Iniciación a danza urbana',null),
 (18,'Leo','Rubio','Málaga','mobility','movilidad','Movilidad para el día a día',null),
 (19,'Marta','Sierra','Zaragoza','wellbeing','habitos','Respiración y movimiento',null),
 (20,'Adrián','Nadal','Alicante','sport','rendimiento','Agilidad y coordinación',null),
 (21,'Irene','Román','Madrid','running','running-road','Entrenamiento de resistencia',null),
 (22,'Pau','Durán','Barcelona','fitness','funcional','Entrenamiento personal de fuerza',null),
 (23,'Julia','Roca','Valencia','dance','contemporaneo','Técnica y expresión corporal',null),
 (24,'Bruno','Gil','Sevilla','outdoor','grupo','Acondicionamiento al aire libre',null)
) fixture(n,first_name,family_name,city,category,subcategory,service,avatar);

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select id,email,'authenticated','authenticated',jsonb_build_object('full_name',name)
from showcase_fixtures on conflict (id) do nothing;

update public.profiles p set role='coach',display_name=f.name,city=f.city,
  avatar_url=case when f.avatar is not null then '/images/coaches/' || f.avatar || '.avif' end
from showcase_fixtures f where p.id=f.id;

insert into public.coach_profiles(user_id,headline,bio,city,mode,verification_status,stripe_account_id)
select id,service,'Perfil ficticio para probar el escaparate de CoachConnect.',city,'hibrido','verified','coachconnect_showcase_fixture'
from showcase_fixtures on conflict (user_id) do nothing;

insert into public.coach_services(id,coach_id,category_id,name,mode,duration_minutes,price_cents,package_size,offer_type)
select f.service_id,f.id,c.id,f.service,'hibrido',50,8000 + f.n * 200,4,'flex_pack'
from showcase_fixtures f
join public.categories parent on parent.slug=f.category and parent.parent_id is null and parent.active
join public.categories c on c.slug=f.subcategory and c.parent_id=parent.id and c.active
on conflict (id) do update set category_id=excluded.category_id, name=excluded.name
where public.coach_services.coach_id=excluded.coach_id;

insert into public.coach_recognition_states(coach_id,tier,verified_since,last_evaluated_at,rising_star_active,completed_sessions_total)
select id,case when n>12 then 'verified' else (array['destacado_s','destacado_ss','destacado_sss'])[1+(n-1)%3] end,
  case when n>12 then now() else now() - interval '1 year' end,now(),n>12,case when n>12 then 0 else 80 end
from showcase_fixtures on conflict (coach_id) do update set
  tier=excluded.tier,verified_since=excluded.verified_since,last_evaluated_at=excluded.last_evaluated_at,
  rising_star_active=excluded.rising_star_active,completed_sessions_total=excluded.completed_sessions_total;

update public.showcase_settings set featured_count=10,rising_count=10 where id=1;

commit;
