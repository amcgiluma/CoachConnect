create table public.product_feedback (
  id bigint generated always as identity primary key,
  submission_id uuid not null unique,
  kind text not null check (kind in ('problem', 'suggestion')),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  contact_email text check (char_length(contact_email) between 1 and 254),
  status text not null default 'new' check (status in ('new', 'reviewing', 'closed')),
  created_at timestamptz not null default now()
);

create index product_feedback_status_id_idx on public.product_feedback (status, id);

alter table public.product_feedback enable row level security;
revoke all on table public.product_feedback from public, anon, authenticated, service_role;
grant select, insert, update on table public.product_feedback to service_role;
revoke all on sequence public.product_feedback_id_seq from public, anon, authenticated, service_role;
grant usage on sequence public.product_feedback_id_seq to service_role;
