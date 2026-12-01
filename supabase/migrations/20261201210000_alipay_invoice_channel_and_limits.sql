-- Forward-only migration:
-- 1) Seed `alipay_invoice` ("支付宝开票") payment channel on SNPay (fee_rate = 0.05, enabled = false).
-- 2) Align CNY online channels (`alipay`, `wechat`, `alipay_invoice`) public_config.maximum_amount to 500.
-- 3) Extend order creation, payment session reservation, and SNPay completion RPCs to support `alipay_invoice`
--    with strict principal/fee separation (site 5% fee on top of order/recharge principal; never alters credited principal).
-- Does NOT enable `alipay_invoice` automatically and does NOT modify historical business data.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 1. Seed `alipay_invoice` channel (disabled by default; enable explicitly via admin/approved action).
insert into public.payment_channels (
  channel,
  code,
  enabled,
  configured,
  display_name,
  min_amount,
  minimum_amount,
  fee_rate,
  currency,
  network,
  sort_order,
  provider,
  provider_name,
  timeout_minutes,
  provider_config,
  public_config
)
values (
  'alipay_invoice',
  'alipay_invoice',
  false,
  true,
  '支付宝开票',
  0.01,
  0.01,
  0.05,
  'CNY',
  null,
  15,
  'snpay',
  'snpay',
  15,
  '{}'::jsonb,
  jsonb_build_object(
    'review_mode', 'provider',
    'payment_mode', 'provider',
    'minimum_amount', 0.01,
    'maximum_amount', 500,
    'token_contract', null,
    'payment_address', null,
    'payment_instructions', null
  )
)
on conflict (channel) do update
  set code = excluded.code,
      display_name = excluded.display_name,
      fee_rate = excluded.fee_rate,
      provider = excluded.provider,
      provider_name = excluded.provider_name,
      configured = excluded.configured,
      public_config = coalesce(public.payment_channels.public_config, '{}'::jsonb)
        || jsonb_build_object('maximum_amount', 500, 'minimum_amount', 0.01),
      updated_at = now();

-- 2. Align existing CNY online channels maximum_amount metadata to 500 (preserves enabled/provider/fee_rate).
update public.payment_channels
set public_config = coalesce(public_config, '{}'::jsonb) || jsonb_build_object('maximum_amount', 500),
    updated_at = now()
where code in ('alipay', 'wechat')
   or channel in ('alipay', 'wechat');

-- 3. Allow `alipay_invoice` in all overloaded `public.create_order_with_item` functions.
do $patch_create_order$
declare
  fn record;
  definition text;
  old_list text := $q$('balance','alipay','wechat','binance','usdt_trc20','usdt_bep20')$q$;
  new_list text := $q$('balance','alipay','alipay_invoice','wechat','binance','usdt_trc20','usdt_bep20')$q$;
  patched_count integer := 0;
begin
  for fn in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_order_with_item'
  loop
    select pg_get_functiondef(fn.sig) into definition;
    if position('alipay_invoice' in definition) > 0 then
      patched_count := patched_count + 1;
      continue;
    end if;
    if position(old_list in definition) > 0 then
      execute replace(definition, old_list, new_list);
      patched_count := patched_count + 1;
    end if;
  end loop;
  if patched_count = 0 then
    raise exception 'CREATE_ORDER_WITH_ITEM_WHITELIST_ANCHOR_MISSING';
  end if;
end;
$patch_create_order$;

-- 4. Allow `alipay_invoice` in `public.reserve_payment_session`.
do $patch_reserve$
declare
  definition text;
  old_list text := $q$('alipay','wechat','wechat_pay')$q$;
  new_list text := $q$('alipay','alipay_invoice','wechat','wechat_pay')$q$;
begin
  if to_regprocedure('public.reserve_payment_session(text,text,uuid,text,uuid,text,text,text,text,numeric,numeric,numeric,timestamptz)') is null then
    raise exception 'RESERVE_PAYMENT_SESSION_MISSING';
  end if;
  select pg_get_functiondef('public.reserve_payment_session(text,text,uuid,text,uuid,text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure)
    into definition;
  if position('alipay_invoice' in definition) = 0 then
    if position(old_list in definition) = 0 then
      raise exception 'RESERVE_PAYMENT_SESSION_ANCHOR_MISSING';
    end if;
    execute replace(definition, old_list, new_list);
  end if;
end;
$patch_reserve$;

-- 5. Allow `alipay_invoice` (with exact 5% site fee & <= 500 cap) in `public.complete_payment_session`.
do $patch_complete_session$
declare
  definition text;
  old_block text;
  new_block text;
begin
  select pg_get_functiondef('public.complete_payment_session(uuid,text,numeric,text,timestamptz)'::regprocedure)
    into definition;

  if position('alipay_invoice' in definition) > 0 then
    return;
  end if;

  old_block := $old$      if v_session.business_no is distinct from v_order.order_no
       or v_session.user_id is distinct from v_order.user_id
       or v_session.channel_code is distinct from v_order.payment_method
       or v_session.currency is distinct from v_order.currency
       or v_session.payable_amount is distinct from v_order.total_amount
       or v_session.expires_at is null or v_session.fee_amount <> 0
       or v_session.currency <> 'CNY' or v_session.channel_code not in ('alipay','wechat')
       or v_session.payable_amount <= 0 or v_session.payable_amount > 2000
       or p_paid_at is null or not isfinite(p_paid_at)
       or p_paid_at < v_session.created_at or p_paid_at > v_session.expires_at then
        raise exception 'ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY';
      end if;$old$;

  new_block := $new$      if v_session.business_no is distinct from v_order.order_no
       or v_session.user_id is distinct from v_order.user_id
       or v_session.channel_code is distinct from v_order.payment_method
       or v_session.currency is distinct from v_order.currency
       or v_session.expires_at is null
       or v_session.currency <> 'CNY'
       or v_session.channel_code not in ('alipay','alipay_invoice','wechat')
       or (
         v_session.channel_code = 'alipay_invoice'
         and (
           v_session.fee_amount is distinct from round((v_order.total_amount * 0.05)::numeric, 2)
           or v_session.payable_amount is distinct from round((v_order.total_amount + v_session.fee_amount)::numeric, 2)
         )
       )
       or (
         v_session.channel_code in ('alipay','wechat')
         and (
           v_session.fee_amount <> 0
           or v_session.payable_amount is distinct from v_order.total_amount
         )
       )
       or v_session.payable_amount <= 0 or v_session.payable_amount > 500
       or p_paid_at is null or not isfinite(p_paid_at)
       or p_paid_at < v_session.created_at or p_paid_at > v_session.expires_at then
        raise exception 'ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY';
      end if;$new$;

  if position(old_block in definition) = 0 then
    raise exception 'COMPLETE_PAYMENT_SESSION_SNPAY_BOUNDARY_ANCHOR_MISSING';
  end if;

  execute replace(definition, old_block, new_block);
end;
$patch_complete_session$;

-- 6. Preserve server-only execution ACL boundaries on completion RPCs.
do $acl_check$
begin
  if has_function_privilege('anon','public.complete_payment_session(uuid,text,numeric,text,timestamptz)','execute')
     or has_function_privilege('authenticated','public.complete_payment_session(uuid,text,numeric,text,timestamptz)','execute')
     or not has_function_privilege('service_role','public.complete_payment_session(uuid,text,numeric,text,timestamptz)','execute') then
    raise exception 'ORDER_COMPLETION_ACL_UNSAFE';
  end if;
end;
$acl_check$;

commit;
