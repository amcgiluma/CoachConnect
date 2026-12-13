-- Ensure API service_role and authenticated roles have table privileges on dispute tables.
-- Without explicit GRANTs, PostgREST returns "permission denied for table dispute_messages/dispute_agreements".

grant select, insert, update, delete on public.dispute_messages to service_role;
grant select, insert, update, delete on public.dispute_agreements to service_role;

grant select on public.dispute_messages to authenticated;
grant select on public.dispute_agreements to authenticated;
