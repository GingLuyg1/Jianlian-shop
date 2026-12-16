# Xilu 三站余额互通与资金绝对防御工程方案（Spec v1.1 · 协议冻结版）

> **编制日期**：2026-12-16  
> **文档性质**：跨项目统一协议契约（Wire-Level Contract）与审核施工规范  
> **权威主本**：`GingLuyg1/project-master-control` → `plans/2026-12-16-xilu-eco-balance-transfer-spec.md`  
> **三站镜像路径**：
> - Weave Tok（`GingLuyg1/zhongzhuan`）：`docs/XILU-ECO-BALANCE-TRANSFER-SPEC.md`
> - 奶芙云 NaifuAir（`GingLuyg1/naifuair-web`）：`docs/XILU-ECO-BALANCE-TRANSFER-SPEC.md`
> - Jianlian 发卡网（`GingLuyg1/Jianlian-shop`）：`docs/payments/XILU-ECO-BALANCE-TRANSFER-SPEC.md`
>
> **安全与脱敏声明**：本文不含任何真实 Bot Token、Ed25519 私钥、数据库密码、服务器公网 IP、完整钱包地址或个人私密邮箱；所有生产凭据仅在部署阶段注入服务器 `.env`（`chmod 600`），严禁出现在聊天记录、PR 描述或 Git 提交中。

---

## 0. 各项目 Agent 协作机制与总控监控约定（必读）

本方案采用 **「总控冻结协议 → 各项目独立审核 → 各项目独立实现/测试/部署 → 写标准化 GitHub 交接记录 → 总控巡检监控」** 的协作模式：

1. **先审核、后动码（Audit Gate）**：每个项目 Agent 读取本方案后，须先对照本仓真实代码做只读审计，核对协议边界、现有路由、数据库引擎、计费/权限红线；如发现任何冲突或遗漏，须先输出书面审核意见记录在各自仓库交接文档或 PR 中，**不得私自更改本文第 3 节冻结的跨站协议字段、签名算法或错误码**。
2. **禁止越界修改**：
   - 各项目 Agent **严禁**修改非本仓库代码；
   - **严禁**在未经老板针对具体目标与回滚边界明确授权前自动执行生产清库、执行生产 Supabase SQL 或自动切换生产发布；
   - **严禁**碰触 Jianlian 生产用户数据或重启 `jianlian-telegram-poller`。
3. **标准化 GitHub 交接（供总控持续监控）**：各项目在审核完成、PR 提交、生产上线三个节点，均须按 **第 8 节模板** 更新各自仓库交接记录并推送 GitHub，由项目总控（`project-master-control`）按监控账本逐项核验。

---

## 一、已拍板的核心业务与风控铁律

### 1.1 账号关联边界（不合库、不共享登录态）
- 三站继续保留各自独立用户表与会话体系（Weave Tok `users`、奶芙云 Xboard `v2_user`、Jianlian Supabase `auth.users`）。
- 唯一跨站关联锚点为 **规范化已验证邮箱**：`normalized_email = LOWER(TRIM(email))`，签名与脱敏日志统一使用 `email_sha256 = lower_hex(SHA256(normalized_email))`。
- **不做 Gmail 点号或 `+` 别名猜测归一化**：用户在目标站必须使用**完全相同的邮箱字符串**注册并完成邮箱验证。
- **严禁跨人转账**：只能本人已验证邮箱转给本人同一已验证邮箱，禁止输入他人邮箱。
- **严禁共享密码/Session/Token**：A 站账号被盗不会自动登录 B 站。
- **改绑邮箱 72h 冷静期**：任一站点修改绑定邮箱后，自动冻结该账号跨站转出权限 **72 小时**。

### 1.2 三站资金单向阀门（物理阻断利润倒挂）

| 资金流向 | 状态 | 强制规则 |
| :--- | :---: | :--- |
| `naifuair` ↔ `weavetok` | ✅ 允许（双向） | 仅限「真实充值余额 + 满 72h 已解冻返佣」；跨站入账余额禁止再次转出（防乒乓循环） |
| `jianlian` → `weavetok` / `naifuair` | ✅ 允许（单向出站） | 发卡网实充无赠送 + 3% 返佣（自带 72h 冻结），流向高毛利站点无倒挂 |
| `weavetok` / `naifuair` → `jianlian` | ❌ **永久禁止** | 源站白名单拒签 + **Jianlian 代码库与数据库物理不实现任何跨站入账接口/RPC** |

### 1.3 资金来源洁净与入账硬不变量
1. **Weave Tok 停用每日免费签到**：`checkin_setting.enabled = false`。
2. **三站返佣统一 72 小时冻结期**：新产生返佣冻结 72 小时后方可进入可划转池；冻结期内源订单退款/争议/拒付直接撤销返佣。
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

| 组件 | 归属仓库 | 监听地址与端口 | 职责定位 |
| :--- | :--- | :--- | :--- |
| **Weave Tok** (`ai-relay-new-api`) | `GingLuyg1/zhongzhuan` | Docker 宿主机映射 `127.0.0.1:3000` | 双向收发端；**Docker 内访宿主机 Hub 须配置 `extra_hosts: ["host.docker.internal:host-gateway"]`** |
| **Jianlian** (Next.js PM2) | `GingLuyg1/Jianlian-shop` | 宿主机 PM2 `127.0.0.1:3001`（云端 Supabase PG） | **严格单向出站端**；不监听/不实现任何入账接口 |
| **奶芙云 Bridge** (`naifuair-bridge`) | `GingLuyg1/naifuair-web` | 宿主机 systemd `127.0.0.1:7003` | 双向收发端（零侵入 Xboard `:7001`，经 `sqlite-helper.py` `BEGIN IMMEDIATE` 原子读写） |
| **审核枢纽** (`xilu-eco-hub`) | `GingLuyg1/project-master-control`（独立轻量 Node.js ESM + SQLite WAL，部署于 `/opt/xilu-eco-hub`） | 宿主机 systemd `127.0.0.1:7010` + Docker 宿主机网桥 IP `:7010`（UFW 仅放行回环与 Docker 内网，禁公网直连） | 承载 `@XiluHub_AI` Telegram Webhook、审批状态机、双签下发、24h 超时自动退回与对账告警 |

> **Telegram 零冲突铁律**：
> - `@XiluHub_AI` 使用全新独立 Bot Token，**严格采用 Telegram Webhook 模式**（Nginx 仅反代单一路径 `POST /api/eco-audit/telegram-webhook` → `127.0.0.1:7010/telegram/webhook`，Cloudflare WAF 仅对该精确路径 Skip）；
> - **严禁**在任何地方用 `@XiluHub_AI` 或老 Bot Token 调 `getUpdates` 干扰现有 `jianlian-telegram-poller`。

---

## 三、跨站协议冻结规范（Wire-Level Contract v1）

所有站点实现必须**逐字节遵守**本节约定，严禁自行发明字段名、单位或签名格式。

### 3.1 统一枚举与金额单位
- **站点标识 `site_id`**：严格小写枚举 `"naifuair"` | `"weavetok"` | `"jianlian"` | `"hub"`。
- **金额单位**：全协议一律使用正整数 **`amount_cents`（人民币分，`int64`，如 `4000` 表示 ¥40.00）**，**严禁在跨站 JSON 中使用浮点数**。
  - 单笔硬限制：`100 <= amount_cents <= 20000`（¥1.00 ～ ¥200.00）。
  - **Weave Tok 换算铁律**（遵循 `.agents/rules/billing.md` 与当前线上定型 `Price=1, USDExchangeRate=1, QuotaPerUnit=500000`）：
    - 使用 `decimal.NewFromInt(amountCents).Mul(decimal.NewFromFloat(common.QuotaPerUnit)).Div(decimal.NewFromInt(100))` 后经 `common.WalletQuotaFromDecimalStrict(...)` 转换（1 分 = 5,000 quota，1 元 = 500,000 quota）；
    - 若 `operation_setting.Price != 1`、`common.QuotaPerUnit <= 0` 或换算结果非正整数/溢出，必须 **fail closed 拒绝执行**。
  - **奶芙云换算**：Xboard `v2_user.balance` / `commission_balance` 原生即为整数分，1:1 精确加减。
  - **Jianlian 换算**：PostgreSQL 内严格使用 `(p_amount_cents::numeric / 100.0)` 精确 `numeric(12,2)` 计算，严禁 JS 浮点参与资金裁决。
- **全局流水号 `transfer_id`**：由源站生成，格式 `eco_<src2>_<dst2>_<20位随机base32/hex>`（如 `eco_nf_wt_9f2a8c1d4b7e6031a2c4`），全局唯一，长度 ≤ 48，正则 `/^eco_(nf|wt|jl)_(nf|wt)_[a-z0-9]{20}$/`。

### 3.2 HTTP 内部调用 Ed25519 签名规范（所有 `/internal/eco-transfer/*` 与 Hub 内部接口必检）
4 个实体（`naifuair`、`weavetok`、`jianlian`、`hub`）各自持有唯一 Ed25519 私钥，对端**仅配置公钥**（不共用对称 HMAC 密钥）。

每次内部 HTTP 请求必须携带 5 个请求头：
```http
X-Eco-Caller: <naifuair|weavetok|jianlian|hub>
X-Eco-Key-Id: <caller>-v1
X-Eco-Timestamp: <unix_seconds_utc>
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
<LOWER_HEX_SHA256_OF_RAW_REQUEST_BODY>
```
**接收方强制校验**：
1. `X-Eco-Caller` 必须在本地允许的调用方白名单内，且只能读取本地静态配置中该调用方对应的公钥；
2. `|server_now - X-Eco-Timestamp| <= 60` 秒；
3. `X-Eco-Nonce` 写入防重放缓存（Redis 或内存/SQLite，TTL ≥ 120 秒），重复即拒 `401`；
4. 使用 Ed25519 公钥验证签名，失败统一 `401 SIGNATURE_INVALID`。

### 3.3 双签入账凭证（Dual-Signature Proof，防止单点沦陷伪造入账）
为了做到即使 `xilu-eco-hub` 或单个源站被渗透，攻击者也**无法单方面给目标站加钱**，目标站 `/internal/eco-transfer/credit` 必须同时校验以下两把独立 Ed25519 签名：

1. **源站冻款凭证 `source_freeze_proof`**（由源站私钥在冻结扣款事务成功时签发）：
   - 待签明文：`v1|freeze|<transfer_id>|<source_site>|<target_site>|<email_sha256>|<amount_cents>|<frozen_at>|<expires_at>`
2. **老板审批凭证 `hub_approval_proof`**（仅当 `xilu-eco-hub` 收到经 `X-Telegram-Bot-Api-Secret-Token` 与 `from.id === OWNER_TG_ID` 双验通过的 `[✅ 批准入账]` 点击后，由 Hub 私钥签发）：
   - 待签明文：`v1|approve|<transfer_id>|<source_site>|<target_site>|<email_sha256>|<amount_cents>|<approved_at>|<owner_tg_id>`

### 3.4 内部接口清单（JSON Contract）

#### A. 各站暴露给 Hub 的内网只读/执行接口（仅限 `hub` 调用）

| 接口路径 | 适用站点 | 功能与幂等语义 |
| :--- | :--- | :--- |
| `POST /internal/eco-transfer/lookup-email` | `weavetok`、`naifuair` | 请求 `{ "email": "a@example.com" }` → 响应 `{ "exists": true, "email_verified": true, "can_receive": true, "account_masked": "a***@example.com" }`（不返回敏感信息） |
| `POST /internal/eco-transfer/credit` | `weavetok`、`naifuair`（**`jianlian` 严禁实现**） | 请求含 `{ transfer_id, source_site, target_site, email, email_sha256, amount_cents, frozen_at, expires_at, approved_at, owner_tg_id, source_freeze_proof, hub_approval_proof }` → 校验双签 + 单向阀 + 目标账号已验证 + 独立小时/日熔断器 + `UNIQUE(transfer_id)` 幂等入账并打标 `cross_site_transfer` → 响应 `{ "ok": true, "already_credited": false, "dst_ledger_id": "..." }` |
| `POST /internal/eco-transfer/finalize` | `weavetok`、`naifuair`、`jianlian` | 请求 `{ transfer_id, dst_ledger_id, completed_at }` → 源站原子更新冻结单 `pending_audit → completed`（重复调用幂等返回 `ok: true`） |
| `POST /internal/eco-transfer/refund` | `weavetok`、`naifuair`、`jianlian` | 请求 `{ transfer_id, reason: "owner_rejected"|"audit_expired"|"credit_failed", refunded_at }` → 源站原子更新 `pending_audit → rejected_refunded / expired_refunded` 并将 `amount_cents` **原路退回**源账户（重复调用绝不二次退款） |

#### B. Hub 暴露给三站的内部接口（`127.0.0.1:7010` / Docker 网桥）

| 接口路径 | 调用方 | 功能 |
| :--- | :--- | :--- |
| `POST /internal/v1/lookup-target` | 三站 | 请求 `{ source_site, target_site, email }` → Hub 校验单向阀后代查目标站 `lookup-email` 返回目标账号是否已激活 |
| `POST /internal/v1/submit-audit` | 三站 | 请求含 `{ transfer_id, source_site, target_site, email, email_sha256, amount_cents, fund_source: "paid_balance"|"matured_commission", source_account_summary: { registered_days, total_paid_cents, recent_order_summary }, frozen_at, expires_at, source_freeze_proof }` → Hub 落库 `audit_orders`（`UNIQUE(transfer_id)`）并推送 `@XiluHub_AI` 审核卡片至老板手机 |

### 3.5 客户侧上下文绑定 6 位邮箱确认码规范
- 客户发起划转前，源站先调用 Hub `/internal/v1/lookup-target` 确认目标站同邮箱账号已验证存在；
- 通过后，源站通过各自已验证域名邮箱（`Xilu@weavetok.com` / `Xilu@naifuair.com` / `Xilu@jianlian.shop`）发送 6 位 `crypto/rand` 数字验证码：
  - **上下文强绑定**：数据库记录 `(otp_id, user_id, target_site, amount_cents, code_sha256, expires_at, attempts)`；
  - **邮件正文必含明文防钓鱼提示**：「您正在将 **¥XX.XX** 从 **[源站]** 划转至本人同邮箱 **[目标站]** 账号，一次性确认码：**XXXXXX**（5 分钟内有效）。如非本人操作，切勿向任何人泄露此码并立即修改登录密码。」
  - **限流与防爆破**：TTL = 300s，最多错 5 次即作废，同账号 60s 冷却、每小时最多 5 封。

### 3.6 统一错误码（全站对齐，便于前端 i18n 与监控告警）
`ONE_WAY_VALVE_BLOCKED` | `EMAIL_NOT_VERIFIED` | `EMAIL_CHANGE_COOLDOWN` | `TARGET_ACCOUNT_NOT_FOUND` | `INSUFFICIENT_MATURED_FUNDS` | `AMOUNT_OUT_OF_RANGE` | `OTP_RATE_LIMITED` | `OTP_INVALID_OR_EXPIRED` | `DUPLICATE_TRANSFER_ID` | `CIRCUIT_BREAKER_TRIPPED` | `DUAL_SIGNATURE_INVALID` | `SIGNATURE_INVALID`

---

## 四、第 0 阶段：登录收口与测试账号安全清零 Runbook

> [!CAUTION]
> **铁律**：
> 1. **绝对禁止清理 Jianlian 发卡网（`qvbovrvybirscaurwuov`）的任何用户、订单、余额或业务数据**。
> 2. **Weave Tok 与奶芙云测试清库**必须在生产部署前、先做完整热备份、只读核对管理员 ID、再在老板明确授权下受控执行，且**必须保留管理员账号与全部系统/套餐/通道配置**。

### 4.1 Weave Tok 收口与测试清库清单（`GingLuyg1/zhongzhuan`）
1. **登录与注册收口（由 Weave Tok Agent 审核并落代码/配置）**：
   - 关闭非邮箱验证码注册与免验第三方注册（关闭 GitHub / Google OIDC / Discord / LinuxDO / WeChat / Telegram 注册登录入口，只保留邮箱验证码注册 + 邮箱密码/邮箱验证码登录）；
   - `users` 表新增 `email_verified_at`（`bigint`，默认 0）与 `email_changed_at`（`bigint`，默认 0），对非空规范化邮箱加唯一约束（SQLite / MySQL / PostgreSQL 三库兼容，需连续两次 `AutoMigrate` 幂等实测）；
   - 关闭每日签到（`checkin_setting.enabled = false`）。
2. **测试数据安全清理（部署阶段受控执行，先备份后清理）**：
   - 备份：`pg_dump` 导出整库至 `/var/backups/weavetok/pre-eco-clean-YYYYMMDD.sql.gz` 并核验文件非空；
   - 只读确认：`SELECT id, username, email, role FROM users ORDER BY id;` 确认保留 `role = 100` 的 root 管理员；
   - 清理范围：仅清理 `role < 100` 的测试用户及其关联测试 `tokens` / `top_ups` / `logs` / `redemptions` / `invoices` / `invoice_order_locks`；**严禁触碰 `options`、`channels`、`abilities` 等配置表**；并将 root 管理员 `email_verified_at` 置为当前时间戳。

### 4.2 奶芙云收口与测试清库清单（`GingLuyg1/naifuair-web`）
1. **登录与返佣收口（由奶芙云 Agent 审核并落在 Bridge + 前端）**：
   - 保持现有「邮箱 OTP + Google OAuth」已验证邮箱体系，在 Bridge 增加改邮箱 72h 跨站冷静期记录；
   - 在 Bridge 增加 **72 小时返佣冻结账本**（拦截 Xboard 实时转佣，只允许满 72h 且源订单未退款/未取消的成熟返佣转余额或跨站转出）。
2. **测试数据安全清理（部署阶段受控执行，先备份后清理）**：
   - 备份：对 `/www/airport/panel/.docker/.data/database.sqlite` 与 `/www/airport/bridge/data/bridge.sqlite` 执行 SQLite `.backup` 热备；
   - 只读确认：`SELECT id, email, is_admin FROM v2_user WHERE is_admin = 1;`；
   - 清理范围：仅清理 `is_admin = 0` 的测试用户及其测试订单 `v2_order`、测试邀请/返佣 `v2_invite_code` / `v2_commission_log`、测试工单 `v2_ticket` / `v2_ticket_message`，同步清理 `bridge.sqlite` 对应测试用户的 `user_upstream_map` / `fulfillment_log`；**严禁触碰 `v2_plan`、`v2_payment`、`v2_coupon`、`plan_mapping` 与站点设置**。

---

## 五、分项目具体改造任务单（供各项目 Agent 逐项审核与施工）

### 5.1 Weave Tok 中转站（`GingLuyg1/zhongzhuan`）
- **后端（Go 1.26，最小化上游 `new-api` 冲突，独立新文件优先）**：
  - `model/eco_transfer.go`：三库兼容表 `eco_transfers`（含 `uniqueIndex` on `transfer_id`、`direction`、`status`、`amount_cents`、`quota_delta`）、`eco_aff_freezes`（72h 返佣冻结表）、`eco_email_otps`；使用 `lockForUpdate(tx)`、`common.Marshal`、`common.WalletQuotaFromDecimalStrict`；
  - `service/eco_transfer.go`：Ed25519 请求验签/加签、双签核验、目标站独立熔断器（默认单笔 ≤ ¥200、单小时 ≤ ¥200、单日 ≤ ¥500，Redis + DB 兜底）、跨站入账事务（直接原子加 `users.quota` + 写 `logs` 标记 `source=cross_site_transfer`，**严禁写 `top_ups`/`redemptions`**，物理隔离 8% 开票池与二次返佣）；
  - `controller/eco_transfer.go` & `router/api-router.go`：用户端接口（`/api/user/eco-transfer/{status,send-otp,submit,history}`）与内网接口（`/internal/eco-transfer/{lookup-email,credit,finalize,refund}`，Nginx 禁止公网访问 `/internal/*`）；
  - `deploy/docker-compose.yml`：为 `new-api` 增加 `extra_hosts: ["host.docker.internal:host-gateway"]` 与跨站环境变量透传；
  - 遵循 `AGENTS.md`：必须跑真三库（SQLite / MySQL / PostgreSQL）全新建库 + 旧库升级 + 双次 `AutoMigrate` 幂等测试 + `testify/require` 单测 + `GOWORK=off` 子模块验证。
- **前端（React 19，遵循 `web/AGENTS.md` 组件复用与 `i18n-translate` 7 语言规范）**：
  - `web/src/features/affiliate/index.tsx` 与 `web/src/features/wallet/index.tsx` 增加「72h 冻结/可划转明细」与「一键划转至同邮箱奶芙云」弹窗（含 6 位邮箱验证码步骤与审核状态实时展示）；
  - 关闭前端无邮箱注册与第三方免验登录展示，停用每日签到入口。

### 5.2 奶芙云 NaifuAir（`GingLuyg1/naifuair-web`）
- **后端（零侵入 Xboard，全落在 `bridge/`）**：
  - `bridge.sqlite` 新增表：`eco_commission_freeze`、`eco_transfer_out`、`eco_transfer_in`（`UNIQUE(transfer_id)`）、`eco_email_otps`、`eco_user_security`；
  - `bridge/src/sqlite-helper.py`：使用 `BEGIN IMMEDIATE` 实现原子冻扣（校验实充余额 + 72h 成熟返佣，扣除不可再次转出标记余额）、原子退回、原子跨站入账（写 `v2_user.balance` + 在 `bridge.sqlite` 记录 `non_transferable_cents` 防回转）；
  - `bridge/src/eco-transfer.mjs` & `bridge/src/index.mjs`：Ed25519 加签/验签、双签入账校验、目标站独立熔断器（单笔 ≤ ¥200、单小时 ≤ ¥200、单日 ≤ ¥500）、用户路由（`/api/v1/user/eco-transfer/*`）与仅回环内网路由（`/internal/eco-transfer/*`）；
  - `bridge/deploy/nginx-bridge.conf.example`：补齐 `/api/v1/user/eco-transfer/*` 劫持至 `:7003`，**严禁暴露 `/internal/*` 至公网**；
  - 补全 `bridge.test.mjs` 单元测试（双签伪造拦截、重放拦截、单向阀拦截、熔断拦截、72h 未成熟拦截、原子退回）。
- **前端（Next.js 16 静态导出 + 0ms SPA）**：
  - `src/app/(app)/invite/page.tsx` 返佣钱包卡片新增「72h 冻结中 / 已解冻可划转」拆解与「一键划转至同邮箱 Weave Tok」Sheet（含 6 位确认码确认）；
  - `src/app/(app)/profile/page.tsx` 余额区展示「生态划入明细与审核进度」。

### 5.3 Jianlian 发卡网（`GingLuyg1/Jianlian-shop`）
- **严守单向只出不进与生产库安全边界**：
  - 必须基于 `origin/main` 新建干净工作树开发（严禁修改过时的 `d:\Jianlian-shop` 目录或干扰他人正在使用的 worktree）；
  - 新增 forward-only Supabase Migration（`lock_timeout` + `statement_timeout` + `SECURITY DEFINER` + 固定 `search_path` + 最小化 ACL，**不自动执行生产库**）：
    - `public.eco_transfer_out`（`transfer_id` 唯一索引、`user_id`、`target_site CHECK (target_site IN ('weavetok', 'naifuair'))`、`amount_cents CHECK (amount_cents BETWEEN 100 AND 20000)`、`status`、`source_freeze_proof`）；
    - `public.create_eco_transfer_out_atomic(...)`（通过 `balance_transactions` 原子扣款，严格校验仅限实充余额 + 已过 72h 成熟返佣）；
    - `public.finalize_eco_transfer_out_atomic(...)` 与 `public.refund_eco_transfer_out_atomic(...)`（严格幂等）；
    - **严禁创建任何跨站入账表或入账 RPC**。
  - 服务端 API：`app/api/eco-transfer/{status,send-otp,submit}/route.ts`（强制服务端登录态 + `email_confirmed_at IS NOT NULL` + 邮箱 OTP 校验）与 `app/api/internal/eco-transfer/{finalize,refund}/route.ts`（Ed25519 验签，仅允许 `hub` 调用）；
  - 前端 UI：`app/promotion/page.tsx` 与 `app/account/page.tsx` 增加「单向转出至同邮箱 Weave Tok / 奶芙云」弹窗；**不提供任何跨站入账 UI**；
  - 自动化测试：覆盖单向阀、并发扣款/退回幂等、Ed25519 验签、邮箱未验证拒绝、OTP 过期/错 5 次作废、source-contract 检查无入账路径，跑全量 `typecheck` + targeted/real-DB 测试 + `npm run build`。

### 5.4 独立审核枢纽 `xilu-eco-hub`（`GingLuyg1/project-master-control`）
- 负责承载 `@XiluHub_AI` Telegram Webhook（`X-Telegram-Bot-Api-Secret-Token` + `callback_query.from.id === OWNER_TG_ID` 强校验）、持久化审批单状态机、签发 `hub_approval_proof`、调度目标站 `/credit` 与源站 `/finalize` / `/refund`、24 小时超时自动退回巡检、以及每小时对账摘要推送。
- 待三站 Agent 完成第 0 轮协议审核确认无异议后，由总控统一交付 `services/xilu-eco-hub/` 实现与自动化单测。

---

## 六、零信任防渗透与物理止损底线（全生态共同核查）

1. **密码学隔离**：4 组独立 Ed25519 密钥对，目标站入账必须双签（`source_freeze_proof` + `hub_approval_proof`）。
2. **目标站独立熔断**：单笔 ≤ ¥200、单小时 ≤ ¥200、单日总跨站入账 ≤ ¥500，触顶自动锁死跨站接收并推送 Telegram 紧急告警。
3. **物理周转水位封顶**：AI 中转上游与机场上游仅留 1–3 天周转金（如各 ¥400–¥500），配合低余额 TG 告警手动补款。
4. **冷热钱包零私钥**：VPS 全程 Watch-only 收款，无任何转账私钥；提现全走工单 + 离线冷钱包人工打款。
5. **云端最小权限**：GitHub / Supabase / Cloudflare / Resend / Gmail / 支付商户全开 App 2FA；上游 API Key 绑定东京 VPS 出口 IP 白名单与日消费硬上限。

---

## 七、上线凭据清单（严禁出现在聊天与 Git 中！）

部署到生产服务器前，仅由老板本人在服务器 `.env`（`chmod 600`）填入：
- `XILU_ECO_BOT_TOKEN`：`@XiluHub_AI` Bot Token
- `XILU_ECO_OWNER_TG_ID`：老板本人 Telegram 纯数字 User ID
- `XILU_ECO_WEBHOOK_SECRET`：256-bit 随机 Webhook Secret Token（离线脚本生成）
- 4 组 Ed25519 密钥对（私钥仅留各自服务 `.env`，公钥按最小权限分发至对端）

---

## 八、各项目 Agent 标准化 GitHub 交接与总控监控回报模板（必按此格式落库）

各项目 Agent 在 **阶段 A（方案审核）** 与 **阶段 B（实现与部署验收）** 完成后，必须将以下结构化记录写入本仓库 `CURRENT_HANDOFF.md`（或对应 PR 描述并合并后同步至 `CURRENT_HANDOFF.md`），推送到 GitHub，以便总控自动巡检监控：

```markdown
### [Xilu Eco Transfer] <项目名> 交接回报（<日期>）
- **当前阶段**：`Audit-Reviewed` | `Implemented-PR` | `Deployed-Verified`
- **分支 / 提交 SHA**：`<branch>` / `<sha>`（PR `#xxx`）
- **协议 v1.1 核验结果**：
  - 金额整数分 `amount_cents` 与换算公式：PASS / 异议说明
  - Ed25519 规范串与双签（或单向出站）核验：PASS / 异议说明
  - 72h 返佣冻结 + 改邮箱 72h 冷却 + 上下文绑定 6 位 OTP：PASS / 异议说明
  - 入账隔离（不可开票 / 无二次返佣 / 不可提现 / 不可再转出）：PASS / N/A(Jianlian)
  - 单向阀门（禁入 Jianlian）与目标站独立熔断（¥200/h, ¥500/d）：PASS / 异议说明
  - Docker/Nginx 内网边界（`/internal/*` 禁公网访问）：PASS / 异议说明
- **测试与验证证据**：（粘贴真实命令与通过计数；若需真实三库/Supabase 实测须附版本与结果）
- **登录收口与测试清库状态**：`未执行` / `已备份(<备份路径，脱敏>)并清理 N 个测试号，保留管理员 ID=X` / `N/A（Jianlian 严禁清库）`
- **阻塞项 / 需总控裁决的协议变更建议**：无 / 具体条目
```
