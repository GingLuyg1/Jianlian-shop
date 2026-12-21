-- Forward-only migration: admin_mfa_recovery_codes
-- Spec v1.1 §4.2: Store SHA-256 hashed one-time recovery codes for admin TOTP MFA recovery.
-- Strictly RLS-locked to service_role only; never mutates existing business data or runtime switches.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.admin_mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint admin_mfa_recovery_codes_code_hash_sha256_check
    check (code_hash ~ '^[0-9a-f]{64}$')
);

comment on table public.admin_mfa_recovery_codes is
  'SHA-256 hashed one-time recovery codes for admin TOTP MFA factor unbind/re-enroll flow. Accessible only by service_role.';

create unique index if not exists admin_mfa_recovery_codes_user_code_hash_uidx
  on public.admin_mfa_recovery_codes (user_id, code_hash);

create index if not exists admin_mfa_recovery_codes_user_unused_idx
  on public.admin_mfa_recovery_codes (user_id, created_at desc)
  where used_at is null;

alter table public.admin_mfa_recovery_codes enable row level security;
alter table public.admin_mfa_recovery_codes force row level security;

drop policy if exists "service_role_full_access" on public.admin_mfa_recovery_codes;
create policy "service_role_full_access"
  on public.admin_mfa_recovery_codes
  as permissive
  for all
  to service_role
  using (true)
  with check (true);

revoke all on table public.admin_mfa_recovery_codes from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_mfa_recovery_codes to service_role;

-- Atomic single-use recovery code consumption.
-- Guarantees under real database concurrency that at most one caller consumes a given code.
create or replace function public.consume_admin_mfa_recovery_code(
  p_user_id uuid,
  p_code_hash text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_consumed_id uuid;
begin
  if not (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  ) then
    raise exception 'ADMIN_MFA_RECOVERY_REQUIRES_SERVICE_ROLE' using errcode = '42501';
  end if;

  if p_user_id is null or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  update public.admin_mfa_recovery_codes
     set used_at = now()
   where user_id = p_user_id
     and code_hash = p_code_hash
     and used_at is null
   returning id into v_consumed_id;

  return v_consumed_id;
end;
$$;

revoke all on function public.consume_admin_mfa_recovery_code(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_admin_mfa_recovery_code(uuid, text) to service_role;

-- Atomic replacement of an admin's recovery code set (exactly 8 unique SHA-256 hashes).
create or replace function public.replace_admin_mfa_recovery_codes(
  p_user_id uuid,
  p_code_hashes text[]
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_hash text;
  v_distinct_count integer;
  v_inserted integer;
begin
  if not (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  ) then
    raise exception 'ADMIN_MFA_RECOVERY_REQUIRES_SERVICE_ROLE' using errcode = '42501';
  end if;

  if p_user_id is null or p_code_hashes is null or array_length(p_code_hashes, 1) <> 8 then
    raise exception 'ADMIN_MFA_RECOVERY_CODES_INVALID_COUNT' using errcode = '22023';
  end if;

  foreach v_hash in array p_code_hashes loop
    if v_hash is null or v_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'ADMIN_MFA_RECOVERY_CODES_INVALID_HASH' using errcode = '22023';
    end if;
  end loop;

  select count(distinct h) into v_distinct_count from unnest(p_code_hashes) as h;
  if v_distinct_count <> 8 then
    raise exception 'ADMIN_MFA_RECOVERY_CODES_DUPLICATE_HASH' using errcode = '22023';
  end if;

  -- Serialize concurrent replacements per admin user.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20261221));

  delete from public.admin_mfa_recovery_codes
   where user_id = p_user_id;

  insert into public.admin_mfa_recovery_codes (user_id, code_hash)
  select p_user_id, h
    from unnest(p_code_hashes) as h;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.replace_admin_mfa_recovery_codes(uuid, text[]) from public, anon, authenticated;
grant execute on function public.replace_admin_mfa_recovery_codes(uuid, text[]) to service_role;

-- Revoke all remaining unused recovery codes for an admin user (called after TOTP factor deletion).
create or replace function public.revoke_admin_mfa_recovery_codes(
  p_user_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_revoked integer;
begin
  if not (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  ) then
    raise exception 'ADMIN_MFA_RECOVERY_REQUIRES_SERVICE_ROLE' using errcode = '42501';
  end if;

  if p_user_id is null then
    return 0;
  end if;

  update public.admin_mfa_recovery_codes
     set used_at = now()
   where user_id = p_user_id
     and used_at is null;

  get diagnostics v_revoked = row_count;
  return v_revoked;
end;
$$;

revoke all on function public.revoke_admin_mfa_recovery_codes(uuid) from public, anon, authenticated;
grant execute on function public.revoke_admin_mfa_recovery_codes(uuid) to service_role;

commit;
