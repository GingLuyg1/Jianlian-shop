-- ============================================================================
-- 2026-12-03 Red-Team RPC Security Hardening
-- 1. [F-05] transfer_promotion_commission_to_balance: enforce server-side
--    promotion_enabled, promotion_min_withdraw_amount, and account/risk status.
-- 2. [F-06] bind_referrer_by_code: reject guest JWT, reject N-node referral
--    cycles (A <-> B), reject retroactive binding on old/active accounts.
-- 3. [F-07] apply_coupon_to_order: reject mutating order total_amount once any
--    payment_session or chain_payment_session already exists for the order.
-- ============================================================================

-- 1. Harden transfer_promotion_commission_to_balance
create or replace function public.transfer_promotion_commission_to_balance(
  p_request_id text default null,
  p_min_amount numeric default 10
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_promo_enabled_raw text;
  v_server_min_raw text;
  v_server_min numeric(12, 2) := 10;
  v_min numeric(12, 2) := greatest(0.01, round(coalesce(p_min_amount, 10)::numeric, 2));
  v_available numeric(12, 2) := 0;
  v_count integer := 0;
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_scoped_req_id text;
  v_biz_id text;
  v_tx_no text;
  v_existing public.balance_transactions;
  v_commission_ids uuid[];
begin
  if v_user_id is null or public.is_guest_jwt() then
    raise exception 'PROMOTION_LOGIN_REQUIRED';
  end if;

  -- Enforce server-side promotion kill-switch and minimum transfer threshold
  select setting_value::text into v_promo_enabled_raw
  from public.site_settings
  where setting_key = 'promotion_enabled'
  limit 1;

  if v_promo_enabled_raw is not null and lower(btrim(v_promo_enabled_raw, '" ')) in ('false', '0', 'off', 'no') then
    raise exception 'PROMOTION_DISABLED';
  end if;

  select setting_value::text into v_server_min_raw
  from public.site_settings
  where setting_key = 'promotion_min_withdraw_amount'
  limit 1;

  if v_server_min_raw is not null and btrim(v_server_min_raw, '" ') ~ '^[0-9]+(\.[0-9]+)?$' then
    v_server_min := greatest(0.01, round(btrim(v_server_min_raw, '" ')::numeric, 2));
  end if;
  v_min := greatest(v_min, v_server_min);

  -- Lock user profile first for strict serializability
  select * into v_profile
  from public.profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'PROMOTION_PROFILE_NOT_FOUND';
  end if;

  if coalesce(v_profile.account_status, 'active') <> 'active'
     or coalesce(v_profile.risk_status, 'normal') in ('blocked', 'high_risk') then
    raise exception 'ACCOUNT_RESTRICTED';
  end if;

  if v_req_id is not null then
    v_scoped_req_id := v_user_id::text || ':' || v_req_id;
    select * into v_existing
    from public.balance_transactions
    where user_id = v_user_id
      and business_type = 'promotion'
      and business_id in (v_scoped_req_id, v_req_id)
      and status = 'completed'
    limit 1;

    if found then
      return jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'transferred_amount', v_existing.amount,
        'balance_before', v_existing.balance_before,
        'balance_after', v_existing.balance_after,
        'transaction_no', v_existing.transaction_no
      );
    end if;
  end if;

  -- Atomically mature any pending commissions whose 72h freeze period has passed.
  update public.referral_commissions
  set status = 'available',
      updated_at = now()
  where referrer_id = v_user_id
    and status = 'pending'
    and available_at is not null
    and available_at <= now();

  select array_agg(id), coalesce(round(sum(commission_amount)::numeric, 2), 0), count(*)
  into v_commission_ids, v_available, v_count
  from (
    select id, commission_amount
    from public.referral_commissions
    where referrer_id = v_user_id
      and status = 'available'
    for update
  ) locked_rows;

  if v_available <= 0 or v_count = 0 then
    raise exception 'PROMOTION_NO_AVAILABLE_COMMISSION';
  end if;

  if v_available < v_min then
    raise exception 'PROMOTION_BELOW_MIN_TRANSFER';
  end if;

  v_before_balance := coalesce(v_profile.balance, 0);
  v_after_balance := v_before_balance + v_available;
  v_biz_id := coalesce(
    v_scoped_req_id,
    'PROMO-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(v_user_id::text || random()::text), 1, 8)
  );
  v_tx_no := 'PT' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(v_biz_id || random()::text), 1, 8));

  update public.referral_commissions
  set status = 'withdrawn',
      withdrawn_at = now(),
      updated_at = now()
  where id = any(v_commission_ids);

  update public.profiles
  set balance = v_after_balance,
      promotion_balance = 0,
      updated_at = now()
  where id = v_user_id;

  insert into public.balance_transactions (
    user_id,
    transaction_no,
    business_type,
    business_id,
    direction,
    amount,
    balance_before,
    balance_after,
    currency,
    status,
    remark,
    metadata
  ) values (
    v_user_id,
    v_tx_no,
    'promotion',
    v_biz_id,
    'credit',
    v_available,
    v_before_balance,
    v_after_balance,
    'CNY',
    'completed',
    '推广返佣转入本站账户余额',
    jsonb_build_object(
      'commission_count', v_count,
      'commission_ids', v_commission_ids,
      'destination', 'site_balance'
    )
  );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'transferred_amount', v_available,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no,
    'commission_count', v_count
  );
end;
$fn$;

revoke all on function public.transfer_promotion_commission_to_balance(text, numeric) from public, anon;
grant execute on function public.transfer_promotion_commission_to_balance(text, numeric) to authenticated, service_role;

-- 2. Harden bind_referrer_by_code (anti-cycle + anti-retroactive + anti-guest)
create or replace function public.bind_referrer_by_code(input_invite_code text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_invite_code text := upper(trim(coalesce(input_invite_code, '')));
  v_inviter_id uuid;
  v_inviter_created_at timestamptz;
  v_current_referrer uuid;
  v_user_created_at timestamptz;
  v_cycle_detected boolean := false;
begin
  if v_user_id is null or public.is_guest_jwt() then
    raise exception 'LOGIN_REQUIRED';
  end if;

  if v_invite_code = '' then
    return false;
  end if;

  perform public.ensure_my_referral_code();

  select referred_by, created_at
  into v_current_referrer, v_user_created_at
  from public.profiles
  where id = v_user_id
  for update;

  if v_current_referrer is not null then
    return false;
  end if;

  -- Only allow binding a referrer within 24 hours of account registration and before placing orders/recharges.
  if v_user_created_at is not null and v_user_created_at < now() - interval '24 hours' then
    raise exception 'REFERRAL_BIND_WINDOW_EXPIRED';
  end if;

  if exists (select 1 from public.orders where user_id = v_user_id limit 1)
     or exists (select 1 from public.account_recharges where user_id = v_user_id limit 1) then
    raise exception 'REFERRAL_BIND_AFTER_ACTIVITY_NOT_ALLOWED';
  end if;

  select id, created_at
  into v_inviter_id, v_inviter_created_at
  from public.profiles
  where upper(invite_code) = v_invite_code
  limit 1;

  if v_inviter_id is null then
    raise exception 'INVITE_CODE_NOT_FOUND';
  end if;

  if v_inviter_id = v_user_id then
    raise exception 'SELF_INVITE_NOT_ALLOWED';
  end if;

  if v_inviter_created_at is not null and v_user_created_at is not null and v_inviter_created_at > v_user_created_at then
    raise exception 'REFERRAL_CYCLE_NOT_ALLOWED';
  end if;

  -- Walk ancestor chain up to 20 hops to prevent 2-node or N-node mutual referral cycles.
  with recursive ancestors as (
    select p.id, p.referred_by, 1 as depth
    from public.profiles p
    where p.id = v_inviter_id
    union all
    select p.id, p.referred_by, a.depth + 1
    from public.profiles p
    join ancestors a on p.id = a.referred_by
    where a.referred_by is not null and a.depth < 20
  )
  select exists (
    select 1 from ancestors where id = v_user_id or referred_by = v_user_id
  ) into v_cycle_detected;

  if v_cycle_detected then
    raise exception 'REFERRAL_CYCLE_NOT_ALLOWED';
  end if;

  update public.profiles
  set referred_by = v_inviter_id
  where id = v_user_id
    and referred_by is null;

  insert into public.referrals (
    referrer_id,
    referred_user_id,
    referral_code
  ) values (
    v_inviter_id,
    v_user_id,
    v_invite_code
  ) on conflict (referred_user_id) do nothing;

  return true;
end;
$$;

revoke all on function public.bind_referrer_by_code(text) from public, anon;
grant execute on function public.bind_referrer_by_code(text) to authenticated, service_role;

-- 3. Harden apply_coupon_to_order (reject once payment session already exists)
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
  v_original numeric(12,2);
  v_discount numeric(12,2);
  v_final numeric(12,2);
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

  -- Idempotency: if this exact order already has an applied redemption, return it safely.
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

  -- Never mutate order total_amount after an upstream fiat or on-chain payment session was already created.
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

  v_original := coalesce(v_order.original_total_amount, v_order.total_amount);
  if v_original < v_coupon.min_order_amount then
    return jsonb_build_object(
      'ok', false,
      'code', 'COUPON_MIN_AMOUNT_NOT_MET',
      'error', format('订单金额需满 ¥%s 才可使用该优惠券', to_char(v_coupon.min_order_amount, 'FM999999990.00'))
    );
  end if;

  if v_original <= 0.01 then
    return jsonb_build_object('ok', false, 'code', 'ORDER_AMOUNT_TOO_SMALL', 'error', '当前订单金额过低，无法叠加优惠券');
  end if;

  v_discount := least(v_coupon.discount_amount, round(v_original - 0.01, 2));
  if v_discount <= 0 then
    return jsonb_build_object('ok', false, 'code', 'COUPON_NO_DISCOUNT', 'error', '当前订单金额无法应用该优惠券');
  end if;
  v_final := round(v_original - v_discount, 2);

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
