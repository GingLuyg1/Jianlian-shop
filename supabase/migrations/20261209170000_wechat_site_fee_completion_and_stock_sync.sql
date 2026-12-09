-- ============================================================================
-- 2026-12-09 P0: SNPay WeChat 1.5% site fee completion boundary + stock sync
--
-- Incident: JL202612090735459309 (WeChat, requested 38.90 + site fee 0.58 =
-- payable 39.48) was paid at the provider, but every callback/reconciliation
-- failed with ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY because
-- public.complete_payment_session still required `fee_amount = 0` and
-- `payable_amount = total_amount` for `wechat`, and capped payable at 500,
-- while the app (since 2026-12-06/07) charges WeChat a 1.5% site fee and allows
-- principal up to 1000 (admin override 2000; alipay_invoice +5% => 2100).
--
-- Fix 1 (complete_payment_session, SNPay order branch only):
--   - alipay:         fee_amount = 0, payable = total (unchanged semantics)
--   - wechat:         fee_amount = 0 (legacy sessions) OR
--                     fee_amount = round(total * 0.015, 2);
--                     payable = round(total + fee_amount, 2)
--   - alipay_invoice: unchanged (5%)
--   - payable cap 500 -> 2100 (principal caps remain enforced at session
--     creation by trust tier: 300/800/1000/2000).
-- Fix 2 (release_order_inventory(uuid,text)):
--   After releasing reserved digital inventory, re-sync products.stock via the
--   canonical public.sync_product_available_stock (create_order_with_item
--   already syncs on reserve; release previously left products.stock = 0).
--
-- Safety: forward-only, transactional, idempotent, anchor-count checked,
-- preserves signatures / SECURITY DEFINER / search_path / ACL. Zero business
-- row mutations (row repair for the affected order is a separate script).
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 1. complete_payment_session: WeChat site fee + raised payable cap
do $patch_complete_session$
declare
  v_oid oid := to_regprocedure('public.complete_payment_session(uuid,text,numeric,text,timestamptz)');
  v_def text;
  v_acl aclitem[];
  v_secdef boolean;
  v_config text[];
  a_cap text := 'or v_session.payable_amount <= 0 or v_session.payable_amount > 500';
  r_cap text := 'or v_session.payable_amount <= 0 or v_session.payable_amount > 2100 -- WECHAT_SITE_FEE_BOUNDARY_V1';
  a_fee text := 'v_session.fee_amount <> 0';
  r_fee text := 'v_session.fee_amount is distinct from (case when v_session.channel_code = ''wechat'' and v_session.fee_amount <> 0 then round((v_order.total_amount * 0.015)::numeric, 2) else 0 end)';
  a_pay text := 'or v_session.payable_amount is distinct from v_order.total_amount';
  r_pay text := 'or v_session.payable_amount is distinct from round((v_order.total_amount + v_session.fee_amount)::numeric, 2)';
begin
  if v_oid is null then
    raise exception 'WECHAT_FEE_COMPLETE_SESSION_MISSING';
  end if;
  select pg_get_functiondef(v_oid), proacl, prosecdef, proconfig
    into v_def, v_acl, v_secdef, v_config
    from pg_proc where oid = v_oid;

  if position('WECHAT_SITE_FEE_BOUNDARY_V1' in v_def) > 0 then
    return; -- already patched
  end if;

  if position('ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY' in v_def) = 0
     or position('alipay_invoice' in v_def) = 0 then
    raise exception 'WECHAT_FEE_BASELINE_UNKNOWN';
  end if;
  if (length(v_def) - length(replace(v_def, a_cap, ''))) / length(a_cap) <> 1
     or (length(v_def) - length(replace(v_def, a_fee, ''))) / length(a_fee) <> 1
     or (length(v_def) - length(replace(v_def, a_pay, ''))) / length(a_pay) <> 1 then
    raise exception 'WECHAT_FEE_ANCHOR_DRIFT';
  end if;

  v_def := replace(v_def, a_cap, r_cap);
  v_def := replace(v_def, a_fee, r_fee);
  v_def := replace(v_def, a_pay, r_pay);
  execute v_def;

  if not exists (
    select 1 from pg_proc
    where oid = v_oid and proacl is not distinct from v_acl
      and prosecdef = v_secdef and proconfig is not distinct from v_config
      and position('WECHAT_SITE_FEE_BOUNDARY_V1' in pg_get_functiondef(oid)) > 0
  ) then
    raise exception 'WECHAT_FEE_POSTCHECK_FAILED';
  end if;
end;
$patch_complete_session$;

-- 2. release_order_inventory: re-sync products.stock after digital release
do $patch_release$
declare
  v_oid oid := to_regprocedure('public.release_order_inventory(uuid,text)');
  v_def text;
  v_acl aclitem[];
  v_secdef boolean;
  v_config text[];
  v_anchor text := 'get diagnostics v_released_digital = row_count;';
  v_snippet text := 'get diagnostics v_released_digital = row_count;

  -- STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1: mirror create_order_with_item, which
  -- calls sync_product_available_stock after reserving digital inventory.
  if v_released_digital > 0 then
    perform public.sync_product_available_stock(x.product_id)
    from (
      select distinct di.product_id
      from public.digital_inventory di
      where di.product_id in (
          select oi.product_id from public.order_items oi
          where oi.order_id = p_order_id and oi.product_id is not null
        )
        and di.status = ''available''
        and di.updated_at = v_now
    ) x;
  end if;';
begin
  if v_oid is null then
    raise exception 'STOCK_SYNC_RELEASE_INVENTORY_MISSING';
  end if;
  if to_regprocedure('public.sync_product_available_stock(uuid)') is null then
    raise exception 'STOCK_SYNC_FUNCTION_MISSING';
  end if;
  select pg_get_functiondef(v_oid), proacl, prosecdef, proconfig
    into v_def, v_acl, v_secdef, v_config
    from pg_proc where oid = v_oid;

  if position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1
     or position('v_now' in v_def) = 0 then
    raise exception 'STOCK_SYNC_ANCHOR_DRIFT';
  end if;

  execute replace(v_def, v_anchor, v_snippet);

  if not exists (
    select 1 from pg_proc
    where oid = v_oid and proacl is not distinct from v_acl
      and prosecdef = v_secdef and proconfig is not distinct from v_config
  ) then
    raise exception 'STOCK_SYNC_POSTCHECK_FAILED';
  end if;
end;
$patch_release$;

-- 3. ACL assertion (server-only completion)
do $acl_check$
begin
  if has_function_privilege('anon','public.complete_payment_session(uuid,text,numeric,text,timestamptz)','execute')
     or has_function_privilege('authenticated','public.complete_payment_session(uuid,text,numeric,text,timestamptz)','execute')
     or not has_function_privilege('service_role','public.complete_payment_session(uuid,text,numeric,text,timestamptz)','execute')
     or has_function_privilege('anon','public.release_order_inventory(uuid,text)','execute')
     or has_function_privilege('authenticated','public.release_order_inventory(uuid,text)','execute') then
    raise exception 'WECHAT_FEE_ACL_UNSAFE';
  end if;
end;
$acl_check$;

commit;
