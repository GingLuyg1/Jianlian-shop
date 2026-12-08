-- ============================================================================
-- System auto-refund to customer balance for deterministic pre-charge stockout
-- (e.g. 5mail API OTP FIVEMAIL_OUT_OF_STOCK / FIVEMAIL_PROJECT_DISABLED)
-- - Strictly service_role only (revoked from public, anon, authenticated)
-- - Idempotent per (order_id, user_id, request_id)
-- - Supports both full refund and partial difference refund (batch partial allocation)
-- ============================================================================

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
set search_path = public
as $fn$
declare
  v_order public.orders;
  v_profile public.profiles;
  v_reason text := btrim(coalesce(p_reason, '上游通道暂时缺货，系统自动退回站内余额'));
  v_visible_note text := coalesce(
    nullif(btrim(coalesce(p_user_visible_note, '')), ''),
    '上游通道暂时缺货，系统已自动将对应金额退回至您的站内余额'
  );
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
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
  if coalesce(auth.role(), '') <> 'service_role' then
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

  if coalesce(v_order.payment_status, '') not in ('paid', 'partially_refunded') then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  if v_order.user_id is null then
    raise exception 'REFUND_ORDER_NO_USER_ACCOUNT';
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

  v_refundable := round(greatest(0, coalesce(v_order.total_amount, 0) - coalesce(v_order.refunded_amount, 0))::numeric, 6);
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(least(v_refundable, coalesce(p_refund_amount, v_refundable))::numeric, 6);
  if v_amount <= 0 then
    raise exception 'REFUND_AMOUNT_INVALID';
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
    refund_no,
    order_id,
    user_id,
    request_type,
    reason_code,
    reason_detail,
    requested_amount,
    approved_amount,
    currency,
    status,
    refund_method,
    provider_status,
    review_note,
    user_visible_note,
    reviewed_by,
    reviewed_at,
    completed_at,
    client_request_id
  ) values (
    v_refund_no,
    v_order.id,
    v_order.user_id,
    'refund',
    'auto_out_of_stock_refund',
    v_reason,
    v_amount,
    v_amount,
    coalesce(v_order.currency, 'CNY'),
    'succeeded',
    'balance',
    'system_balance_refunded',
    v_reason,
    v_visible_note,
    null,
    now(),
    now(),
    v_biz_id
  )
  returning id into v_refund_id;

  insert into public.refund_status_logs (
    refund_id,
    order_id,
    from_status,
    to_status,
    operator_id,
    operator_type,
    note
  ) values (
    v_refund_id,
    v_order.id,
    null,
    'succeeded',
    null,
    'system',
    v_reason
  );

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
    v_order.user_id,
    v_tx_no,
    'refund',
    v_biz_id,
    'credit',
    v_amount,
    v_before_balance,
    v_after_balance,
    coalesce(v_order.currency, 'CNY'),
    'completed',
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
  v_full_refund := (v_new_refunded >= round(coalesce(v_order.total_amount, 0)::numeric, 6));

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = case when v_full_refund then 'refunded' else payment_status end,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[自动退款] ' || v_reason
        else admin_note || chr(10) || '[自动退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  if v_full_refund then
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

revoke all on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) to service_role;
