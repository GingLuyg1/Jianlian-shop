项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# Jianlian Shop 当前交接记录（CURRENT_HANDOFF）

> **安全声明**：本文档已脱敏，不含任何 Bot Token、Ed25519 私钥、数据库密码、服务器公网 IP、完整钱包地址或用户个人隐私数据。

---

### [2026-12-21 六分支整合 + 分级交叉审查 P1 全量整改（首页侧边栏 / 后台行为分析与工单 / 独角兽 API 文档 / P0 结账库存 / P1 SIM SEO / P2 窄屏）]
- **合并基线**：基于 `origin/main` `35a980d4`（完整保留 `cc9ba73a` 接码 P1 整改与 `35a980d4` API 申请表单承接网站/必填公网 IP），顺序无损合并 6 个独立分支：
  1. `origin/fix/home-sidebar-seam-20261221`（`c612cb58`）：首页左侧侧边栏拖拽 1.3px 露缝、松手失步、把手偏移与中断卡死修复；
  2. `origin/feat/admin-behavior-tickets-redesign-20261221`（`cebf5769`）：后台「用户行为分析」ECharts 重构 + 「工单处理」三栏工作台重构（纯前端、零外链 CSP 兼容）；
  3. `origin/docs/api-dujiao-guide-20261221`（`624eab6c`）：API 开放文档优化 + 中英双语「独角兽 Dujiao-Next 对接指南」（仅文档、无未授权写接口）；
  4. `origin/fix/checkout-p0-20261221`（`5d604de2`）：P0 `giffgaff-sim-blank` 库存按钮一致性、Giffgaff 匹配 SKU 展示定价、结账页含微信 4.5% 实付总额、游客限额防截断、Turnstile 缩放防裁切、独立 `/refund` 退款政策页与协议默认不勾选；
  5. `origin/feat/sim-cards-seo-20261221`（`d7c5b86f`）：P1 `/products/sim-cards` 真 SSR 输出、可抓取 `<a href>` 商品卡片、选型说明与 5 条 FAQ、`BreadcrumbList`/`CollectionPage`/`FAQPage` JSON-LD、PNG `Product.image`、实体卡描述修正、重复 `<h1>` 去重、薄内容页 `noindex`/canonical；
  6. `origin/fix/desktop-narrow-p2-20261221`（`9e49e5bd`）：P2 1000px–1279px 窄屏布局与 `/tutorials` 左栏宽度、首页生态外链可访问标签、Lucky2 副标题补齐；
  7. `origin/fix/audit-468-high-risk-anomalies-20261221`（`0a8256cf`）：全站 468 巡检 4 类高危修复（Xbox 跨品类模板劫持收口至 `lib/products/detail-matchers.ts`、停用分类 404 死链 fail-closed 过滤、29 非美区礼品卡「免税州」串味修正并补齐 3 条非美区 Nintendo 英文动态翻译、141 实体 SIM + 人工单统一收口 `resolvePublicDeliveryCopy` 消除「自动发货」矛盾，且补齐 `lib/seo.ts` `metadata` 透传）。
- **首轮独立只读交叉审查（3 名只读审查成员）P1 全量整改**：
  - `lib/checkout/stock-button-state.mjs`：`productRow.status` 恢复严格 fail-closed 白名单；
  - `components/security/TurnstileWidget.tsx`：静默模式（`interaction-only`/`execute`）取消固定高度占位避免 ~60px CLS 跳动；
  - `app/products/[id]/page.tsx`：左侧状态徽章同步校验 `selectedSkuRow.status`；
  - `app/admin/tickets/page.tsx`：中栏顶栏补紧凑元信息条（客户邮箱/订单查单链接/提交时间，右栏隐藏或 `< xl` 展示），切换按钮加 `hidden xl:inline-flex`；
  - `components/admin/behavior/BehaviorCharts.tsx`：`init` 前校验 `isDisposed()` / `getDom() !== el` 防脱离实例；
  - `components/docs/ApiDocsClient.tsx` & `lib/docs/api-v1-spec.ts`：同步对齐 `35a980d4`「承接网站 / 对接平台（名称及网址）」与至少 1 个公网 IP / CIDR 必填规范，修正 `data.skus[].price & data.currency`；
  - `components/products/SupabaseMallContent.tsx`：修复 `introText` 与 `<h1>` / 结果条在 `< 1280px` 横向挤压与 `2xl` 宽度竞争；
  - `lib/seo/catalog-ssr.ts`：复用 `resolveMatchedSlugSkuPrice` 并输出顶层 `matched_sku_price`，消除 P0+P1 合并后 SSR/CSR 首屏价格跳动；
  - `components/home/FlagshipHomeExperience.tsx` & `FlagshipMobileHome.tsx`：移除重复品牌名 `.sr-only`，保留简洁 `aria-label`；
  - `components/support/LiveChatBubbleWidget.tsx`：`effectiveHiddenOffset` 限定 `viewport.width >= 768 && <= 1120`，避免误伤 390px 手机端；
  - `components/account/TutorialsGlass.module.css`：1024–1279px 左栏显式收窄为 `216px minmax(0,1fr)`。

---

### [2026-12-21 任务 1 · 首页左侧侧边栏拖拽缝隙 / 失步 / 失焦卡死修复（待部署上线）]
- **分支 / 基线**：`fix/home-sidebar-seam-20261221`（基于 `origin/main` `8fc88686dc70b9921944a794450300407fa1adda`）
- **PR 创建链接**：`https://github.com/GingLuyg1/Jianlian-shop/compare/main...fix/home-sidebar-seam-20261221?expand=1`
- **根因与修复**：
  1. `components/layout/PublicSidebar.tsx`：将 `isDragging` / `isSnapping` 同步写入 `aside`、`edgeHandle`、`dragScrim` 的 React `className`，杜绝 `setIsDragging` / `setIsSnapping` 重渲染擦除 `panelDragging` / `edgeHandleDragging` / `panelSnapping` / `edgeHandleSnapping`；补齐 `onLostPointerCapture` 与 `window` `pointerup`/`pointercancel`/`blur`/`keydown(Escape)` 拖拽中止兜底、主动 `releasePointerCapture` 及中止后延后至 `pointerup` 再释放 `suppressNextClickRef`，外部 `drawerOpen` 变更时清理残留 inline drag 样式；
  2. `components/layout/PublicSidebarGlass.module.css`：`.edgeHandleCaramel::after` 改为 fail-closed 默认隐藏（仅收起静止态显示，拖拽/回弹/展开态强制 `opacity: 0; visibility: hidden`）；`.edgeHandleCaramelGlaze` 改为 `inset: -1px -1px -1px 0`；`:hover` / `:active` 隔离拖拽与回弹态，`.edgeHandleCaramel.edgeHandleSnapping` 禁用自身 `transform` 独立过渡以与 `aside` 同频落位；`.panel` 移除与 `top: 12px; bottom: 24px` 冲突的 `height: calc(100dvh - 36px)`，保证把手 `y` 坐标稳定一致；
  3. `components/layout/PublicLayout.tsx`：首页手动展开侧栏后，垂直滚动离开打开位置 `>= 220px` 且不在页底自动弹出区时自动优雅收起，不残留半裁切；
  4. `tests/unit/sidebar-drawer-drag-and-nudge.test.mjs`：新增上述全部回归契约断言。
- **验证状态（待部署上线）**：
  - Playwright 真实 Chromium `2000x960` 前后实测覆盖 4 场景：拖拽 150px `gap` 从 `+1.255px (::after opacity=1)` 修复为 `-1.000px (hidden)`；松手 `40/120/220/350/500/680ms` 全程 `gap = -1.000px` 零失步；滚动 `500px` 自动收起；`blur` 与 `Escape` 中断拖拽均干净复位 `asideRight = 0`；初次加载、展开再收起、刷新后把手 `y` 恒定 `454px`；
  - 截图目录：`C:/Users/27966/.gemini/antigravity/brain/f0946a91-d735-40ac-90d6-71c4aa84f533/scratch/screenshots/task1/{before,after}/`；
  - 单测、`npm run test:contracts`、`npm run typecheck`、`npm run build` 全绿；未触碰 `lib/providers/fivesim/*`、`components/temp-phone/*`、SQL/Migration 与环境变量。

---

### [2026-12-21 全球接码 5SIM RECEIVED 误判修复 + Muse 订单收尾]
- **PR #183 正式上线与 Muse 订单闭环**：
  - 已先回收 VPS 冗余 Docker build cache 释放 `14.4GB` 空间，并通过 `scripts/production-release.sh`（`JIANLIAN_SMOKE_PORT=3003`）将 PR #183（`66c156066ec5`）正式发布上线，旧发布清理后仅保留当前与回滚两版；后台「用户管理」同邮箱游客/注册号已自动归并；
  - 订单 `JL202612210724338546`（Muse 助力单，邀请码 `EJTN0D`）已通过后台规范发货接口手动发货并同步发出 Resend 发货邮件（`emailSent: true`，`orders.status = completed / delivered`），并完成星选上游只读探活（`ping 200` 余额充足，`products/1537` SKU `2422` 正常在售）。
- **全球接码 5SIM `RECEIVED` 0 短信误判修复 + 补审 3 项 P1 整改闭环**：
  - `lib/providers/fivesim/client.ts`：`normalizeFivesimStatus` 在上游 `RECEIVED` 但 `sms.length === 0` 时返回 `pending`，仅当 `smsCount > 0` 才标记 `received`；
  - `lib/providers/fivesim/fulfillment.ts`：主巡检查询严格恢复纯粹 `status='pending' AND refunded=false` 命中部分索引，历史 0 短信 `received` 解耦为独立限额辅助查询并在 SQL 层过滤 `sms_messages='[]'`，根除纯文本无 code 短信队列饿死风险；
  - `app/api/temp-phone/activations/[id]/cancel/route.ts`：仅当本地已有短信（`sms_messages.length > 0 || latest_code`）直接 409，历史 0 短信 `received` 交由上游 `checkFivesimOrder` 实时裁决；
  - `components/temp-phone/TempPhoneWorkspaceClient.tsx`：无短信不误标「已收验证码/已完成」、保持轮询，补齐纯文本短信 toast 并将 `canFinish` 收紧为 `act.status === "received"` 与后端一致；
  - **三方交叉复审**：只读审查成员 **`PASS`** + 测试监管成员 **`PASS`**（定向单测 22/22 PASS、契约测试 92/92 PASS、`tsc --noEmit` 0 errors、`next build` 115/115 PASS、`git diff --check` 0 warnings）。
- **分派至 Jianlian 项目对话的后续任务**：首页侧边栏修复、后台「用户行为分析」与「工单处理」两页重构、以及 API 文档优化与独角兽（Dujiao-Next）对接指南已派给 Jianlian 项目对话，各自独立分支与 PR，完成后由总控验收合并上线。
- **本地验证**：全球接码专项单测 **10/10 PASS**、`npm run test:contracts` **92/92 PASS**、`tsc --noEmit` **0 errors**、`npm run build` **PASS**、`git diff --check` **0 warnings**。

---

### [2026-12-21 Muse 采购状态保护与用户邮箱重复显示修复]
- **主线合入**：PR #183 已于 2026-12-21 合并，merge commit `66c156066ec533a9597598a09267b78455a5bcbd`；包含 Muse 上游采购响应核实、原单查单保护、后台游客与注册用户联系邮箱归并，以及分页筛选兼容。
- **本地验证**：Muse/用户管理相关单测 **13/13 PASS**；`tsc --noEmit` 通过；`npm run build` 通过（构建仅有既有依赖与 Tailwind 类名警告）。
- **状态更新**：上述主线已按生产发布门禁正式上线，指定订单 `JL202612210724338546` 已完成手动发货与邮件补发（见上方最新条目）。

---

### [2026-12-18 跨境资源网采购卡死「正在采购」根因排查与修复上线]
- **故障现象**：订单 `JL202612180905393470`（`imp_7ec885174d638b6520ef9539`，¥15.60 支付宝已支付）在后台「供应商采购订单」卡在 `正在采购`（`supplier_purchase_attempts.status = CLAIMED`，`submit_started_at = NULL`，上游未创建订单、未扣款；账户余额 28.558 CNY 充足）。
- **根因定位**：
  1. 跨境资源网 `/api/open/v1/catalog/mall?itemId=...&limit=1` 单次响应高达 ~10.15s，逼近原 `12000ms` 超时阈值；
  2. `lib/providers/kuajingzy/fulfillment-core.mjs` 在新建 `CLAIMED` 后的毫秒内立即重复调用了第 2 次 `client.getProduct()`，将总查询耗时翻倍至 ~20s 触发 `REQUEST_TIMEOUT`；
  3. `lib/providers/kuajingzy/purchase-server.ts` 捕获异常后未输出日志；且 `/api/orders/[orderNo]/delivery` 轮询中 `reconcileExistingOrder` 将 `CLAIMED` 记为 `handled=1 / uncertain=1` 却不恢复提交，导致补偿逻辑永不重试而永久卡死。
- **修复内容**：
  1. `lib/providers/kuajingzy/readonly-client.mjs`：默认只读超时由 `12000ms` 放宽至 `25000ms`；
  2. `lib/providers/kuajingzy/fulfillment-core.mjs`：同一次执行新建 `CLAIMED` 直接复用刚校验的 `freshQuote`，消除冗余二次 `/catalog/mall` 请求（崩溃恢复路径仍重新查询）；
  3. `lib/providers/kuajingzy/purchase-server.ts`：补齐脱敏 `console.error("[KuajingZy] fulfillPaidOrder failed", ...)` 错误日志；
  4. `app/api/orders/[orderNo]/delivery/route.ts`：若存在 `status='CLAIMED'` 且 `submit_started_at IS NULL`、`external_invoice_id IS NULL`（严格提交前零扣款风险）超过 15s 的卡住记录，自动安全续跑 `fulfillPaidOrder(..., "delivery_claimed_resume")`；
  5. 生产数据收口：`JL202612180905393470` 已由人工完成发货（`status=completed / delivered`），同步将其残留的 `supplier_fulfillment_requests`（`5e9a0da1`）状态收口为 `FAILED`（`KUAJINGZY_QUOTE_TIMEOUT_MANUAL_DELIVERED`），解除「正在采购」误显。

---

### [2026-12-17 晚间剩余待办全量收口] 101 款 SIM/eSIM 闭环 + BEP20/TRC20 链上共享层（P2-4）+ BEP20 自动结算只读审计 + OPS-4 风险拦截
- **CONTENT-1（正式库内容闭环）**：在 `Jianlian-shop`（`qvbovrvybirscaurwuov`）全量复核 101 款在售 `sch-*` 商品，保存 `0600` 备份 `/root/backups/sim-esim-17-pre-20261217.json`，乐观锁更新 17 款（清零最后 4 处「顺丰」残留 + 补齐 14 款 eSIM 单次扫码/切勿删除红线）；全量 Postcheck `sf_residue=0 / missing_8_blocks=0 / esim_missing_single_scan=0 / esim_missing_cn_warn=0 / sim_missing_cod=0 / sim_missing_reject_fee=0`，公开 API 实测生效。
- **P2-4（BEP20 / TRC20 共享层抽离）**：新增 `lib/payments/chain-decimal.mjs`（`.d.mts`）与 `lib/payments/chain-payment-shared.ts`（`server-only`），收口两份链上服务 ~888 行重复状态机/SQL/BigInt 十进制逻辑，新增 `tests/unit/chain-payment-shared.test.mjs`；全套单测 + `npm run test:contracts`（91/91）+ `tsc --noEmit`（0 errors）+ `npm run build`（111/111）全绿。
- **ROADMAP-1（BEP20 自动结算只读依赖审计）**：落盘 `docs/audits/2026-12-17-bep20-auto-settlement-readonly-dependency-audit.md`（纯只读未改库未开启自动结算），实证发现 2026-07 冻结域 12 个 BEP20 函数尚无 `sb_secret_` 兼容，结论为继续保持自动结算关闭走人工复核，未来启用须先单独立项解冻升级。
- **FEAT-1 台账销账**：核实增值服务 Switch 开关已在 `80ce514f` 上线且正式库表就位，无需重复研发。
- **OPS-4 主动安全拦截（未开启，防全站登录/游客下单瘫痪）**：源码实证 `AuthScreen.tsx` 与 `/api/auth/guest-session` 调 `supabase.auth.signInWithPassword` 未传 `captchaToken`，若直接开启 Supabase Dashboard Auth Captcha Protection 会立刻阻断全站登录与游客下单；已安全保持关闭（注册/找回密码/游客初始化均由 Next.js 服务端 Turnstile 保护）。

---

### [2026-12-17 安全事件复盘与三站举一反三二次优化建议（抄送总控）] 工单伪造图片投递 PHP WebShell 试探处置闭环
- **事件定性与零入侵结论**：2026-12-17 20:28–20:41，来源 IP `218.190.x.x` 使用一次性邮箱 `j***2@blogwoman.com` 先试探 `/api/catalog/products` SQL 注入（全败），后在工单 `GD-20261217-203131-29G5` 投递伪装为 `data:image/jpeg;base64,` 的 3.38KB 印尼语 PHP 文件管理 WebShell（浏览器渲染裂图暴露）。经全量日志、数据库、磁盘及进程只读复核：**零入侵、零落盘、零数据泄露、零资金损失**（Next.js/Node.js 无 PHP 环境）。
- **已落地止血与代码 PR**：
  1. 生产机 Nginx 已写入独立可回滚封禁文件 `/etc/nginx/conf.d/01-blocked-attackers.conf`（位于 `00-cloudflare-real-ip.conf` 后，对同机三站全域名生效 `403`，零管理员误伤，`nginx -t` + reload 验收通过）；
  2. 代码加固分支 `fix/ticket-upload-magic-bytes-20261217` 已推送 GitHub（完整关闭 `P0-8`：工单图片/附件真实魔数强校验 + 阻断 `<?php` 多态马 + 禁危险后缀/双扩展 + 新提交禁任意外链 `https://` 防管理员 IP 泄露 + `/api/tickets/media` PDF 强制 `attachment` 与 `CSP: sandbox; default-src 'none'` + 封堵 `@blogwoman.com`；专项+一次性邮箱+安全回归 **15/15 PASS**、契约测试 **91/91 PASS**、`tsc --noEmit` **0 errors**，待审核合入与发布）。
- **举一反三 · 交由总控二次优化的 7 项清单**（完整详版见 `docs/audits/2026-12-17-ticket-webshell-incident-and-cross-site-hardening.md`）：
  1. **【P0 · 跨站头号高危】奶芙云（Xboard PHP-FPM）上传口与 Nginx PHP 解析边界立即体检**（三站唯一真实 PHP 运行时，且与发卡网 Xilu Hub 互相导流，防同批攻击者顺藤摸瓜 RCE）；
  2. **【P0 · 管理员 IP 泄露防护】三站排查工单/客服/头像/Markdown 外链 `https://` 探针图，并收紧 `/admin/*` CSP `img-src`**；
  3. **【P1 · 三站上传基线统一】** 对齐「魔数校验 + 按检测 MIME 重写扩展名 + 多态马扫描 + 私有存储 + `nosniff`/`CSP: sandbox`/`attachment`」（Jianlian `proof/route.ts:46` 后缀改由检测 MIME 映射）；
  4. **【P1 · Cloudflare WAF 边缘省流量】** 边缘层直接 `Block` 明显 `*.php`/`wp-config`/`.htpasswd` 扫描与恶意 SQLi 探针，并镜像黑名单 IP，压降已超限的 Supabase Free Plan Egress（164%）；
  5. **【P1 · 一次性邮箱库三站同步 + 零订单新号工单附件分级限流】**（优先通过 Jianlian `site_settings.blocked_email_domains` 热追加 `blogwoman.com`）；
  6. **【P1 · 安全可观测性】** 将魔数拒收与高频扫描事件自动汇总脱敏告警至 Telegram（不再依赖人工肉眼看裂图）；
  7. **【P2 · 本仓收尾】** 审核合并发布 `fix/ticket-upload-magic-bytes-20261217`、后台封禁 `j***2@blogwoman.com` 并清理工单 `GD-20261217-203131-29G5`。

---

### [第 2 批深度交叉审计 P0/P1 全量修复 — R1 红队 + 盲测 QA 双轨复审全量整改（12/12 闭环）] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-17）
- **当前阶段**：`Implemented-PR (R1 Remediated)`（在独立工作树 `D:\Jianlian\jianlian-deep-audit-batch2-20261217` 的 `fix/deep-audit-batch2-p0-p1` 分支上完成四方三权分立第 1 轮红队 + 盲测 QA 全部 7 项 P0 + 5 项 P1/回归测试整改、实跑全套单元/契约/3 套便携 PG17 集成测试/TypeScript/生产构建验证并推送远端；**严禁直推/合并 `main`、严禁触碰任何 2026-07 BEP20 冻结文件/函数、严禁执行远程 Supabase SQL、严禁自动部署、严禁触碰 `jianlian-telegram-poller`**）
- **分支 / 基线**：
  - 独立分支：`fix/deep-audit-batch2-p0-p1`（基于 `622c7ad3` 增量修复，共同基线 `origin/main` `af94db97e48556c82d4619fbf4a0308ebb426441`）

#### ⓪ R1 红队 + 盲测 QA 双轨验收 12 项问题闭环清单
1. **`[JL-R1-P0-DB1]` 修复 `20261217180000_non_frozen_rpc_sb_secret_compat.sql` 生产 100% 必炸回滚**：
   - DO 块扩充正则全面覆盖 `deliver_digital_order` / `admin_deliver_order_item_manual` 全部 3 种真实历史形态（`20260709/20260720` 的 `v_jwt_role := coalesce(current_setting('request.jwt.claim.role', true), '')`、`20260722/20260811` 的 `coalesce(auth.role(), '')`、`20261203095000` 的 `coalesce(nullif(current_setting('role', true), ''), auth.role(), '')`）；
   - 将非冻结函数 `public.get_admin_user_management_compatibility()`（`20260811100000`）纳入三源 `sb_secret_` 升级；
   - 对纯透传 wrapper（体中不含 `auth.role` / `request.jwt.claim.role` / `current_setting('role'`，如 `20260926130000` 旧 4 参数 `complete_account_recharge`）合理豁免 postcheck；
   - `tests/integration/batch2-migrations-pg17.mjs` 改为安装真实三形态历史函数体实跑双次幂等升级。
2. **`[JL-R1-P0-DB2]` 严禁照抄未执行 2026-07 冻结迁移 `20260727` 整段覆写 `protect_profile_sensitive_fields()`**：
   - `20261217180000` 改为基于数据库当前实际存在的 `protect_profile_sensitive_fields()` 定义做原地最小补丁（同时兼容生产实跑的 `20260715` 黑名单版与 `20260727` 白名单版：升级 3 源 `service_role` 判定 + 放行受控 GUC `jianlian.internal_email_sync = 'on'` 仅用于 `email`/`email_changed_at`/`updated_at` 同步，且若为白名单版确保不拦截 `updated_at`），PG17 集成测试同时验证双基线升级与 `updated_at` 触发器并存场景。
3. **`[JL-R1-P0-PAY1]` 修复 `lib/payments/payment-callback-service.ts:685` 违反数据库 CHECK 约束（PG 23514）**：
   - `preserveLateOrderPaymentEvidence()` 写入的 `reconcile_status` 由非法 `"manual_review"` 改为合法 `"provider_paid_local_unpaid"`（与第 711 行 `preserveLateRechargePaymentEvidence` 对齐），并在单测与 PG17 真实 `payment_sessions_reconcile_status_check` 约束下双重验证。
4. **`[JL-R1-P0-AUTH1]` 修复 `/account/security` 3 个发码按钮前后端 Turnstile 契约断裂**：
   - `app/account/security/page.tsx` 彻底移除对 `POST /api/auth/turnstile` 的预消费，直接保存一次性 `turnstileToken`（换绑邮箱「当前邮箱」与「新邮箱」各自拥有独立 Turnstile 令牌，互不冲突）随 `/api/account/security/send-code` 提交，并在发码完成后立即消费重置 Turnstile（同时保持已发码输入框可见不消失）。
5. **`[JL-R1-P0-AUTH2]` 修复游客邮箱查单 100% 瘫痪死循环**：
   - `app/account/orders/page.tsx` 移除 `mode: "verify_turnstile"` 预消费与 `turnstilePass`，直接暂存 `turnstileToken` 随 `mode: "email_send_code"` 提交并在 `finally` 中重置 Turnstile，查单提交不再被发码重置后的状态误拦；`app/api/order-query/route.ts:90` 补齐 `{ requireWhenSecretPresent: true }`。
6. **`[JL-R1-P0-ECO1]` 跨站协议对齐：`429 TOO_MANY_PENDING_AUDITS` 安全自动退款 + `active_pending_count` 透传消费**：
   - `lib/eco-transfer/hub-client.ts` 将 `"TOO_MANY_PENDING_AUDITS"` 加入 `ECO_HUB_DETERMINISTIC_REJECT_CODES`（仅白名单 429 自动退，通用 429 保持 `retryable_failure` 不盲退），并解析透传 `active_pending_count` / `max_pending_per_email`；`app/api/eco-transfer/status/route.ts` 透传至 `targetCheck`；`components/eco-transfer/EcoTransferOutModal.tsx` 展示待审配额并在触顶时前置拦截提交。
7. **`[JL-R1-P0-UI1]` 补齐管理员「跨站划转只读审计」API 与后台视图**：
   - 新增严格纯只读 API `GET /api/admin/eco-transfers`（`requireApiAdmin` + 超管或 `reports.export` 模块权限校验、分页/状态/目标站/资金来源/关键词筛选、邮箱强制脱敏、零写方法、不暴露 `source_freeze_proof`/`email_sha256`/`metadata`）；
   - 新增纯只读组件 `components/admin/finance/AdminEcoTransfersAuditPanel.tsx` 并挂接于 `/admin/finance` 第 4 子 Tab（无新增一级菜单、零资金写按钮）。
8. **`[JL-R1-P1-DB]` 修复 Batch B (`20261217181000`) 3 处 SQL 细节 + 会话吊销兜底**：
   - `sync_profile_email_from_auth_users` 改用 `jianlian.internal_email_sync = 'on'` 且 `email_changed_at = case when v_old_email <> '' then now() else email_changed_at end`（防首次补绑误触发 72h 冷却）；
   - `super_admin_direct_order_refund` 取消返佣补齐 `if v_full_refund then` 守卫（防小额部分退款误清全部返佣）；
   - `refresh_order_fulfillment_status` 对部分缺货已交付项保留真实 `delivered_quantity` 不盲目拉满回 `quantity`；
   - `app/api/account/security/reset-password-by-code/route.ts` 补齐 `await supabase.auth.signOut({ scope: "global" }).catch(() => undefined)` 兜底。
9. **`[JL-R1-P1-PAY2]` 修复 SNPay 退款并发双倍累加 `orders.refunded_amount` & 错误码映射**：
   - `app/api/admin/orders/[orderId]/refund/route.ts` 的 `finalizeConfirmedSnpayRefund` 更新 `refund_requests` 补 `.select("id")` 严格校验受影响行数 `=== 1`（为 0 则幂等直接返回，严禁继续执行 `applyOrderRefundWithCas`）；`mapDirectRefundError` 补齐 `REFUND_GUEST_USER_NOT_ALLOWED` (400) 与 `REFUND_REQUEST_ID_CONFLICT` (409)。
10. **`[JL-R1-P1-DASH]` 修复 `admin_dashboard_series_agg` 聚合分支 4 项统计回归**：
    - `admin_dashboard_series_agg` 扩展返回 `hourly_today` / `hourly_yesterday`（24 小时分时桶）、`daily_channel_stats`（按日渠道统计）、`daily_fiat_flows`（按日法币在线收款/充值金额，恢复 `gatewayFee` 通道费与 `netProfit` 精准计算）及 `buyer_totals`（标准周期去重买家数）；同步更新 `components/admin/dashboard/admin-dashboard-types.ts` 与 `hooks/admin/useAdminDashboard.ts`（保留原 11 组兼容壳零白屏）。
11. **`[JL-R1-P1-OPS]` 修复 2 套新增 systemd Worker 故障 + 2 项安全加固**：
    - `app/api/internal/email/process/route.ts` 支持无空格头 `X-Email-Worker-Secret`（兼兼容 `Authorization: Bearer`），`ops/systemd/jianlian-email-delivery-worker.service` 改传 `header = X-Email-Worker-Secret:$$EMAIL_WORKER_SECRET` 经 `curl -K -` 杜绝空格截断 401；
    - `lib/security/rate-limit.ts` 新增独立策略 `temp_phone_reconcile`（60s max 4），`app/api/internal/temp-phone/reconcile/route.ts` 切换至该策略并对齐全 hops + `cf-ray` 回环校验；
    - `app/api/auth/register/complete/route.ts` 限制 `inviteCode` 字符集 `^[A-Z0-9_-]{2,32}$` 并转义 `ilike` 通配符；`lib/auth/auth-email-otp-service.ts` 6 位码 SHA-256 混入服务端 pepper。
12. **`[JL-R1-P1-REGR]` 修复本次 Batch 2 打坏的 5 套既有回归测试（8 个失败用例全部归零）**：
    - 修复 `tests/integration/snpay-execute-gate-hardening.test.mjs`、`tests/unit/admin-order-risk-whitelist.test.mjs`、`lib/payments/payment-session-service.ts`（满足 `account-recharge-expiry.test.mjs` 与 `payment-expiry-source-contract.test.mjs` 双契约）、`tests/unit/payment-security-hardening.test.mjs`、`tests/unit/admin-reconciliation-account-column.test.mjs`。

#### ⓪-B R1 复审全量验证证据
- **10 套核心单测与修复回归套件**（5 套 `batch2-*.test.mjs` 含新增 `batch2-r1-redteam-remediation.test.mjs` + 5 套修复后的既有测试）：**108/108 PASS（0 fail）**；
- **7 套关联单测回归**（含 `account-recharge-expiry`、`payment-expiry-source-contract`、`p0-batch1`、`eco-split-modal`、`auth-pending-signup`、`disposable-email`、`security-guest-isolation`）：**54/54 PASS（0 fail）**；
- **3 套便携 PG17 隔离迁移压测**：
  - `tests/integration/batch2-migrations-pg17.mjs`（覆盖 `20260709/20260722/20261203095000` 三形态 + `20260715/20260727` 双基线 + `updated_at` 触发器 + CHECK 约束 + 并发退款 + Dashboard 扩展聚合）：**29/29 PASS（`ALL_BATCH2_PG17_CHECKS_PASSED=29`）**；
  - `tests/integration/rpc-sb-secret-and-auto-refund-pg17.mjs`：**8/8 PASS（`ALL_PG17_CHECKS_PASSED=8`）**；
  - `tests/integration/xilu-eco-transfer-pg17.mjs`：**15/15 PASS（`ALL_PG17_CHECKS_PASSED=15`）**；
- **全量契约测试**：`npm run test:contracts` -> **91/91 PASS（0 fail）**；
- **TypeScript 严格类型检查**：`tsc --noEmit` -> **0 errors**；
- **Next.js 生产构建**：`NODE_OPTIONS=--max-old-space-size=3072 npm run build` -> **PASS（exit 0）**；
- **格式与红线核验**：`git diff --check af94db97..HEAD` -> **退出码 0（0 errors）**；`git diff -- supabase/migrations/202607* supabase/migrations/20261217140000*` -> **空（零触碰 2026-07 BEP20 冻结域）**。

---

### [第 2 批深度交叉审计 P0/P1 全量修复（支付/7供应商 + 非冻结域 `sb_secret_` + 注册直连 Resend + 流量二次止血 + 前端状态机）] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-17）
- **当前阶段**：`Implemented-PR`（独立分支 `fix/deep-audit-batch2-p0-p1` 基于 `origin/main` `af94db97` 已完成第 1 轮逐行源码交叉复核、全量修复、本地便携 PG17 隔离迁移实测与全量回归验证并推送远端；**严禁直推/合并 `main`、严禁自动执行远程 SQL、严禁自动部署、未触碰 2026-07 BEP20 冻结函数与 `jianlian-telegram-poller`**）
- **分支 / 基线**：
  - 独立分支：`fix/deep-audit-batch2-p0-p1`（独立工作树 `D:\Jianlian\jianlian-deep-audit-batch2-20261217`）
  - 基线 `origin/main`：`af94db97e48556c82d4619fbf4a0308ebb426441`（已含 Batch 1 P0 + 客户注册热修，且 `20261217140000` 已获授权在正式库执行通过）

#### ① 第 1 轮逐行源码交叉复核结论（基线 `af94db97`）
1. **`[JL-P0-5SIM-EXP]` — 部分成立 + 新发现关联遗漏**：
   - 核实 `app/api/temp-phone/checkout/route.ts:424-443` 确实缺失 `payment_expires_at`（DB 兜底触发器默认 30m 与 15m 支付窗口漂移，无触发器环境直接令 `snpay-reconciliation-policy` 报 `order_frozen_context_invalid`）、`refund_status`、`refunded_amount`；
   - **新发现**：复用未支付幂等单时金额误用新报价而非 `existingOrder.total_amount`，且并发双击 `23505` 无回查复用。已一并修复。
2. **`[JL-P0-5MAIL-ST]` — 确认成立**：
   - 核实 `app/api/api-otp/checkout/route.ts:400` 硬编码 `status: "pending"`（违反 `orders_status_check`、阻断 `complete_order_payment`/过期任务/对账），全路由缺失 `appendGuestOrderCookie` 致游客付款后 404，且缺 `23505` 并发回查。已全部修复。
3. **`[JL-P0-5SIM-ARB / P1-5SIM-CRON]` — 确认成立 + 新发现关联遗漏**：
   - 核实 `finish/route.ts` 未限 `received` 且 `!refunded`、`cancel/route.ts` 缺终态白名单导致先 `/finish` 再 `/cancel` 套利退款、`lib/providers/fivesim/fulfillment.ts` 先退款后改 `refunded=true` 缺原子占位、写库失败未尽力撤回上游号且未传 `orderCode`、缺失后台超时退款 cron；
   - **新发现**：并发 `upsert(..., { ignoreDuplicates: true })` 撞唯一键时不报错却把多余新号写入 `order_deliveries` 造成错配。已全部修复并新增 `/api/internal/temp-phone/reconcile` 与 `ops/systemd/jianlian-temp-phone-reconcile.{service,timer}`。
4. **`[JL-P0-SNPAY-RF]` — 大部分成立 + 新发现关联遗漏**：
   - 核实 `app/api/admin/orders/[orderId]/refund/route.ts:270-311` 对超时/网络/验签失败一刀切置 `failed` 释放锁、导致重试生成新 `outRefundNo` 双退，且 `orders.refunded_amount` 存在无 CAS 并发覆写；
   - **新发现**：`querySnpayRefund` 已存在于 `snpay-core.mjs` & `snpay.ts` 但全仓零调用，且 `snpay-core.mjs:460-465` 将非 `"1"` 状态一刀切映射成 `"failed"` 且未校验 `out_refund_no`/`trade_no`/`money`。已同步修复 `snpay-core.mjs` 并在退款路由接线反查收敛。
5. **`[JL-P1-5MAIL-COUPON / KJZY-ADDON / EXP-SYNC / P2]` — 全部确认成立 + 新发现**：
   - 核实 `fivemail/fulfillment.ts` 缺优惠券与 `addon_amount` 折算、部分退款易误标整单 `refunded` 吊销已出号邮箱、`upsert` 冲突 `public_token` 失真；`kuajingzy/purchase-store.mjs` 漏扣 `addon_amount` 报 `PAID_ALLOCATION_INVALID`；`payment-session-service.ts` 订单 session 未继承 `orders.payment_expires_at`；`payment-callback-service.ts` 订单迟到账未写 `payment_reconciliations(manual_review)`；`auto-refund-to-balance.ts` fallback 取消佣金未重算 `promotion_balance`；`dashboard/series/route.ts:197` 漏 `'succeeded'`；`consistency/scanner.ts` `RF-001` 漏扣 `addon_amount` & `RF-002` 漏 `client_request_id`；6/7 供应商漏设 `summary.lastErrorCode`；
   - **新发现**：`bitrefill/live-fulfillment.ts:655` 抛 `BITREFILL_BALANCE_INSUFFICIENT:...` 与 `delivery-service.ts:197` 精确匹配 `BITREFILL_INSUFFICIENT_BALANCE` 名称及后缀均不匹配。已全量修复。
6. **`[JL-P0-RPC-SBSECRET]` — 确认成立 + 关键联动发现**：
   - 全库逐函数审计确认 29 个非冻结触发器/RPC（含重载）缺少三源 `sb_secret_` 检测（`20261202234000` 动态补丁因正则与函数名拼写遗漏了 `claim_supplier_fulfillment`/`record_supplier_fulfillment_outcome`/`claim_trc20_chain_transaction` 等），`upsert_system_error_event` 存在 `v_role is null` 绕过隐患；
   - **联动发现**：`protect_profile_sensitive_fields()` 必须允许 `auth.users` 改邮箱触发器经受控本地事务 GUC（`app.sync_auth_email_trigger = '1'`）仅更新 `email`/`email_changed_at`/`updated_at`（仍封锁其他敏感列）；全部 14 个（16 个签名）2026-07 BEP20 冻结函数严格未触碰。
7. **`[JL-P0-ECO-COOL / P1-REFUND-PERM / P1-MULTI-QTY / P1-EGRESS / P1-RESEND-OTP]` — 全部确认成立**：
   - 核实 `auth.users` 缺失 `AFTER UPDATE OF email` 触发器；`eco_transfer` 漏扣 `admin_adjustment` debit 且未强检邮箱一致/风控态；`super_admin_direct_order_refund` 在 `20261208210000` 意外回退为 `is_admin` 且未支持 `partially_refunded`/游客拦截/在途扣减；`system_auto_refund_order_to_balance` 部分退款未写 `partially_refunded` 且多返佣行会炸 `TOO_MANY_ROWS`；`refresh_order_fulfillment_status` 按交付行数计数导致单行聚合 `supplier_delivery`/`manual_delivery` 多件订单被降级为 `processing`。
8. **`[JL-P0-AUTH / P1-RESEND-MIG]` — 全部确认成立**：
   - 核实 `lib/email/provider.ts` 缺 `headers`/`tags`；`email-code-service.ts` 使用内存 `Map`；`send-code`/`order-query` 存在 10 分钟可重放 Turnstile pass；`reset-password-by-code` 缺 72 字节校验与全局会话吊销；`change-email` 缺一次性邮箱校验与防烧码顺序；`/api/internal/email/process` 缺回环/限流与 systemd worker 模板；全仓 9 处 IP 提取策略不统一且信任可伪造 `x-forwarded-for[0]`；`AuthScreen` 登录模式误用 8 位注册校验、`/reset-password` 缺游客拦截；`admin/users/[userId]` 与 `cleanup-orphan-guests.mjs` 正则不兼容 `guest_<16>_<12>` 导致孤儿清理失效、`guest-session` 仅写 `user_metadata`、`/api/orders` 与 `ApiOtpWorkspaceClient` 未拦截游客假邮箱。已全面升级并直连 Resend HTTP（`/api/auth/register/{send-code,complete}` 与 `/api/auth/forgot-password/{send-code,reset}`）。
9. **`[JL-P1-EGRESS]` — 全部确认成立**：
   - 核实 `dashboard/{series,summary}` 最高拉取 21 万行且 `dashboard` 缓存命名空间连坐击穿；`/api/otp/[token]`（含 `?format=text` 终态永不缓存）、`api-otp/poll`、5SIM 轮询在未出码时高频写 DB；`admin/{users,payments,recharges,payments/reconciliations,finance/summary}` 存在全表拉取后 `.slice(0,20)`；交互轮询未付款每 5s `UPSERT payment_reconciliations`；回调日志单次 4 次写库。已全量切换 SQL 聚合 RPC（含未迁移平滑降级）、内存轮询冷却 + `?format=text` 60s 独立缓存、DB 级分页/筛选与交互轮询去写。
10. **`[JL-P0-FE / P1-FE]` — 全部确认成立（含 1 处路由纠偏）**：
    - 核实全部 12 项前端状态机与配置问题全部成立；**路由纠偏**：仓内无 `/orders/[orderNo]/pay` 页面，站内统一支付收银台路由为 `/payment?order=...`，故 `app/order-success/page.tsx`「前往支付」精确跳转 `/payment?order=...`。同时彻底抽离 `CountdownTimer` 叶子组件消除大页面 1Hz 全树重渲染，清理硬编码个人邮箱 `gac000189@gmail.com`，兼容 `XILU_ECO_HUB_BASE_URL || XILU_ECO_HUB_URL`。

#### ② 新增数据库 Migration 清单与本地便携 PG17 实测证据（**尚未在任何远程 Supabase 数据库执行**）
- **新增 Forward-Only Migration 文件（2 份，均事务化、`lock_timeout=5s`、`statement_timeout=60s`、零历史数据回填、零 2026-07 BEP20 冻结函数改动）**：
  1. `supabase/migrations/20261217180000_non_frozen_rpc_sb_secret_compat.sql`（Batch A：升级全部非冻结域 29 个触发器/RPC 含重载至三源 `sb_secret_` 兼容检测，修复 `upsert_system_error_event` NULL 绕过，为 `protect_profile_sensitive_fields` 增加受控邮箱同步 GUC 放行，内建 14 个冻结 BEP20 函数物理黑名单保护与 postcheck 断言）；
  2. `supabase/migrations/20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql`（Batch B：新增 `on_auth_user_email_updated` 触发器；加固 `get_eco_transfer_out_eligibility`/`create_eco_transfer_out_atomic`；加固 `super_admin_direct_order_refund`/`get_order_refundable_amount`/`get_order_refundable_amount_excluding`/`system_auto_refund_order_to_balance`；修复 `refresh_order_fulfillment_status` 多件聚合交付；新增只读 `admin_dashboard_series_agg`/`admin_dashboard_summary_agg`；新增全 RLS `public.auth_email_otps` 与 `auth_lookup_user_by_email`/`auth_revoke_user_sessions`）。
- **本地便携 PostgreSQL 17 隔离集群实测证据**（`node tests/integration/batch2-migrations-pg17.mjs`，不读 `.env` 与任何云端数据库）：
  - 结果：**`ALL_BATCH2_PG17_CHECKS_PASSED=20`（20/20 PASS，0 fail）**：
    - Batch A + Batch B **双次连续幂等执行**通过；
    - 模拟 2026-07 BEP20 冻结函数 `settle_bep20_automatic_overpayment` **字节级 100% 未动**；
    - `sb_secret_` 无 JWT claim 模式跨支付/供应商/TRC20/BEP20充值/错误日志/Bitrefill 全放行；
    - 原生 `UPDATE auth.users SET email` 原子同步 `profiles.email` + `email_changed_at` 并触发 `EMAIL_CHANGE_COOLDOWN`，伪造 GUC 试图改 `balance`/`account_status` 均被拦截；
    - 生态划转实测扣除 `admin_adjustment` debit、拒绝邮箱不匹配与风控封禁账号；
    - 退款函数族实测拦截普通 `admin` 与 `@guest.jianlian.shop`、扣减在途 `refund_requests`、两次部分退款写入 `partially_refunded`、多行 `referral_commissions` 循环更新无 `TOO_MANY_ROWS`、跨单幂等冲突拦截，以及 **真实双 PG 会话并发退款竞争（strictly 1 wins, 1 rejected, refunded_amount=60）**；
    - `quantity = 5` 单行 `supplier_delivery` 调 `refresh_order_fulfillment_status` 保持 `delivered` 不降级；
    - `admin_dashboard_series_agg` & `admin_dashboard_summary_agg` 实测 PV/UV、含 `'succeeded'` 退款与 `anon` ACL 拒绝；
    - `auth_email_otps` RLS 锁定仅 `service_role`，`auth_lookup_user_by_email` 与 `auth_revoke_user_sessions` 实测通过。
- **正式库手工执行前置说明（目标项目 `Jianlian-shop` / `qvbovrvybirscaurwuov`，须老板审查授权后按顺序在 SQL Editor 先执行 `20261217180000` 再执行 `20261217181000`；严禁使用 `supabase db push` / `migration repair`）**：
  - **Precheck**：核对 Project ref 为 `qvbovrvybirscaurwuov`；只读确认 `20261217140000` 已就位，记录执行前 `orders`/`profiles`/`refund_requests`/`balance_transactions` 行数基线及 2026-07 冻结函数 `md5(pg_get_functiondef(oid))` 指纹；
  - **Postcheck**：确认 `auth_email_otps` 已开 RLS 且 `anon/authenticated` 无权限；确认 `admin_dashboard_{series,summary}_agg`、`auth_lookup_user_by_email`、`auth_revoke_user_sessions` 均为 `SECURITY DEFINER` 且仅 `service_role` 可执行；确认 `super_admin_direct_order_refund` 含 `is_super_admin` 与 `@guest.jianlian.shop` 拦截；确认 2026-07 冻结函数指纹与业务表行数零变化。

#### ③ 上线后同步配置与宿主机运维清单（须老板另行明确授权）
1. **Supabase Dashboard 必配安全开关（防绕过 Next.js 直打 GoTrue 注册/发信接口）**：
   - 登录 Supabase Dashboard -> 目标项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）-> **Authentication -> Attack Protection / Bot and Abuse Protection**；
   - 开启 **Enable Captcha protection**，Provider 选择 **Cloudflare Turnstile**，填入生产 Turnstile Secret Key（与站内 `TURNSTILE_SECRET_KEY` 同站点密钥对），阻断外部脚本跳过 `/api/auth/register/*` 直接轰炸 Supabase 原生 `/auth/v1/signup` 与 `/auth/v1/recover`；
   - 同步核对 `.env` 存在 `RESEND_API_KEY`、`TURNSTILE_SITE_KEY`（或 `NEXT_PUBLIC_TURNSTILE_SITE_KEY`）、`TURNSTILE_SECRET_KEY`、`TRUSTED_PROXY_MODE=cloudflare_nginx`（仅检查 present/missing，不打印值）。
2. **宿主机退役 Timer 停用清单（不再使用刘浩益旧渠道轮询，直降无意义 DB/日志流量）**：
   - 仓内 `ops/systemd/jianlian-liuhaoyi-*.{service,timer}` 文件因受历史回归契约与 Linux CI 校验约束保持未删；请在生产宿主机经授权后停用并禁用对应退役定时器：
     - `systemctl disable --now jianlian-liuhaoyi-recovery.timer`
     - `systemctl disable --now jianlian-liuhaoyi-wechat-recovery.timer`
     - 只读核验 `systemctl list-timers --all | grep jianlian-liuhaoyi` 确认已停止（**严禁触碰或重启 `jianlian-telegram-poller`**）。
3. **宿主机可选新增后台 Timer 模板（按需配置 `/etc/jianlian/*.env` `chmod 600` 后经授权启用）**：
   - 5SIM 接码超时自动巡检退款：`ops/systemd/jianlian-temp-phone-reconcile.{service,timer}`（每 2 分钟调用 `127.0.0.1:3001/api/internal/temp-phone/reconcile`）；
   - 异步邮件队列投递 Worker：`ops/systemd/jianlian-email-delivery-worker.{service,timer}`（每 1 分钟调用 `127.0.0.1:3001/api/internal/email/process`）。

#### ④ 全量自动化验证证据
- **Batch 2 新增 4 套单测**：`tests/unit/batch2-{payment-suppliers,auth-resend-and-guest,egress-bleed-stop,frontend-state-machine}.test.mjs` -> **42/42 PASS**；
- **全套 29 个核心单元与回归测试套件** -> **264/264 PASS（0 fail）**；
- **全量契约回归**：`npm run test:contracts` -> **91/91 PASS（0 fail）**；
- **本地便携 PG17 隔离迁移 + `sb_secret_` + 真实并发实测**：`node tests/integration/batch2-migrations-pg17.mjs` -> **20/20 PASS（`ALL_BATCH2_PG17_CHECKS_PASSED=20`）**；
- **TypeScript 严格类型检查**：`tsc --noEmit` -> **0 errors**；
- **Next.js 生产构建**：`NODE_OPTIONS=--max-old-space-size=3072 npm run build` -> **PASS（exit 0，112/112 静态页 + 全部动态 API 路由编译通过，零 `server-only` 泄露）**；
- **格式与红线核验**：`git diff --check` -> **0 warnings/errors**；`git diff -- supabase/migrations/202607* supabase/migrations/20261217140000*` -> **空（零触碰冻结域）**。

---

### [客户注册 Bug 热修 + 第 1 批 P0 + Supabase 流量止血上线] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-17）
- **当前阶段**：`Merged-Deploying`（独立分支 `fix/p0-batch1-refund-rpc-and-egress` 已合入本轮客户注册 3 项热修并通过全套验证，正式库 `20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql` 已获用户授权执行且 3/3 只读 postcheck 全绿，正按官方不可变发布流程合入 `main` 上线）
- **客户注册真实 Bug 根因与热修范围**：
  1. **根治注册验证后必现「密码强度不足」自毁 Bug**：用户先输密码再点发码时 `supabase.auth.signUp({ email, password: P })` 已把密码设为 `P`，填完验证码 `verifyOtp()` 确认账号后 `components/auth/AuthScreen.tsx` 原逻辑无条件再调 `updateUser({ password: P })`，触发 Supabase GoTrue `422 same_password` 并被 `lib/auth/password-policy.ts` 误译为「密码强度不足」且把用户强行登出；现改为内存记录本次 bootstrap 密码（不落 `sessionStorage`）、相同时跳过冗余 `updateUser` 并将 `isSamePasswordAuthError` 视为成功；
  2. **根治已确认邮箱反复点「获取验证码」弹绿色「已发送」但零发信假象**：`AuthScreen.tsx` 双 `signUp()` 路径显式检测 `Array.isArray(data.user.identities) && data.user.identities.length === 0`，明确提示「该邮箱已注册，请直接登录或前往忘记密码重设」，不再误导空等；
  3. **密码规则前台可视化与精准中文错误分层**：`lib/auth/password-policy.ts` 与 `AuthScreen.tsx` 增加 `8–72 字节（UTF-8）` 可见规则提示与实时校验，拆分 `<8`、`>72 字节`、`same_password`、`weak_password/pwned` 与已注册文案；
  4. **邮件可投递性补强**：`lib/email/provider.ts` 为 Resend HTTP 通道补齐默认 `Reply-To`（`input.replyTo || process.env.EMAIL_REPLY_TO || "Xilu@jianlian.shop"`）；Supabase Auth 侧注册发信向服务端直连 Resend HTTP API 迁移方案进入下一阶段 6-Agent 深度审计优化。
- **正式库 Migration 执行记录（`Jianlian-shop` / `qvbovrvybirscaurwuov`）**：
  - `supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql` 已通过 SQL Editor 执行返回 `Success. No rows returned`；只读 postcheck 确认 `complete_account_recharge_late_payment_manual_v1`、`publish_legal_document_atomic`、`system_auto_refund_order_to_balance` 3/3 均具 `SECURITY DEFINER`、`sb_secret_` 三源检测、`anon/authenticated=false`、`service_role=true` 及共享游客拦截。
- **回归验证**：`node --test tests/unit/auth-pending-signup.test.mjs tests/unit/disposable-email-policy.test.mjs tests/unit/p0-batch1-refund-rpc-and-egress.test.mjs` **22/22 PASS**、`tsc --noEmit` **0 errors**、`npm run test:contracts` **91/91 PASS**、`npm run build` **112/112 静态页 + 动态路由 PASS**、`git diff --check` **0 warnings**。

---

### [第 1 批 P0 分支 + UI/5mail 交叉审计 7 组真 Bug 全量修复] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-17）
- **当前阶段**：`Implemented-PR`（已在独立分支 `fix/p0-batch1-refund-rpc-and-egress` 完成 7 组真 Bug 全量修复与回归验证并推远端；待审核合并、生产库授权手工执行 Migration 与上线授权；严禁自动合并/自动部署）
- **分支 / 基线**：
  - 独立分支：`fix/p0-batch1-refund-rpc-and-egress`（基于上一提交 `878d3ae7` / 基线 `origin/main` `d626a5eb`）
  - **Migration 状态**：`supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql` **保持原样未动**（经交叉审计 100% 过关，尚未在任何远程库执行）
- **本次 7 组真 Bug 全量修复范围**：
  1. **`[UI P0-3, P0-4, P1-5, P1-6]` 根治 `EcoTransferOutModal.tsx` & `TurnstileWidget.tsx` 全部 7 个 Bug 及前后端 Turnstile 开关一致性**：
     - `components/eco-transfer/EcoTransferOutModal.tsx`：① 取消 Step 3 输金额自动挂载 `<TurnstileWidget>`，改为输完合法金额后点击「人机验证并发送确认码」（`eco-cf-trigger-btn`）才原地展开挂载（未配 Turnstile 时保持直接发码）；② 切入 `showOtpOverlay=true` 时采用严格互斥条件渲染彻底卸载 `<TurnstileWidget>`，根治 60 秒冷却归零后台复活偷发新码并作废当前有效码；③ `/send-otp` 失败时严禁自动递增 `cfResetSignal` 造成无限重试死循环，保留 `cooldownSec` 并展示红字错误与手动「重新验证」（`eco-cf-retry-btn`）；④ `useEffect([open])` 重开弹窗时清空 `amountInput`；⑤ 修复首屏骨架屏死代码（通过 `hasLoadedStatusRef` 首次进入走 `setLoading(true)` 渲染骨架屏，不再闪现 `¥0.00` 与 `本人邮箱：—`）；⑥ 验证码层右上角「重验」按钮（`eco-cf-reverify-btn`）补齐 `disabled={cooldownSec > 0 || sendingOtp}`；⑦ 切换目标站（Weave Tok ↔ 奶芙云）加入单调递增 `statusRequestSeqRef` 防慢响应竞态覆盖，并修复 Tailwind v3 无效类名（`shadow-2xs -> shadow-sm`、`duration-250 -> duration-200`）。
     - `components/security/TurnstileWidget.tsx`：`"error-callback"` 严禁调用 `onExpireRef` 防无限 reset 死循环，仅置 `setLoadError(true)` 并提供手动「点击重试」（`turnstile-manual-retry-btn`）。
     - `app/api/eco-transfer/send-otp/route.ts` 与 `status/route.ts` 统一使用 `isTurnstileConfigured()`，杜绝单侧只配 secret 漏配 site_key 死锁；同步补齐 `lib/i18n/dictionaries/account-promo.ts` 词条。
  2. **`[5mail P2-9]` 修复 `app/api/api-otp/orders/[orderNo]/poll/route.ts`**：
     - `inboxStyle` 已出码超过 7 天窗口的单刷强制校验 `access.allowed && access.upstreamPollAllowed`，禁止穿透请求上游 5mail；
     - 拼接缓存 `mailSummaries` 时跳过 `expiredReasons` 命中的已退款/超 30 天行，并统一使用 `row.id`（`peekCachedFivemailLatestMailByMailboxId` / `cacheFivemailLatestMailForMailbox`）作为缓存读写键。
  3. **`[JL-1]` 修复 `ops/systemd/jianlian-eco-transfer-retry-pending.service`**：
     - 消除 systemd `ExecStart=` 单引号内 `\"` 的 C-unescape 破坏，改用 `/bin/sh` 内建 `printf` 通过 stdin 喂给 `curl -K -` 传入 `X-Internal-Job-Secret`（避免密钥暴露于 `/proc/<pid>/cmdline`），空体 POST 默认走路由 `limit=20`。
  4. **`[JL-2]` 修复 `lib/consistency/scanner.ts`**：
     - `CONSISTENCY_SCAN_TABLE_COLUMNS.order_payments` 补齐 `provider_trade_no,business_type,payable_amount` 恢复 OP-005 重复渠道单号检测；
     - `safeSelect` 分页查询补齐 `.order("id", { ascending: true })` 消除跨页乱序漏行/重行。
  5. **`[JL-3]` 修复 `/api/settings/public` SWR 后台刷新 `cookies()` 越界、并发降级一致性与 `admin_badges` 死命名空间**：
     - `lib/supabase/server.ts` 新增无 Cookie 静态公开客户端 `getSupabasePublicAnonClient()`（`persistSession: false, autoRefreshToken: false`）；`lib/settings/server.ts`、`app/api/settings/public/route.ts` 与 `app/maintenance/page.tsx` 彻底脱离请求级 `cookies()`；`app/api/admin/pending-badges/route.ts` 亦避免在 SWR 闭包捕获请求级 `admin.supabase`；
     - `lib/settings/server.ts` 与 `app/api/settings/public/route.ts` 并发降级统一通过自定义 Error 携带 `degradedPayload`，确保并发 `inFlight` 等待者收到完全一致的降级响应；
     - 在全部工单/退款/代理/隐私写路由（`app/api/tickets/route.ts`、`app/api/admin/tickets/route.ts`、`app/api/admin/refunds/[refundId]/route.ts`、`app/api/admin/orders/[orderId]/refund/route.ts`、`app/api/account/agent-api/route.ts`、`app/api/admin/agents/route.ts`、`app/api/account/privacy/route.ts`、`app/api/admin/privacy-requests/route.ts`）补齐 `invalidateServerCache("admin_badges")`。
  6. **`[JL-4]` 修复 `lib/orders/auto-refund-to-balance.ts` fallback 状态机隐患**：
     - `isMissingRpcError` 移除过宽的 `msg.includes("system_auto_refund_order_to_balance")`，仅认 `42883` / `PGRST202` / `could not find the function`；
     - CAS 加款成功后若写 `balance_transactions` 失败（`txInsertErr`），保持 `status='processing'`（绝不置 `status='failed'` 误导双退），更新 `provider_status='balance_credited_ledger_pending'` 并异步发送 P0（`severity: "critical"`）Telegram 告警；
     - 命中 `REFUND_GUEST_USER_NOT_ALLOWED`（RPC 与 fallback 双路径）时异步发送脱敏 Telegram 告警（含订单号/金额/原因，不含邮箱 PII），提醒客服人工原路退款。
  7. **`[JL-5]` 修复 `internal-source` / `finalize` / `refund` / `hub-client`**：
     - `lib/eco-transfer/internal-source.ts` 不再读取未验签的 `x-eco-caller` / `x-eco-key-id`；`app/api/internal/eco-transfer/{finalize,refund}/route.ts` 验签前仅做来源 IP 兜底防洪限流，Ed25519 验签通过后再按已验签的 `verified.caller` / `verified.keyId` 限流；
     - `lib/eco-transfer/hub-client.ts` 将 `deterministic_reject` 收窄为显式 5 项安全业务拒收码白名单（`ONE_WAY_VALVE_BLOCKED`, `TARGET_ACCOUNT_NOT_FOUND`, `TARGET_ACCOUNT_DISABLED`, `EMAIL_NOT_VERIFIED`, `AUDIT_ORDER_EXPIRED`），其余非白名单 4xx 均归类为 `retryable_failure` 不触发自退。
- **测试与验证证据**：
  - 全量相关单测（含新增 UI 7 Bug 契约、5mail P2-9 行为测试与 JL-1~JL-5 运行时行为回归）：
    `node --test tests/unit/p0-batch1-refund-rpc-and-egress.test.mjs tests/unit/eco-split-modal-and-admin-perms.test.mjs tests/unit/xilu-eco-transfer.test.mjs tests/unit/server-egress-cache.test.mjs tests/unit/security-hardening-p2.test.mjs tests/unit/payment-hardening-and-p0-fixes-20261216.test.mjs tests/unit/snpay-v2-provider.test.mjs tests/unit/provider-adapter-conformance.test.mjs tests/unit/fivemail-api-otp.test.mjs` → **133/133 PASS（0 fail）**。
  - 全量契约回归：`npm run test:contracts` → **91/91 PASS（0 fail）**。
  - TypeScript 严格类型检查：`npm run typecheck`（`tsc --noEmit`）→ **0 errors**。
  - Next.js 生产构建：`npm run build` → **PASS（exit 0，112/112 静态页 + 全部动态 API 路由编译通过）**。
  - 格式校验：`git diff --check` → **PASS（0 errors）**；`git diff -- supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql` → **空（100% 原样未动）**。
- **操作红线遵守确认**：
  - 未直推/合并 `main`，未改动 `20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql`，未执行任何生产 SQL，未自动部署，未重启或触碰 `jianlian-telegram-poller`。

---

### [第 1 批 P0 修复 + Supabase 流量 90% 止血] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-17）
- **当前阶段**：`Implemented-PR`（独立分支已推远端，待审核合并、生产库授权手工执行 Migration 与上线授权；严禁自动合并/自动部署）
- **分支 / 基线 / 代码提交 SHA**：
  - 独立分支：`fix/p0-batch1-refund-rpc-and-egress`
  - 基线 `origin/main`：`d626a5eb`（已合入 UI 弹窗 `feat/ui-eco-split-modal-and-admin-perms`）
  - 代码提交 SHA：`8370abfa`（完整：`8370abfa3995a8612a07ff368dc744836dbb2058`）
- **新增数据库 Migration（尚未在任何远程库执行）**：
  - `supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql`（forward-only、事务化、`lock_timeout=5s`/`statement_timeout=60s`、零历史数据变更、零 BEP20 自动结算改动；已在本地临时隔离便携 PG17 验证双次幂等执行与 8/8 行为检查通过）
- **本次改动范围**：
  1. **`[P0-10A]` 自动退款 fallback CAS 失败吞钱修复**：`lib/orders/auto-refund-to-balance.ts`
     - fallback 抢占锁改为先写入 `refund_requests(status='processing', provider_status='system_balance_refund_processing', completed_at=null)`；
     - 5 次 CAS 失败时显式将 `refund_requests` 改为 `status='failed'`（`provider_status='balance_cas_failed'`）并写状态日志，绝不遗留 `succeeded` 脏记录；
     - `23505` 冲突分支必须反查 `balance_transactions` 确认已真实入账且归属一致后才允许返回 `idempotent: true`，否则返回失败错误码；
     - 显式校验 `balance_transactions` insert 返回的 `{ error }`，失败时标记 `refund_requests.status='failed'` 并返回 `BALANCE_LEDGER_INSERT_FAILED`；同步在 fallback 提前拦截 `@guest.jianlian.shop` 共享游客池退款并将幂等反查前置到 `payment_status` 检查之前。
  2. **`[P0-10B]` 12 月 3 个新 RPC 升级 `sb_secret_` 兼容 + 补扣 `addon_amount` + 拦截游客退款**：`supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql`
     - `public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text)`（源自 `20261208150000`）、`public.publish_legal_document_atomic(uuid, uuid, text)`（源自 `20261216120000`）、`public.complete_account_recharge_late_payment_manual_v1(...)`（源自 `20261216120500`）统一升级为对齐 `20261216210000` 的三源 `service_role` 检测（`current_setting('role', true) = 'service_role' or auth.role() = 'service_role' or current_setting('request.jwt.claim.role', true) = 'service_role'`）；
     - `system_auto_refund_order_to_balance` 补扣 `coalesce(addon_amount, 0)`（对齐商品净额上限与全额退款阈值）、双重拦截 `profiles.email` / `auth.users.email` 命中 `%@guest.jianlian.shop` 共享游客池退款（抛 `REFUND_GUEST_USER_NOT_ALLOWED`），并修复全额退款后相同 `request_id` 重试先判 `payment_status` 导致无法返回 `idempotent: true` 的顺序问题；
     - 严格保留三个函数原有的 signature、`SECURITY DEFINER`、`search_path`（`public` / `pg_catalog, public`）与 `service_role`-only ACL。
  3. **`[P0-4 & P2-3]` 跨站未送达孤儿单定时补推 + 4 处细节加固**：
     - 新增 `retryPendingEcoTransfersBatch()`（`lib/eco-transfer/service.ts`）、受控内部路由 `app/api/internal/eco-transfer/retry-pending/route.ts`（复用既有 `verifyInternalSecret`、前置 IP + 任务限流、`GET` 仅允许 `dry_run=1`、`POST` 8KB 有界读入）及 `ops/systemd/jianlian-eco-transfer-retry-pending.{service,timer}` 模板（每 5 分钟 `flock` 防重入，仅连接 `127.0.0.1:3001`），扫描 `eco_transfer_out WHERE status='pending_audit' AND hub_submitted_at IS NULL` 幂等补推 Hub，仅在 Hub 确认拒单（含 `AUDIT_ORDER_EXPIRED` → `audit_expired`）时安全调用退款 RPC，超时/5xx 严禁自退；
     - `lib/eco-transfer/service.ts` 调用 `refund_eco_transfer_out_atomic` 全部检查 `{ data, error }`（失败记日志、写 `hub_last_error` 并返 500，绝不谎称已退回）；`lib/eco-transfer/hub-client.ts` 将 4xx `AUDIT_ORDER_EXPIRED` 归类为确定性拒单；
     - `lib/eco-transfer/otp-service.ts` 错码计数升级为最多 5 次 CAS 重试循环，修复并发输错丢更新；
     - `app/api/internal/eco-transfer/{finalize,refund}/route.ts` + `lib/eco-transfer/internal-source.ts` + `lib/security/rate-limit.ts`：新增流式 32KB `readBoundedRawBytes` 防 chunked 绕过、补齐回环来源校验（拒绝带 Cloudflare/公网转发头请求返 403）、切离公网 `payment_callback` 改用独立 `eco_internal_callback` 限流策略。
  4. **`[Supabase 流量 90% 止血 + 2 个高价值小洞]`**：
     - `lib/analytics/page-view-buffer.ts` + `app/api/analytics/page-view/route.ts`：无 `sb-` Cookie 直接跳过 `supabase.auth.getUser()`；2.5s 防重改为进程内有界 LRU Map（10,000 上限）消灭 DB `SELECT`；进程内缓冲（12s 或满 50 条）批量 `insert`；
     - `lib/cache/server-memory-cache.ts` + `lib/cache/cache-tags.ts` + `lib/settings/server.ts` + `app/api/settings/public/route.ts`：接入 `"settings"` 命名空间 90s TTL（+30s SWR）内存缓存、`revalidateSiteSettingsCache()` 主动失效、公开接口响应头升级为 `public, max-age=30, s-maxage=60, stale-while-revalidate=120`；
     - `app/api/admin/pending-badges/route.ts` + `components/admin/AdminSidebar.tsx`：服务端接入 30s 缓存（支持操作后事件带 `?fresh=1` 强制刷新），前端切后台（`visibilityState === "hidden"`）暂停轮询 + `focus`/`visibilitychange` 30s 节流；
     - `lib/consistency/scanner.ts`：9 张大表全部从 `SELECT *` 改为精确列白名单（剔除 `metadata`/`product_snapshot`/`content`/`encrypted_content`/`delivery_status_snapshot`/`proof_urls` 等大 JSONB 与敏感大文本列）；
     - 顺手修复：① `app/api/otp/[token]/route.ts` 增加纯 IP 维度前置限流（`otp_proxy_ip`，60 次/分钟）防随机 Token 扫库；② `lib/payments/reconciliation-service.ts` 补齐 `"alipay_invoice"` 到 `expectedChannel` 映射，修复支付宝开票渠道对账必抛 `SNPAY_QUERY_CONTEXT_REQUIRED`。
- **测试与验证证据**：
  - 针对性单测（含新增 `tests/unit/p0-batch1-refund-rpc-and-egress.test.mjs` 与零入账守护）：`node --test tests/unit/p0-batch1-refund-rpc-and-egress.test.mjs tests/unit/xilu-eco-transfer.test.mjs tests/unit/security-hardening-p2.test.mjs tests/unit/payment-hardening-and-p0-fixes-20261216.test.mjs tests/unit/snpay-v2-provider.test.mjs tests/unit/provider-adapter-conformance.test.mjs tests/unit/fivemail-api-otp.test.mjs tests/unit/eco-split-modal-and-admin-perms.test.mjs` → **129/129 PASS（0 fail）**。
  - 真实本地便携 PG17 隔离迁移与 `sb_secret_` 实测（不读 `.env` 与远程库）：`node tests/integration/rpc-sb-secret-and-auto-refund-pg17.mjs` → **8/8 PASS（`ALL_PG17_CHECKS_PASSED=8`：双次幂等迁移、3 函数 SECURITY DEFINER/search_path/ACL 保留、`sb_secret_` 无 JWT claim 放行、`addon_amount` 扣除与全额退款、全额退款幂等重放、`@guest.jianlian.shop` 拦截、法务发布超管校验、过期充值 5% 费率仅入账本金、`anon`/`authenticated` ACL 拒绝）**。
  - TypeScript 严格类型检查：`npm run typecheck`（`tsc --noEmit`）→ **0 errors**。
  - 全量契约回归：`npm run test:contracts` → **91/91 PASS（0 fail）**。
  - Next.js 生产构建：`NODE_OPTIONS=--max-old-space-size=3072 npm run build` → **PASS（exit 0，112/112 静态页 + 全部动态 API 路由编译通过，零 `server-only` 边界泄露）**。
  - 格式校验：`git diff --check` → **PASS（0 errors）**。
- **正式库手工执行 precheck / postcheck 清单（目标项目 `Jianlian-shop` / `qvbovrvybirscaurwuov`，须老板审查授权后在 Supabase SQL Editor 手工执行；严禁走 `supabase db push` / `migration repair`）**：
  - **Precheck（执行前只读核对）**：
    1. 核对项目名与 Project ref 为 `Jianlian-shop` / `qvbovrvybirscaurwuov`；
    2. 只读确认依赖表/列/函数/唯一索引均就位：`orders.addon_amount` 存在、`public.is_super_admin(uuid)` 与 `public.is_admin(uuid)` 存在、`balance_transactions_business_unique` / `account_recharges_provider_trade_no_unique` / `payment_sessions_provider_order_unique` / `payment_sessions_provider_transaction_unique` 均为 `indisunique AND indisvalid`；
    3. 只读记录执行前 3 个函数定义与业务表行数基线（`orders`、`refund_requests`、`balance_transactions`、`legal_documents`、`account_recharges`）。
  - **手工执行**：在 SQL Editor 单次粘贴执行 `supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql`（预期返回 `Success. No rows returned`）。
  - **Postcheck（执行后只读核对）**：
    1. 查询 `pg_proc` 确认 `system_auto_refund_order_to_balance`（`search_path=public`）、`publish_legal_document_atomic`（`search_path=pg_catalog, public`）、`complete_account_recharge_late_payment_manual_v1`（`search_path=pg_catalog, public`）均为 `prosecdef = true`，`has_function_privilege` 对 `public`/`anon`/`authenticated` 全为 `false`、对 `service_role` 全为 `true`；
    2. 查询 `pg_get_functiondef(oid)` 确认 3 个函数均含 `current_setting('role', true)` 三源检测，且 `system_auto_refund_order_to_balance` 含 `addon_amount` 与 `@guest.jianlian.shop` 拦截；
    3. 核对业务表行数与执行前完全一致（零数据变更），BEP20 自动结算配置与函数未发生任何变化。
- **操作红线遵守确认**：
  - 未直推 `main`，未自动合并 PR，未执行任何生产 SQL/Migration，未动生产库任何数据，未自动部署，未触碰 `jianlian-telegram-poller` 与 `.env.local`，未开启 BEP20 自动结算。
- **上线后可选运维动作（须另行授权）**：
  - 若开启 `XILU_ECO_TRANSFER_ENABLED=true`，在生产机配置 `/etc/jianlian/eco-transfer-retry.env`（`chmod 600`）并启用 `ops/systemd/jianlian-eco-transfer-retry-pending.{service,timer}`。

---

### [历史归档 · UI 升级与老页面小新增] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-17）
- **当前阶段**：`Implemented-PR`（独立分支已推远端，待审核合并与上线授权，严禁自动合并/自动部署）
- **分支 / 基线 / 代码提交 SHA**：
  - 独立分支：`feat/ui-eco-split-modal-and-admin-perms`
  - 基线 `origin/main`：`fe93b7e5`（已包含 PR #181 `192e4b3e` 及紧随其后的英文 SSR SEO 修复 `fe93b7e5`）
  - 代码提交 SHA：`9acb3fbc`（完整：`9acb3fbc0ae9cb151a9467e9ac84c8ff5bb710a0`）
- **本次改动范围**：
  1. **余额互通「左右分栏大弹窗」+「先过 CF → 邮箱验证码原地覆盖 CF 内容框」+ 服务端 Turnstile 强校验**：
     - `components/eco-transfer/EcoTransferOutModal.tsx`：保持 `/account`（`paid_balance`）与 `/promotion`（`matured_commission`）触发入口与 Props 不变，升级为桌面端左右分栏 / 移动端上下堆叠大弹窗。
     - 左侧表单：① 目标站点选择（Weave Tok / 奶芙云，标注「单向只出不进」）+ 脱敏同邮箱核验状态（`maskEmailDisplay`）；② 资金来源单选卡（实充可用余额 vs 满 72h 可转返佣，附 72h 冻结中金额与审核冻结提示）；③ 划转金额（¥1.00 ～ ¥200.00、快捷金额 + 最大可转 + 严格最多 2 位小数校验）；④ 复用 `components/security/TurnstileWidget.tsx`，启用 Turnstile 时先展示 CF 验证框，验证通过后自动携新鲜 `turnstileToken` 触发发码并由 6 位邮箱确认码区域原地覆盖替换 CF 内容框（含 60s 倒计时）；修改目标站点/资金来源/金额或倒计时结束需重发时清空旧验证码并切回 CF 重新过人机验证，防旧 token 复用；未配置 Turnstile 时平滑降级直接展示邮箱验证码区；⑤ 完整状态提示横幅与提交按钮。
     - 右侧面板：① 置顶「规则说明」卡（本人同邮箱、转入目标站后仅限站内消费/不可提现/不可开票/不可再转出、人工终审与超 24 小时未审自动原路退回）；② 下方「资金变动记录」列表（刷新按钮、方向、金额、资金来源、实时审核状态标签：人工审核中 / 已完成 / 已退回、单号及推送延迟单「重试同步审核」按钮）。
     - 后端：`lib/security/turnstile-verify.mjs`（含 `.d.mts`）与 `lib/security/turnstile.ts` 保持向后兼容并支持 `requireWhenSecretPresent`；`app/api/eco-transfer/send-otp/route.ts` 在配置了 `TURNSTILE_SECRET_KEY` 时强制服务端验签 `turnstileToken`（不走 pass-cookie 绕过，防旧 token 复用），未配置时平滑兼容；`app/api/eco-transfer/status/route.ts` 仅返回公开 `turnstileEnabled` / `turnstileSiteKey`（不暴露任何 secret）。
     - 词典：同步补齐 `lib/i18n/dictionaries/account-promo.ts` 与 `lib/i18n/dynamic-patterns.ts` 中英双语翻译。
     - 单向阀零入账守护：继续物理严格「只出不进」，零跨站入账表/RPC/路由/UI。
  2. **老页面小新增（不新建多余一级菜单）**：
     - `/admin/settings` 管理员模块权限区块：`app/api/admin/settings/route.ts` 服务端返回 `currentAdmin.isSuperAdmin`；`app/api/admin/admin-users/route.ts` 在保留超管鉴权与限流前提下附带 `profiles(email, display_name)` 方便辨识；`app/admin/settings/page.tsx` 仅在 `super_admin` 登录时展示「管理员模块权限」分组 Tab，挂载 `components/admin/settings/AdminModulePermissionsPanel.tsx`，按 `ADMIN_MODULE_PERMISSION_KEYS` 动态渲染 4 个开关（`inventory.write` / `orders.status` / `orders.delivery` / `reports.export`），支持填写变更原因后 PATCH `/api/admin/admin-users/[userId]` 保存并实时反馈状态。
     - 5mail 接码页失效状态适配：新增共享纯模块 `lib/providers/fivemail/otp-expiry-ui.mjs`（含 `.d.mts`）；`app/api/api-otp/orders/route.ts` 与 `app/api/api-otp/orders/[orderNo]/poll/route.ts` 复用 `evaluatePublicOtpAccess` 只读输出 `revoked` / `poll_window_expired` / `link_expired` 精准 `expiredReason`（不写库、不改 `api_otp_mailboxes` 敏感列隔离契约）；`components/api-otp/ApiOtpWorkspaceClient.tsx` 与 `components/tools/ApiBatchOtpToolModal.tsx` 按三种 `reason` 展示友好中文/英文状态徽标与详细说明，并同步补齐 `lib/i18n/dictionaries/api-otp-docs.ts` 与 `lib/i18n/dictionaries/tools-tutorials.ts` 双语词条。
- **测试与验证证据**：
  - 新增并跑通针对性回归单测（含 Turnstile 服务端校验行为测试、左右分栏/CF 原地覆盖交互契约、单向阀零入账守护、超管模块权限契约与 5mail 三类失效 reason 行为/双语测试）：
    `node --test tests/unit/eco-split-modal-and-admin-perms.test.mjs tests/unit/xilu-eco-transfer.test.mjs tests/unit/security-hardening-p2.test.mjs tests/unit/fivemail-api-otp.test.mjs tests/unit/admin-audit-fixes.test.mjs tests/unit/security-guest-isolation.test.mjs tests/unit/security-delivery-liquid-modal.test.mjs tests/unit/flagship-home-and-modal-polish.test.mjs` → **46/46 PASS（0 fail）**。
  - TypeScript 严格类型检查：`npm run typecheck`（`tsc --noEmit`）→ **0 errors**。
  - 全量契约回归：`npm run test:contracts` → **91/91 PASS（0 fail）**。
  - Next.js 生产构建：`NODE_OPTIONS=--max-old-space-size=3072 npm run build` → **PASS（exit 0，112/112 静态页 + 全部动态 API 路由编译通过，零 `server-only` 边界泄露）**。
  - 格式校验：`git diff --check` → **PASS（0 errors）**。
- **操作红线遵守确认**：
  - 未直推 `main`，未自动合并 PR，未执行任何生产 SQL/Migration，未动生产库任何数据，未自动部署，未触碰 `jianlian-telegram-poller` 与 `.env.local`。
- **待审批上线检查项（须老板审查合并并另行授权后执行）**：
  1. 审查并合入本 PR 分支 `feat/ui-eco-split-modal-and-admin-perms` 至 `main`；
  2. 本次无新增数据库 Migration；若此前 `20261216210000_xilu_eco_balance_transfer_out.sql` 尚未在生产执行，仍须按下方阶段 C/D 清单先手工执行后再开启 `XILU_ECO_TRANSFER_ENABLED=true`；
  3. 若生产环境启用 Cloudflare Turnstile，请核对 `.env` 中 `TURNSTILE_SITE_KEY`（或 `NEXT_PUBLIC_TURNSTILE_SITE_KEY`）与 `TURNSTILE_SECRET_KEY` 均已就位（仅检查 present/missing，不打印值），上线后验证 `/account` 与 `/promotion` 弹窗内先过 CF → 邮箱验证码原地覆盖替换与重发切回 CF 重验流程；
  4. 按 `scripts/production-release.sh` 不可变发布（`NODE_OPTIONS="--max-old-space-size=3072"`，勿与 Weave Tok 并发构建，严禁重启 `jianlian-telegram-poller`）；
  5. 发布后使用 `super_admin` 账号只读核对 `/admin/settings`「管理员模块权限」Tab 可见性（普通管理员不可见）及 `/api-otp` 与批量接码工具对 `revoked` / `poll_window_expired` / `link_expired` 的提示展示。

---

### [历史归档 · 阶段 B] [Xilu Eco Transfer] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-16）
- **当前阶段**：`Implemented-PR`
- **协议版本**：`Spec v1.2`
- **分支 / 提交 SHA**：`feat/xilu-eco-balance-transfer-out-v1` / 代码提交 `47aa3afc`（基于 `origin/main` `bf9fd496`；本机未安装 `gh` CLI，分支已推远端，可直接通过 GitHub compare 链接一键建 PR）
- **协议 v1.2 核验结果**：
  - 金额整数分 `amount_cents`、时间戳 `int64` 秒、`owner_tg_id` 字符串、base64 双签：**PASS**
    - 全链路使用整数分 `amount_cents`（`100..20000`），PG RPC 内按 `round((p_amount_cents::numeric / 100.0), 2)` 落库，杜绝 JS 浮点误差；`frozen_at`/`expires_at`/`completed_at`/`refunded_at` 统一为 `int64` UTC 秒时间戳；`owner_tg_id` 校验为纯十进制数字字符串；Ed25519 HTTP 签名、规范串 SHA-256 原始字节流摘要及 `source_freeze_proof` 均严格采用 RFC 4648 standard base64（带 `=` padding）。
  - 精确内部回调路径与 `submit-audit` 超时不自退幂等重试：**PASS**
    - 回调路径冻结为 `/api/internal/eco-transfer/finalize` 与 `/api/internal/eco-transfer/refund`（原始字节流 `request.arrayBuffer()` 验签 + `±60s` 时间窗 + 持久化 `public.eco_internal_nonces` 防重放，仅允许 `hub` 调用方）。
    - `submit-audit` 仅在 Hub 返回确定性 4xx（`400/403/422`）时自动调用 `refund_eco_transfer_out_atomic(..., 'hub_rejected_4xx', ...)` 退回；遇网络超时/5xx 严禁自退，保留 `hub_submitted_at = NULL` 并支持前端/API 以原 `transfer_id` 与 `source_freeze_proof` 幂等重试补推（`action: "retry_submit"`）。
  - 72h 返佣冻结 + 改邮箱 72h 冷却 + 持久化 6 位 OTP + 洁净资金白名单正账本：**PASS**
    - `supabase/migrations/20261216210000_xilu_eco_balance_transfer_out.sql`（forward-only、`lock_timeout=5s`/`statement_timeout=30s`）扩展 `balance_transactions_business_type_check` 增加 `'eco_transfer_out'`/`'eco_transfer_refund'`、新增 `profiles.email_changed_at`（默认 `NULL`，不回填历史）并在 `app/api/account/security/change-email/route.ts` 换绑成功时写入（兼容未迁移环境）。
    - 新建 5 个 `SECURITY DEFINER SET search_path = pg_catalog, public` 且仅授权 `service_role` + 兼容 Supabase `sb_secret_` 的原子 RPC；`paid_balance` 严格排除 `admin_adjustment` 人工补偿 credit；`matured_commission` 采纳 Spec v1.2 方案 A，在单事务内自动成熟到期返佣并结算至主余额后再原子冻结扣款（递增 `clock_timestamp()` 保证 `promotion` → `eco_transfer_out` 流水连续性满足 `RB-006`）。
    - 上下文绑定 6 位邮箱 OTP 完全基于 `public.eco_transfer_otps` 持久化（无内存 `Map`）：TTL 300s、错 5 次作废、60s 冷却、每小时 ≤ 5 封、绑定 `target_site`/`fund_source`/`amount_cents`、含防钓鱼正文经 `lib/email/provider.ts` 发信；用户接口全面拦截游客账号与未验证邮箱。
  - 入账隔离（不可开票 / 无二次返佣 / 不可提现 / 不可再转出）：**N/A(Jianlian)** — Jianlian 物理严格「只出不进」，全仓与数据库无任何跨站入账表、入账 RPC、入账 API（`/credit`、`/lookup-email`）或入账 UI，已由单测 source-contract 与 PG17 集成测试双重锁死。
  - 单向阀门（禁入 Jianlian）与目标站独立熔断（¥200/h, ¥500/d）：**PASS** — Jianlian 侧通过表级 `CHECK (target_site IN ('weavetok', 'naifuair'))`、`transfer_id` 前缀校验、RPC 校验与服务层校验三重物理锁死仅允许单向出站至 `weavetok`/`naifuair`；目标站独立熔断由目标站实现。
  - Docker/Nginx 内网边界（`127.0.0.1` 收口与 `/internal/*` 精确 404）：**阶段 C/D 上线前置项（待老板授权）** — 生产机 Nginx `www.jianlian.shop` 当前仍为全量 `location / -> 127.0.0.1:3001`，本阶段严禁修改生产机配置；上线前须经老板授权补齐 `location ^~ /api/internal/eco-transfer/ { return 404; }` 与 `location ^~ /internal/eco-transfer/ { return 404; }`。
- **测试与验证证据**：
  - 单元测试与全仓零入账守护：`node --test tests/unit/xilu-eco-transfer.test.mjs tests/unit/security-guest-isolation.test.mjs tests/unit/security-delivery-liquid-modal.test.mjs tests/unit/flagship-home-and-modal-polish.test.mjs tests/final-business-logic-audit.test.mjs` → **31/31 PASS**（0 fail）。
  - 全量契约回归：`npm run test:contracts` → **91/91 PASS**（0 fail）。
  - 真实隔离 PostgreSQL 17 并发/幂等/ACL/RLS 集成测试（本地临时便携实例，不读 `.env` 与生产库）：`node tests/integration/xilu-eco-transfer-pg17.mjs` → **15/15 PASS**（`ALL_PG17_CHECKS_PASSED=15`：双次幂等迁移、PG 零入账对象、anon/authenticated ACL 拒绝、`sb_secret_` 兼容、拦截 `admin_adjustment` 套现、72h 返佣拆分与冻结拦截、方案 A 成熟并连续记账、RLS 越权隔离、改绑邮箱 72h 冷却、DB 单向阀与 ¥1–¥200 范围、真实双并发扣款严格 1 笔成功、幂等 `finalize` 阻断 `refund`、真实双并发 `refund` 严格 1 次退回并阻断 `finalize`、持久化 Nonce 防重放）。
  - TypeScript 严格类型检查：`node .\node_modules\typescript\bin\tsc --noEmit` → **0 errors**。
  - Next.js 生产构建：`NODE_OPTIONS=--max-old-space-size=3072 npm run build` → **PASS（exit 0，112/112 静态页 + 5 个动态路由 `/api/eco-transfer/{status,send-otp,submit}` 与 `/api/internal/eco-transfer/{finalize,refund}` 全绿，零跨站入账路由，零 `server-only` 边界泄露）**。
  - 格式校验：`git diff --check` → **PASS（0 warnings）**。
- **登录收口与测试清库状态**：`N/A（Jianlian 严禁清库）`
- **阻塞项 / 需总控裁决事项**：无协议阻塞项。本阶段**严格未执行任何生产 SQL、未动生产库任何数据、未自动部署**。阶段 C/D 上线前置清单（须老板另行明确授权）：
  1. PR 审查合并后，在正式项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）Supabase SQL Editor 手工执行 `supabase/migrations/20261216210000_xilu_eco_balance_transfer_out.sql`（严禁走 `supabase db push`，严禁修改既有业务数据）；
  2. 在生产机 Nginx `www.jianlian.shop` server 块新增 `location ^~ /api/internal/eco-transfer/ { return 404; }` 与 `location ^~ /internal/eco-transfer/ { return 404; }` 并重载生效；
  3. 离线生成 4 组 Ed25519 密钥对后，向生产 `.env`（`chmod 600`）注入 `XILU_ECO_HUB_BASE_URL`、`XILU_ECO_JIANLIAN_KEY_ID`、`XILU_ECO_JIANLIAN_PRIVATE_KEY`（或 `*_FILE`）、`XILU_ECO_HUB_PUBLIC_KEY`（或 `*_FILE`），完成三站与 Hub 联调后再切换 `XILU_ECO_TRANSFER_ENABLED=true`（默认 `false` 安全关闭）；
  4. 按 `scripts/production-release.sh` 不可变发布（`NODE_OPTIONS="--max-old-space-size=3072"`，勿与 Weave Tok 并发构建，严禁重启 `jianlian-telegram-poller`）。

---

### [历史归档 · 阶段 A] [Xilu Eco Transfer] Jianlian 发卡网（GingLuyg1/Jianlian-shop）交接回报（2026-12-16）
- **当前阶段**：`Audit-Reviewed`
- **分支 / 提交 SHA**：`main` / 审计基线 `6fee84fe`（含 Spec v1.1 `7a8e06bb`，本审核交接记录推送后尚未创建开发分支、未动任何业务代码）
- **协议 v1.1 核验结果**：
  - 金额整数分 `amount_cents` 与换算公式：**PASS（附本仓落库适配要点）**
    - 本仓 `profiles.balance` 与 `balance_transactions.(amount, balance_before, balance_after)` 均为 `numeric(18,6)`，在 PostgreSQL RPC 内严格按 `round((p_amount_cents::numeric / 100.0), 2)` 换算、限定 `p_amount_cents BETWEEN 100 AND 20000` 可完全消除 JS 浮点误差。
    - 适配要点：`balance_transactions` 现有约束 `balance_transactions_business_type_check`（`supabase/migrations/20260623_payment_balance_transactions_compatibility.sql:23-24`）仅允许 `('account_recharge','order_payment','admin_adjustment','refund','promotion','system')`；施工时需在 forward-only Migration 中显式扩展为包含 `'eco_transfer_out'` 与 `'eco_transfer_refund'`（既可复用 `balance_transactions_business_unique` 部分唯一索引保证扣款/退回各自幂等，又满足 `lib/consistency/rules.ts` `RB-006` 流水连续性校验且不与订单退款/BEP20 结算混淆）。
  - Ed25519 规范串与双签（或单向出站）核验：**异议说明（需总控裁决 2 项 Wire-Level 冻结细节，未私自修改第 3 节协议）**
    1. **路径前缀冲突**：Spec 3.4 A 写 `POST /internal/eco-transfer/{finalize,refund}`，而 Spec 5.3 写 `app/api/internal/eco-transfer/{finalize,refund}/route.ts`（实际 Next.js 路由为 `/api/internal/eco-transfer/{finalize,refund}`）。实证核查本仓 `middleware.ts:33-42,130`：只有 `/api/*`（非 `/api/admin/*`）会直接短路放行且豁免维护模式；不带 `/api` 前缀的 `/internal/*` 在维护模式下会被重定向至 `/maintenance` 并触发多余的 Supabase SSR 初始化。由于 `<PATH_WITH_RAW_QUERY>` 进入 Ed25519 待签规范串，须由总控冻结 Jianlian 回调路径为 `/api/internal/eco-transfer/{finalize,refund}` 并在 Hub 侧统一对齐。
    2. **Proof 与 JSON 时间字段格式未冻结**：Spec 3.2 明确 `X-Eco-Timestamp` 为 `<unix_seconds_utc>`，但 Spec 3.3 `source_freeze_proof`（`<frozen_at>|<expires_at>`）、`hub_approval_proof`（`<approved_at>`）及 3.4 JSON 未规定时间编码格式（`unix_seconds_utc` 整数 vs RFC3339 无毫秒 vs Node `.000Z` 毫秒）。若三站与 Hub 序列化格式不一致，目标站验签必然触发 `DUAL_SIGNATURE_INVALID`。建议总控统一冻结为 **`unix_seconds_utc` 纯十进制整数字符串**（与 3.2 一致）。
    3. 本仓防重放 `X-Eco-Nonce` 建议落库至独立表 `public.eco_internal_nonces(caller, nonce, expires_at)`（TTL ≥ 120s），避免 PM2 重启丢失防重放窗口。
  - 72h 返佣冻结 + 改邮箱 72h 冷却 + 上下文绑定 6 位 OTP：**PASS（识别 3 项本仓缺口，施工阶段按 Spec 补齐）**
    1. **72h 返佣冻结已在本仓实现**：`supabase/migrations/20261201150000_referral_commission_freeze_period.sql` 与 `lib/promotion.ts:3` 已落地 `available_at = paid_at + interval '72 hours'`、订单退款自动撤销 `pending/available` 返佣、以及 `mature_my_referral_commissions()` / `transfer_promotion_commission_to_balance()`。但需注意：`profiles.promotion_balance`（独立成熟返佣池）与 `profiles.balance`（主余额池）目前分字段存放，施工需明确 `fund_source`（`paid_balance` vs `matured_commission`）的扣减与洁净池口径（见下方阻塞/裁决项 #3）。
    2. **改绑邮箱 72h 冷静期本仓尚未落库**：`app/api/account/security/change-email/route.ts:98-102` 目前仅更新 `profiles.email` 与 `updated_at`，`profiles` 表缺少 `email_changed_at` 列。施工需新增 `profiles.email_changed_at timestamptz`（默认 `NULL`，不回填旧数据防误伤老用户），在 `change-email` 成功时写入 `now()`，转出前严格拦截 72h 内改绑账号返回 `EMAIL_CHANGE_COOLDOWN`。
    3. **上下文绑定 6 位 OTP 必须独立持久化建表**：本仓现有 `lib/security/email-code-service.ts:18` 为进程内存 `Map`（重启丢失、TTL 固定 10 分钟、未绑定 `target_site` 与 `amount_cents`、无每小时 5 封持久化限流）。施工禁止复用该内存 `Map`，须新建 `public.eco_transfer_otps`（仅 `service_role` 可操作）严格落实 Spec 3.5（TTL 300s、最多错 5 次作废、60s 冷却、每小时 ≤ 5 封、含金额/源站/目标站防钓鱼正文、由 `lib/email/provider.ts` 通过已验证 `Xilu@jianlian.shop` 发信），并在用户路由强制校验正式账号（拒绝 `isGuestAuthUser(user)` 与 `email_confirmed_at IS NULL`）。
  - 入账隔离（不可开票 / 无二次返佣 / 不可提现 / 不可再转出）：**N/A(Jianlian)** — Jianlian 严格物理「只出不进」，代码库与 Supabase Migration 禁止创建任何跨站入账表、入账 RPC、入账 API（`/credit`、`/lookup-email`）或入账 UI，并以自动化 source-contract 守护测试锁死。
  - 单向阀门（禁入 Jianlian）与目标站独立熔断（¥200/h, ¥500/d）：**PASS**
    - Jianlian 侧在 `public.eco_transfer_out` 表级设置 `CHECK (target_site IN ('weavetok', 'naifuair'))` 与 `CHECK (transfer_id ~ '^eco_jl_(nf|wt)_[a-z0-9]{20}$')`，且服务层与 RPC 层双重拒绝对 `jianlian` 入站/自转；目标站独立熔断器（¥200/h、¥500/d）由 `weavetok` 与 `naifuair` 各自实现。
  - Docker/Nginx 内网边界（`/internal/*` 禁公网访问）：**异议说明（生产机上线前置项）**
    - 经对生产机 `nginx -T` 只读审计确认：`www.jianlian.shop` 当前仅配置了一条全量反代 `location / { proxy_pass http://127.0.0.1:3001; }`，**尚未配置**对 `/api/internal/eco-transfer/` 或 `/internal/eco-transfer/` 的公网拒绝规则。
    - 施工与部署前置要求：上线前须经老板授权，在生产机 Nginx `www.jianlian.shop` server 块新增精确封堵规则（`location ^~ /api/internal/eco-transfer/ { return 404; }` 及 `location ^~ /internal/eco-transfer/ { return 404; }`），确保仅本机回环 `127.0.0.1:3001` 供 `xilu-eco-hub` 直连，同时不影响现有受控内部 Cron 路由。
- **测试与验证证据**：
  - 本阶段为严格只读审核（未改动业务代码、未执行 SQL、未发版），完成以下源码与环境核实：
    - 核读 `docs/payments/XILU-ECO-BALANCE-TRANSFER-SPEC.md`（Spec v1.1 全文 263 行）；
    - 核读 `supabase/migrations/20260623_payment_balance_transactions_compatibility.sql`、`20261201150000_referral_commission_freeze_period.sql`、`20261202190500_promotion_rpc_service_role_compat.sql`、`20261208150000_system_auto_refund_order_to_balance.sql`；
    - 核读 `middleware.ts`、`app/api/account/security/change-email/route.ts`、`app/api/account/security/send-code/route.ts`、`lib/security/email-code-service.ts`、`app/api/referrals/route.ts`、`app/api/account/balance-transactions/route.ts`、`lib/consistency/rules.ts`、`lib/promotion.ts`、`app/promotion/page.tsx`、`app/account/page.tsx`；
    - 生产机只读审计 `nginx -T`（确认 `www.jianlian.shop` 缺 `/api/internal/eco-transfer/` 封堵规则）；
    - 正式库（`qvbovrvybirscaurwuov`）只读无 PII 聚合统计确认：
      - `balance_transactions` 现有分布：`account_recharge/credit=26`、`order_payment/debit=28`、`refund/credit=10`、`system/credit=3`（BEP20 结算）、`admin_adjustment/credit=3`、`admin_adjustment/debit=3`；
      - `referral_commissions` 现有分布：0 条；
      - `auth.users` 现有聚合：`total=83`（`guest=26`、`confirmedReal=49`、`unconfirmedReal=8`）——验证强拦截 `isGuestAuthUser` 与 `email_confirmed_at IS NOT NULL` 必要且可行。
- **登录收口与测试清库状态**：`N/A（Jianlian 严禁清库）`
- **阻塞项 / 需总控裁决的协议变更建议**：
  1. **【P0 · 阻塞双签联调】冻结时间戳编码格式（Spec 3.3 & 3.4）**：请总控明确 `frozen_at`、`expires_at`、`approved_at`、`completed_at`、`refunded_at` 在 JSON 与 `source_freeze_proof` / `hub_approval_proof` 明文中的精确编码格式。建议统一冻结为 **`unix_seconds_utc` 纯十进制整数字符串**（与 Spec 3.2 `X-Eco-Timestamp` 保持一致），消除跨语言毫秒/时区格式差异导致的 `DUAL_SIGNATURE_INVALID`。
  2. **【P0 · 阻塞联调与验签】统一 Jianlian 内部回调路径前缀（Spec 3.4 A vs Spec 5.3）**：Spec 3.4 A 为 `/internal/eco-transfer/{finalize,refund}`，Spec 5.3 为 `app/api/internal/eco-transfer/{finalize,refund}/route.ts`（`/api/internal/eco-transfer/*`）。鉴于本仓 `middleware.ts` 仅对 `/api/*` 豁免维护模式与 SSR cookie 初始化，建议总控裁决 **Jianlian 固定采用 `/api/internal/eco-transfer/{finalize,refund}`**，并明确 Hub 侧配置与 Ed25519 `<PATH_WITH_RAW_QUERY>` 均使用该完整路径。
  3. **【P1 · 需确认资金口径】Jianlian 可转出洁净资金计算口径与 `fund_source` 行为**：
     - 现有余额 `profiles.balance` 为单一汇总池，历史含 `account_recharge`、`refund`、`system`（BEP20 实付结算）、`promotion` 及少量 `admin_adjustment`（人工调账）。建议 `paid_balance` 可转出上限取 `LEAST(profiles.balance, GREATEST(0, paid_credits - non_admin_debits))`（严格排除 `admin_adjustment` 人工赠送/补偿 credit，防止免费补偿套现）；
     - 推广返佣 `referral_commissions`（已带 72h 冻结）独立存放在 `profiles.promotion_balance`。当用户从 `/promotion` 发起 `fund_source = "matured_commission"` 转出时，请总控确认方案：**(A 推荐)** 在 `create_eco_transfer_out_atomic` 事务内自动先将到期 `pending` 返佣成熟为 `available`，若用户从 `/promotion` 转出则需全额或按规则先将成熟返佣结算至主余额后再原子冻结扣款（避免拆分单笔 `referral_commissions` 明细行），还是 **(B)** 要求前端引导先点「转入本站余额」再从实充/已转余额池转出？
  4. **【P1 · 容错与安全】`submit-audit` 网络超时半成功孤儿单处置 & 生产 Nginx 封堵前置**：
     - 若源站 `create_eco_transfer_out_atomic` 已扣款冻结，但推 Hub `/internal/v1/submit-audit` 遇到网络超时/5xx，源站**严禁自行退款**（防 Hub 实际已落库审批导致双花），建议源站落 `hub_submitted_at` 并以相同 `transfer_id` 幂等重试推送（配合 Hub `UNIQUE(transfer_id)`），仅当 Hub 返回确定性 4xx 拒绝或经 Hub 发起 `/refund` 才退回；
     - 生产机上线前需获得老板单独授权，在 Nginx `www.jianlian.shop` server 块新增精确封堵 `/api/internal/eco-transfer/`（及 `/internal/eco-transfer/`）公网访问规则。

---

### 附：Jianlian 阶段 B 施工技术核查备忘（待上述 P0/P1 裁决确认后，基于 `origin/main` 独立新分支施工）
1. **Supabase `sb_secret_` 密钥下的 `SECURITY DEFINER` 鉴权规范**：参考 `supabase/migrations/20261202190500_promotion_rpc_service_role_compat.sql:1-8`，本仓生产使用 `sb_secret_` 密钥，所有新建 RPC（`create_eco_transfer_out_atomic`、`finalize_eco_transfer_out_atomic`、`refund_eco_transfer_out_atomic`）必须：`SECURITY DEFINER SET search_path = pg_catalog, public`、`REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;`、并在函数体内用 `(current_setting('role', true) = 'service_role' OR coalesce(auth.role(), '') = 'service_role' OR coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role')` 鉴权，严禁仅判断 `current_user = 'service_role'`。
2. **Migration 事务与锁保护**：全量 forward-only，`set local lock_timeout = '5s'; set local statement_timeout = '30s';`，新增表 `eco_transfer_out`、`eco_transfer_otps`、`eco_internal_nonces` 均默认开启 RLS、拒绝 `anon/authenticated` 写权限（`eco_transfer_out` 仅允许 `authenticated` `SELECT` 本人记录，`otps/nonces` 全拒客户端访问）；严禁执行任何生产库 SQL 或修改任何既有用户/业务数据。
3. **前端改造范围**：仅在 `app/promotion/page.tsx` 与 `app/account/page.tsx` 挂载「单向转出至同邮箱 Weave Tok / 奶芙云」弹窗与转出记录展示（含目标账号预检、6 位邮箱确认码倒计时/防钓鱼提示、审核状态展示），并补全 `lib/i18n/dictionaries/account-promo.ts` 英文文案；绝不添加任何跨站入账 UI。
4. **验收测试清单**：单向阀 source-contract 守护测试（物理验证无任何入账表/RPC/路由/UI）、Ed25519 验签/时间窗/防重放单测、OTP 错 5 次/过期/冷却/每小时 5 封单测、并发扣款/幂等 `finalize` / `refund` 真实 PG 测试、`npm run typecheck` 与 `npm run build`。
