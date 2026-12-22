-- ============================================================================
-- Independent Audited Ops Repair Script (NOT a schema migration)
-- Target Order: JL202612090735459309
-- Purpose:
--   Restore the coupon_redemptions row for paid order JL202612090735459309
--   from 'released' back to 'applied' (and increment coupons.used_count by 1,
--   setting status='exhausted' when used_count reaches max_uses) ONLY IF:
--     1. Order JL202612090735459309 is paid.
--     2. Its coupon_redemptions row is currently 'released'.
--     3. The underlying coupon has NOT been redeemed by any other order
--        (no other 'applied' redemption exists AND used_count < max_uses).
--
-- EXECUTION POLICY:
--   - Verify target Supabase project name & ref (Production: Jianlian-shop / qvbovrvybirscaurwuov)
--     BEFORE running anything.
--   - Step 1: Run PART 1 (READ-ONLY PRECHECK) and inspect every column.
--   - Step 2: Only after confirming Precheck passes, run PART 2 (TRANSACTIONAL REPAIR).
--   - Step 3: Run PART 3 (READ-ONLY POSTCHECK) to verify ledger/count consistency.
--   - Do NOT auto-run or bundle into supabase/migrations/.
-- ============================================================================

-- ============================================================================
-- PART 1: READ-ONLY PRECHECK (run first; makes zero writes)
-- ============================================================================
select
  o.id as order_id,
  o.order_no,
  o.status as order_status,
  o.payment_status,
  o.coupon_code as order_coupon_code,
  o.discount_amount as order_discount_amount,
  o.total_amount as order_total_amount,
  o.paid_at,
  cr.id as redemption_id,
  cr.status as redemption_status,
  cr.released_at,
  c.id as coupon_id,
  c.code as coupon_code,
  c.status as coupon_status,
  c.used_count,
  c.max_uses,
  (
    select count(*)
    from public.coupon_redemptions other_cr
    where other_cr.coupon_id = c.id
      and other_cr.order_id <> o.id
      and other_cr.status = 'applied'
  ) as other_applied_redemptions_count,
  (
    select string_agg(other_o.order_no, ', ' order by other_o.created_at)
    from public.coupon_redemptions other_cr
    join public.orders other_o on other_o.id = other_cr.order_id
    where other_cr.coupon_id = c.id
      and other_cr.order_id <> o.id
      and other_cr.status = 'applied'
  ) as other_applied_order_nos
from public.orders o
left join public.coupon_redemptions cr on cr.order_id = o.id
left join public.coupons c on c.id = cr.coupon_id
where o.order_no = 'JL202612090735459309';

-- ============================================================================
-- PART 2: CONDITIONAL FAIL-CLOSED SINGLE-TRANSACTION REPAIR
--   Run ONLY after verifying PART 1 output and receiving explicit authorization.
-- ============================================================================
begin;

set local lock_timeout = '5s';
set local statement_timeout = '15s';

do $repair_jl202612090735459309$
declare
  v_order public.orders%rowtype;
  v_redemption public.coupon_redemptions%rowtype;
  v_coupon public.coupons%rowtype;
  v_other_applied_count integer := 0;
  v_next_used integer;
begin
  select * into v_order
  from public.orders
  where order_no = 'JL202612090735459309'
  for update;

  if not found then
    raise exception 'REPAIR_ABORTED_ORDER_NOT_FOUND: JL202612090735459309';
  end if;

  if coalesce(v_order.payment_status, '') <> 'paid' then
    raise exception 'REPAIR_ABORTED_ORDER_NOT_PAID: order % has payment_status=% status=%',
      v_order.order_no, v_order.payment_status, v_order.status;
  end if;

  select * into v_redemption
  from public.coupon_redemptions
  where order_id = v_order.id
  for update;

  if not found then
    raise exception 'REPAIR_ABORTED_REDEMPTION_NOT_FOUND: order % has no coupon_redemptions row',
      v_order.order_no;
  end if;

  if v_redemption.status = 'applied' then
    raise notice 'REPAIR_IDEMPOTENT_NOOP: order % redemption % is already applied',
      v_order.order_no, v_redemption.id;
    return;
  end if;

  if v_redemption.status <> 'released' then
    raise exception 'REPAIR_ABORTED_UNEXPECTED_REDEMPTION_STATUS: status=%', v_redemption.status;
  end if;

  select * into v_coupon
  from public.coupons
  where id = v_redemption.coupon_id
  for update;

  if not found then
    raise exception 'REPAIR_ABORTED_COUPON_NOT_FOUND: coupon_id=%', v_redemption.coupon_id;
  end if;

  select count(*) into v_other_applied_count
  from public.coupon_redemptions other_cr
  where other_cr.coupon_id = v_coupon.id
    and other_cr.order_id <> v_order.id
    and other_cr.status = 'applied';

  if v_other_applied_count > 0 then
    raise exception 'REPAIR_ABORTED_COUPON_REDEEMED_BY_OTHER_ORDER: coupon % has % other applied redemption(s)',
      v_coupon.code, v_other_applied_count;
  end if;

  if v_coupon.used_count >= v_coupon.max_uses then
    raise exception 'REPAIR_ABORTED_COUPON_ALREADY_EXHAUSTED: coupon % used_count=% max_uses=%',
      v_coupon.code, v_coupon.used_count, v_coupon.max_uses;
  end if;

  v_next_used := v_coupon.used_count + 1;

  update public.coupons
  set used_count = v_next_used,
      status = case when v_next_used >= max_uses then 'exhausted' else status end,
      updated_at = now()
  where id = v_coupon.id;

  update public.coupon_redemptions
  set status = 'applied',
      released_at = null
  where id = v_redemption.id;

  raise notice 'REPAIR_SUCCEEDED: order % redemption % restored to applied; coupon % used_count % -> % (max_uses=%)',
    v_order.order_no, v_redemption.id, v_coupon.code, v_coupon.used_count, v_next_used, v_coupon.max_uses;
end;
$repair_jl202612090735459309$;

commit;

-- ============================================================================
-- PART 3: READ-ONLY POSTCHECK (run after PART 2 to verify consistency)
-- ============================================================================
select
  o.order_no,
  o.status as order_status,
  o.payment_status,
  cr.status as redemption_status,
  cr.released_at,
  c.code as coupon_code,
  c.status as coupon_status,
  c.used_count,
  c.max_uses,
  (
    select count(*)
    from public.coupon_redemptions all_cr
    where all_cr.coupon_id = c.id
      and all_cr.status = 'applied'
  ) as total_applied_redemptions
from public.orders o
join public.coupon_redemptions cr on cr.order_id = o.id
join public.coupons c on c.id = cr.coupon_id
where o.order_no = 'JL202612090735459309';
