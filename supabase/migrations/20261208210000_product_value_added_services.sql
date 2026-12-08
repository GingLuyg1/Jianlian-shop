-- ============================================================================
-- Product-Level Value-Added Services (商品级增值服务)
-- Forward-only, transactional migration with fail-closed preflight & postcheck.
-- Manual execution required (do NOT auto-run or use `supabase db push`).
--
-- Hard business invariants enforced at DB layer:
-- 1. Value-added services are strictly opt-in, configured per product via
--    `value_added_services` + `product_value_added_services`.
-- 2. Single-unit rule: addons are ONLY allowed when `p_quantity = 1` (fail-closed
--    rejection `ADDON_SINGLE_QUANTITY_ONLY` otherwise).
-- 3. Authoritative server pricing: client submits only `p_addon_ids uuid[]`;
--    prices/terms/warranty_days are frozen atomically into `public.order_addons`
--    (never into `order_items`, never polluting digital_inventory or supplier fulfillment).
-- 4. `orders.addon_amount numeric(12,2) not null default 0` and
--    `orders.total_amount = subtotal + addon_amount - discount_amount`.
-- 5. Coupons apply ONLY to product subtotal (never discount non-refundable addons).
-- 6. Referral commissions exclude `orders.addon_amount`.
-- 7. Refunds exclude `orders.addon_amount`; refunding 100% of product net amount
--    marks `refund_status = 'full'`, `status = 'refunded'`, `payment_status = 'refunded'`.
-- 8. Future warranty-replacement fields (`service_status`, `warranty_expires_at`,
--    `replacement_limit`, `replacement_used`, `fulfillment_meta`) are built in.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ----------------------------------------------------------------------------
-- 0. Fail-Closed Preflight
-- ----------------------------------------------------------------------------
do $$
declare
  v_has_10 boolean;
  v_has_11 boolean;
  v_has_core boolean;
begin
  if to_regclass('public.orders') is null
     or to_regclass('public.products') is null
     or to_regclass('public.order_items') is null
     or to_regclass('public.refund_requests') is null
     or to_regclass('public.referral_commissions') is null then
    raise exception 'VAS_PREFLIGHT_CORE_TABLES_MISSING';
  end if;

  v_has_10 := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)') is not null;
  v_has_11 := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text,uuid[])') is not null;
  v_has_core := to_regprocedure('public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)') is not null;

  if not v_has_10 and not (v_has_11 and v_has_core) then
    raise exception 'VAS_PREFLIGHT_CREATE_ORDER_SIGNATURE_UNEXPECTED';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Tables: value_added_services, product_value_added_services, order_addons
-- ----------------------------------------------------------------------------
create table if not exists public.value_added_services (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  short_description text not null default '',
  rights_summary jsonb not null default '[]'::jsonb,
  default_price numeric(12, 2) not null default 0,
  warranty_days integer not null default 0,
  replacement_limit integer not null default 0,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint value_added_services_code_check check (code ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  constraint value_added_services_name_check check (length(btrim(name)) between 1 and 80),
  constraint value_added_services_price_check check (default_price >= 0 and default_price <= 99999.99),
  constraint value_added_services_warranty_days_check check (warranty_days >= 0 and warranty_days <= 3650),
  constraint value_added_services_replacement_limit_check check (replacement_limit >= 0 and replacement_limit <= 100),
  constraint value_added_services_rights_is_array check (jsonb_typeof(rights_summary) = 'array')
);

create index if not exists value_added_services_active_sort_idx
  on public.value_added_services(is_active, sort_order, created_at desc);

create table if not exists public.product_value_added_services (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  service_id uuid not null references public.value_added_services(id) on delete restrict,
  enabled boolean not null default true,
  override_price numeric(12, 2),
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_value_added_services_unique unique (product_id, service_id),
  constraint product_value_added_services_override_price_check check (
    override_price is null or (override_price >= 0 and override_price <= 99999.99)
  )
);

create index if not exists product_value_added_services_product_enabled_idx
  on public.product_value_added_services(product_id, enabled, sort_order);

create index if not exists product_value_added_services_service_idx
  on public.product_value_added_services(service_id);

alter table public.orders
  add column if not exists addon_amount numeric(12, 2) not null default 0;

alter table public.orders
  drop constraint if exists orders_addon_amount_non_negative;
alter table public.orders
  add constraint orders_addon_amount_non_negative check (addon_amount >= 0);

create table if not exists public.order_addons (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  service_id uuid references public.value_added_services(id) on delete set null,
  service_code text not null,
  service_name text not null,
  short_description text not null default '',
  rights_summary jsonb not null default '[]'::jsonb,
  unit_price numeric(12, 2) not null,
  warranty_days integer not null default 0,
  warranty_expires_at timestamptz,
  service_status text not null default 'pending_payment',
  replacement_limit integer not null default 0,
  replacement_used integer not null default 0,
  fulfillment_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_addons_unique_order_service unique (order_id, service_code),
  constraint order_addons_unit_price_check check (unit_price >= 0),
  constraint order_addons_warranty_days_check check (warranty_days >= 0 and warranty_days <= 3650),
  constraint order_addons_status_check check (
    service_status in ('pending_payment', 'active', 'fulfilled', 'expired', 'cancelled')
  ),
  constraint order_addons_replacement_check check (
    replacement_limit >= 0 and replacement_used >= 0 and (replacement_limit = 0 or replacement_used <= replacement_limit)
  ),
  constraint order_addons_rights_is_array check (jsonb_typeof(rights_summary) = 'array')
);

create index if not exists order_addons_order_id_idx
  on public.order_addons(order_id, created_at asc);

create index if not exists order_addons_status_expires_idx
  on public.order_addons(service_status, warranty_expires_at)
  where warranty_expires_at is not null;

-- Updated_at trigger helper
create or replace function public.set_vas_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_value_added_services_updated_at on public.value_added_services;
create trigger trg_value_added_services_updated_at
  before update on public.value_added_services
  for each row execute function public.set_vas_updated_at();

drop trigger if exists trg_product_value_added_services_updated_at on public.product_value_added_services;
create trigger trg_product_value_added_services_updated_at
  before update on public.product_value_added_services
  for each row execute function public.set_vas_updated_at();

drop trigger if exists trg_order_addons_updated_at on public.order_addons;
create trigger trg_order_addons_updated_at
  before update on public.order_addons
  for each row execute function public.set_vas_updated_at();

-- ----------------------------------------------------------------------------
-- 2. RLS Policies & Least-Privilege Grants
-- ----------------------------------------------------------------------------
alter table public.value_added_services enable row level security;
alter table public.product_value_added_services enable row level security;
alter table public.order_addons enable row level security;

drop policy if exists "Public can read active value added services" on public.value_added_services;
create policy "Public can read active value added services"
  on public.value_added_services for select
  to anon, authenticated
  using (is_active = true);

drop policy if exists "Admins can read all value added services" on public.value_added_services;
create policy "Admins can read all value added services"
  on public.value_added_services for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "Public can read enabled product value added services" on public.product_value_added_services;
create policy "Public can read enabled product value added services"
  on public.product_value_added_services for select
  to anon, authenticated
  using (enabled = true);

drop policy if exists "Admins can read all product value added services" on public.product_value_added_services;
create policy "Admins can read all product value added services"
  on public.product_value_added_services for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "Users can read own order addons" on public.order_addons;
create policy "Users can read own order addons"
  on public.order_addons for select
  to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
    )
  );

drop policy if exists "Admins can read all order addons" on public.order_addons;
create policy "Admins can read all order addons"
  on public.order_addons for select
  to authenticated
  using (public.is_admin(auth.uid()));

revoke all on table public.value_added_services from public, anon, authenticated;
revoke all on table public.product_value_added_services from public, anon, authenticated;
revoke all on table public.order_addons from public, anon, authenticated;

grant select on table public.value_added_services to anon, authenticated;
grant select on table public.product_value_added_services to anon, authenticated;
grant select on table public.order_addons to authenticated;

grant all on table public.value_added_services to service_role;
grant all on table public.product_value_added_services to service_role;
grant all on table public.order_addons to service_role;

-- ----------------------------------------------------------------------------
-- 3. Automatic Order Addon Lifecycle Activation Trigger
--    Activates order_addons & sets warranty_expires_at when order becomes paid
--    across ALL canonical payment methods (balance, BEP20, TRC20, fiat callback/recovery).
-- ----------------------------------------------------------------------------
create or replace function public.sync_order_addons_on_order_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_paid_at timestamptz;
begin
  if new.payment_status = 'paid' and coalesce(old.payment_status, '') <> 'paid' then
    v_paid_at := coalesce(new.paid_at, now());
    update public.order_addons
    set service_status = 'active',
        warranty_expires_at = case
          when warranty_days > 0 then v_paid_at + make_interval(days => warranty_days)
          else null
        end,
        updated_at = now()
    where order_id = new.id
      and service_status = 'pending_payment';
  elsif new.status in ('cancelled', 'expired') and coalesce(old.status, '') not in ('cancelled', 'expired') then
    update public.order_addons
    set service_status = 'cancelled',
        updated_at = now()
    where order_id = new.id
      and service_status = 'pending_payment';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_orders_sync_order_addons on public.orders;
create trigger trg_orders_sync_order_addons
  after update of payment_status, status on public.orders
  for each row
  execute function public.sync_order_addons_on_order_change();

-- ----------------------------------------------------------------------------
-- 4. Backwards-Compatible Atomic Extension of public.create_order_with_item
--    Renames existing 10-arg function to `_create_order_with_item_core` (preserving
--    every production patch: daju/didipifa/xingxuan/kuajingzy/fivemail/alipay_invoice/
--    null-category) and replaces `create_order_with_item` with a single 11-arg
--    function (`p_addon_ids uuid[] default null`) to avoid PostgREST PGRST203 ambiguity.
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)') is null
     and to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)') is not null then
    alter function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)
      rename to _create_order_with_item_core;
  end if;
end;
$$;

revoke all on function public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)
  to service_role;

create or replace function public.create_order_with_item(
  p_product_id uuid,
  p_quantity integer default 1,
  p_customer_email text default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_customer_note text default null,
  p_shipping_address jsonb default null,
  p_sku_id uuid default null,
  p_payment_method text default 'balance',
  p_client_request_id text default null,
  p_addon_ids uuid[] default null
)
returns table(
  order_id uuid,
  order_no text,
  status text,
  payment_status text,
  total_amount numeric
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_clean_addon_ids uuid[] := '{}'::uuid[];
  v_requested_count integer := 0;
  v_matched_count integer := 0;
  v_addon_total numeric(12, 2) := 0;
  v_core record;
  v_order public.orders%rowtype;
  v_existing_addons_count integer := 0;
  v_final_total numeric(12, 2);
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  -- Deduplicate and strip NULLs from p_addon_ids
  if p_addon_ids is not null and cardinality(p_addon_ids) > 0 then
    select coalesce(array_agg(distinct x), '{}'::uuid[])
      into v_clean_addon_ids
    from unnest(p_addon_ids) as x
    where x is not null;
    v_requested_count := coalesce(cardinality(v_clean_addon_ids), 0);
  end if;

  if v_requested_count > 0 then
    -- Hard single-unit invariant (fail closed)
    if coalesce(p_quantity, 0) <> 1 then
      raise exception 'ADDON_SINGLE_QUANTITY_ONLY';
    end if;

    if v_requested_count > 10 then
      raise exception 'ADDON_SELECTION_LIMIT_EXCEEDED';
    end if;

    -- Pre-validate all requested addon_ids are active & bound to p_product_id BEFORE reserving stock
    select
      count(*)::integer,
      coalesce(round(sum(coalesce(pvas.override_price, vas.default_price))::numeric, 2), 0)
    into v_matched_count, v_addon_total
    from public.product_value_added_services pvas
    join public.value_added_services vas on vas.id = pvas.service_id
    where pvas.product_id = p_product_id
      and pvas.enabled = true
      and vas.is_active = true
      and vas.id = any(v_clean_addon_ids);

    if v_matched_count <> v_requested_count then
      raise exception 'ADDON_SERVICE_UNAVAILABLE';
    end if;
  end if;

  -- Delegate core order & inventory creation to preserved canonical core RPC
  select *
    into v_core
  from public._create_order_with_item_core(
    p_product_id,
    p_quantity,
    p_customer_email,
    p_customer_name,
    p_customer_phone,
    p_customer_note,
    p_shipping_address,
    p_sku_id,
    p_payment_method,
    p_client_request_id
  )
  limit 1;

  if v_core.order_id is null then
    raise exception 'ORDER_CREATION_FAILED';
  end if;

  if v_requested_count > 0 then
    select *
      into v_order
    from public.orders
    where id = v_core.order_id
    for update;

    if not found then
      raise exception 'ORDER_NOT_FOUND_AFTER_CREATE';
    end if;

    select count(*)::integer
      into v_existing_addons_count
    from public.order_addons oa
    where oa.order_id = v_order.id;

    -- Idempotency guard: only attach addons when newly created (unpaid & no addons attached yet)
    if v_existing_addons_count = 0
       and coalesce(v_order.addon_amount, 0) = 0
       and coalesce(v_order.payment_status, 'unpaid') = 'unpaid' then
      insert into public.order_addons (
        order_id,
        service_id,
        service_code,
        service_name,
        short_description,
        rights_summary,
        unit_price,
        warranty_days,
        service_status,
        replacement_limit,
        replacement_used,
        fulfillment_meta
      )
      select
        v_order.id,
        vas.id,
        vas.code,
        vas.name,
        vas.short_description,
        vas.rights_summary,
        round(coalesce(pvas.override_price, vas.default_price)::numeric, 2),
        vas.warranty_days,
        'pending_payment',
        vas.replacement_limit,
        0,
        jsonb_build_object(
          'bound_product_id', p_product_id,
          'override_price_used', (pvas.override_price is not null)
        )
      from public.product_value_added_services pvas
      join public.value_added_services vas on vas.id = pvas.service_id
      where pvas.product_id = p_product_id
        and pvas.enabled = true
        and vas.is_active = true
        and vas.id = any(v_clean_addon_ids)
      order by pvas.sort_order asc, vas.sort_order asc, vas.created_at asc;

      select coalesce(round(sum(oa.unit_price)::numeric, 2), 0)
        into v_addon_total
      from public.order_addons oa
      where oa.order_id = v_order.id;

      v_final_total := round(
        (coalesce(v_order.subtotal, v_order.total_amount) + v_addon_total - coalesce(v_order.discount_amount, 0))::numeric,
        2
      );

      update public.orders
      set addon_amount = v_addon_total,
          total_amount = v_final_total,
          original_total_amount = round((coalesce(v_order.subtotal, v_order.total_amount) + v_addon_total)::numeric, 2),
          updated_at = now()
      where id = v_order.id;

      return query
      select v_order.id, v_order.order_no, v_order.status, v_order.payment_status, v_final_total;
      return;
    else
      return query
      select v_order.id, v_order.order_no, v_order.status, v_order.payment_status, v_order.total_amount;
      return;
    end if;
  end if;

  return query
  select v_core.order_id, v_core.order_no, v_core.status, v_core.payment_status, v_core.total_amount;
end;
$fn$;

revoke all on function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text,uuid[])
  from public, anon;
grant execute on function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text,uuid[])
  to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Coupon Application: Discount Applies ONLY to Product Subtotal (Never Addons)
--    total_amount = greatest(0.01, subtotal - discount) + addon_amount
-- ----------------------------------------------------------------------------
create or replace function public.apply_coupon_to_order(
  p_order_id uuid,
  p_user_id uuid,
  p_coupon_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_code text := upper(btrim(coalesce(p_coupon_code, '')));
  v_order public.orders%rowtype;
  v_coupon public.coupons%rowtype;
  v_existing public.coupon_redemptions%rowtype;
  v_addon numeric(12, 2);
  v_product_subtotal numeric(12, 2);
  v_original numeric(12, 2);
  v_discount numeric(12, 2);
  v_final numeric(12, 2);
  v_next_used integer;
  v_next_status text;
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'code', 'COUPON_CODE_EMPTY', 'error', '请输入优惠券码');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND', 'error', '订单不存在');
  end if;

  if v_order.user_id <> p_user_id then
    return jsonb_build_object('ok', false, 'code', 'ORDER_FORBIDDEN', 'error', '无权操作该订单');
  end if;

  select * into v_existing
  from public.coupon_redemptions
  where order_id = p_order_id and status = 'applied';

  if found then
    if v_existing.coupon_code = v_code then
      return jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'coupon_code', v_existing.coupon_code,
        'original_amount', v_existing.original_amount,
        'discount_amount', v_existing.discount_amount,
        'final_amount', v_existing.final_amount
      );
    else
      return jsonb_build_object('ok', false, 'code', 'ORDER_COUPON_ALREADY_APPLIED', 'error', '该订单已使用其他优惠券');
    end if;
  end if;

  if coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' or coalesce(v_order.status, '') <> 'pending_payment' then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_ELIGIBLE', 'error', '当前订单状态不可使用优惠券');
  end if;

  if exists (
    select 1 from public.payment_sessions
    where business_type = 'order' and business_id = p_order_id
    limit 1
  ) or exists (
    select 1 from public.chain_payment_sessions
    where order_id = p_order_id
    limit 1
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'ORDER_PAYMENT_SESSION_ALREADY_CREATED',
      'error', '该订单已创建支付会话，不支持追加或修改优惠券，请重新下单'
    );
  end if;

  select * into v_coupon
  from public.coupons
  where code = v_code
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'COUPON_NOT_FOUND', 'error', '优惠券不存在或无效');
  end if;

  if v_coupon.status = 'disabled' then
    return jsonb_build_object('ok', false, 'code', 'COUPON_DISABLED', 'error', '该优惠券已停用');
  end if;

  if v_coupon.status = 'exhausted' or v_coupon.used_count >= v_coupon.max_uses then
    return jsonb_build_object('ok', false, 'code', 'COUPON_EXHAUSTED', 'error', '该优惠券已被使用完');
  end if;

  if v_coupon.starts_at is not null and now() < v_coupon.starts_at then
    return jsonb_build_object('ok', false, 'code', 'COUPON_NOT_STARTED', 'error', '该优惠券尚未到生效时间');
  end if;

  if v_coupon.expires_at is not null and now() > v_coupon.expires_at then
    return jsonb_build_object('ok', false, 'code', 'COUPON_EXPIRED', 'error', '该优惠券已过期');
  end if;

  v_addon := greatest(0, round(coalesce(v_order.addon_amount, 0)::numeric, 2));
  v_product_subtotal := greatest(
    0,
    round(coalesce(v_order.subtotal, coalesce(v_order.original_total_amount, v_order.total_amount) - v_addon)::numeric, 2)
  );
  v_original := round((v_product_subtotal + v_addon)::numeric, 2);

  -- Coupon threshold & discount apply strictly to product subtotal (excluding non-refundable addons)
  if v_product_subtotal < v_coupon.min_order_amount then
    return jsonb_build_object(
      'ok', false,
      'code', 'COUPON_MIN_AMOUNT_NOT_MET',
      'error', format('商品金额需满 ¥%s 才可使用该优惠券（不含增值服务费）', to_char(v_coupon.min_order_amount, 'FM999999990.00'))
    );
  end if;

  if v_product_subtotal <= 0.01 then
    return jsonb_build_object('ok', false, 'code', 'ORDER_AMOUNT_TOO_SMALL', 'error', '当前商品金额过低，无法叠加优惠券');
  end if;

  v_discount := least(v_coupon.discount_amount, round(v_product_subtotal - 0.01, 2));
  if v_discount <= 0 then
    return jsonb_build_object('ok', false, 'code', 'COUPON_NO_DISCOUNT', 'error', '当前订单金额无法应用该优惠券');
  end if;

  v_final := round((v_product_subtotal - v_discount + v_addon)::numeric, 2);
  v_next_used := v_coupon.used_count + 1;
  v_next_status := case when v_next_used >= v_coupon.max_uses then 'exhausted' else 'active' end;

  update public.coupons
  set used_count = v_next_used,
      status = v_next_status,
      updated_at = now()
  where id = v_coupon.id;

  insert into public.coupon_redemptions (
    coupon_id, coupon_code, order_id, user_id, original_amount, discount_amount, final_amount, status
  ) values (
    v_coupon.id, v_coupon.code, p_order_id, p_user_id, v_original, v_discount, v_final, 'applied'
  );

  update public.orders
  set original_total_amount = v_original,
      discount_amount = v_discount,
      total_amount = v_final,
      coupon_code = v_coupon.code,
      updated_at = now()
  where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'coupon_id', v_coupon.id,
    'coupon_code', v_coupon.code,
    'original_amount', v_original,
    'discount_amount', v_discount,
    'final_amount', v_final
  );
end;
$$;

revoke all on function public.apply_coupon_to_order(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.apply_coupon_to_order(uuid, uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 6. Referral Commission Basis Excludes orders.addon_amount
--    Preserves 72h freeze period, category eligibility, & service_role compatibility.
-- ----------------------------------------------------------------------------
create or replace function public.sync_referral_commission_for_order(
  p_order_id uuid,
  p_commission_rate numeric default 0.03
)
returns public.referral_commissions
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_order public.orders;
  v_referrer_id uuid;
  v_referral_eligible boolean := true;
  v_commission public.referral_commissions;
  v_eligible_subtotal numeric(18, 6) := 0;
  v_product_paid_net numeric(12, 2) := 0;
  v_basis_amount numeric(12, 2) := 0;
  v_rate numeric(6, 4) := coalesce(p_commission_rate, 0.03);
  v_amount numeric(12, 2) := 0;
  v_is_eligible boolean;
  v_paid_at timestamptz;
  v_available_at timestamptz;
  v_next_status text;
begin
  if not v_is_service and (auth.uid() is null or not public.is_admin(auth.uid())) then
    raise exception '无后台访问权限';
  end if;

  if v_rate <= 0 or v_rate > 0.5 then
    v_rate := 0.03;
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception '订单不存在';
  end if;

  select referred_by into v_referrer_id
  from public.profiles
  where id = v_order.user_id;

  if v_referrer_id is null or v_referrer_id = v_order.user_id then
    return null;
  end if;

  select coalesce(bool_and(commission_eligible and risk_flag = 'clean'), true)
  into v_referral_eligible
  from public.referrals
  where referred_user_id = v_order.user_id
    and referrer_id = v_referrer_id;

  select coalesce(sum(greatest(0, coalesce(oi.line_total, oi.unit_price * oi.quantity, 0))), 0)
  into v_eligible_subtotal
  from public.order_items oi
  join public.products p on p.id = oi.product_id
  left join public.categories c on c.id = p.category_id
  left join public.categories parent_c on parent_c.id = c.parent_id
  where oi.order_id = v_order.id
    and lower(coalesce(parent_c.slug, c.slug, '')) in ('digital-accounts', 'sim-cards')
    and coalesce(c.id::text, '') <> '94319387-0291-4e58-b9fd-e25fbdfbfaf1'
    and lower(coalesce(c.slug, '')) <> 'balance'
    and coalesce(c.name, '') !~* 'sim\s*卡服务';

  -- Exclude non-commissionable addon_amount from order paid amount
  v_product_paid_net := greatest(
    0,
    round((coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0))::numeric, 2)
  );
  v_basis_amount := round(least(v_product_paid_net, v_eligible_subtotal)::numeric, 2);

  v_is_eligible :=
    v_referral_eligible
    and lower(coalesce(v_order.payment_method, '')) <> 'balance'
    and v_order.payment_status = 'paid'
    and v_order.status not in ('cancelled', 'refunded', 'failed')
    and coalesce(v_order.refund_status, 'none') not in ('full', 'partial')
    and v_basis_amount > 0;

  if v_is_eligible then
    v_amount := round((v_basis_amount * v_rate)::numeric, 2);

    if v_amount <= 0 then
      return null;
    end if;

    v_paid_at := coalesce(v_order.paid_at, now());
    v_available_at := v_paid_at + interval '72 hours';
    v_next_status := case when now() >= v_available_at then 'available' else 'pending' end;

    insert into public.referral_commissions (
      referrer_id,
      referred_user_id,
      order_id,
      order_no,
      order_amount,
      paid_at,
      referred_user_label,
      commission_rate,
      commission_amount,
      status,
      available_at
    )
    values (
      v_referrer_id,
      v_order.user_id,
      v_order.id,
      v_order.order_no,
      v_basis_amount,
      v_paid_at,
      v_order.customer_email,
      v_rate,
      v_amount,
      v_next_status,
      v_available_at
    )
    on conflict (order_id) do update
      set order_no = excluded.order_no,
          order_amount = excluded.order_amount,
          paid_at = excluded.paid_at,
          referred_user_label = excluded.referred_user_label,
          commission_rate = excluded.commission_rate,
          commission_amount = excluded.commission_amount,
          status = case
            when public.referral_commissions.status = 'withdrawn' then 'withdrawn'
            when now() >= coalesce(public.referral_commissions.available_at, excluded.available_at) then 'available'
            else 'pending'
          end,
          available_at = coalesce(public.referral_commissions.available_at, excluded.available_at),
          updated_at = now()
    returning * into v_commission;
  else
    update public.referral_commissions
    set status = case
          when status = 'withdrawn' then status
          else 'cancelled'
        end,
        updated_at = now()
    where order_id = v_order.id
    returning * into v_commission;
  end if;

  update public.profiles p
  set promotion_balance = coalesce((
    select sum(commission_amount)
    from public.referral_commissions rc
    where rc.referrer_id = p.id
      and rc.status = 'available'
  ), 0)
  where p.id = v_referrer_id;

  return v_commission;
end;
$fn$;

revoke all on function public.sync_referral_commission_for_order(uuid, numeric) from public, anon;
grant execute on function public.sync_referral_commission_for_order(uuid, numeric) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. Refund Cap Excludes orders.addon_amount (All 5 Refund RPCs Unified)
--    Product net refundable cap = greatest(total_amount - addon_amount, 0).
--    Refunding 100% of product cap sets refund_status='full', status='refunded',
--    payment_status='refunded' cleanly (never stuck in 'partial').
-- ----------------------------------------------------------------------------
create or replace function public.get_order_refundable_amount(p_order_id uuid)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders;
  v_product_cap numeric(18, 6) := 0;
  v_succeeded numeric(18, 6) := 0;
  v_processing numeric(18, 6) := 0;
begin
  select * into v_order from public.orders where id = p_order_id limit 1;
  if not found or coalesce(v_order.payment_status, 'unpaid') <> 'paid' then
    return 0;
  end if;

  v_product_cap := greatest(
    round((coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0))::numeric, 6),
    0
  );

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_succeeded
  from public.refund_requests
  where order_id = p_order_id and status = 'succeeded';

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_processing
  from public.refund_requests
  where order_id = p_order_id and status in ('requested','reviewing','approved','processing');

  return greatest(round((v_product_cap - v_succeeded - v_processing)::numeric, 6), 0);
end;
$$;

create or replace function public.get_order_refundable_amount_excluding(p_order_id uuid, p_refund_id uuid)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders;
  v_product_cap numeric(18, 6) := 0;
  v_succeeded numeric(18, 6) := 0;
  v_processing numeric(18, 6) := 0;
begin
  select * into v_order from public.orders where id = p_order_id limit 1;
  if not found or coalesce(v_order.payment_status, 'unpaid') <> 'paid' then
    return 0;
  end if;

  v_product_cap := greatest(
    round((coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0))::numeric, 6),
    0
  );

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_succeeded
  from public.refund_requests
  where order_id = p_order_id and status = 'succeeded' and id <> p_refund_id;

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_processing
  from public.refund_requests
  where order_id = p_order_id and status in ('requested','reviewing','approved','processing') and id <> p_refund_id;

  return greatest(round((v_product_cap - v_succeeded - v_processing)::numeric, 6), 0);
end;
$$;

revoke execute on function public.get_order_refundable_amount(uuid) from public, anon;
revoke execute on function public.get_order_refundable_amount_excluding(uuid, uuid) from public, anon;
grant execute on function public.get_order_refundable_amount(uuid) to authenticated, service_role;
grant execute on function public.get_order_refundable_amount_excluding(uuid, uuid) to service_role;

-- Update admin_process_refund_request full-refund threshold to product cap (total_amount - addon_amount)
do $patch_admin_refund$
declare
  v_sig regprocedure := to_regprocedure('public.admin_process_refund_request(uuid,text,numeric,text,text,text,text)');
  v_def text;
  v_patched text;
begin
  if v_sig is null then
    raise exception 'VAS_ADMIN_PROCESS_REFUND_MISSING';
  end if;
  select pg_get_functiondef(v_sig) into v_def;
  if position('addon_amount' in v_def) = 0 then
    v_patched := replace(
      v_def,
      'coalesce(total_amount, 0)',
      'greatest(coalesce(total_amount, 0) - coalesce(addon_amount, 0), 0)'
    );
    v_patched := replace(
      v_patched,
      'COALESCE(total_amount, (0)::numeric)',
      'GREATEST(COALESCE(total_amount, (0)::numeric) - COALESCE(addon_amount, (0)::numeric), (0)::numeric)'
    );
    v_patched := replace(
      v_patched,
      'COALESCE(v_order.total_amount, (0)::numeric)',
      'GREATEST(COALESCE(v_order.total_amount, (0)::numeric) - COALESCE(v_order.addon_amount, (0)::numeric), (0)::numeric)'
    );
    v_patched := replace(
      v_patched,
      'coalesce(v_order.total_amount, 0)',
      'greatest(coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0), 0)'
    );
    if v_patched = v_def then
      raise exception 'VAS_ADMIN_PROCESS_REFUND_ANCHOR_MISSING';
    end if;
    execute v_patched;
  end if;
end;
$patch_admin_refund$;

-- Update super_admin_direct_order_refund to exclude addon_amount from cap & full-refund check
create or replace function public.super_admin_direct_order_refund(
  p_order_id uuid,
  p_refund_amount numeric default null,
  p_reason text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_admin_id uuid := auth.uid();
  v_order public.orders;
  v_profile public.profiles;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_product_cap numeric(18, 6);
  v_refundable numeric(18, 6);
  v_amount numeric(18, 6);
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_new_refunded numeric(18, 6);
  v_full_refund boolean;
  v_refund_no text;
  v_tx_no text;
  v_biz_id text;
  v_existing public.balance_transactions;
  v_refund_id uuid;
  v_referrer_id uuid;
begin
  if v_admin_id is null or not public.is_admin(v_admin_id) then
    raise exception 'REFUND_ADMIN_PERMISSION_DENIED';
  end if;

  if length(v_reason) = 0 then
    raise exception 'REFUND_REASON_REQUIRED';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'REFUND_ORDER_NOT_FOUND';
  end if;

  if coalesce(v_order.payment_status, '') <> 'paid' then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  if v_order.user_id is null then
    raise exception 'REFUND_ORDER_NO_USER_ACCOUNT';
  end if;

  v_biz_id := coalesce(v_req_id, 'ADMIN-RF-' || v_order.order_no);

  select * into v_existing
  from public.balance_transactions
  where business_type = 'refund'
    and business_id = v_biz_id
    and status = 'completed'
  limit 1;

  if found then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'order_no', v_order.order_no,
      'refunded_amount', v_existing.amount,
      'transaction_no', v_existing.transaction_no,
      'balance_after', v_existing.balance_after
    );
  end if;

  v_product_cap := round(greatest(0, coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0))::numeric, 6);
  v_refundable := round(greatest(0, v_product_cap - coalesce(v_order.refunded_amount, 0))::numeric, 6);
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(coalesce(p_refund_amount, v_refundable)::numeric, 6);
  if v_amount <= 0 or v_amount > v_refundable then
    raise exception 'REFUND_AMOUNT_EXCEEDS_REFUNDABLE';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_order.user_id
  for update;

  if not found then
    raise exception 'REFUND_USER_PROFILE_NOT_FOUND';
  end if;

  v_before_balance := coalesce(v_profile.balance, 0);
  v_after_balance := v_before_balance + v_amount;
  v_refund_no := 'RF' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(v_order.id::text || random()::text), 1, 6));
  v_tx_no := 'BT' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(v_refund_no || random()::text), 1, 8));

  update public.profiles
  set balance = v_after_balance,
      updated_at = now()
  where id = v_order.user_id;

  insert into public.refund_requests (
    refund_no, order_id, user_id, request_type, reason_code, reason_detail,
    requested_amount, approved_amount, currency, status, refund_method,
    provider_status, review_note, user_visible_note, reviewed_by, reviewed_at, completed_at, client_request_id
  ) values (
    v_refund_no, v_order.id, v_order.user_id, 'refund', 'admin_direct_refund', v_reason,
    v_amount, v_amount, coalesce(v_order.currency, 'CNY'), 'succeeded', 'balance',
    'admin_balance_refunded', v_reason,
    case
      when coalesce(v_order.addon_amount, 0) > 0
        then '管理员已将商品售价部分退回至您的账户余额（增值服务费不参与退款）'
      else '管理员已将订单金额退回至您的账户余额'
    end,
    v_admin_id, now(), now(), v_biz_id
  ) returning id into v_refund_id;

  insert into public.refund_status_logs (
    refund_id, order_id, from_status, to_status, operator_id, operator_type, note
  ) values (
    v_refund_id, v_order.id, null, 'succeeded', v_admin_id, 'admin', v_reason
  );

  insert into public.balance_transactions (
    user_id, transaction_no, business_type, business_id, direction, amount,
    balance_before, balance_after, currency, status, remark, metadata
  ) values (
    v_order.user_id, v_tx_no, 'refund', v_biz_id, 'credit', v_amount,
    v_before_balance, v_after_balance, coalesce(v_order.currency, 'CNY'), 'completed',
    '订单退款：' || v_order.order_no || '（' || v_reason || '）',
    jsonb_build_object(
      'refund_id', v_refund_id,
      'refund_no', v_refund_no,
      'order_id', v_order.id,
      'order_no', v_order.order_no,
      'admin_id', v_admin_id,
      'request_id', v_biz_id,
      'excluded_addon_amount', coalesce(v_order.addon_amount, 0)
    )
  );

  v_new_refunded := round((coalesce(v_order.refunded_amount, 0) + v_amount)::numeric, 6);
  v_full_refund := (v_new_refunded >= v_product_cap);

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = case when v_full_refund then 'refunded' else payment_status end,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[退款] ' || v_reason
        else admin_note || chr(10) || '[退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  update public.referral_commissions
  set status = 'cancelled',
      updated_at = now()
  where order_id = v_order.id
    and status in ('pending', 'available')
  returning referrer_id into v_referrer_id;

  if v_referrer_id is not null then
    update public.profiles p
    set promotion_balance = coalesce((
      select sum(commission_amount)
      from public.referral_commissions rc
      where rc.referrer_id = p.id
        and rc.status = 'available'
    ), 0)
    where p.id = v_referrer_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'refund_id', v_refund_id,
    'refund_no', v_refund_no,
    'order_id', v_order.id,
    'order_no', v_order.order_no,
    'refund_amount', v_amount,
    'refunded_amount', v_amount,
    'total_refunded', v_new_refunded,
    'total_refunded_amount', v_new_refunded,
    'excluded_addon_amount', coalesce(v_order.addon_amount, 0),
    'fully_refunded', v_full_refund,
    'full_refund', v_full_refund,
    'order_status', case when v_full_refund then 'refunded' else v_order.status end,
    'payment_status', case when v_full_refund then 'refunded' else v_order.payment_status end,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no
  );
end;
$fn$;

revoke all on function public.super_admin_direct_order_refund(uuid, numeric, text, text) from public, anon;
grant execute on function public.super_admin_direct_order_refund(uuid, numeric, text, text) to authenticated;

-- Update system_auto_refund_order_to_balance (if installed) to also cap at total_amount - addon_amount
do $patch_sys_refund$
declare
  v_sig regprocedure := to_regprocedure('public.system_auto_refund_order_to_balance(uuid,numeric,text,text,text)');
  v_def text;
  v_patched text;
begin
  if v_sig is not null then
    select pg_get_functiondef(v_sig) into v_def;
    if position('addon_amount' in v_def) = 0 then
      v_patched := replace(
        v_def,
        'coalesce(v_order.total_amount, 0) - coalesce(v_order.refunded_amount, 0)',
        'greatest(0, coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0)) - coalesce(v_order.refunded_amount, 0)'
      );
      v_patched := replace(
        v_patched,
        'round(coalesce(v_order.total_amount, 0)::numeric, 6)',
        'round(greatest(0, coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0))::numeric, 6)'
      );
      if v_patched <> v_def then
        execute v_patched;
      end if;
    end if;
  end if;
end;
$patch_sys_refund$;

-- ----------------------------------------------------------------------------
-- 8. Fail-Closed Postcheck
-- ----------------------------------------------------------------------------
do $$
declare
  v_rls_count integer;
  v_create_order_secdef boolean;
  v_create_order_overloads integer;
begin
  select count(*)::integer into v_rls_count
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in ('value_added_services', 'product_value_added_services', 'order_addons')
    and c.relrowsecurity = true;

  if v_rls_count <> 3 then
    raise exception 'VAS_POSTCHECK_RLS_MISSING: %', v_rls_count;
  end if;

  select count(*)::integer, bool_and(p.prosecdef)
    into v_create_order_overloads, v_create_order_secdef
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'create_order_with_item';

  if v_create_order_overloads <> 1 or not coalesce(v_create_order_secdef, false) then
    raise exception 'VAS_POSTCHECK_CREATE_ORDER_DRIFT: overloads=% secdef=%', v_create_order_overloads, v_create_order_secdef;
  end if;
end;
$$;

commit;
