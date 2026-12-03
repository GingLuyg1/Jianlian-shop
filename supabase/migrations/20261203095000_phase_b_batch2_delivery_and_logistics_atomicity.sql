-- Phase B Batch 2: Atomic Manual Delivery Override, Atomic Logistics Shipment,
-- Manual Delivery Partial Unique Index & sb_secret_ Role Compatibility.
-- Forward-only, transactional, idempotent, with lock_timeout and statement_timeout guards.
-- Does NOT touch 2026-07 BEP20 frozen functions.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ============================================================================
-- 1. [P1-09] Partial unique index preventing duplicate delivered manual_delivery
--    rows for the same order_item_id under concurrent admin requests.
--    (Scoped strictly to delivery_type = 'manual_delivery' so multi-quantity
--    auto digital deliveries, which create 1 row per inventory_id, are unaffected.)
-- ============================================================================
create unique index if not exists order_deliveries_manual_item_delivered_uidx
  on public.order_deliveries (order_item_id)
  where order_item_id is not null
    and delivery_type = 'manual_delivery'
    and delivery_status = 'delivered';

-- ============================================================================
-- 2. [P0-04 follow-up] Ensure deliver_digital_order & admin_deliver_order_item_manual
--    recognize sb_secret_ service_role sessions (current_setting('role', true)).
-- ============================================================================
do $patch_delivery_role$
declare
  v_sig regprocedure;
  v_def text;
  v_patched text;
  v_orig_acl aclitem[];
  v_orig_secdef boolean;
begin
  foreach v_sig in array array[
    'public.deliver_digital_order(uuid,text)'::regprocedure,
    'public.admin_deliver_order_item_manual(uuid,uuid,text,text)'::regprocedure
  ]
  loop
    select replace(pg_get_functiondef(v_sig), E'\r\n', E'\n'), proacl, prosecdef
      into v_def, v_orig_acl, v_orig_secdef
      from pg_proc where oid = v_sig;

    if v_def is null then
      continue;
    end if;

    if position('current_setting(''role'', true)' in v_def) > 0 then
      continue;
    end if;

    v_patched := replace(
      v_def,
      'coalesce(auth.role(), '''')',
      'coalesce(nullif(current_setting(''role'', true), ''''), auth.role(), '''')'
    );

    if v_patched <> v_def then
      execute v_patched;
      if not exists (
        select 1 from pg_proc
        where oid = v_sig
          and proacl is not distinct from v_orig_acl
          and prosecdef = v_orig_secdef
      ) then
        raise exception 'PHASE_B2_DELIVERY_ROLE_POSTCHECK_FAILED: %', v_sig::text;
      end if;
    end if;
  end loop;
end;
$patch_delivery_role$;

-- ============================================================================
-- 3. [P1-09] Atomic RPC for admin manual fulfillment (handles both manual_delivery
--    and manual override of pending/failed auto_delivery/physical items, plus
--    atomic order completion consolidation in one transaction).
-- ============================================================================
create or replace function public.admin_deliver_order_item_override(
  p_order_id uuid,
  p_order_item_id uuid,
  p_delivery_content text,
  p_delivery_note text default null,
  p_operator_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
  v_order public.orders;
  v_item public.order_items;
  v_delivery public.order_deliveries;
  v_now timestamptz := now();
  v_content text := btrim(coalesce(p_delivery_content, ''));
  v_note text := nullif(btrim(coalesce(p_delivery_note, '')), '');
  v_all_fulfilled boolean := false;
  v_order_completed boolean := false;
begin
  if v_role <> 'service_role' then
    raise exception 'manual delivery requires service role';
  end if;

  if length(v_content) = 0 then
    raise exception '交付内容为空';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception '订单不存在';
  end if;

  if coalesce(v_order.payment_status, '') <> 'paid' then
    raise exception '订单未支付';
  end if;

  if coalesce(v_order.status, '') in ('cancelled', 'expired', 'refunded', 'failed') then
    raise exception '订单已取消、过期、退款或失败';
  end if;

  select * into v_item
  from public.order_items
  where id = p_order_item_id
    and order_id = p_order_id
  for update;

  if not found then
    raise exception '订单项不存在';
  end if;

  if coalesce(v_item.delivery_status, '') in ('delivered', 'not_required')
     or exists (
       select 1
       from public.order_deliveries
       where order_item_id = p_order_item_id
         and delivery_status = 'delivered'
     ) then
    raise exception '重复交付';
  end if;

  insert into public.order_deliveries (
    order_id,
    order_item_id,
    user_id,
    product_id,
    sku_id,
    delivery_type,
    encrypted_content,
    delivery_status,
    delivered_at,
    delivery_note,
    created_at,
    updated_at
  )
  values (
    p_order_id,
    p_order_item_id,
    v_order.user_id,
    v_item.product_id,
    v_item.sku_id,
    'manual_delivery',
    'stored_in_private_table',
    'delivered',
    v_now,
    v_note,
    v_now,
    v_now
  )
  returning * into v_delivery;

  insert into public.digital_delivery_secrets (delivery_id, content)
  values (v_delivery.id, v_content);

  update public.order_items
  set delivery_status = 'delivered',
      delivered_quantity = greatest(1, coalesce(quantity, 1)),
      delivery_completed_at = v_now,
      delivery_status_updated_at = v_now,
      delivery_failure_reason = null
  where id = p_order_item_id
    and order_id = p_order_id;

  if to_regprocedure('public.log_order_item_delivery_status(uuid,uuid,text,text,text,text)') is not null then
    perform public.log_order_item_delivery_status(
      p_order_id,
      p_order_item_id,
      v_item.delivery_status,
      'delivered',
      'admin',
      '管理员手动交付完成'
    );
  end if;

  if to_regprocedure('public.write_delivery_log(uuid,uuid,uuid,text,text,text,jsonb)') is not null then
    perform public.write_delivery_log(
      p_order_id,
      p_order_item_id,
      null,
      'manual_admin',
      'delivery_success',
      '管理员手动交付完成',
      jsonb_build_object('has_delivery_content', true)
    );
  end if;

  if to_regprocedure('public.refresh_order_fulfillment_status(uuid)') is not null then
    perform public.refresh_order_fulfillment_status(p_order_id);
  end if;

  select coalesce(bool_and(coalesce(delivery_status, '') in ('delivered', 'not_required')), false)
    into v_all_fulfilled
  from public.order_items
  where order_id = p_order_id;

  if v_all_fulfilled then
    update public.orders
    set status = 'completed',
        fulfillment_status = 'delivered',
        completed_at = coalesce(completed_at, v_now),
        processed_at = coalesce(processed_at, v_now),
        updated_at = v_now
    where id = p_order_id
      and payment_status = 'paid';

    v_order_completed := true;

    if coalesce(v_order.status, '') <> 'completed' then
      insert into public.order_status_logs (
        order_id,
        from_status,
        to_status,
        operator_id,
        operator_type,
        note
      )
      values (
        p_order_id,
        coalesce(v_order.status, 'paid'),
        'completed',
        p_operator_id,
        'admin',
        '管理员手动发货完成，订单自动更新为已完成'
      );
    end if;
  end if;

  return jsonb_build_object(
    'delivery', to_jsonb(v_delivery),
    'order_completed', v_order_completed
  );
end;
$fn$;

revoke all on function public.admin_deliver_order_item_override(uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_deliver_order_item_override(uuid, uuid, text, text, uuid)
  to service_role;

-- ============================================================================
-- 4. [P1-34] Atomic RPC for physical logistics shipment (locks order, validates
--    paid/non-terminal state, updates shipping_address + order status + shipping
--    order_items + order_status_logs in a single transaction).
-- ============================================================================
create or replace function public.admin_ship_logistics_order(
  p_order_id uuid,
  p_carrier text,
  p_tracking_no text,
  p_shipping_note text default null,
  p_operator_id uuid default null,
  p_operator_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
  v_order public.orders;
  v_now timestamptz := now();
  v_carrier text := left(btrim(coalesce(p_carrier, '')), 60);
  v_tracking_no text := left(btrim(coalesce(p_tracking_no, '')), 80);
  v_note text := nullif(left(btrim(coalesce(p_shipping_note, '')), 300), '');
  v_prev_addr jsonb;
  v_next_addr jsonb;
  v_admin_note text;
  v_prev_status text;
  v_next_status text;
  v_shipped_at text;
  v_recipient text;
  v_phone text;
begin
  if v_role <> 'service_role' then
    raise exception 'SHIP_LOGISTICS_REQUIRES_SERVICE_ROLE';
  end if;

  if length(v_carrier) = 0 then
    raise exception 'SHIP_LOGISTICS_CARRIER_REQUIRED';
  end if;

  if length(v_tracking_no) = 0 then
    raise exception 'SHIP_LOGISTICS_TRACKING_REQUIRED';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'SHIP_LOGISTICS_ORDER_NOT_FOUND';
  end if;

  if coalesce(v_order.payment_status, '') <> 'paid' then
    raise exception 'SHIP_LOGISTICS_ORDER_UNPAID';
  end if;

  v_prev_status := coalesce(v_order.status, '');
  if v_prev_status in ('cancelled', 'expired', 'refunded') then
    raise exception 'SHIP_LOGISTICS_ORDER_TERMINAL';
  end if;

  v_prev_addr := case
    when jsonb_typeof(v_order.shipping_address) = 'object' then v_order.shipping_address
    else '{}'::jsonb
  end;

  v_shipped_at := coalesce(
    nullif(btrim(coalesce(v_prev_addr->>'shipped_at', '')), ''),
    to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
  v_recipient := nullif(btrim(coalesce(v_prev_addr->>'recipient', v_order.customer_name, '')), '');
  v_phone := nullif(btrim(coalesce(v_prev_addr->>'phone', v_order.customer_phone, '')), '');

  v_next_addr := v_prev_addr || jsonb_build_object(
    'carrier', v_carrier,
    'tracking_no', v_tracking_no,
    'shipping_note', v_note,
    'shipped_at', v_shipped_at,
    'updated_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updated_by', coalesce(nullif(btrim(coalesce(p_operator_label, '')), ''), p_operator_id::text, 'admin')
  );

  if v_recipient is not null then
    v_next_addr := v_next_addr || jsonb_build_object('recipient', v_recipient);
  end if;
  if v_phone is not null then
    v_next_addr := v_next_addr || jsonb_build_object('phone', v_phone);
  end if;

  v_admin_note := '物流发货：' || v_carrier || ' ' || v_tracking_no ||
    case when v_note is not null then '（' || v_note || '）' else '' end;

  v_next_status := case
    when v_prev_status in ('paid', 'processing') then 'delivered'
    else v_prev_status
  end;

  update public.orders
  set status = v_next_status,
      fulfillment_status = 'delivered',
      shipping_address = v_next_addr,
      admin_note = v_admin_note,
      processed_at = coalesce(processed_at, v_now),
      updated_at = v_now
  where id = p_order_id;

  if v_next_status <> v_prev_status then
    insert into public.order_status_logs (
      order_id,
      from_status,
      to_status,
      operator_id,
      operator_type,
      note
    )
    values (
      p_order_id,
      v_prev_status,
      v_next_status,
      p_operator_id,
      'admin',
      v_admin_note
    );
  end if;

  update public.order_items
  set delivery_status = 'delivered',
      delivered_quantity = greatest(1, coalesce(quantity, 1)),
      delivery_completed_at = coalesce(delivery_completed_at, v_now),
      delivery_status_updated_at = v_now
  where order_id = p_order_id
    and lower(coalesce(delivery_type, v_order.delivery_type, '')) = 'shipping';

  return jsonb_build_object(
    'ok', true,
    'order_no', v_order.order_no,
    'previous_status', v_prev_status,
    'new_status', v_next_status,
    'shipping_address', v_next_addr,
    'admin_note', v_admin_note
  );
end;
$fn$;

revoke all on function public.admin_ship_logistics_order(uuid, text, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_ship_logistics_order(uuid, text, text, text, uuid, text)
  to service_role;

commit;
