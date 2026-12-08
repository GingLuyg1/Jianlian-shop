-- ============================================================================
-- 2026-12-08 Follow-up Least-Privilege ACL Hardening (P1 IDOR + Final anon Alert)
--
--   1. [P1] public.get_order_refundable_amount(uuid):
--      Currently granted EXECUTE to `authenticated` without checking order
--      ownership inside the function body, allowing any signed-in user to probe
--      refundable amounts of arbitrary order UUIDs via direct PostgREST RPC.
--      All legitimate callers are internal SECURITY DEFINER refund RPCs
--      (create_refund_request, super_admin_direct_order_refund,
--      super_admin_process_refund_request, system_auto_refund_order_to_balance);
--      zero app/lib routes invoke it directly.
--      -> REVOKE from PUBLIC, anon, authenticated; GRANT only to service_role.
--
--   2. [P2] public.sync_order_addons_on_order_change():
--      Trigger function created in 20261208210000_product_value_added_services.sql
--      with default PUBLIC execute grant (the last remaining anon-callable
--      SECURITY DEFINER Security Advisor warning).
--      -> REVOKE from PUBLIC, anon, authenticated; GRANT only to service_role.
--
-- Safety guarantees:
--   - Forward-only, transactional, idempotent, zero business row mutations.
--   - Internal SECURITY DEFINER callers & table triggers continue working
--     uninterrupted under function owner privileges.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $revoke_followup$
declare
  v_sig text;
  v_oid oid;
begin
  foreach v_sig in array array[
    'public.get_order_refundable_amount(uuid)',
    'public.sync_order_addons_on_order_change()'
  ]
  loop
    v_oid := to_regprocedure(v_sig);
    if v_oid is not null then
      execute format('revoke all on function %s from public, anon, authenticated', v_oid::regprocedure);
      execute format('grant execute on function %s to service_role', v_oid::regprocedure);
    end if;
  end loop;
end
$revoke_followup$;

do $postcheck$
declare
  v_sig text;
  v_oid oid;
begin
  foreach v_sig in array array[
    'public.get_order_refundable_amount(uuid)',
    'public.sync_order_addons_on_order_change()'
  ]
  loop
    v_oid := to_regprocedure(v_sig);
    if v_oid is not null then
      if has_function_privilege('anon', v_oid, 'EXECUTE')
         or has_function_privilege('authenticated', v_oid, 'EXECUTE') then
        raise exception 'SEC_FOLLOWUP_POSTCHECK_ACL_NOT_REVOKED: %', v_sig;
      end if;
      if not has_function_privilege('service_role', v_oid, 'EXECUTE') then
        raise exception 'SEC_FOLLOWUP_POSTCHECK_SERVICE_ROLE_MISSING: %', v_sig;
      end if;
    end if;
  end loop;
end
$postcheck$;

commit;
