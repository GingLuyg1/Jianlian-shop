-- Forward-only migration: create Supabase "Before User Created" Auth Hook guard function.
--
-- IMPORTANT DEPLOYMENT ORDER:
-- 1. Deploy the application release that stamps `app_metadata.signup_source`
--    (`server_verified` in /api/auth/register/complete and `server_guest` in /api/auth/guest-session)
--    BEFORE enabling this hook in Supabase Dashboard.
-- 2. Execute this SQL in Supabase SQL Editor (does NOT touch existing users, orders, or balances).
-- 3. In Supabase Dashboard -> Authentication -> Hooks -> Before User Created,
--    select Postgres function: `public.hook_before_user_created_guard` and enable it.
--
-- Security design:
-- - Allows server-verified OTP registrations (`app_metadata.signup_source = 'server_verified'`).
-- - Allows server-created isolated guest checkout sessions (`app_metadata.signup_source = 'server_guest'`).
-- - Allows Google OAuth signups (`app_metadata.provider = 'google'` or `providers` array contains `'google'`).
-- - Rejects all other direct `/auth/v1/signup` calls with HTTP 403.
-- - `app_metadata` cannot be forged by anon/authenticated clients via `/auth/v1/signup`.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace function public.hook_before_user_created_guard(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_app_metadata jsonb;
  v_signup_source text;
  v_provider text;
  v_providers jsonb;
begin
  v_app_metadata := coalesce(event -> 'user' -> 'app_metadata', '{}'::jsonb);
  v_signup_source := coalesce(v_app_metadata ->> 'signup_source', '');
  v_provider := lower(coalesce(v_app_metadata ->> 'provider', ''));
  v_providers := v_app_metadata -> 'providers';

  -- Allow trusted server-side admin.createUser() calls (OTP-verified signup & guest checkout).
  if v_signup_source in ('server_verified', 'server_guest') then
    return '{}'::jsonb;
  end if;

  -- Allow verified Google OAuth signups so one-click Google login keeps working for new users.
  if v_provider = 'google' then
    return '{}'::jsonb;
  end if;

  if jsonb_typeof(v_providers) = 'array' and (v_providers ? 'google') then
    return '{}'::jsonb;
  end if;

  -- Block direct anonymous /auth/v1/signup bypass attempts.
  return jsonb_build_object(
    'error',
    jsonb_build_object(
      'http_code', 403,
      'message', 'Direct signup is disabled. Please register via the official website.'
    )
  );
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created_guard(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created_guard(jsonb) from authenticated, anon, public;

commit;
