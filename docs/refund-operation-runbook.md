# 退款操作 Runbook

## 适用范围

本 Runbook 用于 Jianlian Shop 退款申请、管理员审核、余额退款、外部渠道人工退款登记和数字商品退款限制处理。

## 操作前检查

1. 确认管理员为超级管理员。
2. 打开 `/admin/refunds`。
3. 搜索退款单号、订单号或用户邮箱。
4. 打开退款详情，核对：
   - 订单号
   - 用户邮箱
   - 支付方式
   - 申请金额
   - 当前可退款金额
   - 交付状态
   - 历史退款
5. 如果是数字商品且已交付，必须额外确认业务退款政策。

## 余额支付退款

适用条件：

```text
orders.payment_method = balance
refund_requests.refund_method = balance
```

操作：

1. 选择“批准余额退款”。
2. 填写批准金额。
3. 填写管理员审核备注。
4. 二次确认。
5. 提交后系统会在数据库事务中：
   - 增加用户余额
   - 创建余额退款流水
   - 更新退款状态
   - 更新订单退款金额
   - 写入订单事件和审计日志

禁止事项：

- 不允许手工直接修改用户余额字段。
- 不允许外部支付订单走余额退款自动完成。

## 外部渠道退款

适用渠道：支付宝、微信支付、币安、USDT-TRC20、USDT-BEP20。

当前状态：未接入自动退款 Provider。

操作：

1. 选择“标记处理中”，说明正在人工处理。
2. 在线下或对应渠道完成真实退款。
3. 回到退款详情。
4. 选择“登记外部退款完成”。
5. 填写真实退款参考号、交易摘要或链上交易摘要。
6. 填写审核备注。
7. 二次确认。

禁止事项：

- 不得填写假退款单号。
- 不得伪造链上交易哈希。
- 不得在未实际退款前标记完成。
- 不得把余额支付订单登记为外部退款完成。

## 拒绝退款

1. 核对订单、支付和交付状态。
2. 选择“拒绝退款”。
3. 填写管理员备注。
4. 建议填写用户可见说明。
5. 二次确认后提交。

拒绝后状态为终态，不能随意回退。

## 标记失败

用于外部退款或余额退款处理出现真实异常。

1. 选择“标记失败”。
2. 填写失败原因摘要。
3. 不记录支付密钥、Token、完整卡密或完整支付回调。
4. 提交后保留退款记录，后续可按业务重新处理。

## 数字商品退款注意事项

- 已交付数字库存不得恢复为可售库存。
- 不删除历史交付记录。
- 未交付且仍处于 `reserved` 状态的库存可在退款成功后释放。
- 退款处理中可暂停未开始的交付。

## 审计要求

以下操作必须产生管理员审计：

- 批准余额退款
- 拒绝退款
- 取消退款
- 标记失败
- 外部人工退款登记完成
- 外部订单误走余额退款被拒绝

审计记录不得包含：

- 密码
- Token
- Service Role Key
- 完整支付回调
- 完整数字库存内容

## 手动 Migration

执行退款补强前，需要在 Supabase SQL Editor 手动执行：

```text
supabase/migrations/20260703_refund_flow_hardening.sql
```

执行后再进行真实订单退款验收。

## 验收清单

- 余额支付订单全额退款后，用户余额增加且有流水。
- 余额支付订单部分退款后，订单为部分退款。
- 重复批准同一退款不会重复加余额。
- 外部支付订单不能通过余额退款完成。
- 外部退款完成必须填写真实参考号。
- 已交付数字库存不会恢复 available。
- 用户只能查看自己的退款。
- 普通用户不能访问后台退款接口。

## 德云付未签名拒单卡死 `processing`（`snpay_uncertain_query_required`）受控解锁边界与只读核对 SQL 模板

### 安全边界（严禁突破）

1. **严禁放宽 SNPay 验签安全规则**：当德云付（SNPAY）对 `/api/pay/refund` 返回业务错误（例如「管理员未开启商户后台自助退款」）且响应未携带有效平台 RSA 签名（`providerErrorResponseSignatureVerified === false`）时，系统必须保持该笔 `refund_requests` 为 `status = 'processing'`、`provider_status = 'snpay_uncertain_query_required'` 锁定状态，以防伪造未签名拒单诱发重放双退。
2. **严禁恢复旧版无护栏 `PATCH /api/admin/refunds/[refundId]`**：该旧接口已永久返回 `410 Gone (LEGACY_REFUND_REVIEW_DISABLED)`；后台「售后退款」页面保持纯只读台账，所有退款发起与补录统一在「订单管理 → 订单详情」通过 `POST /api/admin/orders/[orderId]/refund` 执行。
3. **自动解锁优先**：若商户后台已开启退款查询接口，应优先在「订单管理 → 订单详情」点击「德云付一键原路退回」，由服务端用原 `refund_no` 调用 `querySnpayRefund` 反查收敛。

### 人工受控解锁前置条件（全部满足方可执行）

1. 超级管理员已登录德云付商户后台，按原订单平台单号 `trade_no` 与商户退款单号 `refund_no` 人工核实：**德云付侧无任何成功或处理中的退款流水（0 退款）**，且商户余额未扣减。
2. 已核对目标 Supabase 项目名称与 Project ref，并取得站长针对该具体 `refund_requests.id` 的单次明确授权。
3. 执行前已完成下方只读核对 SQL，确认 `orders.refunded_amount` 与 `refund_requests` 状态完全一致。

### 步骤一：只读核对 SQL（执行前必跑）

```sql
-- 1. 核对卡在 snpay_uncertain_query_required 的目标退款单与对应订单
select
  r.id as refund_id,
  r.refund_no,
  r.order_id,
  o.order_no,
  o.status as order_status,
  o.payment_status,
  o.total_amount,
  o.addon_amount,
  o.refunded_amount,
  o.refund_status,
  r.status as refund_row_status,
  r.refund_method,
  r.provider_status,
  r.provider_refund_id,
  r.approved_amount,
  r.review_note,
  r.created_at
from public.refund_requests r
join public.orders o on o.id = r.order_id
where r.id = '<TARGET_REFUND_UUID>'
  and r.status = 'processing'
  and r.provider_status = 'snpay_uncertain_query_required';

-- 2. 核对同订单所有历史退款与状态日志（确认无并发入账或重复单）
select id, refund_no, status, refund_method, provider_status, approved_amount, created_at, completed_at, failed_at
from public.refund_requests
where order_id = '<TARGET_ORDER_UUID>'
order by created_at desc;

select id, refund_id, from_status, to_status, operator_type, note, created_at
from public.refund_status_logs
where order_id = '<TARGET_ORDER_UUID>'
order by created_at desc;
```

### 步骤二：受控收敛为 `failed`（单事务 + 精确 WHERE 条件 + 补录状态日志）

> 严禁省略 `AND status = 'processing' AND provider_status = 'snpay_uncertain_query_required'` 条件；严禁在此 SQL 中顺带修改 `orders.refunded_amount` 或用户余额。

```sql
begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

with unlocked as (
  update public.refund_requests
  set
    status = 'failed',
    failed_at = now(),
    provider_status = 'snpay_manual_verified_no_refund_failed',
    review_note = left(
      coalesce(review_note, '') || ' | [人工受控解锁] 已核实德云付商户后台 0 退款流水（核验人：<OPERATOR_EMAIL>，时间：' || to_char(now() at time zone 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS') || '）',
      500
    ),
    updated_at = now()
  where id = '<TARGET_REFUND_UUID>'
    and order_id = '<TARGET_ORDER_UUID>'
    and status = 'processing'
    and provider_status = 'snpay_uncertain_query_required'
  returning id, order_id, refund_no
)
insert into public.refund_status_logs (
  refund_id,
  order_id,
  from_status,
  to_status,
  operator_id,
  operator_type,
  note
)
select
  u.id,
  u.order_id,
  'processing',
  'failed',
  '<OPERATOR_USER_UUID>'::uuid,
  'admin',
  '人工核实德云付商户后台无该笔退款流水（0 退款），受控收敛 snpay_uncertain_query_required 为 failed 释放锁'
from unlocked u;

-- 确认受影响行数严格为 1 行后再 commit，否则立即 rollback
commit;
```

### 步骤三：只读 Postcheck 与后续操作

1. 复跑步骤一只读查询，确认该 `refund_requests` 行已变为 `status = 'failed'`、`failed_at` 已写入、`refund_status_logs` 已新增 1 条 `processing -> failed` 记录，且 `orders.refunded_amount` 未变化。
2. 回到后台「订单管理 → 订单详情」，按规范路径使用「补录已原路退回」或「退款至客户余额」完成真实退款登记。
