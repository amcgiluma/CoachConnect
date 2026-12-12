-- Grant explicit table privileges for Together tables (matching CoachConnect hardened default privileges)

revoke all on table
  public.together_friend_codes,
  public.together_privacy_settings,
  public.together_friendships,
  public.together_groups,
  public.together_group_members,
  public.together_challenges,
  public.together_wrapped_editions
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.together_friend_codes,
  public.together_privacy_settings,
  public.together_friendships,
  public.together_groups,
  public.together_group_members,
  public.together_challenges,
  public.together_wrapped_editions
to service_role;

-- Authenticated reads/writes remain strictly guarded by existing RLS policies
grant select, insert, update on table
  public.together_friend_codes,
  public.together_privacy_settings
to authenticated;

grant select on table
  public.together_friendships,
  public.together_groups,
  public.together_group_members,
  public.together_challenges,
  public.together_wrapped_editions
to authenticated;
