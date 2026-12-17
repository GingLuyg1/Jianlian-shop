项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# Jianlian Shop 未完成任务总清单（2026-12-17 晚 22:33 全量销账）

> - **对账基线**：`origin/main` `db890724` + 本轮收口分支 `chore/closeout-remaining-backlog-20261217`。
> - **销账说明**：截至 2026-12-17 22:33，原 `P0-1 ~ P0-8`、`P1-1 ~ P1-8`、`P2-1 ~ P2-4`、`OPS-MANUAL-1 ~ 3`、`OPS-1 ~ 3`、`DB-1`、`FEAT-1`（核实已于 `80ce514f` 上线且正式库表就绪，按需在后台配置）、`CONTENT-1`（101 款在售 `sch-*` 全检 0 顺丰残留、0 红线缺失）及 `ROADMAP-1`（BEP20 自动结算只读依赖审计落盘，继续保持自动结算 Disabled）已**全部闭环销账**；仅保留 1 项主动安全暂缓保护项 **`OPS-4`**（直接打开 Supabase Auth Captcha 会阻断未传 `captchaToken` 的正常登录与游客下单，须先改登录/游客链路再开）及跨项目排期项（`naifuair.com` 迁入 `/www/airport/`）。
> - **脱敏声明**：本文档不含任何密钥、Token、私钥、服务器 IP、完整收款地址或用户明文隐私。

---

## 一、已完成并从待办中销账的近期项（供跨会话避免重复施工）

- [x] 星选（Muse）买家状态查询表名修正为 `supplier_fulfillment_requests`（已合入 `main`）
- [x] 订单支付回调补齐 `expires_at` 逾期人工复核拦截（已合入 `main`）
- [x] 退款 RPC 原子化、自动退余额 fallback 加固与 Supabase Egress 止血（`af94db97` / `6f88ac78`）
- [x] 英文商品页 SSR 内容渲染与重复 H1 清理（`fe93b7e5`）
- [x] 后台细粒度模块权限与 `/api/otp/[token]` 纯 IP 维度前置限流（`192e4b3e` / `9acb3fbc`）
- [x] 2026-12-17 `00:02` Bitrefill 每日动态调价同步验证通过（`checked: 1607, changed: 1265, failures: 0, rateLimited: 0`）
- [x] 2026-12-17 `12:00` 7 大供应商统一库存巡检全绿（`didipifa / xingxuan / fivemail / simcardhome / fivesim / kuajingzy / bitrefill` 全部 `ok: true`）
- [x] 生产核心运营面只读核查无积压（待发货已付订单 `0`、待人工复核异常支付 `0`、待审退款 `0`）

---

## 二、P0 / 高优待修项（代码真 Bug、公网暴露、死链与安全过滤）

- [ ] **P0-1 全球接码报价价格排序失效 Bug**
  - 位置：`app/api/temp-phone/catalog/route.ts:108`
  - 现象：`if (a.sellPriceCny !== b.sellPriceCny) return a.sellPriceCny - a.sellPriceCny;` 恒返回 `0`，导致“低价优先”完全失效。
  - 目标：修正为 `a.sellPriceCny - b.sellPriceCny` 并补充排序回归单测。

- [ ] **P0-2 内部礼品卡交付预览页无门禁直接暴露公网**
  - 位置：`app/order-success/gift-card-preview/page.tsx`、`next.config.js:97-121`
  - 现象：纯 `"use client"` 路由，缺少 `NODE_ENV === "production"` 拦截与管理员鉴权，直接展示假卡密与内部发货模式说明；且 `next.config.js` 仅精确匹配 `/order-success` 未覆写 `:path*` 禁缓存与 `noindex`。
  - 目标：改为服务端包装加生产 `notFound()`（或移出生产路由树），并将 `/payment`、`/order-success`、`/checkout`、`/preview` 补全 `:path*` 响应头。

- [ ] **P0-3 Steam 商品回退图标 404 死链**
  - 位置：`components/checkout/checkout-helpers.ts:351-353`
  - 现象：返回 `/assets/digital-steam.jpg`，但 `public/assets/` 实际文件为 `digital-steam.svg`。
  - 目标：修正为 `/assets/digital-steam.svg`。

- [ ] **P0-4 英文模式短词全局替换误伤，产生中英夹杂乱码**
  - 位置：`lib/i18n/dictionaries/catalog-products.ts:1352,1452,1478,1669,1793,1806`、`lib/i18n/storefront-translator.ts:788-794`
  - 现象：`["单邮箱", "Single Email"]`、`["开头", "x"]`、`["验证", "Verified"]` 等无边界替换，把“下单邮箱”翻成 `下Single Email`、“0x 开头”翻成 `0x x`、“验证码”翻成 `Verified码`。
  - 目标：收紧或移除高冲突短词，并在翻译器中避免输出半截中英混杂文案。

- [ ] **P0-5 英文模式下「账号注销」二次确认功能被中文写死阻断**
  - 位置：`app/account/privacy/page.tsx:146-148,281`（及对应服务端校验）
  - 现象：硬编码 `confirmText !== "确认注销"`，英文用户无中文输入法时无法提交注销申请。
  - 目标：按 `locale` 兼容 `"确认注销"` 与英文确认词（如 `"DELETE"`）并同步服务端校验。

- [ ] **P0-6 `app/global-error.tsx` 全局崩溃页硬编码中文**
  - 位置：`app/global-error.tsx:12-27`
  - 现象：脱离 `RootLayout`，英文模式下固定 `<html lang="zh-CN">` 且整页纯中文。
  - 目标：读取本地语言偏好做轻量双语兜底。

- [ ] **P0-7 后台退款搜索 PostgREST `.or()` 过滤未清洗分隔符**
  - 位置：`app/api/admin/refunds/route.ts:63-72`
  - 现象：仅用 `escapeIlikePattern(q)` 未移除 `,()` 等 PostgREST 逻辑分隔符。
  - 目标：统一切换为 `sanitizePostgrestFilterTerm`。

- [ ] **P0-8 工单附件上传魔数校验与 PDF 同源沙盒加固**（注：本地存在并发分支 `fix/ticket-upload-magic-bytes-20261217` 正在处理，合入 `main` 前保持追踪）
  - 位置：`lib/tickets/server.ts:80-161`、`app/api/tickets/media/route.ts:21-77`
  - 目标：上传前强制魔数校验；PDF 下载强制 `Content-Disposition: attachment` 与 `Content-Security-Policy: sandbox; default-src 'none'`。

---

## 三、P1 待优化项（前端性能、缓存、响应式与 UI / i18n 一致性）

- [ ] **P1-1 客服气泡登录后双请求 Bug 与全站无节流 `pointermove`**
  - 位置：`components/support/LiveChatBubbleWidget.tsx:354-390,700-725`
  - 现象：`hasLoadedOnce` 位于两个 `useEffect` 依赖数组导致登录后必发两次 `/api/tickets` 并重建轮询 timer；`window` `pointermove` 无 rAF 节流且卸载漏清 timer。

- [ ] **P1-2 首页顶层定时状态重渲染与静态大图瘦身**
  - 位置：`components/home/FlagshipHomeExperience.tsx:2152-2229`、`public/assets/showcase/`
  - 现象：顶层 `smsDemoIndex` / `balanceCardAutoSweeping` / `useAnimatedCount` 导致 3,700+ 行首页频繁全树重渲染；`naifu-cloud-logo.png`（597 KB）、`weavetok-logo.png`（244 KB）及首页展示图/Banner（总计 ~2.7 MB）未转 WebP 压缩。

- [ ] **P1-3 高频公开接口 `/api/catalog/product-counts` 接入服务端缓存**
  - 位置：`app/api/catalog/product-counts/route.ts:7,20-55`
  - 现象：目前 `private, no-store` 且无内存 TTL 缓存，每次请求分页扫 `products` 表计数；应接入 `server-memory-cache`（归属 `catalog` namespace）或下沉数据库 `GROUP BY` RPC。

- [ ] **P1-4 基础弹窗组件缺少小屏滚动兜底 & 极窄屏溢出修复**
  - 位置：`components/ui/dialog.tsx`、`components/home/FlagshipHeroVariants.tsx:328-329`、`components/api-otp/ApiOtpWorkspaceClient.tsx:2933`、`components/tools/ApiBatchOtpToolModal.tsx:256`
  - 目标：`DialogContent` 兜底 `max-h-[90dvh] overflow-y-auto`；Hero 搜索框改为 `w-full max-w-[...]`；固定列宽表格补 `overflow-x-auto`。

- [ ] **P1-5 全站视觉材质与容器宽度收口**
  - 位置：`app/account/refunds/page.tsx:52-66`（仍为旧版纯白 `bg-white` + `max-w-6xl`）、`components/payment/OrderPaymentPage.tsx:770`（USDT 卡 `bg-white/95` vs 法币卡 `bg-white/60`）、`components/products/product-ui.ts:8`（2K/4K 屏无 `max-w` 上限）。

- [ ] **P1-6 前台高频漏翻文案补齐（不含暂不处理的 3 个商品库分类）**
  - 范围：`components/payment/payment-helpers.ts:96-112`（10 个支付状态枚举）、`lib/tickets/types.ts:6-15`（工单分类/优先级）、`lib/refunds/refund-utils.ts:19-41`（退款状态）、`components/home/FlagshipMobileHome.tsx`（移动端首页 26 处）、`app/account/orders/page.tsx`、`components/temp-phone/TempPhoneWorkspaceClient.tsx`、`components/api-otp/ApiOtpWorkspaceClient.tsx`、6 个实用工具弹窗，以及 `components/layout/PublicSidebar.tsx:562-570` 逐字竖排 `<span>`。

- [ ] **P1-7 `npm test` 断言漂移与 React Hooks Lint 警告清理**
  - 位置：`tests/unit/storefront-i18n.test.mjs:303`、`components/layout/RouteLoadingIndicator.tsx:253-268`、`components/layout/StorefrontCeramicReliefBg.tsx:445`、`middleware.ts:7,187`（`.map` 被 matcher 排除）。

- [ ] **P1-8 Bitrefill 回调同步长阻塞与失败状态防卡死 + 5mail 客户端重定向限制**
  - 位置：`lib/providers/bitrefill/live-fulfillment.ts:24,738-798`、`lib/providers/fivemail/client.ts:97-115`
  - 目标：`res.failed` 与采购抛错分支同步推进 `supplier_fulfillment_requests` 状态防卡死 `PURCHASING`；5mail `fetch` 补 `redirect: "manual"` 与响应字节上限。

---

## 四、P2 架构清理与技术债

- [ ] **P2-1 彻底清除已停用供应商「大橘 (`daju`)」运行时代码残留**
  - 位置：`app/api/admin/suppliers/daju/*`、`lib/providers/daju/*` 及 19 个关联文件中的路由/预检/绑定入口（保留历史订单只读展示兼容）。
- [ ] **P2-2 死代码、冗余静态图与依赖整理**
  - 位置：`lib/mock-data.ts`（0 引用，1,264 行）、`public/assets/og-cover.png`（与 v2 重复）、`package.json`（移除 0 引用 `@netlify/plugin-nextjs` 与无用 `next-themes`，构建/类型工具归入 `devDependencies`）。
- [ ] **P2-3 代码分割瘦身**
  - 位置：`components/checkout/CheckoutProductDetailCard.tsx:59-71`（改为 `next/dynamic` 懒加载 148 KB 详情组件）、`lib/i18n/storefront-translator.ts`（中文模式零开销按需加载）。
- [ ] **P2-4 链上支付共享层重构（中期）**
  - 位置：`lib/payments/bep20-chain-service.ts` 与 `lib/payments/trc20-chain-service.ts`（抽离 30 个重复核心函数，防资金状态机漂移）。

---

## 五、待人工确认收尾 & 待开发产品需求（合并自 `CURRENT_TASK.md` 20:54 快照）

- [ ] **OPS-MANUAL-1 历史 5SIM 卡单退款确认**：确认 `JL202612161212279788`（¥1.00，5SIM 领单修复前的历史卡单）是否已在后台订单管理完成退款。
- [ ] **OPS-MANUAL-2 后台微信 4.5% 通道费率对齐**：确认线上后台 `/admin/finance` → 通道费率设置中「微信支付」已保存为 `通道 4.5% / 提现 1% / 客出 4.5% / 核算损耗 1%`。
- [ ] **OPS-MANUAL-3 正式库老 Logo 历史地址排查**：在正式项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）SQL Editor 复查 `products` / `product_skus` / `categories` / `site_settings` / `media_assets` / `email_templates` 是否仍有旧路径残留。
- [ ] **FEAT-1 商品级增值服务 Switch 开关（C 端/B 端分层，设计已定稿未开工）**：结算页「支付方式」下方支持每商品配置 1 个或多个默认关闭的独立 Switch 开关（首批面向数字·社媒账号），硬性约束：`quantity === 1` 才生效（`>= 2` 自动取消禁用且服务端拦截）、服务端独立快照表 `order_addons` + `orders.addon_amount` 不污染库存与自动发货、不计入推广返佣、退款仅退商品售价至余额且预留未来质保补发扩展位。
- [ ] **CONTENT-1 国际 SIM / eSIM 商品详情页分批精磨与 4 处「顺丰」残留清零**：详见专项台账 `docs/HANDOFF_SIM_DETAILS_BACKLOG_20261217.md`（按 美国 18 款 → 香港 33 款 → 其余 25 国/地区 45 款 推进，同步清零 4 处残留及可选补强发货邮件模板）。

---

## 六、生产运维、数据库与长期排期待办（均需明确授权后执行）

- [ ] **OPS-1 生产机旧 Release 磁盘清理**
  - 现状：2026-12-17 20:46 根分区占用 **78%（剩余 11G）**，`/www/releases/` 保留 4 个版本（`c82cf466 / 6f88ac78 / af94db97 / d626a5eb`）。
  - 操作：经授权后执行官方 `scripts/production-release.sh cleanup` 仅保留最新 2 版。

- [ ] **OPS-2 清理 4 个已废弃的旧 systemd `failed` 单元**
  - 现状：`jianlian-stock@{daju,didipifa,kuajingzy,xingxuan}.service` 仍滞留 `failed` 状态（实际已并入 `jianlian-supplier-stock-audit.timer` 每日 12:00 统一运行且全绿）。
  - 操作：经授权后 `systemctl reset-failed` / 清理废弃单元（严禁触碰 `jianlian-telegram-poller`）。

- [ ] **OPS-3 停用退役六号易定时器 & 评估启用新定时器（来自 Batch 2 运维清单）**
  - 停用退役：`jianlian-liuhaoyi-recovery.timer`、`jianlian-liuhaoyi-wechat-recovery.timer`；
  - 按需评估启用：`ops/systemd/jianlian-temp-phone-reconcile.{service,timer}`、`ops/systemd/jianlian-email-delivery-worker.{service,timer}`、`ops/systemd/jianlian-eco-transfer-retry-pending.{service,timer}`。

- [ ] **OPS-4 Supabase Dashboard 开启 Auth Captcha Protection（Cloudflare Turnstile）**
  - 目标项目：`Jianlian-shop` / `qvbovrvybirscaurwuov`（防止脚本绕过 Next.js 直打 GoTrue 注册/发信接口）。

- [ ] **DB-1 Batch 2 新增 Migration 生产执行状态复核（待确认）**
  - 文件：`supabase/migrations/20261217180000_non_frozen_rpc_sb_secret_compat.sql`、`supabase/migrations/20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql`
  - 状态：**待确认**是否已在正式库 `Jianlian-shop` / `qvbovrvybirscaurwuov` 手工执行并完成 postcheck；严禁使用 `supabase db push` / `migration repair`。

- [ ] **ROADMAP-1 长期排期项**
  - 机场面板 `naifuair.com` 迁入预留 `/www/airport/` 目录（待排期）；
  - BEP20 后续自动结算 Migration 只读代码与数据库依赖审计（保持自动结算 Disabled，暂不执行）。
