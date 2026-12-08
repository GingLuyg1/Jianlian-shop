-- ============================================================================
-- 2026-12-08 5SIM Temp Phone Activations Least-Privilege ACL Hardening
--
-- public.temp_phone_activations contains sensitive internal procurement columns
-- (upstream_order_id, upstream_cost_usd, exchange_rate, refund_transaction_no).
-- Because RLS policies only filter rows (not columns) and all buyer API routes
-- already authenticate via Next.js server routes + service_role with an explicit
-- buyer-safe field whitelist, revoke all direct anon/authenticated table access
-- and drop permissive authenticated SELECT policies.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $harden_temp_phone_acl$
begin
  if to_regclass('public.temp_phone_activations') is not null then
    drop policy if exists "Users can read own temp phone activations" on public.temp_phone_activations;
    drop policy if exists "Admins can read all temp phone activations" on public.temp_phone_activations;

    revoke all on table public.temp_phone_activations from public, anon, authenticated;
    grant all on table public.temp_phone_activations to service_role;

    if has_table_privilege('anon', 'public.temp_phone_activations', 'SELECT')
       or has_table_privilege('authenticated', 'public.temp_phone_activations', 'SELECT') then
      raise exception 'FIVESIM_ACL_POSTCHECK_DIRECT_SELECT_REMAINS';
    end if;
  end if;
end
$harden_temp_phone_acl$;

commit;
