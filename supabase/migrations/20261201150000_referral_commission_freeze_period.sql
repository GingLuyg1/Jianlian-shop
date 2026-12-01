-- Promotion center Phase 3:
-- 72-hour settlement freeze period on new referral commissions (orders + account recharges)
-- to prevent self-referral / refund-arbitrage abuse before funds can be transferred to balance.
-- Forward-only, transactional, SECURITY DEFINER with fixed search_path.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 1. Partial index to make pending -> available maturation instant per referrer.
create index if not exists referral_commissions_referrer_pending_available_idx
  on public.referral_commissions(referrer_id, available_at)
  where status = 'pending';

-- 2. Authenticated RPC: mature any pending commissions whose 72h freeze window has elapsed.
create or replace function public.mature_my_referral_commissions()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_matured integer := 0;
begin
  if v_user_id is null then
    return 0;
  end if;

  update public.referral_commissions
  set status = 'available',
      updated_at = now()
  where referrer_id = v_user_id
    and status = 'pending'
    and available_at is not null
    and available_at <= now();

  get diagnostics v_matured = row_count;

  if v_matured > 0 then
    update public.profiles p
    set promotion_balance = coalesce((
      select sum(commission_amount)
      from public.referral_commissions rc
      where rc.referrer_id = p.id
        and rc.status = 'available'
    ), 0),
    updated_at = now()
    where p.id = v_user_id;
  end if;

  return v_matured;
end;
$fn$;

revoke all on function public.mature_my_referral_commissions() from public;
grant execute on function public.mature_my_referral_commissions() to authenticated, service_role;

-- 3. Upgrade sync_referral_commission_for_order with 72h freeze window (available_at = paid_at + 72 hours).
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
  v_order public.orders;
  v_referrer_id uuid;
  v_referral_eligible boolean := true;
  v_commission public.referral_commissions;
  v_eligible_subtotal numeric(18, 6) := 0;
  v_basis_amount numeric(12, 2) := 0;
  v_rate numeric(6, 4) := coalesce(p_commission_rate, 0.03);
  v_amount numeric(12, 2) := 0;
  v_is_eligible boolean;
  v_paid_at timestamptz;
  v_available_at timestamptz;
  v_next_status text;
begin
  if current_user <> 'service_role'
     and v_jwt_role <> 'service_role'
     and (auth.uid() is null or not public.is_admin(auth.uid())) then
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

  -- Check referral risk status (same-IP affiliate or manual block).
  select coalesce(bool_and(commission_eligible and risk_flag = 'clean'), true)
  into v_referral_eligible
  from public.referrals
  where referred_user_id = v_order.user_id
    and referrer_id = v_referrer_id;

  -- Sum line_total only for items in digital-accounts or sim-cards (excluding SIM 卡服务).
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

  v_basis_amount := round(least(coalesce(v_order.total_amount, 0), v_eligible_subtotal)::numeric, 2);

  -- Balance-paid orders are excluded because recharge commission (3%) is enabled at recharge time.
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
    v_next_status := case when v_available_at <= now() then 'available' else 'pending' end;

    insert into public.referral_commissions (
      referrer_id,
      referred_user_id,
      source_type,
      order_id,
      recharge_id,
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
      'order',
      v_order.id,
      null,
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
            when public.referral_commissions.status = 'available' then 'available'
            else excluded.status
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

revoke all on function public.sync_referral_commission_for_order(uuid, numeric) from public;
grant execute on function public.sync_referral_commission_for_order(uuid, numeric) to authenticated, service_role;

-- 4. Upgrade sync_referral_commission_for_recharge with 72h freeze window (available_at = paid_at + 72 hours).
create or replace function public.sync_referral_commission_for_recharge(
  p_recharge_id uuid,
  p_commission_rate numeric default 0.03
)
returns public.referral_commissions
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_recharge public.account_recharges;
  v_referrer_id uuid;
  v_referral_eligible boolean := true;
  v_commission public.referral_commissions;
  v_basis_amount numeric(12, 2) := 0;
  v_rate numeric(6, 4) := coalesce(p_commission_rate, 0.03);
  v_amount numeric(12, 2) := 0;
  v_is_eligible boolean;
  v_paid_at timestamptz;
  v_available_at timestamptz;
  v_next_status text;
begin
  if current_user <> 'service_role'
     and v_jwt_role <> 'service_role'
     and (auth.uid() is null or not public.is_admin(auth.uid())) then
    raise exception '无后台访问权限';
  end if;

  if v_rate <= 0 or v_rate > 0.5 then
    v_rate := 0.03;
  end if;

  select * into v_recharge
  from public.account_recharges
  where id = p_recharge_id
  for update;

  if not found then
    raise exception '充值记录不存在';
  end if;

  select referred_by into v_referrer_id
  from public.profiles
  where id = v_recharge.user_id;

  if v_referrer_id is null or v_referrer_id = v_recharge.user_id then
    return null;
  end if;

  select coalesce(bool_and(commission_eligible and risk_flag = 'clean'), true)
  into v_referral_eligible
  from public.referrals
  where referred_user_id = v_recharge.user_id
    and referrer_id = v_referrer_id;

  v_basis_amount := round(greatest(
    0,
    coalesce(
      nullif(v_recharge.credited_cny_amount, 0),
      nullif(v_recharge.credited_amount, 0),
      nullif(v_recharge.requested_cny_amount, 0),
      nullif(v_recharge.amount, 0),
      0
    )
  )::numeric, 2);

  v_is_eligible :=
    v_referral_eligible
    and v_recharge.status = 'paid'
    and v_basis_amount > 0;

  if v_is_eligible then
    v_amount := round((v_basis_amount * v_rate)::numeric, 2);

    if v_amount <= 0 then
      return null;
    end if;

    v_paid_at := coalesce(v_recharge.paid_at, v_recharge.completed_at, now());
    v_available_at := v_paid_at + interval '72 hours';
    v_next_status := case when v_available_at <= now() then 'available' else 'pending' end;

    insert into public.referral_commissions (
      referrer_id,
      referred_user_id,
      source_type,
      order_id,
      recharge_id,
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
      v_recharge.user_id,
      'recharge',
      null,
      v_recharge.id,
      v_recharge.recharge_no,
      v_basis_amount,
      v_paid_at,
      v_recharge.user_email,
      v_rate,
      v_amount,
      v_next_status,
      v_available_at
    )
    on conflict (recharge_id) where recharge_id is not null do update
      set order_no = excluded.order_no,
          order_amount = excluded.order_amount,
          paid_at = excluded.paid_at,
          referred_user_label = excluded.referred_user_label,
          commission_rate = excluded.commission_rate,
          commission_amount = excluded.commission_amount,
          status = case
            when public.referral_commissions.status = 'withdrawn' then 'withdrawn'
            when public.referral_commissions.status = 'available' then 'available'
            else excluded.status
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
    where recharge_id = v_recharge.id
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

revoke all on function public.sync_referral_commission_for_recharge(uuid, numeric) from public;
grant execute on function public.sync_referral_commission_for_recharge(uuid, numeric) to authenticated, service_role;

-- 5. Upgrade transfer_promotion_commission_to_balance to atomically mature elapsed pending commissions first.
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
  v_min numeric(12, 2) := greatest(0.01, round(coalesce(p_min_amount, 10)::numeric, 2));
  v_available numeric(12, 2) := 0;
  v_count integer := 0;
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_biz_id text;
  v_tx_no text;
  v_existing public.balance_transactions;
  v_commission_ids uuid[];
begin
  if v_user_id is null then
    raise exception 'PROMOTION_LOGIN_REQUIRED';
  end if;

  -- Lock user profile first for strict serializability
  select * into v_profile
  from public.profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'PROMOTION_PROFILE_NOT_FOUND';
  end if;

  if v_req_id is not null then
    select * into v_existing
    from public.balance_transactions
    where business_type = 'promotion'
      and business_id = v_req_id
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
  v_biz_id := coalesce(v_req_id, 'PROMO-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(v_user_id::text || random()::text), 1, 8));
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

revoke all on function public.transfer_promotion_commission_to_balance(text, numeric) from public;
grant execute on function public.transfer_promotion_commission_to_balance(text, numeric) to authenticated;

commit;
