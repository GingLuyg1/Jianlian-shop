-- Fix service_role detection inside SECURITY DEFINER promotion RPCs under Supabase `sb_secret_` API keys.
-- Root cause:
--   1. Under `sb_secret_` keys, PostgREST executes `SET LOCAL ROLE service_role` without populating
--      legacy `request.jwt.claim.role`.
--   2. Inside a `SECURITY DEFINER` function, `current_user` is the function owner (`postgres`), not the
--      invoking role (`service_role`). Checking `current_setting('role', true)` and `auth.role()`
--      reliably detects `service_role` callers while still rejecting `anon` / non-admin `authenticated`.
-- Forward-only, transactional, preserves exact signatures, ACLs, SECURITY DEFINER, and fixed search_path.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 1. record_user_network_and_evaluate_referral
create or replace function public.record_user_network_and_evaluate_referral(
  p_user_id uuid,
  p_client_ip text,
  p_event_type text default 'login'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_ip text := nullif(trim(coalesce(p_client_ip, '')), '');
  v_event text := case when lower(coalesce(p_event_type, '')) = 'register' then 'register' else 'login' end;
  v_ref public.referrals;
  v_inviter record;
  v_flagged boolean := false;
  v_flagged_referrals integer := 0;
  v_affected_referrer_ids uuid[] := array[]::uuid[];
  v_ref_id uuid;
begin
  if not v_is_service and (auth.uid() is null or not public.is_admin(auth.uid())) then
    raise exception '无权执行网络风控记录';
  end if;

  if p_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'missing_user');
  end if;

  if v_ip is not null then
    update public.profiles
    set registration_ip = coalesce(nullif(trim(registration_ip), ''), v_ip),
        last_login_ip = v_ip,
        last_login_at = now(),
        updated_at = now()
    where id = p_user_id;
  end if;

  -- Direction A: current user is a referred user -> compare with referrer's IPs.
  select * into v_ref
  from public.referrals
  where referred_user_id = p_user_id
  for update;

  if found then
    select id, registration_ip, last_login_ip
    into v_inviter
    from public.profiles
    where id = v_ref.referrer_id;

    update public.referrals
    set referred_ip = coalesce(nullif(trim(referred_ip), ''), v_ip),
        referrer_ip = coalesce(nullif(trim(referrer_ip), ''), nullif(trim(v_inviter.last_login_ip), ''), nullif(trim(v_inviter.registration_ip), '')),
        risk_checked_at = now()
    where id = v_ref.id
    returning * into v_ref;

    if v_ip is not null and v_inviter.id is not null and (
      v_ip = nullif(trim(v_inviter.registration_ip), '')
      or v_ip = nullif(trim(v_inviter.last_login_ip), '')
      or (v_ref.referred_ip is not null and (
        v_ref.referred_ip = nullif(trim(v_inviter.registration_ip), '')
        or v_ref.referred_ip = nullif(trim(v_inviter.last_login_ip), '')
      ))
    ) then
      update public.referrals
      set risk_flag = 'same_ip_affiliate',
          commission_eligible = false,
          risk_reason = '检测到与邀请人同 IP 关联注册，不计入推广返佣',
          risk_checked_at = now()
      where id = v_ref.id
        and risk_flag <> 'manual_blocked';

      update public.referral_commissions
      set status = 'cancelled',
          updated_at = now()
      where referrer_id = v_ref.referrer_id
        and referred_user_id = p_user_id
        and status in ('pending', 'available');

      v_flagged := true;
      v_flagged_referrals := v_flagged_referrals + 1;
      v_affected_referrer_ids := array_append(v_affected_referrer_ids, v_ref.referrer_id);
    end if;
  end if;

  -- Direction B: current user is an inviter -> check if any of their referred users share this IP.
  if v_ip is not null then
    with matched as (
      select r.id, r.referred_user_id
      from public.referrals r
      join public.profiles rp on rp.id = r.referred_user_id
      where r.referrer_id = p_user_id
        and r.risk_flag = 'clean'
        and (
          nullif(trim(r.referred_ip), '') = v_ip
          or nullif(trim(rp.registration_ip), '') = v_ip
          or nullif(trim(rp.last_login_ip), '') = v_ip
        )
    ),
    updated_refs as (
      update public.referrals r
      set referrer_ip = coalesce(nullif(trim(r.referrer_ip), ''), v_ip),
          risk_flag = 'same_ip_affiliate',
          commission_eligible = false,
          risk_reason = '检测到与邀请人同 IP 关联注册，不计入推广返佣',
          risk_checked_at = now()
      from matched m
      where r.id = m.id
      returning r.referred_user_id
    ),
    cancelled_comms as (
      update public.referral_commissions rc
      set status = 'cancelled',
          updated_at = now()
      from updated_refs ur
      where rc.referrer_id = p_user_id
        and rc.referred_user_id = ur.referred_user_id
        and rc.status in ('pending', 'available')
      returning rc.id
    )
    select count(*) into v_flagged_referrals from updated_refs;

    if v_flagged_referrals > 0 then
      v_flagged := true;
      v_affected_referrer_ids := array_append(v_affected_referrer_ids, p_user_id);
    end if;
  end if;

  -- Recompute promotion_balance for any affected referrers.
  if array_length(v_affected_referrer_ids, 1) is not null then
    foreach v_ref_id in array v_affected_referrer_ids loop
      update public.profiles p
      set promotion_balance = coalesce((
        select sum(commission_amount)
        from public.referral_commissions rc
        where rc.referrer_id = p.id
          and rc.status = 'available'
      ), 0)
      where p.id = v_ref_id;
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true,
    'eventType', v_event,
    'ipRecorded', v_ip is not null,
    'flagged', v_flagged,
    'flaggedCount', v_flagged_referrals
  );
end;
$fn$;

revoke all on function public.record_user_network_and_evaluate_referral(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_user_network_and_evaluate_referral(uuid, text, text) to service_role;

-- 2. sync_referral_commission_for_order (keeps 72h freeze period)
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

  v_basis_amount := round(least(coalesce(v_order.total_amount, 0), v_eligible_subtotal)::numeric, 2);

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

revoke all on function public.sync_referral_commission_for_order(uuid, numeric) from public, anon;
grant execute on function public.sync_referral_commission_for_order(uuid, numeric) to authenticated, service_role;

-- 3. sync_referral_commission_for_recharge (keeps 72h freeze period)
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
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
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
  if not v_is_service and (auth.uid() is null or not public.is_admin(auth.uid())) then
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

revoke all on function public.sync_referral_commission_for_recharge(uuid, numeric) from public, anon;
grant execute on function public.sync_referral_commission_for_recharge(uuid, numeric) to authenticated, service_role;

commit;
