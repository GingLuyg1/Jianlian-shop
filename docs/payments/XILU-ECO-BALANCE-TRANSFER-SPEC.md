# Xilu 三站余额互通与资金绝对防御工程方案（Spec v1.2 · 三站审核定稿冻结版）

> **定稿日期**：2026-12-16  
> **版本演进**：`v1.1 → v1.2`（已吸收 Weave Tok `cbed15860`、奶芙云 `0756944`、Jianlian `46203286` 三站阶段 A 独立源码审核意见，并纳入老板最终拍板的清库名单与施工节奏，现正式冻结放行阶段 B 独立分支施工）  
> **权威主本**：`GingLuyg1/project-master-control` → `plans/2026-12-16-xilu-eco-balance-transfer-spec.md`  
> **三站镜像路径**：
> - Weave Tok（`GingLuyg1/zhongzhuan`）：`docs/XILU-ECO-BALANCE-TRANSFER-SPEC.md`
> - 奶芙云 NaifuAir（`GingLuyg1/naifuair-web`）：`docs/XILU-ECO-BALANCE-TRANSFER-SPEC.md`
> - Jianlian 发卡网（`GingLuyg1/Jianlian-shop`）：`docs/payments/XILU-ECO-BALANCE-TRANSFER-SPEC.md`
>
> **安全与脱敏声明**：本文不含任何真实 Bot Token、Ed25519 私钥、数据库密码、服务器公网 IP、完整钱包地址或个人私密邮箱；所有生产凭据仅在部署阶段注入服务器 `.env`（`chmod 600`），严禁出现在聊天记录、PR 描述或 Git 提交中。

---

## 0. v1.2 裁决摘要与施工节奏（三站 Agent 必读）

1. **三站全部通过阶段 A 审核（`Audit-Reviewed`）**，现正式冻结以下 8 项跨端裁决，**四端实现必须逐字节遵守，严禁私自变通**：
   - **时间与凭证序列化冻结**：所有时间字段（`frozen_at`、`expires_at`、`approved_at`、`completed_at`、`refunded_at`）统一为 **UTC Unix 秒整数 `int64`**（签名明文串中使用纯十进制整数字符串）；`source_freeze_proof` 与 `hub_approval_proof` 统一为 **standard base64（RFC 4648，含 `=` 填充）**；`owner_tg_id` 在 JSON 与签名明文串中统一为 **纯十进制字符串**（如 `"123456789"`），且目标站 `/credit` 强校验本地配置的 `XILU_ECO_OWNER_TG_ID`。
   - **各站内部回调路径精确冻结（直接进入 Ed25519 `<PATH_WITH_RAW_QUERY>`）**：
     - Weave Tok：`POST /internal/eco-transfer/{lookup-email,credit,finalize,refund}`（挂 Go `router/main.go` 顶层，不放 `/api` 下）
     - 奶芙云：`POST /internal/eco-transfer/{lookup-email,credit,finalize,refund}`（由 `naifuair-bridge` `:7003` 监听处理）
     - Jianlian：`POST /api/internal/eco-transfer/{finalize,refund}`（Next.js App Router `/api/internal/...`，豁免 `middleware.ts` 维护模式与 SSR 初始化；**物理无 `/credit` 与 `/lookup-email`**）
   - **单笔单源与封禁态规则**：每笔划转只选单一 `fund_source`（`"paid_balance"` 或 `"matured_commission"`，不做混合拼单）；目标账号若被封禁/停用，`lookup-email` 返回 `exists: true, can_receive: false`，且 `/credit` 拒绝并返回 `TARGET_ACCOUNT_DISABLED`。
   - **`submit-audit` 超时孤儿单防双花规则**：源站原子冻结后调用 Hub `/internal/v1/submit-audit` 如遇网络超时或 5xx，**源站严禁自行退款**！必须记录 `hub_submitted_at = NULL` 并携带**原 `transfer_id` 与 `source_freeze_proof`** 幂等重试推送（Hub 以 `UNIQUE(transfer_id)` 去重）；仅当 Hub 返回确定性 4xx 拒单（`400`/`403`/`422`）或收到 Hub 签名回调 `/refund`（含 24h 审核超时）时，源站方可执行原路退回。
   - **洁净资金白名单正账本（防礼品卡/人工调账/签到套现）**：三站一律采用 fail-closed **白名单正账本**计算可转出余额——仅允许「经核验的真实支付充值 + 满 72h 成熟返佣」转出，严禁任何礼品卡、升级余值、人工调账补偿、签到、兑换码或跨站入账余额再次转出。
   - **清库保留名单（老板已拍板，仍须先备份、先打印脱敏确认、再经授权执行）**：
     - **Weave Tok**：**保留 `role = 100` root 管理员，其余所有非管理员账号（含历史测试/合作号）全部清理**；
     - **奶芙云**：**严格保留 `id = 1`（`is_admin = 1` 管理员）与 `id = 7`（`SINGLE_LINE_EMAILS` 牛牛支付开户审核号）**，仅清理 `id IN (2, 3, 4, 5, 6)` 这 5 个测试号及其关联数据；
     - **Jianlian**：**绝对禁止清理任何正式库用户或业务数据**。
2. **三站阶段 B 施工启动节奏（重要！）**：
   - **奶芙云 NaifuAir** & **Jianlian 发卡网** & **独立审核枢纽 `xilu-eco-hub`**：✅ **立即放行进入阶段 B**（各自基于最新 `origin/main` 切独立功能分支编码 + 跑齐单测，严禁未经授权执行生产清库、执行生产 SQL 或自动切流上线）。
   - **Weave Tok 中转站**：⏸️ **先等当前在途的前端/开票/支付工作区改动全部收尾提交干净**，随后在切出余额互通功能分支前，**先对其最新修改的支付/手续费/开票代码完成一遍安全复核（确认零回调/手续费/开票池回归）**，再按本 Spec v1.2 实施余额互通！

---

## 一、已拍板的核心业务与风控铁律

### 1.1 账号关联边界（不合库、不共享登录态）
- 三站继续保留各自独立用户表与会话体系（Weave Tok `users`、奶芙云 Xboard `v2_user`、Jianlian Supabase `auth.users`）。
- 唯一跨站关联锚点为 **规范化已验证邮箱**：`normalized_email = LOWER(TRIM(email))`，签名与脱敏日志统一使用 `email_sha256 = lower_hex(SHA256(normalized_email))`。
- **不做 Gmail 点号或 `+` 别名猜测归一化**：用户在目标站必须使用**完全相同的邮箱字符串**注册并完成邮箱验证。
- **严禁跨人转账**：只能本人已验证邮箱转给本人同一已验证邮箱，禁止输入他人邮箱。
- **严禁共享密码/Session/Token**：A 站账号被盗不会自动登录 B 站。
- **改绑邮箱 72h 冷静期**：任一站点修改（含解绑再绑）绑定邮箱后，自动冻结该账号跨站转出权限 **72 小时**。

### 1.2 三站资金单向阀门（物理阻断利润倒挂）

| 资金流向 | 状态 | 强制规则 |
| :--- | :---: | :--- |
| `naifuair` ↔ `weavetok` | ✅ 允许（双向） | 仅限白名单正账本「真实充值余额 + 满 72h 已解冻返佣」；跨站入账余额禁止再次转出（防乒乓循环） |
| `jianlian` → `weavetok` / `naifuair` | ✅ 允许（单向出站） | 发卡网实充无赠送（排除 `admin_adjustment`）+ 3% 返佣（自带 72h 冻结），流向高毛利站点无倒挂 |
| `weavetok` / `naifuair` → `jianlian` | ❌ **永久禁止** | 源站白名单拒签 + **Jianlian 代码库与数据库物理不实现任何跨站入账表/接口/RPC/UI** |

### 1.3 资金来源洁净与入账硬不变量
1. **Weave Tok 停用每日免费签到**：`checkin_setting.enabled = false`。
2. **三站返佣统一 72 小时冻结期**：新产生返佣冻结 72 小时后方可进入可划转池（且同步阻断未满 72h 返佣提前转入本站主余额或申请提现的绕过路径）；冻结期内源订单退款/争议/拒付直接撤销返佣。
3. **目标站跨站入账强打标 `source = cross_site_transfer`，必须同时满足 4 条硬不变量**：
   - ❌ **不计入 Weave Tok 8% 开票池**（Weave Tok 严禁写入 `top_ups` 或 `redemptions` 表）；
   - ❌ **不触发目标站二次邀请返佣**；
   - ❌ **不可提现（USDT / 法币均不可）**；
   - ❌ **不可再次跨站转出（仅限目标站内消费）**。
4. **审核闸门（模式 A · 绝对防御）**：
   - 上线初期全量开启 **`XILU_ECO_AUDIT_MODE=manual_all`**：客户通过 **6 位上下文绑定邮箱确认码**后，源站原子冻结金额并推至独立审核枢纽 `xilu-eco-hub`，由全新独立机器人 **`@XiluHub_AI`** 推送至老板个人 Telegram；**必须老板亲手点击 `[✅ 批准入账]`**，目标站才执行入账。
   - 点击 `[❌ 驳回退回]` 或 **24 小时超时未审核**，自动调用源站幂等退回接口将冻结余额原路退回。
   - 预留 `XILU_ECO_AUDIT_MODE=hybrid` 开关（未来单量增长后仅改配置可放行极小额熟客单，上线初期固定 `manual_all`）。

---

## 二、网络拓扑与进程职责边界（阿里云东京共享单机）

| 组件 | 归属仓库 | 监听地址与端口 | 职责定位与内网收口要求 |
| :--- | :--- | :--- | :--- |
| **Weave Tok** (`ai-relay-new-api`) | `GingLuyg1/zhongzhuan` | Docker 宿主机映射 **`127.0.0.1:${RELAY_PORT:-3000}:3000`**（必须收口禁 `0.0.0.0`） | 双向收发端；**须配置 `extra_hosts: ["host.docker.internal:host-gateway"]`**；Nginx 显式 `location ^~ /internal/ { return 404; }` |
| **Jianlian** (Next.js PM2) | `GingLuyg1/Jianlian-shop` | 宿主机 PM2 `127.0.0.1:3001`（云端 Supabase PG） | **严格单向出站端**；Nginx 显式 `location ^~ /api/internal/eco-transfer/ { return 404; }` 及 `location ^~ /internal/eco-transfer/ { return 404; }` |
| **奶芙云 Bridge** (`naifuair-bridge`) | `GingLuyg1/naifuair-web` | 宿主机 systemd `127.0.0.1:7003` | 双向收发端（零侵入 Xboard `:7001`，经 `bridge/src/db/sqlite-helper.py` `ATTACH DATABASE` + `BEGIN IMMEDIATE`）；全域名 Nginx 显式 `location ^~ /internal/ { return 404; }` |
| **审核枢纽** (`xilu-eco-hub`) | `GingLuyg1/project-master-control`（`services/xilu-eco-hub/`，部署于 `/opt/xilu-eco-hub`） | 宿主机 systemd 监听 `127.0.0.1:7010` + Docker 宿主机网桥 IP `:7010`（UFW 仅放行回环与 Docker 网桥子网，禁公网直连） | 承载 `@XiluHub_AI` Telegram Webhook、审批状态机、双签下发、24h 超时自动退回与告警 |

> **Telegram 零冲突铁律**：
> - `@XiluHub_AI` 使用全新独立 Bot Token，**严格采用 Telegram Webhook 模式**（Nginx 仅反代单一精确路径 `POST /api/eco-audit/telegram-webhook` → `127.0.0.1:7010/telegram/webhook`，Cloudflare WAF 仅对该精确路径 Skip）；
> - **严禁**在任何地方调 `getUpdates` 干扰现有 `jianlian-telegram-poller`。

---

## 三、跨站协议冻结规范（Wire-Level Contract v1.2）

所有站点实现必须**逐字节遵守**本节约定，严禁自行发明字段名、类型、时间格式或签名规范串。

### 3.1 统一枚举、类型与金额单位
- **站点标识 `site_id`**：严格小写枚举 `"naifuair"` | `"weavetok"` | `"jianlian"` | `"hub"`。
- **金额单位**：全协议一律使用正整数 **`amount_cents`（人民币分，`int64`，如 `4000` 表示 ¥40.00）**，**严禁在跨站 JSON 中使用浮点数**。
  - 单笔硬限制：`100 <= amount_cents <= 20000`（¥1.00 ～ ¥200.00）。
  - **Weave Tok 换算铁律**：在 `common.OptionMapRWMutex.RLock()` 下校验 `operation_setting.Price == 1 && operation_setting.USDExchangeRate == 1 && common.QuotaPerUnit > 0`；计算 `quotaDec := decimal.NewFromInt(amountCents).Mul(decimal.NewFromFloat(common.QuotaPerUnit)).Div(decimal.NewFromInt(100))`；前置校验 `quotaDec.IsInteger() && quotaDec.IsPositive()` 后再调用 `common.WalletQuotaFromDecimalStrict(quotaDec)`，任何条件不满足即 **fail closed 拒绝**。
  - **奶芙云换算**：Xboard `v2_user.balance` / `commission_balance` 原生即为整数分，1:1 精确加减。
  - **Jianlian 换算**：PostgreSQL 内严格使用 `round((p_amount_cents::numeric / 100.0), 2)` 写入 `numeric(18,6)`，严禁 JS 浮点参与资金裁决。
- **时间戳统一编码**：`frozen_at`、`expires_at`、`approved_at`、`completed_at`、`refunded_at` 在 JSON 中一律为 **UTC Unix 秒整数 `int64`**（如 `1797420000`），在签名明文串中一律格式化为 **纯十进制整数字符串**（如 `"1797420000"`），绝不使用 ISO8601/RFC3339 或毫秒。
- **老板 Telegram ID 统一编码**：`owner_tg_id` 在 JSON 与签名明文串中一律为 **纯十进制字符串**（如 `"123456789"`）。
- **单笔单源枚举 `fund_source`**：严格为 `"paid_balance"` 或 `"matured_commission"`（每笔仅限单一资金来源，不做混合拼单）。
- **全局流水号 `transfer_id`**：由源站生成，格式 `eco_<src2>_<dst2>_<20位随机小写hex/base32>`，正则 `/^eco_(nf|wt|jl)_(nf|wt)_[a-z0-9]{20}$/`，全局唯一。

### 3.2 HTTP 内部调用 Ed25519 签名规范（所有内部回调与 Hub 接口必检）
4 个实体（`naifuair`、`weavetok`、`jianlian`、`hub`）各自持有唯一 Ed25519 私钥，对端**仅配置静态公钥**（绝不共用对称 HMAC 密钥）。

每次内部 HTTP 请求必须携带 5 个请求头：
```http
X-Eco-Caller: <naifuair|weavetok|jianlian|hub>
X-Eco-Key-Id: <caller>-v1
X-Eco-Timestamp: <unix_seconds_utc_decimal>
X-Eco-Nonce: <32位随机小写hex>
X-Eco-Signature: <standard_base64_ed25519_signature>
```
**待签名规范串（UTF-8，LF `\n` 分隔，末尾无多余换行）**：
```text
v1
<HTTP_METHOD_UPPERCASE>
<PATH_WITH_RAW_QUERY>
<X-Eco-Timestamp>
<X-Eco-Nonce>
<LOWER_HEX_SHA256_OF_RAW_REQUEST_BODY_BYTES>
```
**接收方强制校验**：
1. `X-Eco-Caller` 必须在本地静态允许白名单内，且只从本地配置读取对应公钥；
2. `|server_now - int64(X-Eco-Timestamp)| <= 60` 秒；
3. `X-Eco-Nonce` 写入持久化防重放表/Redis（TTL ≥ 120 秒），重复即拒 `401`；
4. 按原始请求体字节流计算 SHA-256（禁止重序列化 JSON 后算哈希）并验证 Ed25519 签名（standard base64，RFC 4648 含 `=` 填充），失败统一 `401 SIGNATURE_INVALID`。

### 3.3 双签入账凭证（Dual-Signature Proof，防止单点沦陷伪造入账）
目标站 `/internal/eco-transfer/credit` 在入账前**必须同时验过以下两把独立 Ed25519 签名（standard base64）**：

1. **源站冻款凭证 `source_freeze_proof`**（源站私钥在冻结扣款事务提交前签发）：
   - 待签明文（UTF-8，竖线 `|` 分隔，时间均为十进制 Unix 秒串）：
     `v1|freeze|<transfer_id>|<source_site>|<target_site>|<email_sha256>|<amount_cents>|<frozen_at>|<expires_at>`
2. **老板审批凭证 `hub_approval_proof`**（仅当 `xilu-eco-hub` 收到经 `X-Telegram-Bot-Api-Secret-Token` 与 `from.id === XILU_ECO_OWNER_TG_ID` 双验通过的 `[✅ 批准入账]` 点击后，由 Hub 私钥签发）：
   - 待签明文（UTF-8，竖线 `|` 分隔）：
     `v1|approve|<transfer_id>|<source_site>|<target_site>|<email_sha256>|<amount_cents>|<approved_at>|<owner_tg_id>`
   - 目标站同时校验 `payload.owner_tg_id === 本地配置 XILU_ECO_OWNER_TG_ID`、`payload.target_site === 本站 site_id`、`payload.email_sha256 === sha256(normalize(payload.email))` 且未超过 `expires_at`。

### 3.4 内部接口清单（JSON Contract，路径精确冻结）

#### A. 各站暴露给 Hub 的内网接口（仅允许 `X-Eco-Caller: hub`）

| 站点 | 精确路径（进入 `<PATH_WITH_RAW_QUERY>`） | 请求 / 响应与幂等语义 |
| :--- | :--- | :--- |
| `weavetok`、`naifuair` | `POST /internal/eco-transfer/lookup-email` | 请求 `{ "email": "a@example.com" }` → 响应 `{ "exists": true, "email_verified": true, "can_receive": true, "account_masked": "a***@example.com" }`（账号被封禁时 `can_receive: false`） |
| `weavetok`、`naifuair` | `POST /internal/eco-transfer/credit`（**`jianlian` 严禁实现**） | 请求 `{ transfer_id, source_site, target_site, email, email_sha256, amount_cents, frozen_at, expires_at, approved_at, owner_tg_id, source_freeze_proof, hub_approval_proof }` → 验双签 + 单向阀 + 目标账号已验证未封禁 + 本地 `owner_tg_id` 匹配 + 目标站独立熔断器 + `UNIQUE(transfer_id)` 幂等入账打标 `cross_site_transfer` → 响应 `{ "ok": true, "already_credited": false, "dst_ledger_id": "..." }` |
| `weavetok`、`naifuair` | `POST /internal/eco-transfer/finalize` | 请求 `{ transfer_id, dst_ledger_id, completed_at }` → 原子更新 `pending_audit → completed`（幂等返回 `{ "ok": true }`） |
| `weavetok`、`naifuair` | `POST /internal/eco-transfer/refund` | 请求 `{ transfer_id, reason: "owner_rejected"\|"audit_expired"\|"credit_failed", refunded_at }` → 原子更新 `pending_audit → rejected_refunded / expired_refunded` 并**原路退回**（严格幂等绝不二次退款） |
| `jianlian` | `POST /api/internal/eco-transfer/finalize` | 同上 `finalize` 语义（注意 `/api` 前缀以豁免 Next.js 维护模式中间件） |
| `jianlian` | `POST /api/internal/eco-transfer/refund` | 同上 `refund` 语义（注意 `/api` 前缀） |

#### B. Hub 暴露给三站的内部接口（`127.0.0.1:7010` / Docker 宿主机网桥 `:7010`）

| 接口路径 | 调用方 | 功能与超时幂等语义 |
| :--- | :--- | :--- |
| `POST /internal/v1/lookup-target` | 三站 | 请求 `{ source_site, target_site, email }` → Hub 验单向阀后代查目标站 `lookup-email` 返回 `{ exists, email_verified, can_receive, account_masked }` |
| `POST /internal/v1/submit-audit` | 三站 | 请求 `{ transfer_id, source_site, target_site, email, email_sha256, amount_cents, fund_source, source_account_summary: { registered_days, total_paid_cents, recent_order_summary }, frozen_at, expires_at, source_freeze_proof }` → Hub 验源站 `source_freeze_proof` + `UNIQUE(transfer_id)` 幂等落库 `audit_orders` + 推 `@XiluHub_AI` 审核卡片至老板手机；若源站遇超时/5xx 须携原 `transfer_id` 重试推送，**绝不自退** |

### 3.5 客户侧上下文绑定 6 位邮箱确认码规范
- 发起划转前，源站先调 Hub `/internal/v1/lookup-target` 确认目标站账号 `exists && email_verified && can_receive`；
- 通过后，源站通过各自已验证域名邮箱（`Xilu@weavetok.com` / `Xilu@naifuair.com` / `Xilu@jianlian.shop`）发送 6 位 `crypto/rand` 数字验证码：
  - **独立持久化存储**：严禁使用进程内存 `Map`（重启即丢），须持久化落表记录 `(otp_id, user_id, target_site, fund_source, amount_cents, code_sha256, expires_at, attempts)`；
  - **邮件正文必含明文防钓鱼提示**：「您正在将 **¥XX.XX** 从 **[源站]** 划转至本人同邮箱 **[目标站]** 账号，一次性确认码：**XXXXXX**（5 分钟内有效）。如非本人操作，切勿向任何人泄露此码并立即修改登录密码。」
  - **限流与防爆破**：TTL = 300s，最多错 5 次作废，同账号 60s 冷却、每小时最多 5 封。

### 3.6 统一错误码（全站对齐）
`ONE_WAY_VALVE_BLOCKED` | `EMAIL_NOT_VERIFIED` | `EMAIL_CHANGE_COOLDOWN` | `TARGET_ACCOUNT_NOT_FOUND` | `TARGET_ACCOUNT_DISABLED` | `INSUFFICIENT_MATURED_FUNDS` | `AMOUNT_OUT_OF_RANGE` | `OTP_RATE_LIMITED` | `OTP_INVALID_OR_EXPIRED` | `DUPLICATE_TRANSFER_ID` | `CIRCUIT_BREAKER_TRIPPED` | `DUAL_SIGNATURE_INVALID` | `SIGNATURE_INVALID` | `HUB_SUBMIT_FAILED`

---

## 四、第 0 阶段：登录收口与测试账号安全清零 Runbook（老板已拍板保留名单）

> [!CAUTION]
> **执行红线**：
> 1. **绝对禁止清理 Jianlian 发卡网（`qvbovrvybirscaurwuov`）的任何用户、订单、余额或业务数据**。
> 2. **Weave Tok 与奶芙云清库**仅在上线窗口经老板针对精确备份与用户清单明确授权后执行，施工分支阶段**绝不自动触碰生产库**。

### 4.1 Weave Tok 收口与测试清库清单（`GingLuyg1/zhongzhuan`）
1. **前置安全复核门禁（老板明确要求）**：
   - 先等当前活跃对话完成 `model/invoice.go`、`controller/topup.go`、钱包前端等 12 个在途文件的收尾与提交，使工作区回到干净基线；
   - 在切出余额互通开发分支前，**必须先对刚合并的支付/手续费/开票改动做一轮安全复核**（防回调/手续费/开票池回归），再启动余额互通编码。
2. **登录与注册收口**：
   - 关闭非邮箱验证码注册与全部第三方免验登录（GitHub / Google OIDC / Discord / LinuxDO / WeChat / Telegram / `CustomOAuthProvider` 及安全页第三方绑定入口），只保留纯邮箱验证码注册 + 邮箱密码/验证码登录；
   - `users` 表新增可空 `normalized_email *string`（`varchar(191)` + `uniqueIndex`，空邮箱存 `NULL` —— 完美兼容 SQLite / MySQL >= 5.7.8 / PostgreSQL >= 9.6 且双次 `AutoMigrate` 幂等）、`email_verified_at`（`bigint`）、`email_changed_at`（`bigint`）；
   - `model/email_binding.go:CompleteEmailBinding` 与 `model/user.go:ClearBinding("email")` 均须触发 72h 冷却（清绑同时重置 `email_verified_at=0`）；
   - 关闭每日签到（`checkin_setting.enabled = false`）。
3. **测试数据安全清理名单（老板拍板：除 root 外全清）**：
   - 备份：`pg_dump` 导出整库至 `/var/backups/weavetok/pre-eco-clean-YYYYMMDD.sql.gz` 并核验非空；
   - 只读核验：`SELECT id, username, email, role FROM users ORDER BY id;` 确认保留 `role = 100` 的 root 管理员；
   - 清理范围：清理全部 `role < 100` 的非管理员用户及其关联测试数据（`tokens`、`top_ups`、`logs`、`redemptions` 按 `used_user_id`、`invoices`、`invoice_order_locks`、`user_sessions`、`auth_flows`、`user_access_tokens`、`passkey_credentials`、`two_fas`、`two_fa_backup_codes`、`external_identity_claims`、`user_oauth_bindings`、`checkins`、`quota_data`、`audit_logs`、`subscription_*`、`midjourneys`、`tasks`）；**严禁触碰 `options`、`channels`、`abilities`**；并将 root 管理员 `email_verified_at` 与 `normalized_email` 补齐。

### 4.2 奶芙云收口与测试清库清单（`GingLuyg1/naifuair-web`）
1. **登录与 72h 返佣冻结收口**：
   - 保持现有「邮箱 OTP + Google OAuth」已验证邮箱入口；Bridge `eco_user_security` 维护 `last_known_email` 快照捕获管理后台改邮箱并立即锁定 72h；
   - 改造 `settleInviteCommissions()`：**新产生返佣先入 `bridge.sqlite` 的 `eco_commission_freeze`（暂不写 `v2_user.commission_balance`）**，满 72h 且源订单仍为有效已完成态（`v2_order.status = 3`）后再原子解冻；同时 Nginx 劫持 `/api/v1/user/transfer` 与 `/api/v1/user/ticket/withdraw` 经 Bridge 二次复核，物理防绕过。
2. **测试数据安全清理名单（老板拍板：严格保留 `id=1` 与 `id=7`）**：
   - 备份：对 `/www/airport/panel/.docker/.data/database.sqlite` 与 `/www/airport/bridge/data/bridge.sqlite` 做 SQLite `.backup` 热备；
   - 只读核验：`SELECT id, email, is_admin FROM v2_user ORDER BY id;` 再次确认 **`id=1`（管理员）** 与 **`id=7`（`SINGLE_LINE_EMAILS` 牛牛支付开户审核号）** 精确匹配；
   - 清理范围：仅清理 `id IN (2, 3, 4, 5, 6)` 及其关联的 `v2_order`、`v2_invite_code`、`v2_commission_log`、`v2_ticket`、`v2_ticket_message`、`personal_access_tokens` 与 `bridge.sqlite` 对应 `user_upstream_map`、`fulfillment_log`、`user_ip_history`、`ip_registrations`；**严禁触碰 `id=1`、`id=7` 及 `v2_plan`、`v2_payment`、`v2_coupon`、`plan_mapping`**。

---

## 五、分项目阶段 B 施工精确任务单

### 5.1 奶芙云 NaifuAir（`GingLuyg1/naifuair-web`）—— ✅ 立即放行独立分支施工
- **真实目录落点**：`bridge/src/db/sqlite-helper.py`、`bridge/src/services/eco-transfer.mjs`、`bridge/src/index.mjs`、`bridge/src/db/schema.sql`、`bridge/deploy/nginx-bridge.conf.example`。
- **核心要求**：
  - 零侵入 Xboard 镜像，跨双 SQLite 冻扣/退回/入账统一使用单连接 `ATTACH DATABASE` + `BEGIN IMMEDIATE` + `rowcount == 1` 状态机前置锁；
  - 采用 fail-closed **白名单正账本**计算可转出余额：`MAX(0, MIN(v2_user.balance - non_transferable_cents, verified_transferable_balance_cents))`，彻底隔离礼品卡/升级余值/后台改余额/跨站入账；
  - 严格实现 3.2/3.3 双签、本地 `XILU_ECO_OWNER_TG_ID` 核验、目标站独立熔断（单笔 ≤ ¥200、滑窗 1 小时 ≤ ¥200、24h/自然日 ≤ ¥500，触顶调用单向 `telegram-notify.mjs` 告警）、`submit-audit` 超时幂等重试不自退；
  - Nginx 模板及部署清单显式在 `naifuair.com`、`api.naifuair.com`、`sub.naifuair.com` 增加 `location ^~ /internal/ { return 404; }`，并补充 `/api/v1/user/eco-transfer/*`、`/api/v1/user/transfer`、`/api/v1/user/ticket/withdraw` 劫持；
  - 前端：`src/app/(app)/invite/page.tsx` 与 `src/app/(app)/profile/page.tsx` 增加 72h 冻结展示、一键划转至同邮箱 Weave Tok Sheet（含 6 位防钓鱼确认码）与生态明细；
  - 验收：补齐 `bridge.test.mjs` 全场景单测（双签、重放、单向阀、熔断、72h 未成熟、白名单隔离、封禁态、超时重试）+ Next 16 静态构建全绿。

### 5.2 Jianlian 发卡网（`GingLuyg1/Jianlian-shop`）—— ✅ 立即放行独立分支施工
- **工作树规范**：必须基于最新 `origin/main` 独立新建开发分支，严禁触碰旧目录或他人活跃 worktree，严禁执行生产 SQL。
- **核心要求（物理只出不进）**：
  - Forward-only Supabase Migration（`set local lock_timeout = '5s'; set local statement_timeout = '30s';`）：
    - 扩展 `balance_transactions_business_type_check` 增加 `'eco_transfer_out'` 与 `'eco_transfer_refund'`；
    - 新增 `profiles.email_changed_at timestamptz`（默认 `NULL`，不回填历史），在 `change-email` 成功时写入 `now()`；
    - 新建 `public.eco_transfer_out`（`CHECK (target_site IN ('weavetok', 'naifuair'))`、`CHECK (transfer_id ~ '^eco_jl_(nf|wt)_[a-z0-9]{20}$')`、`CHECK (amount_cents BETWEEN 100 AND 20000)`、`hub_submitted_at`）、`public.eco_transfer_otps`、`public.eco_internal_nonces`（均开 RLS、禁客户端写）；
    - 新建 `create_eco_transfer_out_atomic`、`finalize_eco_transfer_out_atomic`、`refund_eco_transfer_out_atomic`（`SECURITY DEFINER SET search_path = pg_catalog, public` + `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;` + 兼容 `sb_secret_` 的 `service_role` 鉴权）；
    - **洁净池与返佣口径（采纳方案 A）**：`paid_balance` 可转出上限严格排除 `admin_adjustment` 人工补偿 credit（`LEAST(profiles.balance, GREATEST(0, paid_credits - non_admin_debits))`）；`matured_commission` 在 `create_eco_transfer_out_atomic` 事务内自动成熟到期返佣并结算至主余额后再原子冻结扣款（不拆分单笔 `referral_commissions` 行）；
    - **严禁创建任何跨站入账表、入账 RPC、入账路由或入账 UI**。
  - API 路由：`app/api/eco-transfer/{status,send-otp,submit}/route.ts`（拒访客账号与未验证邮箱、`submit-audit` 超时不自退且支持幂等重试）与 `app/api/internal/eco-transfer/{finalize,refund}/route.ts`（Ed25519 验签 + 持久化 Nonce）；
  - 前端：`app/promotion/page.tsx` 与 `app/account/page.tsx` 增加单向转出弹窗与状态展示，补齐 `lib/i18n/dictionaries/account-promo.ts` 英文文案；
  - 验收：source-contract 守护测试锁死「无任何入账路径」、Ed25519/OTP/幂等/并发扣退真实 PG 测试、`npm run typecheck` + `npm run build` 全绿；上线前置清单注明经老板授权在生产机 Nginx 新增 `/api/internal/eco-transfer/` 与 `/internal/eco-transfer/` 精确 `404` 封堵。

### 5.3 Weave Tok 中转站（`GingLuyg1/zhongzhuan`）—— ⏸️ 待在途前端/开票清理并复核支付安全后施工
- **前置门禁**：等本机 `main` 12 个开票/手续费/钱包改动提交干净并完成一轮支付与开票安全复核后，再切独立功能分支开工。
- **核心要求**：
  - 独立新文件收敛二开差异（`model/eco_transfer.go`、`service/eco_transfer.go`、`controller/eco_transfer.go`）；
  - 实现 `normalized_email *string` 三库唯一索引、`email_verified_at`/`email_changed_at`（覆盖 `CompleteEmailBinding` 与 `ClearBinding("email")`）、72h 返佣冻结（同步约束 `POST /api/user/aff_transfer`）、正账本隔离（严禁签到/兑换码/跨站入账再次转出，跨站入账绝不写 `top_ups`/`redemptions`）；
  - `/api/user/eco-transfer/*` 登记为 `accessTokenSessionRule`（禁 PAT 调用）；`/internal/eco-transfer/*` 挂 `router/main.go` 顶层叠加内网 IP 白名单与 Ed25519 双签；
  - `deploy/docker-compose.yml` 收口 `127.0.0.1:${RELAY_PORT:-3000}:3000` 并补 `extra_hosts: ["host.docker.internal:host-gateway"]`；
  - 前端仅维护纯中英双语（`en.json`/`zh.json`），关闭 `CustomOAuthProvider`、所有第三方免验入口与每日签到；
  - 验收：本地 Docker 临时拉起 MySQL + PostgreSQL + SQLite 完成真实三库全新建库、旧库升级与双次 `AutoMigrate` 幂等测试 + `testify/require` 单测 + `GOWORK=off` 三子模块验证 + 前端构建。

### 5.4 独立审核枢纽 `xilu-eco-hub`（`GingLuyg1/project-master-control`）—— ✅ 立即由总控交付
- 源码位于 `d:\项目总控\services\xilu-eco-hub\`（零第三方依赖 Node.js ESM + Python3 `sqlite3` WAL `BEGIN IMMEDIATE`），完整实现：
  - Ed25519 验签/加签 + 持久化 Nonce 防重放；
  - 按精确站点路径调度三站（`weavetok` & `naifuair` 走 `/internal/eco-transfer/*`，`jianlian` 走 `/api/internal/eco-transfer/*`）；
  - 严格校验源站 `source_freeze_proof`，模式 A 推 `@XiluHub_AI` 审核卡片至老板 Telegram；
  - Telegram Webhook 4 重鉴权（`X-Telegram-Bot-Api-Secret-Token` 常量时间比对 + `callback_query.from.id === OWNER_TG_ID` + `chat.id === OWNER_TG_ID` + SQLite `BEGIN IMMEDIATE` 原子状态抢占）；
  - 批准后签发 `hub_approval_proof` → 调目标站 `/credit` → 调源站 `/finalize` → 原地刷新 Telegram 卡片并销毁按钮；
  - 驳回或 24h 超时巡检自动调源站 `/refund`（幂等重试直至闭环）；
  - 附带离线 Ed25519 密钥对与 256-bit Webhook Secret 生成脚本（`scripts/generate-eco-keys.mjs`）及全套自动化单测。

---

## 六、零信任防渗透与物理止损底线

1. **双签密码学隔离**：4 组独立 Ed25519 密钥对，目标站入账必验 `source_freeze_proof` + `hub_approval_proof` + 本地 `XILU_ECO_OWNER_TG_ID`。
2. **目标站独立熔断**：单笔 ≤ ¥200、滑动 1 小时 ≤ ¥200、单日 ≤ ¥500，触顶自动熔断锁死并推单向 Telegram 告警。
3. **物理周转水位封顶**：AI 中转上游与机场上游只留 1–3 天周转金（如各 ¥400–¥500），配合低余额告警手动补款。
4. **冷热钱包零私钥**：VPS 仅 Watch-only 收款，零私钥，提现全走工单 + 离线冷钱包人工打款。
5. **云端最小权限**：GitHub / Supabase / Cloudflare / Resend / Gmail / 支付商户全开 App 2FA；上游 API Key 绑东京 VPS 出口 IP 白名单与日消费上限。

---

## 七、上线凭据清单（严禁出现在聊天与 Git 中！）

部署前仅由老板本人在服务器 `.env`（`chmod 600`）填入：
- `XILU_ECO_BOT_TOKEN`：`@XiluHub_AI` Bot Token
- `XILU_ECO_OWNER_TG_ID`：老板本人 Telegram 纯数字 User ID（字符串）
- `XILU_ECO_WEBHOOK_SECRET` + 4 组 Ed25519 密钥对（在服务器用 `generate-eco-keys.mjs` 离线生成后按最小权限写入各 `.env`）

---

## 八、各项目 Agent 标准化 GitHub 交接与总控监控回报模板

各项目在 **阶段 B（PR/编码测试）**、**阶段 C（清库/Migration）**、**阶段 D（部署探活）** 完成后，须按以下模板更新各自仓库 `CURRENT_HANDOFF.md` 推送 GitHub，由总控按监控账本 8 条红线逐项核验：

```markdown
### [Xilu Eco Transfer] <项目名> 交接回报（<日期>）
- **当前阶段**：`Audit-Reviewed` | `Implemented-PR` | `Deployed-Verified`
- **协议版本**：`Spec v1.2`
- **分支 / 提交 SHA**：`<branch>` / `<sha>`（PR `#xxx`）
- **协议 v1.2 核验结果**：
  - 金额整数分 `amount_cents`、时间戳 `int64` 秒、`owner_tg_id` 字符串、base64 双签：PASS / 异议说明
  - 精确内部回调路径与 `submit-audit` 超时不自退幂等重试：PASS / 异议说明
  - 72h 返佣冻结 + 改邮箱 72h 冷却 + 持久化 6 位 OTP + 洁净资金白名单正账本：PASS / 异议说明
  - 入账隔离（不可开票 / 无二次返佣 / 不可提现 / 不可再转出）：PASS / N/A(Jianlian)
  - 单向阀门（禁入 Jianlian）与目标站独立熔断（¥200/h, ¥500/d）：PASS / 异议说明
  - Docker/Nginx 内网边界（`127.0.0.1` 收口与 `/internal/*` 精确 404）：PASS / 异议说明
- **测试与验证证据**：（粘贴真实命令与通过计数；Weave Tok 须含真三库实测与支付/开票安全复核结果）
- **登录收口与测试清库状态**：`未执行` / `已备份(<脱敏路径>)并按确认名单清理，保留管理员` / `N/A（Jianlian 严禁清库）`
- **阻塞项 / 需总控裁决事项**：无 / 具体条目
```
