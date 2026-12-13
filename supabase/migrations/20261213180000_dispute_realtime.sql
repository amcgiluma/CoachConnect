-- Enable Supabase Realtime broadcasts for bilateral dispute messages and agreements
-- so both client and coach receive messages and proposals instantaneously.

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dispute_messages'
  ) then
    alter publication supabase_realtime add table public.dispute_messages;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dispute_agreements'
  ) then
    alter publication supabase_realtime add table public.dispute_agreements;
  end if;
end
$$;
