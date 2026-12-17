项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# 当前任务：2026-12-17 全部待办收口完成（线上运行正常，零阻塞）

## 2026-12-17 22:33：剩余待办全量清零与架构/审计/内容闭环

- **已完成并销账项**：
  - [x] **CONTENT-1（101 款国际 SIM / eSIM 详情全量质检 + 4 处「顺丰」清零 + 14 款 eSIM 补齐单次扫码切勿误删红线）**：对正式库 `Jianlian-shop`（`qvbovrvybirscaurwuov`）全部 101 款在售 `sch-*` 商品完成 8 区块/禁忌词/防扯皮红线逐项复核，留存 `0600` 备份 `/root/backups/sim-esim-17-pre-20261217.json`，无冲突乐观锁更新 17 款（清零 `sch-11-esim`/`sch-97-esim`/`sch-126-esim`/`sch-226-esim` 全部 4 处「顺丰」残留 + 为 14 款 eSIM 补齐单次扫码切勿删除红线）；全量 101 款数据库与公开 API 双重 Postcheck 全 `0` 缺陷（详见 `docs/HANDOFF_SIM_DETAILS_BACKLOG_20261217.md`）。
  - [x] **P2-4（BEP20 / TRC20 链上共享层重构）**：新增 `lib/payments/chain-decimal.mjs`（`.d.mts`）与 `lib/payments/chain-payment-shared.ts`（`server-only`），抽离 BEP20/TRC20 重复的精确 BigInt 十进制换算、订单所有权校验、会话/交易哈希状态机、支付会话与 `order_payments` 幂等落库、`prepare/finish_bep20_payment_completion` RPC 封装及 `getChainUserPaymentAction`，消除两处累计 ~888 行重复代码，新增 `tests/unit/chain-payment-shared.test.mjs`；全套单测/契约测试（91/91）、`tsc --noEmit`（0 errors）、`npm run build`（111/111）全绿。
  - [x] **ROADMAP-1（BEP20 后续自动结算只读代码与数据库依赖审计）**：在正式项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）完成全量只读元数据/ACL/函数体审计并落盘 `docs/audits/2026-12-17-bep20-auto-settlement-readonly-dependency-audit.md`；结论明确——**2026-07 冻结域 12 个 BEP20 RPC/触发器尚未兼容 `sb_secret_`（`current_setting('role', true)`），在单独立项解冻升级并通过 PG17 并发压测前，严格保持 BEP20 自动结算关闭，继续走人工复核**。
  - [x] **FEAT-1（商品级增值服务 Switch 开关）台账纠偏销账**：核实已在 `80ce514f` 完整落地代码与正式库表（`product_value_added_services`、`order_addons` 均为 `200 OK`，当前 0 条已配服务），属运营按需后台配置项，不再列为“未开工研发任务”。
- **暂缓保护项（刻意未改，防线上全员瘫痪）**：
  - [ ] **OPS-4（Supabase Dashboard Auth Captcha Protection）**：经源码逐行核查，当前登录（`AuthScreen.tsx:501,550`）与游客会话初始化（`app/api/auth/guest-session/route.ts:156`）调用 `supabase.auth.signInWithPassword` 时**未向 GoTrue 传 `captchaToken`**（Turnstile 已由 Next.js 服务端路由 `/api/auth/register/send-code`、`/api/auth/forgot-password/send-code` 与 `/api/auth/guest-session` 自身前置校验）。若现在直接在 Supabase Dashboard 强制打开 Captcha Protection，会瞬间导致全站正常登录与游客下单全部返回 `captcha verification process failed`！后续仅当需全站登录也强制过 GoTrue Captcha 且先改造前端登录+服务端游客初始化双链路传参后，再打开该开关。
  - [ ] **机场面板迁入 `/www/airport/`**：属跨项目独立基础设施排期，不在发卡网单仓单次变更范围内。

## 2026-12-17 22:13：本轮全部代码缺陷、黑客三站联防、微信 4.5% 费率与运维清理已销账上线

- **线上运行基线（已核验）**：生产 `jianlian-shop` 运行于 `12f780bff8a113e15069530b6dfa5c58ef741e0f`，`jianlian-telegram-poller`（pid `17256`）零重启稳跑 `10d22h+`，20 项 VPS 监控 `{"checked":20,"failed":[]}`，根分区 `71%`（可用 `14G`），`systemctl --failed` 为空。
- **今日已 100% 闭环并销账**：
  - [x] **P0-1 ~ P0-7 / P1-1 ~ P1-8 / P2-1 ~ P2-3**（`888d33b5` 已上线）：全部 18 项代码 Bug/暴露/性能/缓存/清理项清零；
  - [x] **P0-8 工单 WebShell 应急与三站联防**（`17b79bac` + 奶芙云 `f54b841` + Weave Tok `b1ecd2110` + Cloudflare 免费版边缘 WAF 已上线）：魔数/多态马/PDF 沙盒/禁外链 + `@blogwoman.com` 跨站封堵 + 攻击账号已禁用；
  - [x] **控制台与财务页核算统一**（`12f780bf` 已上线）：`/admin` 控制台复用 `/api/admin/finance/summary` 权威服务端口径，`/api/admin/finance/cost-data` 过滤未付/关闭单；
  - [x] **3 项人工核对全销账**：① 5SIM 历史单 `JL202612161212279788` 已确认 `status=refunded` 全额退回余额；② 正式库 `site_settings.finance_channel_fee_config_v1` 已备份并更新为 `version=4`（微信通道 `4.5%` / 提现 `1%` / 客出 `4.5%` / 商户净承担 `1%`）；③ 正式库全表老 Logo 排查 `products/skus/categories/email_templates/site_settings` 均为 `0` 处残留（仅 `media_assets` 1 条无引用旧素材）；
  - [x] **Batch 2 正式库迁移与运维清理全销账**：`20261217180000` 与 `20261217181000` 正式库执行并 Postcheck 通过、`scripts/production-release.sh cleanup` 释放旧 Release、停用 2 个退役六号易定时器、复位 4 个废弃 `jianlian-stock@*` `failed` 单元。
- **仅剩待排期的非阻塞长期/内容/产品需求**：
  1. [ ] **OPS-4**：Supabase Dashboard 开启 Auth Captcha Protection（Turnstile）；
  2. [ ] **FEAT-1（新需求）**：商品级增值服务 Switch 开关（`order_addons` + `orders.addon_amount`，待独立立项开工）；
  3. [ ] **CONTENT-1（内容运营）**：剩余 96 款国际 SIM / eSIM 详情页分批精磨 + 4 处「顺丰」文案残留清零（详见 `docs/HANDOFF_SIM_DETAILS_BACKLOG_20261217.md`）；
  4. [ ] **P2-4 / ROADMAP-1（中期架构，保持冻结）**：BEP20/TRC20 链上共享层重构及 BEP20 自动结算只读审计（暂不启用自动结算）。

---

## 2026-12-17 21:01：工单伪造图片投递 PHP WebShell 试探事件复盘与三站举一反三清单同步（历史归档）

- **零入侵核验 + 应急止血**：2026-12-17 20:28–20:41 来源 `218.190.x.x`（`j***2@blogwoman.com`）在工单 `GD-20261217-203131-29G5` 投递伪装为 JPEG 的 3.38KB PHP WebShell 并试探商品搜索单引号；已核验零入侵、零落盘、零资金损失，生产机 Nginx 已落盘 `/etc/nginx/conf.d/01-blocked-attackers.conf` 全站封禁生效。
- **举一反三复盘文档（抄送总控）**：已落盘 `docs/audits/2026-12-17-ticket-webshell-incident-and-cross-site-hardening.md` 并更新 `CURRENT_HANDOFF.md`，重点提请总控优先体检**奶芙云（PHP/Xboard）上传与 PHP 解析边界（P0）**、**三站后台外链图片管理员 IP 泄露与 `/admin/*` CSP 收紧（P0）**、**Cloudflare WAF 边缘拦截 SQLi/`.php` 扫描压降 Supabase Egress（P1）**、**三站上传基线与一次性邮箱黑名单联动（P1）**及**恶意上传自动告警（P1）**。
- **P0-8 代码加固分支**：`fix/ticket-upload-magic-bytes-20261217` 已完成工单图片/附件真实魔数与多态马拦截、禁外链、`/api/tickets/media` PDF 强制 `attachment` + `CSP: sandbox; default-src 'none'` 及 `@blogwoman.com` 封堵（单测/回归 15/15、契约 91/91、`tsc` 0 错），推送远端待审合入与发版。

## 2026-12-17 20:54：未完成任务同步快照（只读基线核验）

- **线上运行基线（已核验）**：生产 `jianlian-shop` 与 `jianlian-telegram-poller` 均 `online`（`restarts=0`），当前线上版本 `c82cf46660538da6d4b576b7ce70286092f56a07`，`/api/health` 返回 `200 OK`，最新错误日志为空；服务器根分区磁盘 `36G/49G`（`78%`，剩 `11G`）。
- **待人工确认收尾项（3 项，均不阻断当前交易）**：
  1. [ ] **历史 5SIM 卡单退款确认**：确认 `JL202612161212279788`（¥1.00，5SIM 领单修复前的历史卡单）是否已在后台订单管理完成退款；
  2. [ ] **后台微信 4.5% 通道费率对齐**：确认线上后台 `/admin/finance` → 通道费率设置中「微信支付」已保存为 `通道 4.5% / 提现 1% / 客出 4.5% / 核算损耗 1%`（历史已锁单利润不受影响）；
  3. [ ] **正式库老 Logo 历史地址排查**：在正式项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）SQL Editor 复查 `products` / `product_skus` / `categories` / `site_settings` / `media_assets` / `email_templates` 是否仍有旧路径残留（代码与静态资源层已清零）。
- **待授权运维与数据库核对项（按需安排）**：
  4. [ ] **清理生产机 `/www/releases` 旧版本**：当前磁盘已用 `78%`（剩 `11G`），下次发版前建议通过既有 `scripts/production-release.sh cleanup` 释放空间；
  5. [ ] **核对 Batch 2 运维项落地状态**：核实 `20261217180000_non_frozen_rpc_sb_secret_compat.sql` 与 `20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql` 远程执行状态、Supabase Dashboard Auth Captcha Protection（Turnstile）开启状态，以及生产宿主机停用退役 Liuhaoyi 定时器（严禁触碰 `jianlian-telegram-poller`）；
  6. [ ] **安全加固 P2 与基础设施排期**：后台细粒度模块权限、`/api/otp/[token]` 独立过期、CSP 渐进收紧；机场面板 `naifuair.com` 迁入预留 `/www/airport/` 目录（待排期）。
- **待开发产品需求（设计已定稿，未开工）**：
  7. [ ] **商品级增值服务 Switch 开关（C 端/B 端分层）**：结算页「支付方式」下方支持每商品配置 1 个或多个默认关闭的独立 Switch 开关（首批面向数字·社媒账号），硬性约束：`quantity === 1` 才生效（`>= 2` 自动取消禁用且服务端拦截）、服务端独立快照表 `order_addons` + `orders.addon_amount` 不污染库存与自动发货、不计入推广返佣、退款仅退商品售价至余额且预留未来质保补发扩展位。
- **国际 SIM / eSIM 商品详情页分批精磨与残留清理（实时盘点 2026-12-17，详见 `docs/HANDOFF_SIM_DETAILS_BACKLOG_20261217.md`）**：
  8. [ ] **剩余国家 SIM / eSIM 详情页逐批精磨 + 4 处「顺丰」残留清零**：正式库 `Jianlian-shop`（`qvbovrvybirscaurwuov`）在售 `sch-*` 商品共 101 款（英国 15 款已完成精磨入库，当前在售 5 款零残留）；按顺序继续精磨 **美国（18 款，含 3 款残留「顺丰」：`sch-97-esim`、`sch-226-esim`、`sch-126-esim`）** → **中国香港（33 款）** → **其余 25 个国家/地区（45 款，含日本 1 款残留「顺丰」：`sch-11-esim`）**，逐款核查运营商最新续费/保号红线，全部统一为「快递到付 / 免快递运费」文案；
  9. [ ] **（可选）实体物流卡「订单发货通知」邮件模板补强**：现有模板无冲突（不含“24小时”或“顺丰”），按需为实体卡补充「快递到付签收与无故拒收双程运费说明」。
- **全站代码、前端体验与定时任务体检待办（实时核验 `c82cf466`，详见 `docs/PENDING_TASKS_20261217.md`）**：
  10. [ ] **P0 代码真 Bug / 公网暴露 / 死链（8 项）**：全球接码价格排序失效（`app/api/temp-phone/catalog/route.ts:108` 写死 `a - a`）、公网暴露的 `/order-success/gift-card-preview`、Steam 图标 `.jpg` 404 死链、i18n 短词误伤乱码（`单邮箱`/`开头`）、英文注销确认写死中文阻断、`global-error.tsx` 硬编码中文、后台退款 `.or()` 过滤未清洗分隔符，以及并发分支处理中的工单附件魔数与 PDF 同源沙盒加固；
  11. [ ] **P1 性能 / 缓存 / 体验优化（8 项）**：客服气泡登录后双请求与无节流 `pointermove`、首页顶层定时重渲染与 600KB Logo/Banner 转 WebP、`/api/catalog/product-counts` 服务端缓存、`DialogContent` 小屏滚动兜底、退款页/收银台视觉材质统一、前台高频漏翻补齐、单测漂移/Lint 警告清理、Bitrefill 失败防卡死与 5mail 禁重定向；
  12. [ ] **P2 架构清理 & 废弃单元复位（5 项）**：大橘 (`daju`) 19 处残留清除、`mock-data.ts` 与依赖清理、`/checkout` 详情与翻译器按需懒加载、BEP20/TRC20 共享层重构，以及复位生产宿主机 4 个废弃 `jianlian-stock@{daju,didipifa,kuajingzy,xingxuan}.service` 的 `failed` 状态（2026-12-17 `00:02` Bitrefill 调价与 `12:00` 7 供应商统一巡检已确认全绿）。

---

## 2026-12-17 18:18：R1 红队 + 盲测 QA 双轨验收 12 项缺陷全量整改完成（`Implemented-PR (R1 Remediated)`）

- **分支 / 基线**：独立工作树 `D:\Jianlian\jianlian-deep-audit-batch2-20261217` 分支 `fix/deep-audit-batch2-p0-p1`（基于 `622c7ad3` 增量提交，共同基线 `origin/main` `af94db97`）；严格守住全部红线（未直推/合并 `main`、未触碰 2026-07 BEP20 冻结文件/函数、未执行远程 Supabase SQL、未自动部署、未触碰 `jianlian-telegram-poller`）。
- **7 项 P0 阻断缺陷闭环**：
  1. `[JL-R1-P0-DB1]`：`20261217180000` 扩充 DO 块正则覆盖 `deliver_digital_order`/`admin_deliver_order_item_manual` 全部 3 种真实历史形态（`20260709/20260720`、`20260722/20260811`、`20261203095000`），纳入 `get_admin_user_management_compatibility()`，豁免旧 4 参数纯透传 wrapper；
  2. `[JL-R1-P0-DB2]`：`20261217180000` 改用原地最小补丁更新 `protect_profile_sensitive_fields()`，兼容 `20260715` 黑名单与 `20260727` 白名单双基线（3 源 `service_role` + `jianlian.internal_email_sync = 'on'` 放行 + 白名单放行 `updated_at`）；
  3. `[JL-R1-P0-PAY1]`：`lib/payments/payment-callback-service.ts:685` 改为合法 CHECK 值 `"provider_paid_local_unpaid"`；
  4. `[JL-R1-P0-AUTH1]`：`app/account/security/page.tsx` 移除 `POST /api/auth/turnstile` 预消费，3 个发码按钮全部携带新鲜 `turnstileToken`（当前邮箱与新邮箱独立令牌）并在发码后立即重置；
  5. `[JL-R1-P0-AUTH2]`：`app/account/orders/page.tsx` 移除 `mode: "verify_turnstile"` 预消费改为 `mode: "email_send_code"` 携带 `turnstileToken` 并在 `finally` 重置，`app/api/order-query/route.ts:90` 补 `{ requireWhenSecretPresent: true }`；
  6. `[JL-R1-P0-ECO1]`：`lib/eco-transfer/hub-client.ts` 将 `"TOO_MANY_PENDING_AUDITS"` 加入安全自动退白名单（通用 429 保持可重试）并透传 `activePendingCount`/`maxPendingPerEmail`，`status/route.ts` 与 `EcoTransferOutModal.tsx` 透传展示待审配额并触顶前置拦截；
  7. `[JL-R1-P0-UI1]`：新增严格纯只读 API `GET /api/admin/eco-transfers`（鉴权 + 模块权限 + 脱敏邮箱 + 零写入口）及 `components/admin/finance/AdminEcoTransfersAuditPanel.tsx` 挂接至 `/admin/finance` 子 Tab。
- **5 项 P1 缺陷与回归测试闭环**：
  8. `[JL-R1-P1-DB]`：`20261217181000` 修复首次补绑邮箱不写 `email_changed_at`、`super_admin_direct_order_refund` 取消返佣加 `if v_full_refund then`、`refresh_order_fulfillment_status` 部分缺货保留真实 `delivered_quantity`；`reset-password-by-code/route.ts` 补 `supabase.auth.signOut({ scope: "global" })` 兜底；
  9. `[JL-R1-P1-PAY2]`：`finalizeConfirmedSnpayRefund` 更新 `refund_requests` 补 `.select("id")` 校验行数 `=== 1` 否则幂等返回跳过 CAS；`mapDirectRefundError` 补齐 `REFUND_GUEST_USER_NOT_ALLOWED`(400) 与 `REFUND_REQUEST_ID_CONFLICT`(409)；
  10. `[JL-R1-P1-DASH]`：`admin_dashboard_series_agg` 与 `hooks/admin/useAdminDashboard.ts` 补齐今日/昨日 24 小时分时桶、按日渠道统计、按日法币在线收款/充值通道费与净利润精准计算、去重买家数；
  11. `[JL-R1-P1-OPS]`：`/api/internal/email/process` 支持无空格 `X-Email-Worker-Secret` 且 systemd unit 改用该头消除 `curl -K` 截断 401；`/api/internal/temp-phone/reconcile` 改用独立限流 `temp_phone_reconcile`(60s/4) 并对齐全 hops + `cf-ray` 回环校验；`register/complete` 限制并转义 `inviteCode`；`auth-email-otp-service` 6 位码哈希混入服务端 pepper；
  12. `[JL-R1-P1-REGR]`：修复 5 套既有回归测试（8 个失败用例全部清零）。
- **自动化验证**：10 套核心与修复单测 **108/108 PASS**、7 套关联单测 **54/54 PASS**、3 套便携 PG17 集成压测（`batch2` **29/29** + `rpc-sb-secret` **8/8** + `xilu-eco` **15/15**）全绿、`npm run test:contracts` **91/91 PASS**、`tsc --noEmit` **0 errors**、`NODE_OPTIONS=--max-old-space-size=3072 npm run build` **PASS**、`git diff --check af94db97..HEAD` **exit 0**。详见根目录 `CURRENT_HANDOFF.md`。

---

## 2026-12-17 16:45：第 1 轮源码交叉复核 + Batch 2 全量修复 + PG17 隔离双次幂等/并发实测完成（`Implemented-PR`）

- **分支 / 基线**：独立分支 `fix/deep-audit-batch2-p0-p1`（基于 `origin/main` `af94db97`，已含 Batch 1 P0 + 注册热修，且 `20261217140000` 已获授权在正式库执行通过）；严禁直推/合并 `main`、未执行任何远程 SQL、未自动部署、未触碰 2026-07 BEP20 冻结函数与 `jianlian-telegram-poller`。
- **① 逐条交叉复核结论**：全部 10 大项（支付/5SIM/5mail/SNPay/7供应商、29 个非冻结域 `sb_secret_` 触发器/RPC、生态风控/退款超管与部分退款/多件聚合交付/Dashboard SQL 聚合/持久化 OTP、认证直连 Resend HTTP 与游客隔离、Supabase 流量二次止血、前端状态机与 1Hz 倒计时抽离）均经逐行代码核验成立（其中 `JL-P0-5SIM-EXP` 属应用层缺失叠加 30m 触发器漂移、`JL-P0-SNPAY-RF` 发现 `querySnpayRefund` 已存在但未接线且状态映射有缺陷、另有 `bitrefill` 余额不足错误码前后缀不匹配、`fivesim` 并发 `ignoreDuplicates` 错配、`protect_profile_sensitive_fields` 与 `auth.users` 改邮箱触发器联动、`order-success` 支付页路由为 `/payment?order=...` 等新发现均已一并精准收口）。
- **② 新增 Migration 清单与本地 PG17 实测证据（尚未在任何远程 Supabase 库执行）**：
  - `supabase/migrations/20261217180000_non_frozen_rpc_sb_secret_compat.sql`（Batch A：29 个非冻结域触发器/RPC 含重载三源 `sb_secret_` 升级 + 14 个 2026-07 BEP20 冻结函数物理黑名单保护）；
  - `supabase/migrations/20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql`（Batch B：`on_auth_user_email_updated` 触发器、`eco_transfer` 补扣 `admin_adjustment` debit 与风控邮箱校验、`super_admin_direct_order_refund`/`get_order_refundable_amount*`/`system_auto_refund_order_to_balance` 权限与多次部分退款/多行返佣防 `TOO_MANY_ROWS`、`refresh_order_fulfillment_status` 多件 `supplier_delivery`/`manual_delivery` 修复、`admin_dashboard_{series,summary}_agg` SQL 聚合 RPC、全 RLS `public.auth_email_otps` + `auth_lookup_user_by_email` + `auth_revoke_user_sessions`）；
  - 本地便携 PG17 实测（`node tests/integration/batch2-migrations-pg17.mjs`）：**`ALL_BATCH2_PG17_CHECKS_PASSED=20`**（双次幂等迁移、2026-07 冻结函数字节级未动、`sb_secret_` 无 JWT claim 放行、`auth.users` 改邮箱 72h 冷却、真实双会话并发退款严格 1 胜 1 败、多件聚合交付、Dashboard 聚合与 `auth_email_otps` RLS 全部通过）。
- **③ 同步 Supabase Dashboard & 宿主机运维清单（待老板授权）**：
  - Supabase Dashboard（`Jianlian-shop` / `qvbovrvybirscaurwuov`）：开启 **Auth Captcha Protection（Cloudflare Turnstile）** 防止脚本绕过 Next.js 直打 GoTrue 注册/发信接口；
  - 生产宿主机停用退役定时器：`systemctl disable --now jianlian-liuhaoyi-recovery.timer jianlian-liuhaoyi-wechat-recovery.timer`（仓内 unit 保留以满足既有回归测试与 CI 校验；严禁触碰 `jianlian-telegram-poller`）；
  - 可选按需启用新定时器：`ops/systemd/jianlian-temp-phone-reconcile.{service,timer}` 与 `ops/systemd/jianlian-email-delivery-worker.{service,timer}`。
- **④ 自动化验证**：Batch 2 新增 4 套单测 **42/42 PASS**、29 个核心回归单测套件 **264/264 PASS**、`npm run test:contracts` **91/91 PASS**、PG17 隔离实测 **20/20 PASS**、`tsc --noEmit` **0 errors**、`NODE_OPTIONS=--max-old-space-size=3072 npm run build` **PASS (112/112)**、`git diff --check` **PASS**。详见根目录 `CURRENT_HANDOFF.md`。

---

## 2026-12-17 15:04：客户注册 3 项真实 Bug 热修验证完成 + 正式库 `20261217140000` 执行验收通过

- **正式库执行（`Jianlian-shop` / `qvbovrvybirscaurwuov`）**：已获用户授权执行 `supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql`（`Success. No rows returned`），3/3 RPC 只读 postcheck 全部通过。
- **注册热修文件**：`lib/auth/password-policy.ts`、`components/auth/AuthScreen.tsx`、`lib/email/provider.ts`、`tests/unit/auth-pending-signup.test.mjs`。
  - 修复 `verifyOtp` 后无条件调用同密码 `updateUser({ password })` 触发 `422 same_password` 被误报「密码强度不足」并登出的自毁 Bug；
  - 修复已确认邮箱重复 `signUp()` 返回空 `identities` 却弹绿色「验证码已发送」假成功的问题；
  - 补齐 `8–72 字节` 可见密码规则、分层中文错误与 Resend HTTP 默认 `Reply-To`。
- **自动化验证**：单测 **22/22 PASS**、`tsc --noEmit` **0 errors**、`npm run test:contracts` **91/91 PASS**、`npm run build` **PASS (112/112)**、`git diff --check` **PASS**。

---

## 2026-12-17 14:15：交叉复核 7 组真 Bug 全量修复与回归验证完成（`fix/p0-batch1-refund-rpc-and-egress`）

- 分支：`fix/p0-batch1-refund-rpc-and-egress`（基于 `878d3ae7` / 基线 `origin/main` `d626a5eb`）。
- Migration：`supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql` **保持 100% 原样未动**，尚未在任何远程库执行。
- 7 组真 Bug 全量落实：
  1. **`[UI P0-3, P0-4, P1-5, P1-6]`**：`EcoTransferOutModal.tsx` 改为点击「人机验证并发送确认码」手动展开 `<TurnstileWidget>`、切入 `showOtpOverlay` 时彻底条件卸载防后台复活偷发、`/send-otp` 失败不自动 `setCfResetSignal` 改为手动「重新验证」、重开清空 `amountInput`、修复首屏骨架屏死代码、`eco-cf-reverify-btn` 补 `disabled={cooldownSec > 0 || sendingOtp}`、目标站切换加单调序号防竞态并修复 `shadow-2xs -> shadow-sm` / `duration-250 -> duration-200`；`TurnstileWidget.tsx` 的 `"error-callback"` 严禁调用 `onExpireRef` 并支持手动重试；`send-otp/route.ts` 与 `status/route.ts` 统一 `isTurnstileConfigured()`。
  2. **`[5mail P2-9]`**：`app/api/api-otp/orders/[orderNo]/poll/route.ts` 阻止 `inboxStyle` 超 7 天单刷穿透上游 5mail；缓存 `mailSummaries` 跳过 `expiredReasons` 命中行，统一使用 `row.id` 读写缓存。
  3. **`[JL-1]`**：`ops/systemd/jianlian-eco-transfer-retry-pending.service` 消除 `\"` C-unescape 破坏，改为 `printf` 经 stdin 喂 `curl -K -` 传 `X-Internal-Job-Secret`（不入 `/proc/<pid>/cmdline`），空体 POST 默认 `limit=20`。
  4. **`[JL-2]`**：`lib/consistency/scanner.ts` 的 `order_payments` 列白名单补齐 `provider_trade_no,business_type,payable_amount` 恢复 OP-005；`safeSelect` 补齐 `.order("id", { ascending: true })` 消除跨页乱序。
  5. **`[JL-3]`**：`lib/supabase/server.ts` 新增无 Cookie 静态客户端 `getSupabasePublicAnonClient()`，`/api/settings/public`、`lib/settings/server.ts`、`app/maintenance/page.tsx` 与 `pending-badges` 脱离 SWR 请求级 `cookies()`；自定义 Error 携带 `degradedPayload` 保障并发降级一致；工单/退款/代理/隐私 8 个写路由补齐 `invalidateServerCache("admin_badges")`。
  6. **`[JL-4]`**：`lib/orders/auto-refund-to-balance.ts` 收窄 `isMissingRpcError`（仅认 `42883` / `PGRST202` / `could not find the function`）；CAS 加款后写账本失败保持 `status='processing'`、置 `provider_status='balance_credited_ledger_pending'` 并异步发 P0 Telegram 告警；RPC 与 fallback 命中 `REFUND_GUEST_USER_NOT_ALLOWED` 均异步发脱敏 Telegram 告警提醒客服人工原路退款。
  7. **`[JL-5]`**：`internal-source.ts` 与 `finalize`/`refund` 路由将按 caller 限流移至 Ed25519 验签之后（验签前仅来源 IP 兜底防洪）；`hub-client.ts` 将 `deterministic_reject` 收窄为 5 个安全业务拒收码白名单（`ONE_WAY_VALVE_BLOCKED`, `TARGET_ACCOUNT_NOT_FOUND`, `TARGET_ACCOUNT_DISABLED`, `EMAIL_NOT_VERIFIED`, `AUDIT_ORDER_EXPIRED`）。
- 自动化验证：
  - 相关单测套件（含新增 7 组回归单测）：**133/133 PASS（0 fail）**；
  - `npm run test:contracts`：**91/91 PASS（0 fail）**；
  - `npm run typecheck`：**0 errors**；
  - `npm run build`：**PASS（exit 0，112/112 静态页 + 全部动态 API 路由）**；
  - `git diff --check`：**PASS（0 errors）**。
- 严格守住红线：未合并 `main`、未改写 Migration、未执行任何生产 SQL、未部署、未重启 `jianlian-telegram-poller`。

---

## 2026-12-17 13:32：第 1 批 P0 修复 + Supabase 流量止血独立分支交付完成（`Implemented-PR`）

- 独立分支：`fix/p0-batch1-refund-rpc-and-egress`（代码提交 `8370abfa`，完整 `8370abfa3995a8612a07ff368dc744836dbb2058`，基线 `origin/main` `d626a5eb`）。
- 新增 Migration（**仅生成并经本地临时隔离便携 PG17 实测双次幂等，未在任何远程 Supabase 库执行**）：
  - `supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql`
- 已交付内容：
  1. **`[P0-10A]` 自动退款 fallback 修复**：`lib/orders/auto-refund-to-balance.ts` 改为先写 `refund_requests(status='processing')`、5 次 CAS 失败显式改为 `status='failed'`、23505 冲突反查 `balance_transactions` 确认真实入账才允许返回 `idempotent: true`、严格校验 `balance_transactions` insert `{ error }`、拦截 `@guest.jianlian.shop` 共享游客池并提前幂等检查；
  2. **`[P0-10B]` 3 个 12 月新 RPC 加固 Migration**：`supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql` 将 `system_auto_refund_order_to_balance`、`publish_legal_document_atomic`、`complete_account_recharge_late_payment_manual_v1` 统一升级为三源 `service_role` 检测（兼容线上 `SUPABASE_SECRET_KEY`/`sb_secret_`），并在 `system_auto_refund_order_to_balance` 中扣除 `coalesce(addon_amount, 0)`、拦截 `@guest.jianlian.shop` 共享游客池、修复全额退款幂等重放顺序，保留原 signature/ACL/`search_path`；
  3. **`[P0-4 & P2-3]` 跨站孤儿单定时补推 + 4 处细节**：新增 `app/api/internal/eco-transfer/retry-pending/route.ts`（走 `verifyInternalSecret`）、`retryPendingEcoTransfersBatch()` 及 `ops/systemd/jianlian-eco-transfer-retry-pending.{service,timer}` 模板；修复 `lib/eco-transfer/service.ts` 调用 `refund_eco_transfer_out_atomic` 校验 `{ data, error }`（含 `AUDIT_ORDER_EXPIRED`）；修复 `lib/eco-transfer/otp-service.ts` 错码计数 CAS 循环防并发丢更新；`finalize`/`refund` 路由改为流式 32KB `readBoundedRawBytes`、补 `assertEcoInternalCallbackSource` 回环来源校验并切离 `payment_callback` 改用独立 `eco_internal_callback` 限流；
  4. **`[Supabase 流量 90% 止血 + 2 小洞]`**：`page-view` 无 `sb-` Cookie 跳过 `getUser()` + 进程内有界 LRU 2.5s 防重 + 12s/50 条批量 insert；`settings/public` 与 `lib/settings/server.ts` 接入 90s TTL `server-memory-cache` 并在 `revalidateSiteSettingsCache()` 主动失效 + 合理 `Cache-Control`；`pending-badges` 服务端 30s 缓存 + `AdminSidebar` 后台暂停轮询与 `focus` 30s 节流；`lib/consistency/scanner.ts` 9 张大表 `SELECT *` 改为精确列白名单；`/api/otp/[token]` 增加纯 IP 维度 `otp_proxy_ip` 前置限流；`lib/payments/reconciliation-service.ts` 补齐 `"alipay_invoice"` 渠道映射。
- 自动化验证：
  - 针对性单测（含新增 `tests/unit/p0-batch1-refund-rpc-and-egress.test.mjs`）：**129/129 PASS（0 fail）**；
  - 本地便携 PG17 隔离迁移双次幂等与 `sb_secret_` 实测（`tests/integration/rpc-sb-secret-and-auto-refund-pg17.mjs`）：**8/8 PASS（`ALL_PG17_CHECKS_PASSED=8`）**；
  - `npm run typecheck`：**0 errors**；
  - `npm run test:contracts`：**91/91 PASS（0 fail）**；
  - `NODE_OPTIONS=--max-old-space-size=3072 npm run build`：**PASS（exit 0，112/112 静态页 + 全部动态 API 路由）**；
  - `git diff --check`：**PASS（0 errors）**。
- 正式库待手工执行清单（`Jianlian-shop` / `qvbovrvybirscaurwuov`）：详见 `CURRENT_HANDOFF.md` precheck/postcheck 清单；严禁走 `supabase db push` / `migration repair`。
- 严格守住红线：未直推 `main`、未自动合并 PR、未执行任何生产 SQL、未动生产库任何数据、未自动部署、未触碰 `jianlian-telegram-poller` 与 `.env.local`、未开启 BEP20 自动结算。

---

## 2026-12-17 12:17：余额互通左右分栏弹窗（CF→OTP 原地覆盖）+ `/admin/settings` 超管模块权限 + 5mail 失效适配独立分支交付完成（已合入 `origin/main` `d626a5eb`）

- 独立分支：`feat/ui-eco-split-modal-and-admin-perms`（代码提交 `9acb3fbc`，基线 `origin/main` `fe93b7e5`，含 PR #181 `192e4b3e`）。
- 已交付内容：
  1. 余额互通左右分栏大弹窗与 Turnstile 服务端强校验：`components/eco-transfer/EcoTransferOutModal.tsx`（保持 `/account` 与 `/promotion` 入口不变，左栏表单含目标站「单向只出不进」与脱敏同邮箱核验、资金来源单选卡与 72h 冻结中金额、¥1.00–¥200.00 严格 2 位小数校验、先过 CF 后 6 位邮箱确认码原地覆盖替换且修改参数/重发切回 CF 防旧 token 复用、未配 CF 平滑降级；右栏置顶规则说明卡 + 资金变动记录列表含人工审核中/已完成/已退回与重试同步按钮）、`lib/security/turnstile-verify.{mjs,d.mts}`、`lib/security/turnstile.ts`、`app/api/eco-transfer/{status,send-otp}/route.ts` 及 `lib/i18n/{dictionaries/account-promo.ts,dynamic-patterns.ts}` 中英双语补齐；
  2. 老页面小新增（不新建多余一级菜单）：`app/api/admin/settings/route.ts` 返回 `currentAdmin.isSuperAdmin`，`app/api/admin/admin-users/route.ts` 附带管理员展示邮箱/名称，`app/admin/settings/page.tsx` 仅对 `super_admin` 展示「管理员模块权限」分组 Tab 并挂载 `components/admin/settings/AdminModulePermissionsPanel.tsx`（按 `ADMIN_MODULE_PERMISSION_KEYS` 动态渲染 4 个权限开关并支持勾选保存与状态反馈）；
  3. 5mail 接码失效状态适配：新增 `lib/providers/fivemail/otp-expiry-ui.{mjs,d.mts}`，在 `app/api/api-otp/orders/route.ts`、`app/api/api-otp/orders/[orderNo]/poll/route.ts`、`components/api-otp/ApiOtpWorkspaceClient.tsx`、`components/tools/ApiBatchOtpToolModal.tsx` 及 `lib/i18n/dictionaries/{api-otp-docs.ts,tools-tutorials.ts}` 完整适配 `revoked` / `poll_window_expired` / `link_expired` 三种 `reason` 的中英文友好提示；
  4. 自动化验证：Targeted 单测（含新增 `tests/unit/eco-split-modal-and-admin-perms.test.mjs` 与零入账守护）46/46 PASS、`npm run typecheck` 0 errors、`npm run test:contracts` 91/91 PASS、`NODE_OPTIONS=--max-old-space-size=3072 npm run build` PASS（112/112 静态页 + 全部动态 API 路由）、`git diff --check` PASS。
- 严格守住红线：未直推 `main`、未自动合并 PR、未执行任何生产 SQL、未动生产库任何数据、未自动部署、未触碰 `jianlian-telegram-poller` 与 `.env.local`。详见 `CURRENT_HANDOFF.md`。

---

## 2026-12-16 21:10：Xilu 三站余额互通 Spec v1.2（`bf9fd496`）阶段 B 独立分支交付完成（`Implemented-PR`）

- 独立分支：`feat/xilu-eco-balance-transfer-out-v1`（代码提交 `47aa3afc`，基线 `origin/main` `bf9fd496`）。
- 已交付内容：
  1. Forward-only Migration：`supabase/migrations/20261216210000_xilu_eco_balance_transfer_out.sql`（扩展 `balance_transactions` 约束、增 `profiles.email_changed_at` 不回填历史、建 `eco_transfer_out`/`eco_transfer_otps`/`eco_internal_nonces` 全开 RLS、建 5 个兼容 `sb_secret_` 的 `SECURITY DEFINER` 原子 RPC，采纳方案 A 自动成熟 72h 返佣并严格排除 `admin_adjustment`）；
  2. 协议与服务层：`lib/eco-transfer/{protocol.mjs,protocol.d.mts,config.ts,hub-client.ts,otp-service.ts,service.ts}`（冻结 `/api/internal/eco-transfer/{finalize,refund}`、`int64` 秒时间戳、`owner_tg_id` 字符串、standard base64、持久化 6 位 OTP、`submit-audit` 超时不自退且支持携原 `transfer_id` & `source_freeze_proof` 幂等补推）；
  3. API 与前端：`app/api/eco-transfer/{status,send-otp,submit}/route.ts`、`app/api/internal/eco-transfer/{finalize,refund}/route.ts`、`app/api/account/security/change-email/route.ts`（写 `email_changed_at`）、`components/eco-transfer/EcoTransferOutModal.tsx` 挂载至 `/account` 与 `/promotion`、补齐中英文词典与后台标签；
  4. 自动化验证：单测/零入账守护 31/31 PASS、契约回归 91/91 PASS、隔离便携 PG17 并发/幂等/ACL/RLS 集成测试 15/15 PASS、`tsc --noEmit` 0 错误、`npm run build` PASS。
- 严格守住红线：未执行任何生产 SQL、未动生产库任何数据、未自动部署、物理零跨站入账路径。详见 `CURRENT_HANDOFF.md`。

## 2026-12-16 20:28：Xilu 三站余额互通 Spec v1.1（`7a8e06bb`）只读审核完成（`Audit-Reviewed`）

- 已对照本仓支付/余额/推广返佣/账户安全源码、生产 Nginx 及正式库无 PII 聚合分布，完成 `docs/payments/XILU-ECO-BALANCE-TRANSFER-SPEC.md` 第 3 节协议与第 5.3 节改造清单的逐项审核；**未修改第 3 节协议、未动业务代码、未触碰生产库任何数据或 SQL**。
- 标准化第 8 节交接回报与需总控裁决的 4 项 P0/P1 条目（时间戳格式冻结、`/api/internal/eco-transfer/*` 路径前缀对齐、洁净资金池与 `matured_commission` 扣减口径、`submit-audit` 超时容错与 Nginx 内网封堵前置）已落盘至仓库根目录 `CURRENT_HANDOFF.md`。
- 下一步：等待总控裁决与老板审核确认后，再基于最新 `origin/main` 独立新建开发分支施工测试（不自动执行生产 SQL 或自动发布）。

## 2026-12-16 01:53：后台 API 申请记录全量留档、首页旧版清仓与主干整合上线（`b8f2251144ff`）

- 后台「API 申请记录」全状态留档与筛选（已拒绝/已移除记录不再消失且支持重新通过）、老版首页死代码与 18 张废图清仓（`f11c485f`），以及同期主干优化（截至 `47e7b115`）已统一发布至生产 `https://www.jianlian.shop` 并完成只读验收（`PRODUCTION_SWITCH=PASS`，`PM2_SAVE=PASS`，`/api/health` 返回 `200` / `commit_sha: "b8f2251144ff"`，服务器磁盘 `31G/49G` / `66%` / 剩 `17G`）。
- 详见交接文档：`docs/HANDOFF_20261216.md`。
- 下一步待办（按需推进）：
  1. 安全加固 P2（后台细粒度模块权限、`/api/otp/[token]` 独立过期、CSP 渐进收紧）；
  2. 机场面板 `naifuair.com` 迁入预留 `/www/airport/` 目录（待排期）；
  3. 后续发版时可按需通过 `production-release.sh cleanup` 清理较早的 `d2909cb5` 旧 release。

## 2026-12-15 03:28：全站 60Hz 低配优化、暖瓷充值/商城订单重构与首页精雕上线（`8180c49bdc42`）

- 全站 60Hz 低配自适配引擎、账号充值页与商城订单页无框暖瓷高定重构、首页黄金比例与滚轮缩放、背景陶瓷圆球停滞微浮、终屏错落品牌墙及导航更名已全部上线 `https://www.jianlian.shop`（`PRODUCTION_SWITCH=PASS`，`PM2_SAVE=PASS`，`CLEANUP_ASSESSMENT=PASS`，服务器磁盘 `30G/49G` / `64%` / 剩 `18G`）。
- 详见交接文档：`docs/HANDOFF_20261215.md`。
- 下一步待办（按需推进）：
  1. 安全加固 P2（后台细粒度模块权限、`/api/otp/[token]` 独立过期、CSP 渐进收紧）；
  2. 机场面板 `naifuair.com` 迁入预留 `/www/airport/` 目录（待排期）。

## 2026-12-15：经营趋势曲线重塑、首页比例、分类容灾与全站去上游化上线（`8ff8aa5c6ec8`）

- 后台经营趋势平滑渐变曲线与 10 色高区分度色盘、首页大屏正常比例与笔记本自动缩小、同域名 `/api/catalog/categories` 分类容灾与防误判 404、全站前台中英字典及生产 439 条商品描述去上游化（含 `0600` 备份）已全部完成并发布至生产环境 `https://www.jianlian.shop`（`PRODUCTION_SWITCH=PASS`，`PM2_SAVE=PASS`）。
- 详见交接文档：`docs/HANDOFF_20261215.md`。
- 下一步待办（按需推进）：
  1. 下次发版前先清理服务器 `/www/releases` 过期目录（当前磁盘 `76%`，剩余 `12G`）；
  2. 安全加固 P2（后台细粒度模块权限、`/api/otp/[token]` 独立过期、CSP 渐进收紧）；
  3. 机场面板 `naifuair.com` 迁入预留 `/www/airport/` 目录（待排期）。

## 2026-12-14：全站收尾与生产发版完成（`b457bc88d583`）

- 前台 UI 齐平与高定重构、全品类订单详情统一、全站英文覆盖（除数字/社媒账号外 100%）、低配电脑流畅度优化及老单 `JL202612090735459309` 收尾已全部完成并发布至生产环境 `www.jianlian.shop`。
- 详见交接文档：`docs/HANDOFF_20261214_FINAL_RELEASE.md`。
- 当前无阻断上线事项；后续按运营节奏推进新需求即可。

## 2026-07-29：BEP20 Phase 1 权限加固已完成

- PR #14 已合并；原始提交为 `53b2b87333fd16c74c4e67fbfcd6c4f3a971ddf7`，merge commit 为 `0a76d1051057d2bac6524a9eb5018f226f198ad8`。
- 已执行 Migration：`supabase/migrations/20260728230700_bep20_phase1_privilege_hardening.sql`。
- 测试项目 Jianlian-shop-test / `czuoivbfxzachiobdohw`：用户通过 SQL Editor 手动执行，返回 `Success. No rows returned`。
- 正式项目 Jianlian-shop / `qvbovrvybirscaurwuov`：用户通过 SQL Editor 手动执行，返回 `Success. No rows returned`。
- 两个环境的最终 postcheck 均确认：2 张目标表 RLS 已启用；PUBLIC/anon 无额外表权限；authenticated 仅保留目标 SELECT；service_role 表权限完整；客户端无异常列级 ACL；目标函数由 postgres 持有、为 SECURITY DEFINER、`search_path=public`，且仅 service_role 可执行。
- 精确计数：
  - `target_table_count = 2`
  - `rls_disabled_table_count = 0`
  - `unexpected_public_or_anon_table_privilege_count = 0`
  - `unexpected_authenticated_nonselect_count = 0`
  - `missing_authenticated_select_count = 0`
  - `missing_service_role_table_privilege_count = 0`
  - `unexpected_client_column_acl_count = 0`
  - `target_function_count = 1`
  - `unexpected_function_owner_count = 0`
  - `not_security_definer_count = 0`
  - `unexpected_search_path_count = 0`
  - `public_can_execute = false`
  - `anon_can_execute = false`
  - `authenticated_can_execute = false`
  - `service_role_can_execute = true`
- 未修改订单、余额、支付状态或链上交易业务数据；未部署；未开启自动结算。
- 不应重复执行该 Migration。SQL Editor 手动执行不会写入 Supabase Migration History；禁止使用 `supabase db push`、`migration up`、`migration repair` 或 `db reset --linked`。
- 下一任务：对后续 BEP20 自动结算相关 Migration 做只读代码和数据库依赖审计，暂不执行。

## 2026-07-27：只读欠额候选邮件告警

- 开发基线：`6e4a3ac9a56084892ff0909948199c688217e4bb`。
- 当前分支：`feat/bep20-underpayment-email-alert`。
- 目标：直接复用 Phase 2A `runMonitor()`，对候选和巡检故障发送安全、可抑制重复的 Resend 邮件。
- 安全边界：候选接口仅 GET；不调用结算 POST，不修改数据库、Migration、环境变量或 Cron。
- 生产状态：尚未安装、配置或发送真实邮件；Phase 2A Cron 保持不变。
- 自动结算：Disabled；收到告警后只允许管理员后台人工复核。

## 2026-07-23：BEP20 欠额转余额后台收尾

- 开发基线：`ae2e24a7952407e194f312718b69566253d824ab`；正式应用已部署该基线并完成基础健康检查。
- 当前分支：`feature/bep20-underpayment-admin-settlement-ui`。
- 已实现范围：超级管理员欠额候选列表、只读预检查、显式不可撤销确认、服务端结算入口、用户订单与余额流水展示，以及单会话 Migration 执行辅助工具。
- 数据库事实：`20260728`、`20260729` 已执行；`20260730` 文件不得修改或重跑。历史 `confirmed_at` 回填已完成且只读 postcheck 通过。
- 尚未执行：任何新的欠额余额结算、自动定时结算配置、生产 SQL/RPC/API、服务器部署。
- 发布结论：本分支仅完成应用、测试和运维工具准备；整个 BEP20 欠额结算能力仍需代码审查、部署授权和受控人工验收，不能宣称全面上线。

## 2026-07-23：BEP20 欠额转余额后台收尾

- 开发基线：`ae2e24a7952407e194f312718b69566253d824ab`；正式应用已部署该基线并完成基础健康检查。
- 当前分支：`feature/bep20-underpayment-admin-settlement-ui`。
- 已实现范围：超级管理员欠额候选列表、只读预检查、显式不可撤销确认、服务端结算入口、用户订单与余额流水展示，以及单会话 Migration 执行辅助工具。
- 数据库事实：`20260728`、`20260729` 已执行；`20260730` 文件不得修改或重跑。历史 `confirmed_at` 回填已完成且只读 postcheck 通过。
- 尚未执行：任何新的欠额余额结算、自动定时结算配置、生产 SQL/RPC/API、服务器部署。
- 发布结论：本分支仅完成应用、测试和运维工具准备；整个 BEP20 欠额结算能力仍需代码审查、部署授权和受控人工验收，不能宣称全面上线。

## 2026-07-23：BEP20 欠额转余额后台收尾

- 开发基线：`ae2e24a7952407e194f312718b69566253d824ab`；正式应用已部署该基线并完成基础健康检查。
- 当前分支：`feature/bep20-underpayment-admin-settlement-ui`。
- 已实现范围：超级管理员欠额候选列表、只读预检查、显式不可撤销确认、服务端结算入口、用户订单与余额流水展示，以及单会话 Migration 执行辅助工具。
- 数据库事实：`20260728`、`20260729` 已执行；`20260730` 文件不得修改或重跑。历史 `confirmed_at` 回填已完成且只读 postcheck 通过。
- 尚未执行：任何新的欠额余额结算、自动定时结算配置、生产 SQL/RPC/API、服务器部署。
- 发布结论：本分支仅完成应用、测试和运维工具准备；整个 BEP20 欠额结算能力仍需代码审查、部署授权和受控人工验收，不能宣称全面上线。

## 2026-07-23：BEP20 欠额支付确认状态缺口 Hotfix

- 分支：`fix/bep20-underpayment-confirmation-state`
- 基线：`af2b77b862ec5466a88a6e0ada68adac79a42a58`
- 运行时目标：确认数检查必须早于欠额/超额分类；最终 `underpaid` 首次写入服务端核验时间 `confirmed_at`。
- 数据修复目标：新增严格、幂等、fail-closed 的 `20260730` Migration，仅补 `confirmed_at`，不调用结算 RPC、不改变订单/支付/余额/库存/处置记录。
- 状态：Migration 未执行，正式目标订单未处理，欠额自动 Cron 未配置，管理员前端入口未完成；正式发布与数据处理等待人工授权。

更新日期：2026-07-22
目标项目：Jianlian-shop / `qvbovrvybirscaurwuov`

## 当前结论

- 当前 HEAD 为 `88b64e40b41e26a80218f9b993d1a6f8fc75896a`，与 `origin/main` 一致；支付、交付、Migration、测试和文档改动仍全部未提交。
- 有效期内精确足额付款使用链上区块时间和最早付款截止时间判断；`exchange_rate_expires_at` 不再否定已冻结订单金额。
- 有效期内合法超额付款使用未执行的 `20260727_bep20_automatic_overpayment_settlement.sql` 原子完成付款和余额入账，随后才调用数字交付。
- 过期订单普通用户自助 TxHash 入口已关闭；少付、迟到账、错误网络/合约/地址和多笔匹配 Transfer 不自动完成。
- 支付页、订单详情和抽屉复用安全交付组件；终态隐藏倒计时与无效确认进度。
- 发布前总审计已补充余额溢出保护、自动/人工超额结算串行锁、订单/充值跨业务 TxHash 保护，以及数据库成功但 HTTP 响应丢失的恢复逻辑。

## 尚未执行

- `20260727_bep20_automatic_overpayment_settlement.sql` 尚未在任何正式环境执行。
- 当前运行时代码尚未 commit、push 或部署。
- 尚未进行新的精确付款、自动超额付款、重复 TxHash 和跨业务 TxHash 正式验收。
- 未修改正式数据库、环境变量、Vault、Cron、订单、付款或交付数据。

## 下一步（仅保留发布流程）

1. 人工审查当前全部未提交 diff、只读审计 SQL 和上线手册。
2. 在正式项目人工执行 `production-bep20-automatic-overpayment-readonly-audit.sql` 的 preflight 查询，确认所有阻断计数为 0。
3. 单独授权后先执行 20260727 Migration，并完成函数权限、触发器、约束和财务一致性 postcheck。
4. Migration 通过后，由经营者确认两项正式阈值，并通过受保护配置 RPC 写入；Query 11 必须确认两个 private number value 有效。
5. 再提交、推送、构建并部署当前应用代码。
6. 依次完成最低金额精确付款、阈值内超额付款、超限人工审核、重复 TxHash、跨订单/充值冲突、余额账变和数字交付只读验收。
7. 任一账本、disposition、订单、支付或交付数量不一致时立即停止，不继续下一笔测试。

## 当前发布风险

- 未执行 20260727 Migration 前禁止部署会调用自动结算 RPC 的代码。
- `20260727` 已复用私有 `site_settings` 增加绝对 USDT 与超额比例双阈值；阈值初始为 null，任何缺失、格式错误或非正数都 fail closed 到 `manual_review`。建议讨论值 `20 / 2.0` 尚未经经营者确认，正式配置前不得启用自动超额验收。
- 旧三参数人工超额 RPC 已在未执行 Migration 中替换为四参数 service-role-only 签名；管理员 Route 先验证 Cookie super-admin，再显式使用 service-role client。Migration 到新应用 Ready 期间必须冻结人工超额入账操作。
- 正式结构必须由目标项目只读审计确认，不能从仓库 Migration 文件存在推断已经执行。

## 当前禁止事项

- 不执行 SQL、RPC、Migration 或生产 API。
- 不创建订单、付款、人工审核或交付。
- 不修改正式数据库、环境变量、Vault 或 Cron。
- 不部署、不 commit、不 push，不丢弃当前工作区修改。
