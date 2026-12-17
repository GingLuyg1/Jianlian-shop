项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# BEP20 后续自动结算 Migration 只读代码与数据库依赖审计报告（2026-12-17）

> - **审计性质**：严格只读审计（**未执行任何 BEP20 写 SQL、未修改任何 2026-07 BEP20 冻结文件或函数、未开启自动结算**）。
> - **目标正式库**：Supabase `Jianlian-shop`（Project ref：`qvbovrvybirscaurwuov`，分支 `main / PRODUCTION`），审计采集时间：2026-12-17 22:24 (Asia/Shanghai)。
> - **脱敏声明**：仅采集 schema 元数据、ACL 权限矩阵与无 PII 聚合计数，不含 TxHash、钱包地址、密钥或客户隐私。

---

## 一、正式库只读核验实证结果（`Jianlian-shop` / `qvbovrvybirscaurwuov`）

### 1.1 表与列依赖状态（11/11 核心表就位）
- **核心表存在性**：`account_recharges`、`balance_transactions`、`bep20_overpayment_dispositions`、`bep20_underpayment_dispositions`、`chain_payment_sessions`、`chain_transaction_claims`、`chain_transactions`、`orders`、`payment_sessions`、`profiles`、`site_settings` 全部存在（`table_count = 11`）。
- **关键列核验**：
  - `profiles.balance`：`numeric(12,2)`（满足 `20260727_bep20_automatic_overpayment_settlement.sql` 与只读审计脚本 `01_required_columns` 精确基线要求）；
  - `bep20_overpayment_dispositions.settlement_source`：已存在（`1`）；
  - `chain_payment_sessions.confirmed_at`：已存在（`1`）；
  - `account_recharges.transaction_reference`：已存在（`1`）；
  - `bep20_underpayment_dispositions`：已存在（`1`）。

### 1.2 业务安全基线计数与配置状态
- `chain_payment_sessions` 总数：`26`（当前 `overpaid = 0`、`underpaid = 0` — 无积压待结算异常单）；
- `bep20_overpayment_dispositions` 历史记录：`2`；
- `site_settings` 风险阈值配置：`max_auto_overpayment_usdt = {"value": 10}`、`max_auto_overpayment_ratio = {"value": 1.0}`。
- **当前运行策略**：欠额与异常链上订单自动结算继续保持 **Disabled**，沿用后台超级管理员人工复核 + `bep20-underpayment-dry-run-monitor` 只读巡检。

### 1.3 21 个链上函数 ACL 与 `sb_secret_` 兼容性矩阵（核心审计发现）

| 归属域 | 函数数量 | `SECURITY DEFINER` | `anon` / `authenticated` 可执行 | `service_role` 可执行 | `search_path` | 含 `current_setting('role', true)`（`sb_secret_` 兼容） |
| :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| **2026-08 / 11 非冻结域（充值 V2/V3 + TRC20，已由 Batch 2 `20261217180000` 升级）** | 6 | 6/6 (`true`) | `false` / `false` | `true` | `pg_catalog, public` | **6/6 (`true`)** |
| **2026-07 冻结域（BEP20 Phase 1 / 超额 / 欠额 RPC & 触发器）** | 12 | 12/12 (`true`) | `false` / `false` | 11 业务 RPC `true`；1 保护触发器 `false` | `public` | **0/12 (`false`) — 【关键阻断项】** |
| **其他触发器函数**（`enforce_bep20_txhash_business_uniqueness`、`guard_order_bep20_transaction_usage`、`set_chain_payment_updated_at`） | 3 | 2 `true` / 1 `false` | 仅 `set_chain_payment_updated_at`（非 DEFINER 触发器） | 2 `true` / 1 `false` | `pg_catalog, public` | N/A（触发器不依赖 JWT role） |

#### 12 个冻结域函数明细（均为 `has_sb_secret_session_role = false` & `search_path=public`）
1. `begin_bep20_payment_completion(uuid, boolean)`
2. `claim_bep20_chain_transaction(...)`
3. `configure_bep20_automatic_overpayment_limits(numeric, numeric, uuid, text)`
4. `credit_bep20_overpayment_to_wallet(uuid, text, text, uuid)`
5. `decide_bep20_manual_review(uuid, uuid, text, text)`
6. `finish_bep20_payment_completion(uuid, uuid, text, text, uuid)`
7. `list_expirable_bep20_underpayments(integer)`
8. `prepare_bep20_payment_completion(uuid, text, numeric, numeric, boolean, uuid)`
9. `protect_bep20_overpayment_risk_settings()`（触发器）
10. `settle_bep20_automatic_overpayment(uuid, text, integer, text)`
11. `settle_bep20_underpayment_to_wallet(uuid, integer, text, text, text, uuid, boolean)`
12. `sync_bep20_chain_order_payment()`（触发器）

---

## 二、代码与跨系统耦合依赖分析

1. **【P0 · 启用前硬阻断】Supabase `sb_secret_` 密钥兼容性缺口**：
   - 生产现已使用新版 `sb_secret_`（`SUPABASE_SECRET_KEY`），在该模式下 PostgREST 设置的是 PostgreSQL 会话角色 `current_setting('role', true) = 'service_role'`，而不一定注入 `request.jwt.claim.role`。
   - 上述 12 个 2026-07 冻结域 BEP20 函数（含 `settle_bep20_automatic_overpayment`、`settle_bep20_underpayment_to_wallet`、`prepare_bep20_payment_completion`、`finish_bep20_payment_completion` 等）目前均未包含三源 `sb_secret_` 判定，且 `search_path` 仅为 `public`（缺 `pg_catalog` 前置）。
   - **结论**：在未来任何时刻如计划开启 BEP20 自动结算（或彻底废弃 legacy JWT `service_role` key），**必须**单独立项解冻并编写 forward-only 兼容迁移（经隔离 PG17 双次幂等 + 真实并发验证 + 老板明确授权），严禁在未补齐 `sb_secret_` 兼容前直接开启自动结算。
2. **【P1 · 跨站余额互通洁净池耦合】**：
   - Xilu 三站余额互通（Spec v1.2）的 `paid_balance` 白名单包含 `business_type = 'system'`（即链上实付结算/欠额超额入账）。若未来启用 BEP20 自动结算，须与总控确认自动入账流水仍满足实付洁净资金口径、不可被低确认数或重组交易套利转出至 `weavetok`/`naifuair`。
3. **【安全边界确认 PASS】**：
   - 全部 20 个业务/安全触发器函数均已 `REVOKE` `anon`/`authenticated` 执行权，无客户端提权暴露；
   - `confirmed_at` 与 `chain_transactions.block_timestamp` 语义隔离、`bep20-chain-logic.mjs` 金额分类晚于区块时间/截止时间/确认数校验等 Hotfix 契约均完整保持。

---

## 三、审计结论与放行条件

- **当前决策**：**保持 BEP20 自动结算关闭（Disabled），继续走超级管理员后台人工复核**；本次审计 **不执行** 任何数据库变更。
- **未来如业务确需开启自动结算，必须依次满足 4 项前置门禁**：
  1. 针对上述 12 个 2026-07 冻结函数单独发起解冻评审与 forward-only `sb_secret_` + `search_path = pg_catalog, public` 升级迁移，并通过本地便携 PG17 并发与权限实测；
  2. 在测试项目 `Jianlian-shop-test`（`czuoivbfxzachiobdohw`）验证 `bep20-underpayment-dry-run-monitor` 与超额/欠额自动结算端到端演练；
  3. 与 Xilu 三站余额互通核对 `business_type = 'system'` 入账冷却/风控联动；
  4. 经老板针对具体 Migration 文件与正式项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）单独明确授权后方可分步执行。
