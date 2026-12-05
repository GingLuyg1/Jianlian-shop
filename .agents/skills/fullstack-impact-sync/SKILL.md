---
name: fullstack-impact-sync
description: >-
  Full-stack cross-layer impact checklist for Jianlian Shop. Activate whenever adding
  features, modifying APIs, changing Supabase tables/columns, or editing order, payment,
  recharge, or upstream supplier logic so storefront, admin, relay, and ops scripts stay in sync.
---

# Full-Stack Impact Sync Checklist

Whenever you add a feature, change an API contract, alter a database column/status, or modify order / payment / recharge / supplier / Telegram Bot logic, you MUST inspect `ARCHITECTURE.md` first and enforce the **「A → 桥梁（Bridge）→ B 全链路对齐铁律」** across all 7 layers below.

## Mandatory Pre-Edit Gate: A → 桥梁（Bridge）→ B 映射表

Before editing ANY code that changes a data schema, status enum, API response shape, or core business rule (**A**), you MUST globally search all references and write out a 3-column **《A → 桥梁 → B 映射表》**:

| 源头（A） | 中间桥梁（Bridge） | 下游消费端（B） |
| :--- | :--- | :--- |
| 被修改的表字段 / 接口契约 / 状态枚举 / 业务规则 | 所有转换器、校验器、重导出、SQL 映射、TypeScript 类型与伴生 `.d.mts` 声明、`infra/payment-callback-relay/` 中继适配函数 | 所有读取该数据的用户前台（`app/` `components/` `hooks/`）、管理后台（`app/admin/` `app/api/admin/`）、`scripts/ops/` 运维脚本与 `tests/` 契约测试 |

**桥梁对齐硬铁律：**
1. **严禁平行双桥**：绝不允许保留两套口径不一致的转换函数、状态映射或页面副本；修改源头 A 时必须同步收敛或更新所有桥梁。
2. **禁止隐式弱类型逃避**：更新桥梁或伴生 `.d.mts` 时，**严禁使用 `any`、`as unknown as any` 或放宽 `.d.mts` 签名来掩盖类型不匹配**；必须先收紧桥梁类型，让 `tsc --noEmit` 暴露出所有受影响的 B 端调用点并逐一同步修复。

## Mandatory 7-Layer Linkage Check

1. **Supabase Schema & TypeScript Definitions (incl. companion `.d.mts`)**
   - Check `supabase/migrations/` (never assume disk files are executed on prod; never run `supabase db push`).
   - Check `lib/**/*.ts` types and every companion `*.d.mts` next to modified `.mjs` modules.
   - Respect `order_deliveries` column-level ACL (`delivery_note` is `service_role`-only).

2. **Customer Storefront Pages**
   - `app/checkout/page.tsx` (order creation, coupons, balance/channel selection)
   - `app/payment/page.tsx` (CNY gateway + USDT BEP20/TRC20 order & recharge cashier)
   - `app/account/orders/page.tsx`, `app/account/orders/[orderNo]/page.tsx`, `app/order-success/page.tsx`, `app/products/*`

3. **Admin Console Pages & APIs**
   - `app/admin/page.tsx` (dashboard KPIs, series, attention queues — remember `invalidateDashboardSummaryCache()`)
   - `app/admin/orders/page.tsx`, `app/admin/products/page.tsx`, `app/admin/categories/page.tsx`, `app/admin/payments/page.tsx`, `app/admin/recharges/page.tsx`, `app/admin/refunds/page.tsx`, `app/admin/finance/page.tsx`, `app/admin/suppliers/page.tsx`, `app/admin/users/*`
   - Corresponding handlers under `app/api/admin/**` (never leak `guest_*@guest.jianlian.shop`).

4. **Payment & Upstream Supplier Modules**
   - `lib/payments/*` (`payment-callback-service.ts`, `payment-session-service.ts`, `bep20-chain-service.ts`, `trc20-chain-service.ts`, `providers/*`)
   - `lib/providers/*` (`core/`, `daju/`, `didipifa/`, `kuajingzy/`, `xingxuan/`, `bitrefill/`)

5. **Payment Callback Relay Service**
   - `infra/payment-callback-relay/src/relay.mjs` and `src/server.mjs` (check callback paths, signature/query forwarding, retry & timeout rules whenever payment callback contracts change).

6. **Ops, Stock-Sync & Reconciliation Scripts**
   - `scripts/ops/snpay-reconciliation-watcher.mjs`, `liuhaoyi-*-recharge-watcher.mjs` / `*-recovery.mjs`
   - `scripts/ops/supplier-reconciliation-worker.mjs`, `sync-didipifa-stock-snapshots.mjs`, `sync-kuajingzy-stock-snapshots.mjs`
   - `scripts/ops/recharge-order-scan-monitor*.mjs`, `bep20-underpayment-*.mjs`

7. **Telegram Bot Control Center, Settings Bridge, Scheduled Jobs & VPS Poller**
   - **Settings A → Bridge → B**: Any new Bot/AI/Moderation/Daily-Report/Monitor switch MUST be registered in `lib/settings/types.ts` (`group: "security"`, `isPublic: false`, never in `PublicSiteSettings`), validated in `lib/settings/server.ts`, consumed by `lib/notifications/telegram-{core,ai-core,group-mod-core,webhook-core}.{mjs,d.mts}` & `lib/notifications/telegram-{ai,bot-ops,ops-monitor,group-mod,}.ts`, and exposed in BOTH `components/admin/settings/AdminTelegramSettings.tsx` AND the TG mobile inline panel (`⚙️ 功能开关`).
   - **Routes & Poller**: `app/api/webhooks/telegram/route.ts` (served via VPS PM2 `jianlian-telegram-poller` -> `127.0.0.1:3001` to avoid Cloudflare 403) and `app/api/internal/telegram/scheduled/route.ts` (`INTERNAL_JOB_SECRET` `timingSafeEqual` daily report + silent anomaly patrol).
   - **Financial & AI Security Invariants**:
     - Telegram Bot / AI may diagnose anomalies and offer a human-approved `🔄 重试自动发货` flow, which MUST require **60s single-use two-step confirmation**, hold an **in-flight concurrency lock**, respect `AUTO_DELIVERY_EMERGENCY_PAUSE`, re-verify `payment_status === "paid"`, `refunded_amount === 0`, zero active `refund_requests`, zero in-flight/uncertain `supplier_purchase_orders`, enforce `TELEGRAM_RETRY_MAX_CNY`, clear `payment_sessions.last_error`, invalidate dashboard cache, and write `admin_audit_logs` (`retry_digital_delivery`).
     - Group AI MUST enforce **3-layer Anti-Jailbreak**: (1) pre-LLM `detectPromptInjection`, (2) `<customer_message>` prompt sandboxing, and (3) post-LLM `sanitizeGroupAiReply` output guard blocking non-official links/handles, crypto addresses, and secret/prompt leaks. NEVER leak `guest_*@guest.jianlian.shop`, `delivery_note`, `delivery_content`, `cost_price`, or raw secrets.

## Hard Prohibitions & Closure Gate

- **No bypass duplicates**: Strictly forbid creating `-new`, `-v2`, `-copy`, or parallel shadow files to bypass existing logic — refactor or fix in place.
- **Ignore `docs/` by default**: Do not scan `docs/` during code search unless explicitly asked.
- **Mandatory verification before finishing**:
  1. Run `node .\node_modules\typescript\bin\tsc --noEmit` (must be 0 errors).
  2. Run all relevant `tests/**/*.test.mjs` cases (must be 100% pass).
- **Mandatory final report section**: Always end your response with a concise **「联动检查清单」** listing every layer/file you checked and whether it required changes.
