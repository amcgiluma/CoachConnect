alter table public.product_feedback
  add column author_id uuid references public.profiles(id) on delete set null,
  add column reply text check (char_length(btrim(reply)) between 1 and 2000),
  add column replied_at timestamptz,
  add column replied_by uuid references public.profiles(id) on delete set null;

create index product_feedback_author_created_idx on public.product_feedback(author_id, created_at desc);
create index product_feedback_replied_by_idx on public.product_feedback(replied_by) where replied_by is not null;

create table public.feedback_settings (
  id integer primary key check (id = 1),
  cooldown_minutes integer not null default 60 check (cooldown_minutes between 1 and 10080)
);
insert into public.feedback_settings(id) values (1);
alter table public.feedback_settings enable row level security;
revoke all on public.feedback_settings from public, anon, authenticated;
grant select, update on public.feedback_settings to service_role;

-- Serialize submissions from the same account, including concurrent requests on different API workers.
create function public.submit_account_feedback(
  p_author uuid, p_email text, p_submission uuid, p_kind text, p_message text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  next_allowed timestamptz;
  prior public.product_feedback%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_author::text, 0));
  select * into prior from public.product_feedback where submission_id = p_submission;
  if found then
    return jsonb_build_object('received', prior.author_id is not distinct from p_author
      and prior.kind = p_kind and prior.message = p_message);
  end if;
  select f.created_at + make_interval(mins => s.cooldown_minutes) into next_allowed
  from public.product_feedback f cross join public.feedback_settings s
  where f.author_id = p_author order by f.created_at desc limit 1;
  if next_allowed > clock_timestamp() then
    return jsonb_build_object('retry_after', ceil(extract(epoch from next_allowed - clock_timestamp())));
  end if;
  insert into public.product_feedback(author_id, contact_email, submission_id, kind, message, created_at)
  values (p_author, p_email, p_submission, p_kind, p_message, clock_timestamp());
  return jsonb_build_object('received', true);
end;
$$;
revoke all on function public.submit_account_feedback(uuid,text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.submit_account_feedback(uuid,text,uuid,text,text) to service_role;

-- Archiving is independent of the moderation decision visible to the reporter.
alter table public.reports add column archived_at timestamptz;

alter table public.messages add column delivered_at timestamptz;

create function public.acknowledge_messages(p_conversation uuid, p_user uuid, p_ids uuid[], p_read boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  latest public.messages%rowtype;
begin
  if not exists (select from public.conversations where id = p_conversation and p_user in (coach_id, consumer_id)) then
    raise exception 'Conversación no encontrada';
  end if;
  update public.messages set delivered_at = coalesce(delivered_at, now()),
    read_at = case when p_read then coalesce(read_at, now()) else read_at end
  where conversation_id = p_conversation and sender_id <> p_user and id = any(p_ids)
    and (delivered_at is null or (p_read and read_at is null));
  if p_read then
    select * into latest from public.messages
    where conversation_id = p_conversation and sender_id <> p_user and id = any(p_ids)
    order by created_at desc limit 1;
    if found then
      insert into public.conversation_read_states(conversation_id, user_id, last_read_at, last_read_message_id)
        values (p_conversation, p_user, latest.created_at, latest.id)
      on conflict (conversation_id, user_id) do update
        set last_read_at = excluded.last_read_at, last_read_message_id = excluded.last_read_message_id, updated_at = now()
        where public.conversation_read_states.last_read_at < excluded.last_read_at;
    end if;
  end if;
  return jsonb_build_object('received', true);
end;
$$;
revoke all on function public.acknowledge_messages(uuid,uuid,uuid[],boolean) from public, anon, authenticated;
grant execute on function public.acknowledge_messages(uuid,uuid,uuid[],boolean) to service_role;

-- Reporter RLS allows reading one's own case. Internal notes stay in the admin API.
revoke select on public.reports from authenticated;
grant select (id, reporter_id, conversation_id, message_id, reported_user_id, reason, details, status, created_at)
  on public.reports to authenticated;
