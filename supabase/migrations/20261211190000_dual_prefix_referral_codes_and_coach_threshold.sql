-- COA-10 + COA-12: Separate referral codes per program (CLI- for clients, COA- for coaches)
-- with mandatory 3-letter differentiating prefixes, and default invited coach qualification
-- thresholds set to 1 verified paid session with 1 client (both configurable in Admin).

-- 1. Update default invited coach qualification thresholds to 1 session & 1 distinct client.
alter table public.referral_settings
  alter column coach_qualifying_min_sessions set default 1,
  alter column coach_qualifying_min_clients set default 1;

update public.referral_settings
set coach_qualifying_min_sessions = 1,
    coach_qualifying_min_clients = 1,
    updated_at = now()
where id = 1
  and coach_qualifying_min_sessions = 3
  and coach_qualifying_min_clients = 2;

-- 2. Support one client code (CLI-...) and one coach code (COA-...) per user.
alter table public.referral_codes
  add column if not exists program text not null default 'client';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'referral_codes_program_check'
  ) then
    alter table public.referral_codes
      add constraint referral_codes_program_check
      check (program in ('client', 'coach'));
  end if;
end $$;

-- Prefix any existing unprefixed client codes with CLI- (safely truncated to 24 chars).
update public.referral_codes
set code = rtrim(left('CLI-' || upper(code), 24), '-_'),
    updated_at = now()
where program = 'client'
  and upper(code) not like 'CLI-%';

-- Prefix any existing unprefixed coach codes with COA- (if any).
update public.referral_codes
set code = rtrim(left('COA-' || upper(code), 24), '-_'),
    updated_at = now()
where program = 'coach'
  and upper(code) not like 'COA-%';

-- Change primary key from (user_id) to (user_id, program).
alter table public.referral_codes
  drop constraint if exists referral_codes_pkey;

alter table public.referral_codes
  add primary key (user_id, program);

-- Enforce mandatory 3-letter differentiating prefix per program.
alter table public.referral_codes
  drop constraint if exists referral_codes_code_check;

alter table public.referral_codes
  drop constraint if exists referral_codes_prefix_check;

alter table public.referral_codes
  add constraint referral_codes_prefix_check
  check (
    char_length(code) between 6 and 24
    and (
      (program = 'client' and code ~ '^CLI-[A-Z0-9][A-Z0-9_-]{0,18}[A-Z0-9]$')
      or (program = 'coach' and code ~ '^COA-[A-Z0-9][A-Z0-9_-]{0,18}[A-Z0-9]$')
    )
  );

notify pgrst, 'reload schema';
