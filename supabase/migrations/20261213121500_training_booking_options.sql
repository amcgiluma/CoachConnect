alter table public.coach_services
  drop constraint coach_services_booking_window_check,
  add constraint coach_services_booking_window_check check (booking_window_days between 1 and 731),
  add column booking_start_date date,
  add column booking_end_date date,
  add column excluded_weeks date[] not null default '{}',
  add column public_area jsonb,
  add column public_city text,
  add constraint coach_services_booking_dates_check check (
    (booking_start_date is null and booking_end_date is null) or
    (booking_start_date is not null and booking_end_date is not null
      and booking_end_date - booking_start_date between 0 and 731)
  );

alter table public.group_session_schedules
  drop constraint group_session_schedules_horizon_weeks_check,
  add constraint group_session_schedules_horizon_weeks_check check (horizon_weeks between 1 and 105);

-- Only an explicitly published venue belongs on the public profile.
alter table public.coach_profiles add column public_venue jsonb;
alter table public.messages add column service_id uuid references public.coach_services(id) on delete set null;
create index messages_service_id_idx on public.messages(service_id) where service_id is not null;
