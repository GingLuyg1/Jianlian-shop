-- ============================================================================
-- One-off recovery: JL202612090735459309 (paid 39.48 CNY via SNPay WeChat at
-- 2026-12-09T07:36:44Z, before expiry 07:50:45Z; callbacks were rejected by
-- ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY, then the order was auto-expired).
--
-- PREREQUISITE: 20261209170000_wechat_site_fee_completion_and_stock_sync.sql
-- must already be applied (script aborts otherwise).
-- Run ONCE in Supabase SQL Editor (production). Fully atomic; every
-- precondition is asserted and any drift aborts with zero changes.
-- After success: admin panel -> order -> "重试自动发货" (delivers the reserved
-- card and sends the delivery email).
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $recover$
declare
  c_order_id   constant uuid := '0468d059-fc64-4ba7-ade8-f26837b5fcf2';
  c_item_id    constant uuid := 'cc06a2e5-e724-44e2-b31b-9a3c5adaba25';
  c_session_id constant uuid := 'ae30f8bb-2f91-404e-a52e-573b70907791';
  c_inv_id     constant uuid := 'a9247beb-01a8-4f3c-8fbf-e58169f69134';
  c_product_id constant uuid := '507f316b-4a9b-4505-8cb9-2bf45061eb8e';
  c_provider_tx constant text := '2026120915354820383';
  c_paid_at    constant timestamptz := '2026-12-09T07:36:44Z';
  v_order public.orders;
  v_session public.payment_sessions;
  v_red public.coupon_redemptions;
  v_n integer;
begin
  if position('WECHAT_SITE_FEE_BOUNDARY_V1' in pg_get_functiondef(
       'public.complete_payment_session(uuid,text,numeric,text,timestamptz)'::regprocedure)) = 0 then
    raise exception 'RECOVERY_PREREQUISITE_MIGRATION_NOT_APPLIED';
  end if;

  select * into v_order from public.orders where id = c_order_id for update;
  if not found or v_order.order_no <> 'JL202612090735459309'
     or v_order.status <> 'expired' or v_order.payment_status <> 'failed'
     or v_order.reservation_released_at is null or v_order.total_amount <> 38.90
     or v_order.payment_method <> 'wechat' then
    raise exception 'RECOVERY_ORDER_STATE_DRIFT';
  end if;

  select * into v_session from public.payment_sessions where id = c_session_id for update;
  if not found or v_session.business_id <> c_order_id or v_session.status <> 'expired'
     or v_session.provider <> 'snpay' or v_session.provider_order_no <> c_provider_tx
     or v_session.fee_amount <> 0.58 or v_session.payable_amount <> 39.48 or v_session.paid_at is not null then
    raise exception 'RECOVERY_SESSION_STATE_DRIFT';
  end if;

  if exists (select 1 from public.order_payments where order_id = c_order_id)
     or exists (select 1 from public.order_deliveries where order_id = c_order_id)
     or exists (select 1 from public.payment_sessions where provider_transaction_id = c_provider_tx) then
    raise exception 'RECOVERY_ALREADY_PROCESSED';
  end if;

  -- Re-reserve the exact released card (still unsold).
  update public.digital_inventory
     set status = 'reserved', order_id = c_order_id, reserved_order_id = c_order_id,
         reserved_order_item_id = c_item_id, reserved_at = now(), updated_at = now()
   where id = c_inv_id and product_id = c_product_id and status = 'available'
     and delivered_at is null and delivered_order_id is null;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'RECOVERY_INVENTORY_NOT_AVAILABLE'; end if;
  perform public.sync_product_available_stock(c_product_id);

  -- Restore the coupon redemption that expiry released (customer paid the discounted price).
  select * into v_red from public.coupon_redemptions
   where order_id = c_order_id and status = 'released' for update;
  if found then
    update public.coupon_redemptions set status = 'applied', released_at = null where id = v_red.id;
    update public.coupons
       set used_count = used_count + 1,
           status = case when status = 'active' and used_count + 1 >= max_uses then 'exhausted' else status end,
           updated_at = now()
     where id = v_red.coupon_id;
  end if;

  -- Reopen order + session exactly as they were before the wrongful expiry.
  update public.orders
     set status = 'pending_payment', payment_status = 'unpaid',
         expired_at = null, reservation_released_at = null, updated_at = now()
   where id = c_order_id;
  update public.payment_sessions
     set status = 'pending', closed_at = null, last_error = null, updated_at = now()
   where id = c_session_id;

  insert into public.order_status_logs(order_id, from_status, to_status, operator_id, operator_type, note)
  values (c_order_id, 'expired', 'pending_payment', null, 'system',
          'manual recovery: provider paid 39.48 at 2026-12-09T07:36:44Z before expiry; callbacks rejected by ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY (fixed by 20261209170000)');
end;
$recover$;

-- Canonical completion through the fixed RPC (trusted server role).
set local role service_role;
select public.complete_payment_session(
  'ae30f8bb-2f91-404e-a52e-573b70907791'::uuid,
  '2026120915354820383',
  39.48,
  'CNY',
  '2026-12-09T07:36:44Z'::timestamptz
) as completion;
reset role;

do $postcheck$
begin
  if not exists (select 1 from public.orders
                  where id = '0468d059-fc64-4ba7-ade8-f26837b5fcf2'
                    and payment_status = 'paid' and status = 'paid' and reservation_released_at is null)
     or not exists (select 1 from public.payment_sessions
                     where id = 'ae30f8bb-2f91-404e-a52e-573b70907791' and status = 'paid')
     or not exists (select 1 from public.digital_inventory
                     where id = 'a9247beb-01a8-4f3c-8fbf-e58169f69134' and status = 'reserved'
                       and reserved_order_id = '0468d059-fc64-4ba7-ade8-f26837b5fcf2') then
    raise exception 'RECOVERY_POSTCHECK_FAILED';
  end if;
end;
$postcheck$;

commit;
