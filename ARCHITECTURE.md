# Jianlian Shop 全局架构与关联地图

> 生产代码约 16.5 万行（Next.js 15.5 + React 18 + Supabase + PM2/Nginx/Cloudflare）。
> **修改任何功能前先查本表直接跳转目标文件；检索代码时默认忽略 `docs/`。**

## 1. 核心数据表 × API × 前后台 × 回调与运维映射

| 业务域 / 核心表 | 读写 API (`app/api/`) | 核心服务 (`lib/`) | 前台 & 后台页面 | 回调中继 & 运维 (`infra/` `scripts/ops/`) |
| :--- | :--- | :--- | :--- | :--- |
| **订单与履约**<br>`orders`, `order_items`, `order_deliveries`, `digital_delivery_secrets` | `orders`, `orders/[orderNo]`, `order-query`, `admin/orders`, `admin/orders/[orderId]` (+`deliver`/`relations`) | `orders/order-queries.ts`, `delivery-attention.ts`, `refund-closure.ts`, `delivery/delivery-service.ts`, `reports/order-revenue-metrics.{mjs,d.mts,ts}` | 前台：`checkout`, `products/[id]`, `payment`, `order-success`, `account/orders*`<br>后台：`admin/orders`, `admin/page`, `admin/finance`, `admin/reports`, `admin/agents` | `scripts/ops/supplier-reconciliation-worker.mjs`, `recharge-order-scan-monitor*.mjs` |
| **商品与库存**<br>`categories`, `products`, `product_skus`, `digital_inventory` | `catalog/products`, `products/[id]`, `v1/products*`, `admin/catalog/categories`, `admin/products*`, `admin/inventory*` | `supabase/public-catalog.ts`, `products/detail-matchers.ts`, `admin-catalog-operations.mjs`, `delivery/local-stock-priority.mjs` | 前台：`/`, `products/all`, `products/[id]`, `SupabaseMallContent`<br>后台：`admin/products`, `admin/categories`, `admin/inventory` | `scripts/ops/sync-didipifa-stock-snapshots.mjs`, `sync-kuajingzy-stock-snapshots.mjs` |
| **支付、充值与余额**<br>`payment_sessions`, `order_payments`, `chain_payment_sessions`, `account_recharges`, `balance_transactions` | `payments/{create,close,status}`, `payments/callback/[channel]`, `payments/{bep20,trc20}/{session,verify}`, `recharges*`, `internal/recharges/{bep20,trc20}/scan`, `admin/{payments,recharges,finance}*` | `payments/payment-{session,callback}-service.ts`, `{bep20,trc20}-chain-service.ts`, `recharges/{bep20,trc20}-recharge-scanner.ts`, `admin/finance-cost.ts` | 前台：`payment`, `products/account-recharge`<br>后台：`admin/payments`, `admin/recharges`, `admin/finance`, `admin/balance-ledger` | `infra/payment-callback-relay/src/{server,relay}.mjs`（支持 `wechat`/`alipay`/`alipay_invoice`）, `scripts/ops/snpay-reconciliation-watcher.mjs`, `liuhaoyi-*-recharge-*.mjs`, `bep20-underpayment-*.mjs`, `recharge-order-scan-monitor*.mjs` |
| **上游供应商**<br>`supplier_bindings`, `supplier_purchase_orders`, `supplier_stock_snapshots` | `admin/suppliers*`, `admin/suppliers/{didipifa,xingxuan}/bindings/[productId]`, `webhooks/bitrefill`, `admin/orders/[orderId]` (`reconcile_daju_order`) | `providers/core/*`, `providers/{daju,didipifa,kuajingzy,xingxuan,bitrefill}/*` | 前台：由 `delivery-service.ts` 自动履约<br>后台：`admin/suppliers` | `scripts/ops/supplier-reconciliation-worker.mjs`, `sync-{didipifa,kuajingzy,xingxuan}-stock-snapshots.mjs` |
| **用户、风控与代理**<br>`profiles`, `refund_requests`, `risk_events`, `tickets`, `agent_api_keys` | `account/*`, `refunds`, `tickets`, `v1/*`, `admin/{users,refunds,risk,tickets,agents}*` | `auth/{require-admin,agent-v1-auth}.ts`, `admin/guest-email.ts`, `risk/risk-service.ts`, `security/{rate-limit,auto-delivery-circuit-breaker}.ts` | 前台：`account/*`, `faq`, `promotion`<br>后台：`admin/{users,refunds,risk,tickets,agents}` | `scripts/cleanup-orphan-guests.mjs`, `scripts/ops/publish-operations-worker-status.mjs` |
| **Telegram 机器人与控制中心**<br>`site_settings` (`telegram_*`, `is_public=false`) | `admin/settings`, `admin/notifications/telegram-test`, `webhooks/telegram`, `internal/telegram/scheduled`（触发点：`orders`, `tickets`, `admin/announcements`, `admin/orders/[orderId]/refund`, `admin/refunds/[refundId]`） | `notifications/telegram.ts`, `notifications/telegram-{core,webhook-core,ai-core,group-mod-core}.{mjs,d.mts}`, `notifications/telegram-{ai,ai-log,group-mod,bot-ops,ops-monitor}.ts`, `settings/{types,server}.ts` | 后台：`admin/settings`（自助控制中心 + 知识库 + 0 消耗固定词回复 + 定时日报 + 只读异常巡检）；TG 私聊 8 键常驻中文菜单 + 手机端一键开关 + 只读查单 + 私人 AI 助理；客户交流群入群验证、防外链广告、0 消耗关键词回复、三道防破甲与模型身份保密豆包式 AI 客服 | `infra/telegram-bot/src/{server,bot,ai-chat}.mjs` + VPS `jianlian-telegram-poller` PM2 守护 + VPS 分钟级定时巡检/日报 cron |

## 2. 高危红线（必守）

1. **列级 ACL**：`order_deliveries.delivery_note` 仅 `service_role` 可读；用户端用 `userOrderSelect`，后台必须先 `getServerAdminContext()` 再用 `getSupabaseServiceRoleClient()`。
2. **游客脱敏**：禁止暴露 `guest_*@guest.jianlian.shop`，统一经 `lib/admin/guest-email.ts` 解析真实邮箱。
3. **契约与单测**：`tests/**/*.test.mjs` 含源码正则契约测试，拆大文件前先搜 `tests/`；`payment-callback-service.ts` 勿随意新增 `@/lib/security/*` 顶层导入。
4. **干净发布**：线上严禁原地覆盖 `.next`，必须走 `scripts/production-release.sh` 并校验 `/api/health` 与首页静态资源 `200`。

## 3. 已完成拆分的模块索引

- **旗舰首页（E 版定版）、移动端商城与全站液态玻璃壳层 (`app/page.tsx` — 纯数据编排)**
  - 旗舰首页 5 幕主体、双段 Sticky 剧场（含通信左卡右文镜像段）与全球接码连续同步引擎：`components/home/FlagshipHomeExperience.tsx`、`FlagshipHomeExperience.module.css`
  - 首屏 E 版（3D 弧面立体轮盘 + 2×2 铭牌）定版组件：`components/home/FlagshipHeroVariants.tsx`
  - 移动端重构模块：`components/products/AllProductsContent.tsx`（一行一卡 + 2×2 布局）、`components/temp-phone/TempPhoneWorkspaceClient.tsx` + `TempPhoneAppLogo.tsx`、`components/api-otp/ApiOtpWorkspaceClient.tsx`
  - 关联生态项目广告位与首页配置：`lib/home-showcase-projects.ts`
  - 全站悬浮滚动变形顶栏、全局实时搜索与双栏公告弹窗：`components/layout/PublicTopInfoBar.tsx`、`LiquidGlassTopBar.module.css`、`LiquidGlobalSearchBar.tsx`、`StorefrontAnnouncementModal.tsx`
  - 侧边栏与正式定版高定焦糖竖签（`caramel`）：`components/layout/PublicSidebar.tsx`、`PublicSidebarGlass.module.css`、`PublicLayout.tsx`
  - 确定性 5 件陶瓷浮雕动态背景：`components/layout/StorefrontCeramicReliefBg.tsx`、`StorefrontCeramicReliefBg.module.css`
  - 法币防投诉安全弹窗与本地独立演示付款页：`components/payment/FiatPaymentSafetyNoticeModal.tsx`、`DemoFiatPaymentPage.tsx`、`app/payment/demo/page.tsx`
  - 仅开发环境只读线上公共目录镜像：`lib/dev/public-storefront-mirror.ts`、`app/api/dev/public-categories/route.ts`
  - 源码与交互契约单测：`tests/unit/flagship-home-and-modal-polish.test.mjs`

- **结账页与商品直购详情页 (`app/checkout/page.tsx`, 226 行 & `app/products/[id]/page.tsx`, 418 行 — 统一结账桥梁)**
  - 唯一结账状态/风控/价格/优惠券/预订 0 库存/下单提交：`hooks/checkout/useCheckoutState.ts`（支持 `productId` / `initialProduct` / `initialCategories` / `checkoutPath`）
  - 纯辅助常量与商品匹配：`components/checkout/checkout-helpers.ts`
  - 动态懒加载详情注册表 (`next/dynamic`)：`components/checkout/checkout-detail-registry.tsx`
  - 详情展示与通用控件：`CheckoutProductDetailCard.tsx`、`CheckoutInlineProductDetails.tsx`、`CheckoutProductWidgets.tsx`
  - 购买表单、支付选择、移动端抽屉与弹窗：`CheckoutPurchasePanel.tsx`、`CheckoutPaymentMethodSelect.tsx`、`CheckoutMobileDrawer.tsx`、`CheckoutDialogs.tsx`

- **管理后台订单实收净额与状态归类唯一桥梁 (`lib/reports/order-revenue-metrics.{mjs,d.mts,ts}`)**
  - 统一 `paid` + `partially_refunded`（扣除 `orders.refunded_amount` 与 `refund_requests(status='succeeded').approved_amount` 较大值后的净额）与关闭状态（`cancelled`、`expired`、`failed`、`refunded`）口径
  - 全部消费端：`app/api/admin/dashboard/{summary,series}/route.ts`、`components/admin/dashboard/{admin-dashboard-types,admin-dashboard-loader}.ts`、`hooks/admin/useAdminDashboard.ts`、`app/api/admin/finance/summary/route.ts`、`lib/admin/finance-cost.ts`、`lib/reports/business-reports.ts`、`app/api/admin/agents/route.ts`

- **管理后台总览 (`app/admin/page.tsx`, 156 行 — 纯编排层)**
  - 状态/筛选/指标聚合 Hook：`hooks/admin/useAdminDashboard.ts`
  - 数据拉取与类型工具：`components/admin/dashboard/admin-dashboard-loader.ts`、`admin-dashboard-types.ts`
  - 核心指标、待办与商品销售明细区块：`components/admin/dashboard/AdminDashboardSections.tsx`
  - 趋势图、渠道、财务与系统状态组件：`components/admin/dashboard/AdminDashboardWidgets.tsx`

- **支付收银台 (`app/payment/page.tsx`, 26 行 — 纯模式路由)**
  - 充值与订单支付状态机/轮询/链切换 Hooks：`hooks/payment/useRechargePayment.ts`、`hooks/payment/useOrderPayment.ts`
  - 充值收银台与订单收银台页面：`components/payment/RechargePaymentPage.tsx`、`components/payment/OrderPaymentPage.tsx`
  - 链上支付面板、二维码与辅助函数：`components/payment/Bep20PaymentPanel.tsx`、`PaymentQrWidgets.tsx`、`payment-helpers.ts`

- **管理后台商品管理 (`app/admin/products/page.tsx`, 361 行 — 纯编排层)**
  - 商品/分类列表筛选、表单校验、保存与供应商同步 Hook：`hooks/admin/useAdminProducts.ts`
  - 辅助类型与交付模式工具：`components/admin/products/admin-products-helpers.ts`
  - 筛选栏、商品表格与商品/分类弹窗：`AdminProductFilterBar.tsx`、`AdminProductTable.tsx`、`AdminProductDialogs.tsx`

## 4. 拆分与收敛进度

- 前 4 个核心超大单文件（`app/checkout/page.tsx`、`app/admin/page.tsx`、`app/payment/page.tsx`、`app/admin/products/page.tsx`）已全部无损拆分至 500 行以内。
- **第 1 批 P0 断桥重构已完成**：`app/products/[id]/page.tsx`（1,429 行 → 418 行）已收敛复用统一结账桥梁；管理后台 4 处统计口径（看板/财务/报表/代理商）已统一接入 `lib/reports/order-revenue-metrics.{mjs,d.mts,ts}`。
- **第 2 批 P1 重构（P1-3 & P1-5）已完成**：补齐 `/api/internal/recharges/trc20/scan`（`lib/recharges/trc20-recharge-scanner.ts`）并接入 `scripts/ops/recharge-order-scan-monitor*.mjs`；`infra/payment-callback-relay/src/relay.mjs` 显式映射 `alipay_invoice`；修复 5 处 `.mjs` ↔ `.d.mts` 导出漂移并清零 4 个高密度 `.d.mts` 中的所有 `any`。
- **第 3 批 P2 清理（P2-6）已完成**：`/preview` 叠加服务端管理员门禁（`getServerAdminContext()`）；`/admin/system/consistency` 收敛为服务端 `redirect("/admin/system/data-consistency")`；废弃 `binance_pay` 过滤统一收口至 `lib/payments/payment-methods.ts`（`DEPRECATED_PAYMENT_METHOD_CODES` / `ACTIVE_PAYMENT_METHOD_OPTIONS` / `filterActivePaymentChannels`）；清理零线上引用的 `lib/providers/humkt/` 与 `scripts/probe-humkt-readonly.mjs`。
