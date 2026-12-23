-- ============================================================================
-- Forward-only migration: atomic_bind_guest_order
-- Purpose:
--   [P1-5] Create atomic SECURITY DEFINER RPC
--   `public.atomic_bind_guest_order(uuid, uuid, text, uuid)` strictly restricted
--   to `service_role` (compatible with legacy JWT and Supabase `sb_secret_`).
--
-- Security & Data-Integrity Invariants:
--   - Caller must be `service_role` (3-source check).
--   - Target user must be an active, verified non-guest formal account.
--   - Source order must be locked `FOR UPDATE`, token hash must match and not be
--     revoked or expired, and source owner must match `p_expected_guest_user_id`
--     (either NULL or a verified guest account — never another formal account).
--   - Order MUST be paid (`payment_status in ('paid','partially_refunded','refunded')`
--     or `paid_at is not null`) and NOT in unpaid/closed states
--     (`pending_payment`, `cancelled`, `expired`, `failed`).
--   - Refuses binding when any in-flight `payment_sessions` (`pending`/`processing`)
--     or in-flight `refund_requests` (`requested`/`reviewing`/`approved`/`processing`)
--     exists for the order.
--   - Atomically migrates `orders` and ALL order-scoped dependent tables scoped
--     strictly to this order and original owner (`order_deliveries`,
--     `order_payments`, `payment_sessions`, `refund_requests`,
--     `api_otp_mailboxes`, `temp_phone_activations`, `coupon_redemptions`,
--     `support_tickets`, `order_agreement_acceptances`, `order_evidence_events`),
--     eliminating orphaned assets and handling `client_request_id` uniqueness.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ----------------------------------------------------------------------------
-- 0. Fail-Closed Preflight
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.orders') is null
     or to_regclass('public.profiles') is null
     or to_regclass('auth.users') is null then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_PREFLIGHT_CORE_TABLES_MISSING';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'user_id'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'order_no'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'status'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'payment_status'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'order_query_token_hash'
  ) then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_PREFLIGHT_ORDERS_COLUMNS_MISSING';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Atomic RPC: public.atomic_bind_guest_order
-- ----------------------------------------------------------------------------
create or replace function public.atomic_bind_guest_order(
  p_order_id uuid,
  p_target_user_id uuid,
  p_expected_token_hash text,
  p_expected_guest_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
  v_now timestamptz := now();
  v_order public.orders;
  v_source_user_id uuid;
  v_migrated_from_guest boolean := false;
  v_target_email text;
  v_target_is_anon boolean;
  v_target_app_guest boolean;
  v_target_account_status text;
  v_target_profile_found boolean := false;
  v_source_is_guest boolean := false;
  v_source_is_admin boolean := false;
  v_has_orders_paid_at boolean := false;
  v_has_orders_client_request_id boolean := false;
  v_order_paid_at timestamptz := null;
  v_order_is_paid boolean := false;
  v_has_in_flight_payment boolean := false;
  v_has_in_flight_refund boolean := false;
  v_has_support_order_id boolean := false;
  v_has_support_order_no boolean := false;
  v_row_count integer := 0;
  v_moved_deliveries integer := 0;
  v_moved_payments integer := 0;
  v_moved_sessions integer := 0;
  v_moved_refunds integer := 0;
  v_moved_mailboxes integer := 0;
  v_moved_activations integer := 0;
  v_moved_coupons integer := 0;
  v_moved_tickets integer := 0;
  v_moved_agreements integer := 0;
  v_moved_evidence integer := 0;
begin
  -- 1. Strict service_role authorization (legacy JWT + Supabase sb_secret_)
  if not v_is_service then
    raise exception 'BIND_GUEST_ORDER_REQUIRES_SERVICE_ROLE' using errcode = '42501';
  end if;

  if pg_catalog.current_setting('role', true) = 'service_role'
     and coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = '' then
    perform pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
  end if;

  if p_order_id is null
     or p_target_user_id is null
     or nullif(btrim(coalesce(p_expected_token_hash, '')), '') is null then
    raise exception 'BIND_GUEST_ORDER_INVALID_INPUT' using errcode = '22023';
  end if;

  -- 2. Verify target user is an active, formal non-guest account
  select lower(btrim(coalesce(u.email, ''))),
         coalesce(u.is_anonymous, false),
         lower(btrim(coalesce(u.raw_app_meta_data->>'is_guest', ''))) = 'true'
    into v_target_email, v_target_is_anon, v_target_app_guest
  from auth.users u
  where u.id = p_target_user_id;

  if not found then
    raise exception 'BIND_GUEST_ORDER_TARGET_NOT_FOUND' using errcode = '22023';
  end if;

  if v_target_is_anon or v_target_app_guest or v_target_email like '%@guest.jianlian.shop' then
    raise exception 'BIND_GUEST_ORDER_TARGET_IS_GUEST' using errcode = '42501';
  end if;

  select lower(btrim(coalesce(p.account_status, 'active'))), true
    into v_target_account_status, v_target_profile_found
  from public.profiles p
  where p.id = p_target_user_id;

  if not coalesce(v_target_profile_found, false)
     or coalesce(v_target_account_status, 'active') in ('disabled', 'deleted') then
    raise exception 'BIND_GUEST_ORDER_TARGET_INACTIVE' using errcode = '42501';
  end if;

  -- 3. Lock target order row FOR UPDATE
  select *
    into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'BIND_GUEST_ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Idempotent return when already bound to this user
  if v_order.user_id = p_target_user_id then
    return jsonb_build_object(
      'ok', true,
      'already_bound', true,
      'order_id', v_order.id,
      'order_no', v_order.order_no,
      'migrated_from_guest', false
    );
  end if;

  -- 4. Verify order query token validity (unrevoked, unexpired, exact hash match)
  if v_order.order_query_token_revoked_at is not null
     or (v_order.order_query_token_expires_at is not null and v_order.order_query_token_expires_at <= v_now)
     or coalesce(v_order.order_query_token_hash, '') <> p_expected_token_hash then
    raise exception 'BIND_GUEST_ORDER_INVALID_TOKEN' using errcode = '42501';
  end if;

  -- 5. Verify source owner matches expectation and is either NULL or a guest account
  if v_order.user_id is distinct from p_expected_guest_user_id then
    raise exception 'BIND_GUEST_ORDER_OWNER_CHANGED' using errcode = '40001';
  end if;

  v_source_user_id := v_order.user_id;
  if v_source_user_id is not null then
    -- OWASP baseline: NEVER trust client-mutable raw_user_meta_data for guest identification,
    -- restrict synthetic email match strictly to @guest.jianlian.shop, and forbid non-user/admin accounts.
    select (
      coalesce(p.role, 'user') = 'user'
      and (
        coalesce(au.is_anonymous, false) = true
        or lower(btrim(coalesce(au.email, ''))) like '%@guest.jianlian.shop'
        or lower(btrim(coalesce(au.raw_app_meta_data->>'is_guest', ''))) = 'true'
        or lower(btrim(coalesce(p.email, ''))) like '%@guest.jianlian.shop'
      )
    )
      into v_source_is_guest
    from auth.users au
    left join public.profiles p on p.id = au.id
    where au.id = v_source_user_id;

    if to_regclass('public.admin_users') is not null then
      execute 'select exists(select 1 from public.admin_users where user_id = $1)'
        into v_source_is_admin
        using v_source_user_id;
      if coalesce(v_source_is_admin, false) then
        v_source_is_guest := false;
      end if;
    end if;

    if not coalesce(v_source_is_guest, false) then
      raise exception 'BIND_GUEST_ORDER_ALREADY_BOUND_OTHER_USER' using errcode = '42501';
    end if;
    v_migrated_from_guest := true;
  end if;

  -- 6. Verify order is genuinely paid (unpaid/cancelled/expired/failed orders cannot be bound)
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'paid_at'
  ) into v_has_orders_paid_at;

  if v_has_orders_paid_at then
    execute 'select paid_at from public.orders where id = $1'
      into v_order_paid_at
      using p_order_id;
  end if;

  v_order_is_paid := (
    lower(coalesce(v_order.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
    or v_order_paid_at is not null
  ) and lower(coalesce(v_order.status, '')) not in ('pending_payment', 'cancelled', 'expired', 'failed');

  if not v_order_is_paid then
    raise exception 'ORDER_NOT_PAID_CANNOT_BIND' using errcode = 'P0001';
  end if;

  -- 7. Refuse binding if any in-flight payment session or refund request exists
  if to_regclass('public.payment_sessions') is not null then
    execute $sql$
      select exists (
        select 1
        from public.payment_sessions ps
        where lower(coalesce(ps.business_type, '')) = 'order'
          and (ps.business_id = $1 or ps.business_no = $2)
          and lower(coalesce(ps.status, '')) in ('pending', 'processing')
      )
    $sql$
      into v_has_in_flight_payment
      using p_order_id, v_order.order_no;

    if v_has_in_flight_payment then
      raise exception 'ORDER_HAS_IN_FLIGHT_PAYMENT_SESSION' using errcode = 'P0001';
    end if;
  end if;

  if to_regclass('public.refund_requests') is not null then
    execute $sql$
      select exists (
        select 1
        from public.refund_requests rr
        where rr.order_id = $1
          and lower(coalesce(rr.status, '')) in ('requested', 'reviewing', 'approved', 'processing')
      )
    $sql$
      into v_has_in_flight_refund
      using p_order_id;

    if v_has_in_flight_refund then
      raise exception 'ORDER_HAS_IN_FLIGHT_REFUND_REQUEST' using errcode = 'P0001';
    end if;
  end if;

  -- 8. Update orders row (safely resolving client_request_id uniqueness collision)
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'client_request_id'
  ) into v_has_orders_client_request_id;

  if v_has_orders_client_request_id then
    execute $sql$
      update public.orders o
         set user_id = $1,
             order_query_token_revoked_at = $2,
             client_request_id = case
               when o.client_request_id is not null
                and btrim(o.client_request_id) <> ''
                and exists (
                  select 1
                  from public.orders existing_o
                  where existing_o.user_id = $1
                    and existing_o.client_request_id = o.client_request_id
                    and existing_o.id <> o.id
                )
               then null
               else o.client_request_id
             end,
             updated_at = $2
       where o.id = $3
    $sql$
      using p_target_user_id, v_now, p_order_id;
  else
    update public.orders
       set user_id = p_target_user_id,
           order_query_token_revoked_at = v_now,
           updated_at = v_now
     where id = p_order_id;
  end if;

  -- 9. Atomically migrate all order-scoped related tables scoped to original owner
  if to_regclass('public.order_deliveries') is not null then
    execute $sql$
      update public.order_deliveries
         set user_id = $1, updated_at = $2
       where order_id = $3
         and ($4::uuid is null and user_id is null or user_id = $4 or user_id is null)
    $sql$
      using p_target_user_id, v_now, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_deliveries := v_row_count;
  end if;

  if to_regclass('public.order_payments') is not null then
    execute $sql$
      update public.order_payments
         set user_id = $1, updated_at = $2
       where order_id = $3
         and (user_id is not distinct from $4 or user_id is null)
    $sql$
      using p_target_user_id, v_now, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_payments := v_row_count;
  end if;

  if to_regclass('public.payment_sessions') is not null then
    execute $sql$
      update public.payment_sessions
         set user_id = $1, updated_at = $2
       where lower(coalesce(business_type, '')) = 'order'
         and (business_id = $3 or business_no = $4)
         and (user_id is not distinct from $5 or user_id is null)
    $sql$
      using p_target_user_id, v_now, p_order_id, v_order.order_no, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_sessions := v_row_count;
  end if;

  if to_regclass('public.refund_requests') is not null then
    execute $sql$
      update public.refund_requests rr
         set user_id = $1,
             client_request_id = case
               when rr.client_request_id is not null
                and rr.client_request_id <> ''
                and exists (
                  select 1
                  from public.refund_requests existing_rr
                  where existing_rr.user_id = $1
                    and existing_rr.client_request_id = rr.client_request_id
                    and existing_rr.id <> rr.id
                )
               then null
               else rr.client_request_id
             end,
             updated_at = $2
       where rr.order_id = $3
         and (rr.user_id is not distinct from $4 or rr.user_id is null)
    $sql$
      using p_target_user_id, v_now, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_refunds := v_row_count;
  end if;

  if to_regclass('public.api_otp_mailboxes') is not null then
    execute $sql$
      update public.api_otp_mailboxes
         set user_id = $1, updated_at = $2
       where order_id = $3
         and (user_id is not distinct from $4 or user_id is null)
    $sql$
      using p_target_user_id, v_now, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_mailboxes := v_row_count;
  end if;

  if to_regclass('public.temp_phone_activations') is not null then
    execute $sql$
      update public.temp_phone_activations
         set user_id = $1, updated_at = $2
       where order_id = $3
         and (user_id is not distinct from $4 or user_id is null)
    $sql$
      using p_target_user_id, v_now, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_activations := v_row_count;
  end if;

  if to_regclass('public.coupon_redemptions') is not null then
    execute $sql$
      update public.coupon_redemptions
         set user_id = $1
       where order_id = $2
         and (user_id is not distinct from $3 or user_id is null)
    $sql$
      using p_target_user_id, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_coupons := v_row_count;
  end if;

  if to_regclass('public.support_tickets') is not null then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'support_tickets' and column_name = 'order_id'
    ) into v_has_support_order_id;
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'support_tickets' and column_name = 'order_no'
    ) into v_has_support_order_no;

    if v_has_support_order_id and v_has_support_order_no then
      execute $sql$
        update public.support_tickets
           set user_id = $1
         where (order_id = $2 or order_no = $3)
           and (user_id is not distinct from $4 or user_id is null)
      $sql$
        using p_target_user_id, p_order_id, v_order.order_no, v_source_user_id;
      get diagnostics v_row_count = row_count;
      v_moved_tickets := v_row_count;
    elsif v_has_support_order_id then
      execute $sql$
        update public.support_tickets
           set user_id = $1
         where order_id = $2
           and (user_id is not distinct from $3 or user_id is null)
      $sql$
        using p_target_user_id, p_order_id, v_source_user_id;
      get diagnostics v_row_count = row_count;
      v_moved_tickets := v_row_count;
    elsif v_has_support_order_no then
      execute $sql$
        update public.support_tickets
           set user_id = $1
         where order_no = $2
           and (user_id is not distinct from $3 or user_id is null)
      $sql$
        using p_target_user_id, v_order.order_no, v_source_user_id;
      get diagnostics v_row_count = row_count;
      v_moved_tickets := v_row_count;
    end if;
  end if;

  if to_regclass('public.order_agreement_acceptances') is not null then
    execute $sql$
      update public.order_agreement_acceptances
         set user_id = $1
       where order_id = $2
         and (user_id is not distinct from $3 or user_id is null)
    $sql$
      using p_target_user_id, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_agreements := v_row_count;
  end if;

  if to_regclass('public.order_evidence_events') is not null then
    execute $sql$
      update public.order_evidence_events
         set user_id = $1
       where order_id = $2
         and (user_id is not distinct from $3 or user_id is null)
    $sql$
      using p_target_user_id, p_order_id, v_source_user_id;
    get diagnostics v_row_count = row_count;
    v_moved_evidence := v_row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'already_bound', false,
    'order_id', v_order.id,
    'order_no', v_order.order_no,
    'migrated_from_guest', v_migrated_from_guest,
    'moved_related', jsonb_build_object(
      'order_deliveries', v_moved_deliveries,
      'order_payments', v_moved_payments,
      'payment_sessions', v_moved_sessions,
      'refund_requests', v_moved_refunds,
      'api_otp_mailboxes', v_moved_mailboxes,
      'temp_phone_activations', v_moved_activations,
      'coupon_redemptions', v_moved_coupons,
      'support_tickets', v_moved_tickets,
      'order_agreement_acceptances', v_moved_agreements,
      'order_evidence_events', v_moved_evidence
    )
  );
end;
$$;

comment on function public.atomic_bind_guest_order(uuid, uuid, text, uuid) is
  'Atomically binds a paid, non-in-flight guest order and all its order-scoped assets to a formal registered user. Strictly service_role only.';

revoke all on function public.atomic_bind_guest_order(uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.atomic_bind_guest_order(uuid, uuid, text, uuid)
  to service_role;

-- ----------------------------------------------------------------------------
-- 2. Fail-Closed Postcheck
-- ----------------------------------------------------------------------------
do $$
declare
  v_oid oid;
  v_secdef boolean;
  v_config text[];
begin
  v_oid := to_regprocedure('public.atomic_bind_guest_order(uuid,uuid,text,uuid)');
  if v_oid is null then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_POSTCHECK_RPC_MISSING';
  end if;

  select prosecdef, proconfig
    into v_secdef, v_config
  from pg_proc
  where oid = v_oid;

  if not coalesce(v_secdef, false) then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_POSTCHECK_SECDEF_MISSING';
  end if;

  if v_config is null or not exists (
    select 1 from unnest(v_config) as cfg
    where cfg like 'search_path=%'
  ) then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_POSTCHECK_SEARCH_PATH_MISSING';
  end if;

  if has_function_privilege('anon', v_oid, 'EXECUTE')
     or has_function_privilege('authenticated', v_oid, 'EXECUTE') then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_POSTCHECK_ACL_LEAK';
  end if;

  if not has_function_privilege('service_role', v_oid, 'EXECUTE') then
    raise exception 'ATOMIC_BIND_GUEST_ORDER_POSTCHECK_SERVICE_ROLE_MISSING';
  end if;
end;
$$;

commit;
