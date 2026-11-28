-- Promotion center Phase 2:
-- 1) Open 3% account recharge referral commission (preventing double commission on balance-paid orders).
-- 2) Same-IP affiliate registration risk detection & automatic commission blocking.
-- Forward-only, transactional, SECURITY DEFINER with fixed search_path.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 1. Network IP tracking columns on profiles (server-only write protected by trigger).
alter table public.profiles
  add column if not exists registration_ip text,
  add column if not exists last_login_ip text;

create index if not exists profiles_registration_ip_idx
  on public.profiles(registration_ip)
  where registration_ip is not null and registration_ip <> '';

create index if not exists profiles_last_login_ip_idx
  on public.profiles(last_login_ip)
  where last_login_ip is not null and last_login_ip <> '';

-- Protect registration_ip & last_login_ip from non-admin client edits.
create or replace function public.protect_profile_referral_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if v_jwt_role <> 'service_role' and auth.uid() is not null and not public.is_admin(auth.uid()) then
    new.role := old.role;
    new.balance := old.balance;
    new.promotion_balance := old.promotion_balance;
    new.invite_code := old.invite_code;
    new.referred_by := old.referred_by;
    new.registration_ip := old.registration_ip;
    new.last_login_ip := old.last_login_ip;
  end if;

  return new;
end;
$fn$;

-- 2. Affiliate IP risk fields on referrals.
alter table public.referrals
  add column if not exists referrer_ip text,
  add column if not exists referred_ip text,
  add column if not exists risk_flag text not null default 'clean',
  add column if not exists risk_reason text,
  add column if not exists risk_checked_at timestamptz,
  add column if not exists commission_eligible boolean not null default true;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'referrals_risk_flag_check'
      and conrelid = 'public.referrals'::regclass
  ) then
    alter table public.referrals
      add constraint referrals_risk_flag_check
      check (risk_flag in ('clean', 'same_ip_affiliate', 'manual_blocked'));
  end if;
end $$;

create index if not exists referrals_risk_flag_idx
  on public.referrals(referrer_id, risk_flag);

create index if not exists referrals_referred_ip_idx
  on public.referrals(referred_ip)
  where referred_ip is not null and referred_ip <> '';

-- 3. Extend referral_commissions to support account recharge commissions alongside order commissions.
alter table public.referral_commissions
  alter column order_id drop not null,
  add column if not exists source_type text not null default 'order',
  add column if not exists recharge_id uuid references public.account_recharges(id) on delete cascade;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'referral_commissions_source_type_check'
      and conrelid = 'public.referral_commissions'::regclass
  ) then
    alter table public.referral_commissions
      add constraint referral_commissions_source_type_check
      check (source_type in ('order', 'recharge'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'referral_commissions_source_target_check'
      and conrelid = 'public.referral_commissions'::regclass
  ) then
    alter table public.referral_commissions
      add constraint referral_commissions_source_target_check
      check (
        (source_type = 'order' and order_id is not null)
        or (source_type = 'recharge' and recharge_id is not null)
      );
  end if;
end $$;

create unique index if not exists referral_commissions_recharge_id_unique_idx
  on public.referral_commissions(recharge_id)
  where recharge_id is not null;

-- 4. Server-only RPC: record trusted client IP & run bidirectional same-IP affiliate risk check.
create or replace function public.record_user_network_and_evaluate_referral(
  p_user_id uuid,
  p_client_ip text,
  p_event_type text default 'login'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_ip text := nullif(trim(coalesce(p_client_ip, '')), '');
  v_event text := case when lower(coalesce(p_event_type, '')) = 'register' then 'register' else 'login' end;
  v_ref public.referrals;
  v_inviter record;
  v_flagged boolean := false;
  v_flagged_referrals integer := 0;
  v_affected_referrer_ids uuid[] := array[]::uuid[];
  v_ref_id uuid;
begin
  if v_jwt_role <> 'service_role' and (auth.uid() is null or not public.is_admin(auth.uid())) then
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

revoke all on function public.record_user_network_and_evaluate_referral(uuid, text, text) from public;
grant execute on function public.record_user_network_and_evaluate_referral(uuid, text, text) to service_role;

-- 5. Upgrade sync_referral_commission_for_order:
--    - Blocks same-IP / ineligible referrals (risk_flag <> 'clean' or commission_eligible = false).
--    - Excludes balance-paid orders (payment_method = 'balance') so recharge 3% + balance spend 3% cannot double-dip.
--    - Keeps 3% commission for third-party paid orders in digital-accounts & sim-cards (excluding SIM 卡服务).
create or replace function public.sync_referral_commission_for_order(
  p_order_id uuid,
  p_commission_rate numeric default 0.03
)
returns public.referral_commissions
language plpgsql
security definer
set search_path = public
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
begin
  if v_jwt_role <> 'service_role' and (auth.uid() is null or not public.is_admin(auth.uid())) then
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

  -- Balance-paid orders are excluded because recharge commission (3%) is now enabled at recharge time.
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
      coalesce(v_order.paid_at, now()),
      v_order.customer_email,
      v_rate,
      v_amount,
      'available',
      now()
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
            else 'available'
          end,
          available_at = coalesce(public.referral_commissions.available_at, now()),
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

-- 6. New RPC: sync_referral_commission_for_recharge (3% commission on paid account recharges).
create or replace function public.sync_referral_commission_for_recharge(
  p_recharge_id uuid,
  p_commission_rate numeric default 0.03
)
returns public.referral_commissions
language plpgsql
security definer
set search_path = public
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
begin
  if v_jwt_role <> 'service_role' and (auth.uid() is null or not public.is_admin(auth.uid())) then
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

  -- Check referral risk status (same-IP affiliate or manual block).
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
      coalesce(v_recharge.paid_at, v_recharge.completed_at, now()),
      v_recharge.user_email,
      v_rate,
      v_amount,
      'available',
      now()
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
            else 'available'
          end,
          available_at = coalesce(public.referral_commissions.available_at, now()),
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

commit;
