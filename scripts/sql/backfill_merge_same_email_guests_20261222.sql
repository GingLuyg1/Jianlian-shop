-- ============================================================================
-- Manual One-Time Historical Backfill Script (SEPARATED FROM SCHEMA MIGRATION)
-- File: scripts/sql/backfill_merge_same_email_guests_20261222.sql
--
-- Scope & Security Policy:
--   - Merges ONLY zero-balance, zero-ledger same-email guest accounts that hold
--     at least one genuine PAID order (`(payment_status in ('paid',
--     'partially_refunded','refunded') or paid_at is not null) and status in
--     ('paid','processing','delivered','completed','refunded')`).
--   - Pure unpaid / expired / cancelled / 0-order guest accounts (including
--     historical unpaid test orders among the audited 9 same-email groups) are
--     intentionally SKIPPED (`SKIP_UNPAID_ONLY`) so unpaid orders never pollute
--     formal accounts or create 0-cost unpaid-burst / age-backdating abuse paths.
--   - Registered `profiles.created_at` backdating strictly uses the earliest
--     `coalesce(paid_at, created_at)` of moved paid orders (never guest.created_at).
--   - Section 2 runs under `REPEATABLE READ` isolation so concurrent storefront
--     writes on live traffic cannot cause spurious invariant-check aborts.
--
-- Prerequisites:
--   1. Confirm target Supabase project name & ref BEFORE running ANY section!
--      - Test: Jianlian-shop-test (czuoivbfxzachiobdohw)
--      - Prod: Jianlian-shop (qvbovrvybirscaurwuov) [REQUIRES EXPLICIT APPROVAL]
--   2. Schema Migration `supabase/migrations/20261222120000_merge_guest_to_registered_account.sql`
--      MUST already be applied in the target environment.
--   3. Run Section 1 (Read-Only Precheck) FIRST and verify counts/invariants.
--   4. Run Section 2 (Transactional Idempotent Backfill) ONLY after review.
--   5. Run Section 3 (Read-Only Postcheck) to confirm zero remaining eligible
--      paid-order pairs and 100% preserved financial invariants.
-- ============================================================================

-- ============================================================================
-- SECTION 1: READ-ONLY PRECHECK (Safe to run anytime; mutates ZERO rows)
-- ============================================================================
/*
-- 1A. Verify schema & RPC readiness
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'merged_into_user_id'
  ) as has_merged_into_user_id,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'merged_at'
  ) as has_merged_at,
  (to_regprocedure('public.merge_same_email_guests_into_registered(uuid,text)') is not null) as has_merge_rpc;

-- 1B. Global financial & order baseline invariants (record before Section 2)
select
  count(*) as total_profiles,
  count(*) filter (where merged_into_user_id is null) as unmerged_profiles,
  count(*) filter (where merged_into_user_id is not null) as already_merged_profiles,
  coalesce(sum(balance), 0) as total_balance_sum,
  coalesce(sum(promotion_balance), 0) as total_promotion_balance_sum,
  (select count(*) from public.orders) as total_orders_count,
  (select count(*) from public.balance_transactions) as total_balance_tx_count
from public.profiles;

-- 1C. Detailed preview aligned 1:1 with RPC paid-order & financial fail-closed gates
with verified_formal as (
  select
    p.id as reg_id,
    lower(btrim(au.email)) as verified_email,
    p.created_at as reg_created_at
  from public.profiles p
  join auth.users au on au.id = p.id
  where p.merged_into_user_id is null
    and coalesce(p.role, 'user') = 'user'
    and coalesce(p.account_status, 'active') not in ('disabled', 'deleted')
    and au.email_confirmed_at is not null
    and coalesce(au.is_anonymous, false) = false
    and lower(btrim(coalesce(au.raw_app_meta_data->>'is_guest', ''))) <> 'true'
    and lower(btrim(coalesce(au.raw_user_meta_data->>'is_guest', ''))) <> 'true'
    and lower(btrim(coalesce(au.email, ''))) <> ''
    and lower(btrim(coalesce(au.email, ''))) not like '%@guest.%'
    and not exists (
      select 1 from public.admin_users adm where adm.user_id = p.id
    )
),
candidate_guests as (
  select distinct
    vf.reg_id,
    vf.verified_email,
    vf.reg_created_at,
    gp.id as guest_id,
    gp.created_at as guest_created_at,
    coalesce(gp.balance, 0) as guest_balance,
    coalesce(gp.promotion_balance, 0) as guest_promotion_balance,
    (
      select count(*) from public.orders o
      where o.user_id = gp.id
        and lower(btrim(coalesce(o.customer_email, ''))) = vf.verified_email
        and (
          lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
          or o.paid_at is not null
        )
        and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
    ) as matching_paid_orders,
    (
      select count(*) from public.orders o
      where o.user_id = gp.id
        and lower(btrim(coalesce(o.customer_email, ''))) = vf.verified_email
        and not (
          (
            lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
            or o.paid_at is not null
          )
          and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
        )
    ) as matching_unpaid_orders,
    (
      select count(*) from public.orders o
      where o.user_id = gp.id
        and lower(btrim(coalesce(o.customer_email, ''))) <> vf.verified_email
    ) as other_email_orders,
    (
      select min(coalesce(o.paid_at, o.created_at)) from public.orders o
      where o.user_id = gp.id
        and lower(btrim(coalesce(o.customer_email, ''))) = vf.verified_email
        and (
          lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
          or o.paid_at is not null
        )
        and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
    ) as earliest_paid_order_at,
    (select count(*) from public.balance_transactions bt where bt.user_id = gp.id) as balance_tx_count,
    (select count(*) from public.account_recharges ar where ar.user_id = gp.id) as account_recharge_count,
    (select count(*) from public.recharge_records rr where rr.user_id = gp.id) as recharge_record_count,
    (select count(*) from public.bep20_overpayment_dispositions bo where bo.user_id = gp.id) as bep20_overpay_count,
    (select count(*) from public.bep20_underpayment_dispositions bu where bu.user_id = gp.id) as bep20_underpay_count,
    (select count(*) from public.balance_adjustment_requests bar where bar.user_id = gp.id) as balance_adj_count,
    (select count(*) from public.eco_transfer_out eto where eto.user_id = gp.id) as eco_transfer_count,
    (select count(*) from public.referral_commissions rc where rc.referrer_id = gp.id) as referral_commission_count,
    (select count(*) from public.payment_sessions ps where ps.user_id = gp.id and lower(coalesce(ps.business_type, '')) <> 'order') as non_order_session_count
  from verified_formal vf
  join public.profiles gp
    on gp.id <> vf.reg_id
   and gp.merged_into_user_id is null
   and coalesce(gp.role, 'user') = 'user'
  left join auth.users gau on gau.id = gp.id
  where (
      coalesce(gau.is_anonymous, false) = true
      or lower(btrim(coalesce(gp.email, ''))) like '%@guest.%'
      or lower(btrim(coalesce(gau.email, ''))) like '%@guest.%'
      or lower(btrim(coalesce(gau.raw_app_meta_data->>'is_guest', ''))) = 'true'
    )
    and not exists (
      select 1 from public.admin_users adm where adm.user_id = gp.id
    )
    and (
      exists (
        select 1 from public.orders o
        where o.user_id = gp.id
          and lower(btrim(coalesce(o.customer_email, ''))) = vf.verified_email
      )
      or lower(btrim(coalesce(gau.raw_app_meta_data->>'contact_email', ''))) = vf.verified_email
      or (
        coalesce(gau.is_anonymous, false) = true
        and lower(btrim(coalesce(gp.email, ''))) = vf.verified_email
      )
    )
)
select
  reg_id,
  left(verified_email, 3) || '***@' || split_part(verified_email, '@', 2) as masked_email,
  guest_id,
  guest_balance,
  guest_promotion_balance,
  (balance_tx_count + account_recharge_count + recharge_record_count + bep20_overpay_count + bep20_underpay_count + balance_adj_count + eco_transfer_count + referral_commission_count + non_order_session_count) as financial_trace_count,
  matching_paid_orders,
  matching_unpaid_orders,
  other_email_orders,
  reg_created_at,
  earliest_paid_order_at,
  case
    when guest_balance <> 0
      or guest_promotion_balance <> 0
      or balance_tx_count > 0
      or account_recharge_count > 0
      or recharge_record_count > 0
      or bep20_overpay_count > 0
      or bep20_underpay_count > 0
      or balance_adj_count > 0
      or eco_transfer_count > 0
      or referral_commission_count > 0
      or non_order_session_count > 0 then 'SKIP_BALANCE_OR_FINANCIAL_TRACE'
    when other_email_orders > 0 then 'SKIP_MIXED_EMAIL'
    when matching_paid_orders = 0 then 'SKIP_UNPAID_ONLY'
    when matching_unpaid_orders > 0 then 'MOVE_PAID_ONLY_RETAIN_UNPAID_ON_GUEST'
    else 'ELIGIBLE_FULL_MERGE'
  end as predicted_action
from candidate_guests
order by verified_email, guest_created_at;
*/

-- ============================================================================
-- SECTION 2: TRANSACTIONAL IDEMPOTENT BACKFILL (Run ONLY after Precheck review)
--   - Uses REPEATABLE READ isolation to prevent concurrent storefront traffic
--     from causing false invariant-check rollbacks.
--   - Switches locally into `service_role` strictly around each RPC invocation
--     so the RPC's `service_role` ACL stays intact while `auth.users` reads run
--     under the SQL Editor role (`postgres`).
--   - Strictly idempotent: re-running after completion processes 0 guests.
-- ============================================================================
begin;

set transaction isolation level repeatable read;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  v_before_balance numeric;
  v_before_promo numeric;
  v_before_orders bigint;
  v_before_balance_tx bigint := 0;
  v_after_balance numeric;
  v_after_promo numeric;
  v_after_orders bigint;
  v_after_balance_tx bigint := 0;
  v_has_balance_tx boolean := to_regclass('public.balance_transactions') is not null;
  v_has_admin_users boolean := to_regclass('public.admin_users') is not null;
  v_has_orders_paid_at boolean := false;
  v_caller_was_service boolean := (pg_catalog.current_setting('role', true) = 'service_role');
  v_rec record;
  v_res jsonb;
  v_groups_processed integer := 0;
  v_total_merged_guests integer := 0;
  v_total_moved_orders integer := 0;
  v_total_skipped_balance integer := 0;
  v_total_skipped_mixed integer := 0;
  v_total_skipped_unpaid integer := 0;
begin
  if to_regprocedure('public.merge_same_email_guests_into_registered(uuid,text)') is null then
    raise exception 'BACKFILL_PREFLIGHT_MERGE_RPC_MISSING';
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'paid_at'
  ) into v_has_orders_paid_at;

  -- Capture snapshot-consistent pre-backfill financial & order count invariants
  select coalesce(sum(balance), 0), coalesce(sum(promotion_balance), 0)
    into v_before_balance, v_before_promo
  from public.profiles;

  select count(*) into v_before_orders from public.orders;

  if v_has_balance_tx then
    execute 'select count(*) from public.balance_transactions' into v_before_balance_tx;
  end if;

  -- Iterate deterministically over every verified formal account with at least one
  -- matching unmerged guest holding a genuine paid order.
  for v_rec in
    with verified_formal as (
      select
        p.id as reg_id,
        lower(btrim(au.email)) as verified_email
      from public.profiles p
      join auth.users au on au.id = p.id
      where p.merged_into_user_id is null
        and coalesce(p.role, 'user') = 'user'
        and coalesce(p.account_status, 'active') not in ('disabled', 'deleted')
        and au.email_confirmed_at is not null
        and coalesce(au.is_anonymous, false) = false
        and lower(btrim(coalesce(au.raw_app_meta_data->>'is_guest', ''))) <> 'true'
        and lower(btrim(coalesce(au.raw_user_meta_data->>'is_guest', ''))) <> 'true'
        and lower(btrim(coalesce(au.email, ''))) <> ''
        and lower(btrim(coalesce(au.email, ''))) not like '%@guest.%'
    )
    select distinct vf.reg_id, vf.verified_email
    from verified_formal vf
    join public.profiles gp
      on gp.id <> vf.reg_id
     and gp.merged_into_user_id is null
     and coalesce(gp.role, 'user') = 'user'
    left join auth.users gau on gau.id = gp.id
    where (
        coalesce(gau.is_anonymous, false) = true
        or lower(btrim(coalesce(gp.email, ''))) like '%@guest.%'
        or lower(btrim(coalesce(gau.email, ''))) like '%@guest.%'
        or lower(btrim(coalesce(gau.raw_app_meta_data->>'is_guest', ''))) = 'true'
      )
      and exists (
        select 1 from public.orders o
        where o.user_id = gp.id
          and lower(btrim(coalesce(o.customer_email, ''))) = vf.verified_email
          and (
            lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
            or o.paid_at is not null
          )
          and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
      )
    order by vf.reg_id asc
  loop
    -- Skip admin target accounts if admin_users table exists
    if v_has_admin_users then
      declare
        v_is_admin boolean := false;
      begin
        execute 'select exists(select 1 from public.admin_users where user_id = $1)'
          into v_is_admin
          using v_rec.reg_id;
        if v_is_admin then
          continue;
        end if;
      end;
    end if;

    -- Switch locally into service_role strictly for the RPC call, then reset
    if not v_caller_was_service then
      execute 'set local role service_role';
    end if;
    v_res := public.merge_same_email_guests_into_registered(v_rec.reg_id, v_rec.verified_email);
    if not v_caller_was_service then
      execute 'reset role';
    end if;

    v_groups_processed := v_groups_processed + 1;
    v_total_merged_guests := v_total_merged_guests + coalesce((v_res->>'merged_guests')::integer, 0);
    v_total_moved_orders := v_total_moved_orders + coalesce((v_res->>'moved_orders')::integer, 0);
    v_total_skipped_balance := v_total_skipped_balance + coalesce(jsonb_array_length(v_res->'skipped_with_balance'), 0);
    v_total_skipped_mixed := v_total_skipped_mixed + coalesce(jsonb_array_length(v_res->'skipped_mixed_email'), 0);
    v_total_skipped_unpaid := v_total_skipped_unpaid + coalesce(jsonb_array_length(v_res->'skipped_unpaid_only'), 0);
  end loop;

  -- Verify post-backfill financial & order count invariants (fail-closed rollback on any drift)
  select coalesce(sum(balance), 0), coalesce(sum(promotion_balance), 0)
    into v_after_balance, v_after_promo
  from public.profiles;

  select count(*) into v_after_orders from public.orders;

  if v_has_balance_tx then
    execute 'select count(*) from public.balance_transactions' into v_after_balance_tx;
  end if;

  if v_after_balance is distinct from v_before_balance
     or v_after_promo is distinct from v_before_promo
     or v_after_orders is distinct from v_before_orders
     or v_after_balance_tx is distinct from v_before_balance_tx then
    raise exception 'BACKFILL_INVARIANT_VIOLATION: balance(% -> %), promo(% -> %), orders(% -> %), balance_tx(% -> %)',
      v_before_balance, v_after_balance,
      v_before_promo, v_after_promo,
      v_before_orders, v_after_orders,
      v_before_balance_tx, v_after_balance_tx;
  end if;

  raise notice 'GUEST_MERGE_BACKFILL_SUMMARY: groups_processed=%, merged_guests=%, moved_orders=%, skipped_with_balance=%, skipped_mixed_email=%, skipped_unpaid_only=%',
    v_groups_processed,
    v_total_merged_guests,
    v_total_moved_orders,
    v_total_skipped_balance,
    v_total_skipped_mixed,
    v_total_skipped_unpaid;
end;
$$;

commit;

-- ============================================================================
-- SECTION 3: READ-ONLY POSTCHECK (Run immediately after Section 2)
-- ============================================================================
/*
-- 3A. Confirm global invariants match Precheck 1B exactly
select
  count(*) as total_profiles,
  count(*) filter (where merged_into_user_id is null) as unmerged_profiles,
  count(*) filter (where merged_into_user_id is not null) as merged_profiles,
  coalesce(sum(balance), 0) as total_balance_sum,
  coalesce(sum(promotion_balance), 0) as total_promotion_balance_sum,
  (select count(*) from public.orders) as total_orders_count,
  (select count(*) from public.balance_transactions) as total_balance_tx_count
from public.profiles;

-- 3B. Verify every merged guest has 0 balance, 0 remaining orders, and disabled status
select
  count(*) as merged_guest_rows,
  count(*) filter (where coalesce(balance, 0) <> 0 or coalesce(promotion_balance, 0) <> 0) as bad_nonzero_balance_merged,
  count(*) filter (where account_status <> 'disabled' or status_reason <> 'merged_into_registered_account') as bad_status_merged,
  count(*) filter (where exists (select 1 from public.orders o where o.user_id = profiles.id)) as bad_remaining_orders_merged
from public.profiles
where merged_into_user_id is not null;

-- 3C. Re-run Precheck 1C and confirm 0 ELIGIBLE_FULL_MERGE / MOVE_PAID_ONLY rows remain.
*/
