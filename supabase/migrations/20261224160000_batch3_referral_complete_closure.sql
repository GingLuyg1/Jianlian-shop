-- ============================================================================
-- Batch 3 (A3): Referral Commission Complete Closure (Red-Team Hardened v2)
-- 1. Add original_commission_amount, clawback_amount, clawback_settled_amount,
--    offset_deducted_amount, clawback_status/note/resolved metadata & indexes.
-- 2. Add public.get_promotion_runtime_settings() for JSONB {"value": ...} rows.
-- 3. Rebuild public.mature_my_referral_commissions() with guest block,
--    canonical lock ordering (profiles -> referral_commissions), and risk check.
-- 4. Upgrade sync_referral_commission_for_order & sync_referral_commission_for_recharge:
--    - Canonical lock ordering (profiles -> referral_commissions) to prevent AB-BA deadlocks
--    - Live site_settings rate/enable check on new commissions
--    - Prorated partial refund accounting for offset_deducted_amount & clawback_settled_amount
--    - Preserves sync_referral_commission_for_recharge service_role-only ACL
-- 5. Fix transfer_promotion_commission_to_balance:
--    - Uses get_promotion_runtime_settings()
--    - Blocks transfer under profiles lock when unsettled pending_review clawback exists
--    - Re-checks referral eligibility on maturing & available commissions
-- 6. Converge super_admin_direct_order_refund & system_auto_refund_order_to_balance
--    onto sync_referral_commission_for_order(v_order.id, null) and unify search_path.
-- 7. Add service_role-only worker & admin RPCs with in-body service_role guards,
--    canonical lock ordering, delta clawback settlement, and real promotion_balance return.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ----------------------------------------------------------------------------
-- 0. Fail-Closed Preflight Checks
-- ----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'referral_commissions',
    'referrals',
    'orders',
    'account_recharges',
    'profiles',
    'site_settings',
    'balance_transactions'
  ]
  loop
    if to_regclass('public.' || v_table) is null then
      raise exception 'BATCH3_PREFLIGHT_MISSING_TABLE: public.%', v_table;
    end if;
  end loop;
end
$$;

-- ----------------------------------------------------------------------------
-- 1. Additive Schema Extensions on public.referral_commissions
-- ----------------------------------------------------------------------------
alter table public.referral_commissions
  add column if not exists original_commission_amount numeric(12, 2),
  add column if not exists clawback_amount numeric(12, 2) not null default 0,
  add column if not exists clawback_settled_amount numeric(12, 2) not null default 0,
  add column if not exists offset_deducted_amount numeric(12, 2) not null default 0,
  add column if not exists clawback_status text not null default 'none',
  add column if not exists clawback_note text,
  add column if not exists clawback_resolved_at timestamptz,
  add column if not exists clawback_resolved_by uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.referral_commissions'::regclass
      and conname = 'referral_commissions_clawback_amount_check'
  ) then
    alter table public.referral_commissions
      add constraint referral_commissions_clawback_amount_check
      check (clawback_amount >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.referral_commissions'::regclass
      and conname = 'referral_commissions_clawback_settled_amount_check'
  ) then
    alter table public.referral_commissions
      add constraint referral_commissions_clawback_settled_amount_check
      check (clawback_settled_amount >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.referral_commissions'::regclass
      and conname = 'referral_commissions_offset_deducted_amount_check'
  ) then
    alter table public.referral_commissions
      add constraint referral_commissions_offset_deducted_amount_check
      check (offset_deducted_amount >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.referral_commissions'::regclass
      and conname = 'referral_commissions_clawback_status_check'
  ) then
    alter table public.referral_commissions
      add constraint referral_commissions_clawback_status_check
      check (clawback_status in ('none', 'pending_review', 'resolved', 'waived'));
  end if;
end
$$;

create index if not exists referral_commissions_pending_available_at_idx
  on public.referral_commissions (available_at)
  where status = 'pending';

create index if not exists referral_commissions_clawback_pending_idx
  on public.referral_commissions (clawback_status, updated_at desc)
  where clawback_status = 'pending_review';

-- ----------------------------------------------------------------------------
-- 2. Runtime Settings Helper (handles JSONB {"value": x} and bare scalars)
-- ----------------------------------------------------------------------------
create or replace function public.get_promotion_runtime_settings()
returns table (
  enabled boolean,
  commission_rate numeric,
  min_withdraw_amount numeric
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_enabled_json jsonb;
  v_rate_json jsonb;
  v_min_json jsonb;
  v_enabled_raw text;
  v_rate_raw text;
  v_min_raw text;
  v_enabled boolean := true;
  v_rate numeric := 0.03;
  v_min numeric := 10;
begin
  select setting_value into v_enabled_json
  from public.site_settings
  where setting_key = 'promotion_enabled'
  limit 1;

  if v_enabled_json is not null then
    if jsonb_typeof(v_enabled_json) = 'object' and v_enabled_json ? 'value' then
      v_enabled_raw := lower(btrim(coalesce(v_enabled_json ->> 'value', '')));
    else
      v_enabled_raw := lower(btrim(v_enabled_json #>> '{}'));
    end if;

    if v_enabled_raw in ('false', '0', 'off', 'no') then
      v_enabled := false;
    elsif v_enabled_raw in ('true', '1', 'on', 'yes') then
      v_enabled := true;
    end if;
  end if;

  select setting_value into v_rate_json
  from public.site_settings
  where setting_key = 'promotion_commission_rate'
  limit 1;

  if v_rate_json is not null then
    if jsonb_typeof(v_rate_json) = 'object' and v_rate_json ? 'value' then
      v_rate_raw := btrim(coalesce(v_rate_json ->> 'value', ''));
    else
      v_rate_raw := btrim(v_rate_json #>> '{}');
    end if;

    if v_rate_raw ~ '^[0-9]+(\.[0-9]+)?$' then
      if v_rate_raw::numeric >= 0 and v_rate_raw::numeric <= 0.5 then
        v_rate := round(v_rate_raw::numeric, 4);
      end if;
    end if;
  end if;

  select setting_value into v_min_json
  from public.site_settings
  where setting_key = 'promotion_min_withdraw_amount'
  limit 1;

  if v_min_json is not null then
    if jsonb_typeof(v_min_json) = 'object' and v_min_json ? 'value' then
      v_min_raw := btrim(coalesce(v_min_json ->> 'value', ''));
    else
      v_min_raw := btrim(v_min_json #>> '{}');
    end if;

    if v_min_raw ~ '^[0-9]+(\.[0-9]+)?$' then
      v_min := greatest(0, round(v_min_raw::numeric, 2));
    end if;
  end if;

  return query select v_enabled, v_rate, v_min;
end;
$fn$;

revoke all on function public.get_promotion_runtime_settings() from public, anon, authenticated;
grant execute on function public.get_promotion_runtime_settings() to service_role;

-- ----------------------------------------------------------------------------
-- 3. Harden mature_my_referral_commissions()
--    - Blocks guests, locks profiles first, enforces referral risk flags
-- ----------------------------------------------------------------------------
create or replace function public.mature_my_referral_commissions()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_matured integer := 0;
  v_cancelled integer := 0;
begin
  if v_user_id is null or public.is_guest_jwt() then
    return 0;
  end if;

  -- Canonical lock order: profiles(referrer) -> referral_commissions
  perform 1
  from public.profiles
  where id = v_user_id
  for update;

  if not found then
    return 0;
  end if;

  with due as (
    select
      rc.id,
      exists (
        select 1
        from public.referrals r
        where r.referrer_id = rc.referrer_id
          and r.referred_user_id = rc.referred_user_id
          and (r.risk_flag in ('same_ip_affiliate', 'manual_blocked') or r.commission_eligible = false)
      ) as is_blocked
    from public.referral_commissions rc
    where rc.referrer_id = v_user_id
      and rc.status = 'pending'
      and rc.available_at is not null
      and rc.available_at <= now()
    for update
  ),
  updated as (
    update public.referral_commissions rc
    set status = case when d.is_blocked then 'cancelled' else 'available' end,
        commission_amount = case when d.is_blocked then 0 else rc.commission_amount end,
        original_commission_amount = case
          when d.is_blocked then coalesce(rc.original_commission_amount, rc.commission_amount)
          else rc.original_commission_amount
        end,
        updated_at = now()
    from due d
    where rc.id = d.id
    returning d.is_blocked
  )
  select
    count(*) filter (where not is_blocked),
    count(*) filter (where is_blocked)
  into v_matured, v_cancelled
  from updated;

  if v_matured > 0 or v_cancelled > 0 then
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

revoke all on function public.mature_my_referral_commissions() from public, anon;
grant execute on function public.mature_my_referral_commissions() to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Upgrade sync_referral_commission_for_order
--    - Canonical lock order: orders -> profiles(referrer) -> referral_commissions
--    - Prorates partial refunds accounting for offset_deducted_amount
--    - Delta clawback check via clawback_settled_amount (no double-charging)
-- ----------------------------------------------------------------------------
create or replace function public.sync_referral_commission_for_order(
  p_order_id uuid,
  p_commission_rate numeric default null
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
  v_promo_enabled boolean := true;
  v_runtime_rate numeric := 0.03;
  v_order public.orders;
  v_existing public.referral_commissions;
  v_has_existing boolean := false;
  v_referrer_id uuid;
  v_existing_referrer_id uuid;
  v_referral_eligible boolean := true;
  v_commission public.referral_commissions;
  v_eligible_subtotal numeric(18, 6) := 0;
  v_product_paid_net numeric(12, 2) := 0;
  v_refunded numeric(12, 2) := 0;
  v_basis_amount numeric(12, 2) := 0;
  v_effective_rate numeric(6, 4);
  v_raw_target numeric(12, 2) := 0;
  v_net_target numeric(12, 2) := 0;
  v_excess numeric(12, 2) := 0;
  v_is_base_eligible boolean;
  v_paid_at timestamptz;
  v_available_at timestamptz;
  v_next_status text;
begin
  if not v_is_service and (auth.uid() is null or not public.is_admin(auth.uid())) then
    raise exception '无后台访问权限';
  end if;

  select s.enabled, s.commission_rate
  into v_promo_enabled, v_runtime_rate
  from public.get_promotion_runtime_settings() s;

  v_promo_enabled := coalesce(v_promo_enabled, true);
  v_runtime_rate := coalesce(v_runtime_rate, 0.03);

  if p_commission_rate is not null and p_commission_rate >= 0 and p_commission_rate <= 0.5 then
    v_effective_rate := round(p_commission_rate::numeric, 4);
  else
    v_effective_rate := round(v_runtime_rate::numeric, 4);
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception '订单不存在';
  end if;

  -- Identify referrer before acquiring profiles lock to preserve canonical lock order
  select referred_by into v_referrer_id
  from public.profiles
  where id = v_order.user_id;

  select referrer_id into v_existing_referrer_id
  from public.referral_commissions
  where order_id = v_order.id
  limit 1;

  if v_referrer_id is null or v_referrer_id = v_order.user_id then
    if v_existing_referrer_id is null then
      return null;
    end if;
    v_referrer_id := v_existing_referrer_id;
  end if;

  -- Canonical lock order: profiles(referrer) -> referral_commissions
  perform 1
  from public.profiles
  where id = v_referrer_id
  for update;

  select * into v_existing
  from public.referral_commissions
  where order_id = v_order.id
  for update;
  v_has_existing := found;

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

  v_product_paid_net := greatest(
    0,
    round((coalesce(v_order.total_amount, 0) - coalesce(v_order.addon_amount, 0))::numeric, 2)
  );
  v_refunded := least(
    greatest(coalesce(v_order.refunded_amount, 0), 0),
    greatest(coalesce(v_order.total_amount, 0), 0)
  );

  if v_order.status = 'refunded' or coalesce(v_order.refund_status, 'none') = 'full' then
    v_basis_amount := 0;
  else
    v_basis_amount := round(
      least(greatest(0, v_product_paid_net - v_refunded), v_eligible_subtotal)::numeric,
      2
    );
  end if;

  v_is_base_eligible :=
    v_referral_eligible
    and lower(coalesce(v_order.payment_method, '')) <> 'balance'
    and v_order.payment_status in ('paid', 'partially_refunded')
    and v_order.status not in ('cancelled', 'refunded', 'failed')
    and coalesce(v_order.refund_status, 'none') <> 'full'
    and v_basis_amount > 0;

  if v_has_existing then
    if v_is_base_eligible then
      v_raw_target := round((v_basis_amount * coalesce(v_existing.commission_rate, v_effective_rate))::numeric, 2);
    else
      v_raw_target := 0;
    end if;

    if v_existing.status in ('pending', 'available') then
      v_net_target := round((v_raw_target - coalesce(v_existing.offset_deducted_amount, 0))::numeric, 2);

      if v_net_target <= 0 then
        v_excess := greatest(round((0 - v_net_target)::numeric, 2), 0);
        update public.referral_commissions
        set original_commission_amount = coalesce(original_commission_amount, commission_amount + coalesce(offset_deducted_amount, 0)),
            order_amount = v_basis_amount,
            commission_amount = 0,
            status = 'cancelled',
            clawback_amount = case
              when v_excess > coalesce(clawback_amount, 0) then v_excess
              else clawback_amount
            end,
            clawback_status = case
              when v_excess > coalesce(clawback_settled_amount, 0) then 'pending_review'
              else clawback_status
            end,
            clawback_note = case
              when v_excess > coalesce(clawback_settled_amount, 0)
                then coalesce(nullif(btrim(clawback_note), ''), '抵扣后的订单退款产生返佣倒挂待追回')
              else clawback_note
            end,
            updated_at = now()
        where id = v_existing.id
        returning * into v_commission;
      elsif v_net_target < coalesce(v_existing.commission_amount, 0) then
        update public.referral_commissions
        set original_commission_amount = coalesce(original_commission_amount, commission_amount + coalesce(offset_deducted_amount, 0)),
            order_amount = v_basis_amount,
            commission_amount = v_net_target,
            updated_at = now()
        where id = v_existing.id
        returning * into v_commission;
      else
        update public.referral_commissions
        set order_no = v_order.order_no,
            order_amount = v_basis_amount,
            paid_at = coalesce(v_order.paid_at, paid_at),
            referred_user_label = v_order.customer_email,
            status = case
              when now() >= coalesce(available_at, coalesce(v_order.paid_at, now()) + interval '72 hours') then 'available'
              else 'pending'
            end,
            updated_at = now()
        where id = v_existing.id
        returning * into v_commission;
      end if;
    elsif v_existing.status = 'withdrawn' then
      v_excess := greatest(
        round((coalesce(v_existing.commission_amount, 0) + coalesce(v_existing.offset_deducted_amount, 0) - v_raw_target)::numeric, 2),
        0
      );
      if v_excess > coalesce(v_existing.clawback_settled_amount, 0) then
        update public.referral_commissions
        set original_commission_amount = coalesce(original_commission_amount, commission_amount + coalesce(offset_deducted_amount, 0)),
            order_amount = v_basis_amount,
            clawback_amount = greatest(coalesce(clawback_amount, 0), v_excess),
            clawback_status = 'pending_review',
            clawback_note = coalesce(nullif(btrim(clawback_note), ''), '订单退款触发已提现返佣追回审核'),
            updated_at = now()
        where id = v_existing.id
        returning * into v_commission;
      else
        v_commission := v_existing;
      end if;
    elsif v_existing.status = 'cancelled' and coalesce(v_existing.offset_deducted_amount, 0) > 0 then
      v_excess := greatest(
        round((coalesce(v_existing.offset_deducted_amount, 0) - v_raw_target)::numeric, 2),
        0
      );
      if v_excess > coalesce(v_existing.clawback_settled_amount, 0) then
        update public.referral_commissions
        set order_amount = v_basis_amount,
            clawback_amount = greatest(coalesce(clawback_amount, 0), v_excess),
            clawback_status = 'pending_review',
            clawback_note = coalesce(nullif(btrim(clawback_note), ''), '抵扣后的订单再次退款产生追加返佣倒挂待追回'),
            updated_at = now()
        where id = v_existing.id
        returning * into v_commission;
      else
        v_commission := v_existing;
      end if;
    else
      v_commission := v_existing;
    end if;
  else
    if not v_promo_enabled or v_effective_rate <= 0 or not v_is_base_eligible then
      return null;
    end if;

    v_raw_target := round((v_basis_amount * v_effective_rate)::numeric, 2);
    if v_raw_target <= 0 then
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
      original_commission_amount,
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
      v_effective_rate,
      v_raw_target,
      v_raw_target,
      v_next_status,
      v_available_at
    )
    on conflict (order_id) do update
      set updated_at = now()
    returning * into v_commission;
  end if;

  update public.profiles p
  set promotion_balance = coalesce((
    select sum(commission_amount)
    from public.referral_commissions rc
    where rc.referrer_id = p.id
      and rc.status = 'available'
  ), 0),
  updated_at = now()
  where p.id = v_referrer_id;

  return v_commission;
end;
$fn$;

revoke all on function public.sync_referral_commission_for_order(uuid, numeric) from public, anon;
grant execute on function public.sync_referral_commission_for_order(uuid, numeric) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Upgrade sync_referral_commission_for_recharge
--    - Canonical lock order: account_recharges -> profiles(referrer) -> referral_commissions
--    - STRICTLY preserves service_role-only ACL from 20261208223000
-- ----------------------------------------------------------------------------
create or replace function public.sync_referral_commission_for_recharge(
  p_recharge_id uuid,
  p_commission_rate numeric default null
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
  v_promo_enabled boolean := true;
  v_runtime_rate numeric := 0.03;
  v_recharge public.account_recharges;
  v_existing public.referral_commissions;
  v_has_existing boolean := false;
  v_referrer_id uuid;
  v_existing_referrer_id uuid;
  v_referral_eligible boolean := true;
  v_commission public.referral_commissions;
  v_basis_amount numeric(12, 2) := 0;
  v_effective_rate numeric(6, 4);
  v_amount numeric(12, 2) := 0;
  v_excess numeric(12, 2) := 0;
  v_is_eligible boolean;
  v_paid_at timestamptz;
  v_available_at timestamptz;
  v_next_status text;
begin
  if not v_is_service then
    raise exception '仅允许服务角色执行充值返佣同步';
  end if;

  select s.enabled, s.commission_rate
  into v_promo_enabled, v_runtime_rate
  from public.get_promotion_runtime_settings() s;

  v_promo_enabled := coalesce(v_promo_enabled, true);
  v_runtime_rate := coalesce(v_runtime_rate, 0.03);

  if p_commission_rate is not null and p_commission_rate >= 0 and p_commission_rate <= 0.5 then
    v_effective_rate := round(p_commission_rate::numeric, 4);
  else
    v_effective_rate := round(v_runtime_rate::numeric, 4);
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

  select referrer_id into v_existing_referrer_id
  from public.referral_commissions
  where recharge_id = v_recharge.id
  limit 1;

  if v_referrer_id is null or v_referrer_id = v_recharge.user_id then
    if v_existing_referrer_id is null then
      return null;
    end if;
    v_referrer_id := v_existing_referrer_id;
  end if;

  -- Canonical lock order: profiles(referrer) -> referral_commissions
  perform 1
  from public.profiles
  where id = v_referrer_id
  for update;

  select * into v_existing
  from public.referral_commissions
  where recharge_id = v_recharge.id
  for update;
  v_has_existing := found;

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

  if v_has_existing then
    if v_is_eligible then
      v_commission := v_existing;
    elsif v_existing.status in ('pending', 'available') then
      v_excess := greatest(coalesce(v_existing.offset_deducted_amount, 0), 0);
      update public.referral_commissions
      set original_commission_amount = coalesce(original_commission_amount, commission_amount + coalesce(offset_deducted_amount, 0)),
          commission_amount = 0,
          status = 'cancelled',
          clawback_amount = case
            when v_excess > coalesce(clawback_amount, 0) then v_excess
            else clawback_amount
          end,
          clawback_status = case
            when v_excess > coalesce(clawback_settled_amount, 0) then 'pending_review'
            else clawback_status
          end,
          clawback_note = case
            when v_excess > coalesce(clawback_settled_amount, 0)
              then coalesce(nullif(btrim(clawback_note), ''), '充值状态变更触发抵扣返佣倒挂追回')
            else clawback_note
          end,
          updated_at = now()
      where id = v_existing.id
      returning * into v_commission;
    elsif v_existing.status = 'withdrawn' then
      v_excess := greatest(
        round((coalesce(v_existing.commission_amount, 0) + coalesce(v_existing.offset_deducted_amount, 0))::numeric, 2),
        0
      );
      if v_excess > coalesce(v_existing.clawback_settled_amount, 0) then
        update public.referral_commissions
        set original_commission_amount = coalesce(original_commission_amount, commission_amount + coalesce(offset_deducted_amount, 0)),
            clawback_amount = greatest(coalesce(clawback_amount, 0), v_excess),
            clawback_status = 'pending_review',
            clawback_note = coalesce(nullif(btrim(clawback_note), ''), '充值状态变更触发已提现返佣追回审核'),
            updated_at = now()
        where id = v_existing.id
        returning * into v_commission;
      else
        v_commission := v_existing;
      end if;
    else
      v_commission := v_existing;
    end if;
  else
    if not v_promo_enabled or v_effective_rate <= 0 or not v_is_eligible then
      return null;
    end if;

    v_amount := round((v_basis_amount * v_effective_rate)::numeric, 2);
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
      original_commission_amount,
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
      v_effective_rate,
      v_amount,
      v_amount,
      v_next_status,
      v_available_at
    )
    on conflict (recharge_id) where recharge_id is not null do update
      set updated_at = now()
    returning * into v_commission;
  end if;

  update public.profiles p
  set promotion_balance = coalesce((
    select sum(commission_amount)
    from public.referral_commissions rc
    where rc.referrer_id = p.id
      and rc.status = 'available'
  ), 0),
  updated_at = now()
  where p.id = v_referrer_id;

  return v_commission;
end;
$fn$;

revoke all on function public.sync_referral_commission_for_recharge(uuid, numeric) from public, anon, authenticated;
grant execute on function public.sync_referral_commission_for_recharge(uuid, numeric) to service_role;

-- ----------------------------------------------------------------------------
-- 6. Fix transfer_promotion_commission_to_balance
--    - Canonical lock order: profiles(user) -> referral_commissions
--    - Blocks transfer under lock if any unsettled pending_review clawback exists
--    - Zeroes blocked pending/available commissions before payout
-- ----------------------------------------------------------------------------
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
  v_promo_enabled boolean := true;
  v_server_min numeric(12, 2) := 10;
  v_min numeric(12, 2) := greatest(0.01, round(coalesce(p_min_amount, 10)::numeric, 2));
  v_pending_clawback numeric(12, 2) := 0;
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

  select s.enabled, greatest(0.01, s.min_withdraw_amount)
  into v_promo_enabled, v_server_min
  from public.get_promotion_runtime_settings() s;

  if not coalesce(v_promo_enabled, true) then
    raise exception 'PROMOTION_DISABLED';
  end if;

  v_min := greatest(v_min, coalesce(v_server_min, 10));

  -- Canonical lock order: profiles(user) first
  select * into v_profile
  from public.profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'PROMOTION_PROFILE_NOT_FOUND';
  end if;

  if coalesce(v_profile.account_status, 'active') <> 'active'
     or coalesce(v_profile.risk_status, 'normal') = 'blocked' then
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

  -- Lock & inspect any unsettled clawbacks under profiles lock (eliminates TOCTOU)
  select coalesce(sum(greatest(clawback_amount - clawback_settled_amount, 0)), 0)
  into v_pending_clawback
  from (
    select clawback_amount, clawback_settled_amount
    from public.referral_commissions
    where referrer_id = v_user_id
      and clawback_status = 'pending_review'
      and clawback_amount > clawback_settled_amount
    for update
  ) locked_clawbacks;

  if v_pending_clawback > 0 then
    raise exception 'PROMOTION_CLAWBACK_PENDING';
  end if;

  -- Cancel blocked pending/available rows & mature eligible due pending rows
  update public.referral_commissions rc
  set original_commission_amount = coalesce(rc.original_commission_amount, rc.commission_amount),
      commission_amount = 0,
      status = 'cancelled',
      updated_at = now()
  where rc.referrer_id = v_user_id
    and rc.status in ('pending', 'available')
    and exists (
      select 1
      from public.referrals r
      where r.referrer_id = rc.referrer_id
        and r.referred_user_id = rc.referred_user_id
        and (r.risk_flag in ('same_ip_affiliate', 'manual_blocked') or r.commission_eligible = false)
    );

  update public.referral_commissions rc
  set status = 'available',
      updated_at = now()
  where rc.referrer_id = v_user_id
    and rc.status = 'pending'
    and rc.available_at is not null
    and rc.available_at <= now();

  select array_agg(id), coalesce(round(sum(commission_amount)::numeric, 2), 0), count(*)
  into v_commission_ids, v_available, v_count
  from (
    select id, commission_amount
    from public.referral_commissions
    where referrer_id = v_user_id
      and status = 'available'
      and commission_amount > 0
    for update
  ) locked_rows;

  if v_available <= 0 or v_count = 0 then
    update public.profiles
    set promotion_balance = 0,
        updated_at = now()
    where id = v_user_id;
    raise exception 'PROMOTION_NO_AVAILABLE_COMMISSION';
  end if;

  if v_available < v_min then
    update public.profiles
    set promotion_balance = v_available,
        updated_at = now()
    where id = v_user_id;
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

-- ----------------------------------------------------------------------------
-- 7. Converge super_admin_direct_order_refund & system_auto_refund_order_to_balance
--    onto sync_referral_commission_for_order(v_order.id, null)
-- ----------------------------------------------------------------------------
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
  v_auth_email text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_product_cap numeric(18, 6);
  v_in_flight numeric(18, 6) := 0;
  v_refundable numeric(18, 6);
  v_amount numeric(18, 6);
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_new_refunded numeric(18, 6);
  v_full_refund boolean;
  v_next_payment_status text;
  v_refund_no text;
  v_tx_no text;
  v_biz_id text;
  v_existing public.balance_transactions;
  v_refund_id uuid;
  v_released_reserved_inventory integer := 0;
  v_synced_commission public.referral_commissions;
begin
  if v_admin_id is null or not public.is_super_admin(v_admin_id) then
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

  if v_order.user_id is null then
    raise exception 'REFUND_ORDER_NO_USER_ACCOUNT';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_order.user_id
  for update;

  if not found then
    raise exception 'REFUND_USER_PROFILE_NOT_FOUND';
  end if;

  select u.email into v_auth_email
  from auth.users u
  where u.id = v_order.user_id;

  if lower(btrim(coalesce(v_profile.email, ''))) like '%@guest.jianlian.shop'
     or lower(btrim(coalesce(v_auth_email, ''))) like '%@guest.jianlian.shop' then
    raise exception 'REFUND_GUEST_USER_NOT_ALLOWED';
  end if;

  v_biz_id := coalesce(v_req_id, 'ADMIN-RF-' || v_order.order_no);

  select * into v_existing
  from public.balance_transactions
  where business_type = 'refund'
    and business_id = v_biz_id
    and status = 'completed'
  limit 1;

  if found then
    if v_existing.user_id <> v_order.user_id
       or coalesce(v_existing.metadata->>'order_id', '') <> v_order.id::text then
      raise exception 'REFUND_REQUEST_ID_CONFLICT';
    end if;

    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'order_no', v_order.order_no,
      'refunded_amount', v_existing.amount,
      'transaction_no', v_existing.transaction_no,
      'balance_after', v_existing.balance_after
    );
  end if;

  if coalesce(v_order.payment_status, '') not in ('paid', 'partially_refunded') then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_in_flight
  from public.refund_requests
  where order_id = v_order.id
    and status in ('requested', 'reviewing', 'approved', 'processing');

  v_product_cap := round(
    greatest(0, coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric,
    6
  );
  v_refundable := round(
    greatest(0, v_product_cap - coalesce(v_order.refunded_amount, 0) - coalesce(v_in_flight, 0))::numeric,
    6
  );
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(coalesce(p_refund_amount, v_refundable)::numeric, 6);
  if v_amount <= 0 or v_amount > v_refundable then
    raise exception 'REFUND_AMOUNT_EXCEEDS_REFUNDABLE';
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
  v_next_payment_status := case when v_full_refund then 'refunded' else 'partially_refunded' end;

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = v_next_payment_status,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[退款] ' || v_reason
        else admin_note || chr(10) || '[退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  if v_full_refund then
    update public.digital_inventory di
    set status = 'available',
        order_id = null,
        reserved_at = null,
        updated_at = now()
    where di.order_id = v_order.id
      and di.status = 'reserved'
      and di.delivered_at is null
      and not exists (
        select 1
        from public.order_deliveries od
        where od.inventory_id = di.id
          and od.delivery_status = 'delivered'
      );
    get diagnostics v_released_reserved_inventory = row_count;
  end if;

  v_synced_commission := public.sync_referral_commission_for_order(v_order.id, null);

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
    'released_reserved_inventory', v_released_reserved_inventory,
    'order_status', case when v_full_refund then 'refunded' else v_order.status end,
    'payment_status', v_next_payment_status,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no,
    'clawback_triggered', coalesce(v_synced_commission.clawback_status = 'pending_review', false),
    'clawback_amount', coalesce(v_synced_commission.clawback_amount, 0)
  );
end;
$fn$;

revoke all on function public.super_admin_direct_order_refund(uuid, numeric, text, text) from public, anon;
grant execute on function public.super_admin_direct_order_refund(uuid, numeric, text, text) to authenticated, service_role;

create or replace function public.system_auto_refund_order_to_balance(
  p_order_id uuid,
  p_refund_amount numeric default null,
  p_reason text default null,
  p_request_id text default null,
  p_user_visible_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(pg_catalog.current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_order public.orders;
  v_profile public.profiles;
  v_auth_email text;
  v_reason text := btrim(coalesce(p_reason, '上游通道暂时缺货，系统自动退回站内余额'));
  v_visible_note text := coalesce(
    nullif(btrim(coalesce(p_user_visible_note, '')), ''),
    '上游通道暂时缺货，系统已自动将对应金额退回至您的站内余额'
  );
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_product_cap numeric(18, 6);
  v_in_flight numeric(18, 6) := 0;
  v_refundable numeric(18, 6);
  v_amount numeric(18, 6);
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_new_refunded numeric(18, 6);
  v_full_refund boolean;
  v_next_payment_status text;
  v_refund_no text;
  v_tx_no text;
  v_biz_id text;
  v_existing public.balance_transactions;
  v_refund_id uuid;
  v_synced_commission public.referral_commissions;
begin
  if not v_is_service then
    raise exception 'SYSTEM_REFUND_SERVICE_ROLE_REQUIRED';
  end if;

  if length(v_reason) = 0 then
    v_reason := '上游通道暂时缺货，系统自动退回站内余额';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'REFUND_ORDER_NOT_FOUND';
  end if;

  if v_order.user_id is null then
    raise exception 'REFUND_ORDER_NO_USER_ACCOUNT';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_order.user_id
  for update;

  if not found then
    raise exception 'REFUND_USER_PROFILE_NOT_FOUND';
  end if;

  select u.email into v_auth_email
  from auth.users u
  where u.id = v_order.user_id;

  if lower(btrim(coalesce(v_profile.email, ''))) like '%@guest.jianlian.shop'
     or lower(btrim(coalesce(v_auth_email, ''))) like '%@guest.jianlian.shop' then
    raise exception 'REFUND_GUEST_USER_NOT_ALLOWED';
  end if;

  v_biz_id := coalesce(v_req_id, 'AUTO-OOS-RF-' || v_order.order_no);

  select * into v_existing
  from public.balance_transactions
  where business_type = 'refund'
    and business_id = v_biz_id
    and status = 'completed'
  limit 1;

  if found then
    if v_existing.user_id <> v_order.user_id
       or coalesce(v_existing.metadata->>'order_id', '') <> v_order.id::text then
      raise exception 'REFUND_REQUEST_ID_CONFLICT';
    end if;

    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'order_no', v_order.order_no,
      'refund_amount', v_existing.amount,
      'refunded_amount', v_existing.amount,
      'transaction_no', v_existing.transaction_no,
      'balance_after', v_existing.balance_after,
      'fully_refunded', coalesce(v_order.refund_status, '') = 'full'
    );
  end if;

  if coalesce(v_order.payment_status, '') not in ('paid', 'partially_refunded') then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_in_flight
  from public.refund_requests
  where order_id = v_order.id
    and status in ('requested', 'reviewing', 'approved', 'processing');

  v_product_cap := round(
    greatest(0, coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric,
    6
  );
  v_refundable := round(
    greatest(0, v_product_cap - coalesce(v_order.refunded_amount, 0) - coalesce(v_in_flight, 0))::numeric,
    6
  );
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(least(v_refundable, coalesce(p_refund_amount, v_refundable))::numeric, 6);
  if v_amount <= 0 then
    raise exception 'REFUND_AMOUNT_INVALID';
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
    v_refund_no, v_order.id, v_order.user_id, 'refund', 'auto_out_of_stock_refund', v_reason,
    v_amount, v_amount, coalesce(v_order.currency, 'CNY'), 'succeeded', 'balance',
    'system_balance_refunded', v_reason, v_visible_note, null, now(), now(), v_biz_id
  ) returning id into v_refund_id;

  insert into public.refund_status_logs (
    refund_id, order_id, from_status, to_status, operator_id, operator_type, note
  ) values (
    v_refund_id, v_order.id, null, 'succeeded', null, 'system', v_reason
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
      'request_id', v_biz_id,
      'source', 'auto_out_of_stock_refund'
    )
  );

  v_new_refunded := round((coalesce(v_order.refunded_amount, 0) + v_amount)::numeric, 6);
  v_full_refund := (v_new_refunded >= v_product_cap);
  v_next_payment_status := case when v_full_refund then 'refunded' else 'partially_refunded' end;

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = v_next_payment_status,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[自动退款] ' || v_reason
        else admin_note || chr(10) || '[自动退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  v_synced_commission := public.sync_referral_commission_for_order(v_order.id, null);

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
    'fully_refunded', v_full_refund,
    'full_refund', v_full_refund,
    'order_status', case when v_full_refund then 'refunded' else v_order.status end,
    'payment_status', v_next_payment_status,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no,
    'clawback_triggered', coalesce(v_synced_commission.clawback_status = 'pending_review', false),
    'clawback_amount', coalesce(v_synced_commission.clawback_amount, 0)
  );
end;
$fn$;

revoke all on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- 8. New service_role-only Worker & Admin RPCs
--    - In-body 3-source service_role guard (defense-in-depth)
--    - Canonical lock order: profiles(referrer) -> referral_commissions
-- ----------------------------------------------------------------------------
create or replace function public.mature_due_referral_commissions_batch(
  p_limit integer default 200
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
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
  v_matured_total integer := 0;
  v_cancelled_total integer := 0;
  v_affected_count integer := 0;
  v_matured_one integer := 0;
  v_cancelled_one integer := 0;
  v_remaining_budget integer := v_limit;
  v_referrer_id uuid;
  v_remaining integer := 0;
begin
  if not v_is_service then
    raise exception 'REFERRAL_MATURE_SERVICE_ROLE_REQUIRED';
  end if;

  -- Process referrers in deterministic ascending UUID order, locking profiles first
  for v_referrer_id in
    select distinct referrer_id
    from (
      select rc.referrer_id
      from public.referral_commissions rc
      where rc.status = 'pending'
        and rc.available_at is not null
        and rc.available_at <= now()
      order by rc.available_at asc
      limit v_limit
    ) cand
    where referrer_id is not null
    order by referrer_id asc
  loop
    exit when v_remaining_budget <= 0;

    -- Lock referrer profile first (skip if contended to keep batch non-blocking)
    perform 1
    from public.profiles
    where id = v_referrer_id
    for update skip locked;

    continue when not found;

    with due as (
      select
        rc.id,
        exists (
          select 1
          from public.referrals r
          where r.referrer_id = rc.referrer_id
            and r.referred_user_id = rc.referred_user_id
            and (r.risk_flag in ('same_ip_affiliate', 'manual_blocked') or r.commission_eligible = false)
        ) as is_blocked
      from public.referral_commissions rc
      where rc.referrer_id = v_referrer_id
        and rc.status = 'pending'
        and rc.available_at is not null
        and rc.available_at <= now()
      order by rc.available_at asc
      limit v_remaining_budget
      for update skip locked
    ),
    updated as (
      update public.referral_commissions rc
      set status = case when d.is_blocked then 'cancelled' else 'available' end,
          commission_amount = case when d.is_blocked then 0 else rc.commission_amount end,
          original_commission_amount = case
            when d.is_blocked then coalesce(rc.original_commission_amount, rc.commission_amount)
            else rc.original_commission_amount
          end,
          updated_at = now()
      from due d
      where rc.id = d.id
      returning d.is_blocked
    )
    select
      count(*) filter (where not is_blocked),
      count(*) filter (where is_blocked)
    into v_matured_one, v_cancelled_one
    from updated;

    if v_matured_one > 0 or v_cancelled_one > 0 then
      v_matured_total := v_matured_total + v_matured_one;
      v_cancelled_total := v_cancelled_total + v_cancelled_one;
      v_affected_count := v_affected_count + 1;
      v_remaining_budget := v_remaining_budget - (v_matured_one + v_cancelled_one);

      update public.profiles p
      set promotion_balance = coalesce((
        select sum(commission_amount)
        from public.referral_commissions rc
        where rc.referrer_id = p.id
          and rc.status = 'available'
      ), 0),
      updated_at = now()
      where p.id = v_referrer_id;
    end if;
  end loop;

  select count(*)
  into v_remaining
  from public.referral_commissions
  where status = 'pending'
    and available_at is not null
    and available_at <= now();

  return jsonb_build_object(
    'ok', true,
    'matured_count', v_matured_total,
    'cancelled_blocked_count', v_cancelled_total,
    'affected_referrers', v_affected_count,
    'remaining_due_count', v_remaining
  );
end;
$fn$;

revoke all on function public.mature_due_referral_commissions_batch(integer) from public, anon, authenticated;
grant execute on function public.mature_due_referral_commissions_batch(integer) to service_role;

create or replace function public.admin_update_referral_risk_and_recalc(
  p_referral_id uuid,
  p_risk_flag text,
  p_risk_reason text default null,
  p_cancel_unwithdrawn boolean default true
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
  v_referral public.referrals;
  v_flag text := lower(btrim(coalesce(p_risk_flag, '')));
  v_reason text := nullif(btrim(coalesce(p_risk_reason, '')), '');
  v_cancelled_count integer := 0;
  v_new_balance numeric(12, 2) := 0;
begin
  if not v_is_service then
    raise exception 'REFERRAL_ADMIN_SERVICE_ROLE_REQUIRED';
  end if;

  if v_flag not in ('clean', 'manual_blocked') then
    raise exception 'INVALID_REFERRAL_RISK_FLAG';
  end if;

  select * into v_referral
  from public.referrals
  where id = p_referral_id;

  if not found then
    raise exception 'REFERRAL_NOT_FOUND';
  end if;

  -- Canonical lock order: profiles(referrer) -> referrals -> referral_commissions
  perform 1
  from public.profiles
  where id = v_referral.referrer_id
  for update;

  select * into v_referral
  from public.referrals
  where id = p_referral_id
  for update;

  update public.referrals
  set risk_flag = v_flag,
      commission_eligible = (v_flag = 'clean'),
      risk_reason = case
        when v_flag = 'clean' then null
        else coalesce(v_reason, '管理员人工封禁推广关系')
      end,
      risk_checked_at = now()
  where id = v_referral.id;

  if v_flag = 'manual_blocked' and coalesce(p_cancel_unwithdrawn, true) then
    update public.referral_commissions
    set original_commission_amount = coalesce(original_commission_amount, commission_amount),
        commission_amount = 0,
        status = 'cancelled',
        updated_at = now()
    where referrer_id = v_referral.referrer_id
      and referred_user_id = v_referral.referred_user_id
      and status in ('pending', 'available');
    get diagnostics v_cancelled_count = row_count;
  end if;

  update public.profiles p
  set promotion_balance = coalesce((
    select sum(commission_amount)
    from public.referral_commissions rc
    where rc.referrer_id = p.id
      and rc.status = 'available'
  ), 0),
  updated_at = now()
  where p.id = v_referral.referrer_id
  returning promotion_balance into v_new_balance;

  return jsonb_build_object(
    'ok', true,
    'referral_id', v_referral.id,
    'referrer_id', v_referral.referrer_id,
    'risk_flag', v_flag,
    'commission_eligible', (v_flag = 'clean'),
    'cancelled_commissions', v_cancelled_count,
    'promotion_balance_after', coalesce(v_new_balance, 0)
  );
end;
$fn$;

revoke all on function public.admin_update_referral_risk_and_recalc(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_update_referral_risk_and_recalc(uuid, text, text, boolean) to service_role;

create or replace function public.admin_resolve_referral_clawback(
  p_commission_id uuid,
  p_action text,
  p_operator_id uuid,
  p_note text default null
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
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_referrer_id uuid;
  v_commission public.referral_commissions;
  v_profile public.profiles;
  v_delta numeric(12, 2);
  v_deduct_remaining numeric(12, 2);
  v_row record;
  v_take numeric(12, 2);
  v_new_promo_balance numeric(12, 2) := 0;
begin
  if not v_is_service then
    raise exception 'REFERRAL_ADMIN_SERVICE_ROLE_REQUIRED';
  end if;

  if v_action not in ('resolved', 'waived', 'deduct_promotion_balance') then
    raise exception 'INVALID_CLAWBACK_ACTION';
  end if;

  select referrer_id into v_referrer_id
  from public.referral_commissions
  where id = p_commission_id;

  if not found then
    raise exception 'COMMISSION_NOT_FOUND';
  end if;

  -- Canonical lock order: profiles(referrer) -> referral_commissions
  select * into v_profile
  from public.profiles
  where id = v_referrer_id
  for update;

  if not found then
    raise exception 'PROMOTION_PROFILE_NOT_FOUND';
  end if;

  select * into v_commission
  from public.referral_commissions
  where id = p_commission_id
  for update;

  if not found then
    raise exception 'COMMISSION_NOT_FOUND';
  end if;

  v_delta := round((coalesce(v_commission.clawback_amount, 0) - coalesce(v_commission.clawback_settled_amount, 0))::numeric, 2);
  if v_commission.clawback_status <> 'pending_review' or v_delta <= 0 then
    raise exception 'CLAWBACK_NOT_PENDING_REVIEW';
  end if;

  if v_action = 'deduct_promotion_balance' then
    if coalesce(v_profile.promotion_balance, 0) < v_delta then
      raise exception 'INSUFFICIENT_PROMOTION_BALANCE';
    end if;

    v_deduct_remaining := v_delta;
    for v_row in
      select id, commission_amount
      from public.referral_commissions
      where referrer_id = v_commission.referrer_id
        and status = 'available'
        and commission_amount > 0
      order by available_at asc nulls last, created_at asc
      for update
    loop
      exit when v_deduct_remaining <= 0;
      v_take := least(v_row.commission_amount, v_deduct_remaining);
      update public.referral_commissions
      set original_commission_amount = coalesce(original_commission_amount, commission_amount + coalesce(offset_deducted_amount, 0)),
          offset_deducted_amount = round((coalesce(offset_deducted_amount, 0) + v_take)::numeric, 2),
          commission_amount = round((commission_amount - v_take)::numeric, 2),
          clawback_note = coalesce(nullif(btrim(clawback_note), ''), '已用于抵扣推广人历史退款追回：' || v_commission.order_no),
          updated_at = now()
      where id = v_row.id;
      v_deduct_remaining := round((v_deduct_remaining - v_take)::numeric, 2);
    end loop;

    if v_deduct_remaining > 0 then
      raise exception 'INSUFFICIENT_AVAILABLE_COMMISSIONS';
    end if;

    update public.profiles p
    set promotion_balance = coalesce((
      select sum(commission_amount)
      from public.referral_commissions rc
      where rc.referrer_id = p.id
        and rc.status = 'available'
    ), 0),
    updated_at = now()
    where p.id = v_commission.referrer_id
    returning promotion_balance into v_new_promo_balance;
  else
    v_new_promo_balance := coalesce(v_profile.promotion_balance, 0);
  end if;

  update public.referral_commissions
  set clawback_status = case when v_action = 'waived' then 'waived' else 'resolved' end,
      clawback_settled_amount = v_commission.clawback_amount,
      clawback_note = coalesce(v_note, clawback_note),
      clawback_resolved_at = now(),
      clawback_resolved_by = p_operator_id,
      updated_at = now()
  where id = v_commission.id;

  return jsonb_build_object(
    'ok', true,
    'commission_id', v_commission.id,
    'action', v_action,
    'clawback_amount', v_commission.clawback_amount,
    'settled_delta', v_delta,
    'clawback_settled_amount', v_commission.clawback_amount,
    'clawback_status', case when v_action = 'waived' then 'waived' else 'resolved' end,
    'promotion_balance_after', coalesce(v_new_promo_balance, 0)
  );
end;
$fn$;

revoke all on function public.admin_resolve_referral_clawback(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_resolve_referral_clawback(uuid, text, uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 9. Fail-Closed Postcheck (Security Definer + search_path + Least-Privilege ACL)
-- ----------------------------------------------------------------------------
do $$
begin
  if has_function_privilege('anon', 'public.mature_my_referral_commissions()', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: mature_my_referral_commissions';
  end if;

  if has_function_privilege('anon', 'public.sync_referral_commission_for_recharge(uuid, numeric)', 'execute')
     or has_function_privilege('authenticated', 'public.sync_referral_commission_for_recharge(uuid, numeric)', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: sync_referral_commission_for_recharge';
  end if;

  if has_function_privilege('anon', 'public.mature_due_referral_commissions_batch(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.mature_due_referral_commissions_batch(integer)', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: mature_due_referral_commissions_batch';
  end if;

  if has_function_privilege('anon', 'public.admin_update_referral_risk_and_recalc(uuid, text, text, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.admin_update_referral_risk_and_recalc(uuid, text, text, boolean)', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: admin_update_referral_risk_and_recalc';
  end if;

  if has_function_privilege('anon', 'public.admin_resolve_referral_clawback(uuid, text, uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'public.admin_resolve_referral_clawback(uuid, text, uuid, text)', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: admin_resolve_referral_clawback';
  end if;

  if has_function_privilege('anon', 'public.get_promotion_runtime_settings()', 'execute')
     or has_function_privilege('authenticated', 'public.get_promotion_runtime_settings()', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: get_promotion_runtime_settings';
  end if;

  if has_function_privilege('anon', 'public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text)', 'execute') then
    raise exception 'BATCH3_POSTCHECK_ACL_FAILED: system_auto_refund_order_to_balance';
  end if;
end
$$;

commit;
