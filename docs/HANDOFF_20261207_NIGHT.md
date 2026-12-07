项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# Jianlian Shop 项目成果与进度交接（2026-12-07 深夜封板）

> **同步时间**：2026-12-07 23:40 (Asia/Shanghai)  
> **当前分支**：`main`（已同步至 `origin/main`）  
> **线上运行版本**：`13e8c58d1703066aab2418c91d27ddc07a4c5fd1`（`https://www.jianlian.shop/api/health` 实测 `status=ok`, `commit_sha=13e8c58d1703`）  
> **回滚基线**：`/www/releases/jianlian-shop-1829977a53f40b164bd0495451fd9112943f03bd`  
> **PM2 运行状态**：`jianlian-shop` (`online`, `restarts=0`)、`jianlian-telegram-poller` (`online`, `restarts=0`，全程未触碰)

---

## 一、2026-12-07 晚间至深夜全部上线成果

### 1. 「API 接码（5mail.io）」全栈业务线正式上线并全链路打通
- **全量 134 项真实 `g_api_*` 目录与实时定价**（`cb669ec9` → `d5358245` → `13e8c58d`）：
  - 与 `5mail.io` 公开商品目录逐项核对，完成全量 **134 项**真实 `g_api_*` `productCode` 与上游单价对齐，彻底修复此前不带前缀短代码触发的 `FIVEMAIL_CODE_902 (Product not found)` 问题。
  - `POST /api/internal/fivemail/sync` 已在生产执行成功：`syncedCount=134`、`skuSyncedCount=134`、`skuErrorCount=0`，同时自动下线旧版 44 项短代码记录与旧 SKU（保留历史订单外键）。
  - 实时定价采用币安 C2C USDT/CNY 买入价向上取整至 0.1（实测 `raw=6.68 → ceil=6.7`）：
    - **Instagram (`g_api_instagram`)**：维持原价 `+0 U`（`$0.05` → `¥0.34`）；
    - **其余全部 133 项**：统一 `+0.01 U`（例如 `g_api_chatgpt` / `g_api_claude` `$0.05 → ¥0.34`、`g_api_telegram` `$0.035 → ¥0.24`、`g_api_apple` `$0.07 → ¥0.47`、`g_api_mail` AnyMail 通用 `$0.13 → ¥0.88`）。
  - 桥接主商品 ID 为 `02720046-afc1-4d93-8de8-76b8108330b4`（`slug: api-otp-gmail-service`，`category_id = null`，已验证不出现在 `/products/all`）。
  - 内置中文行业黑话/别名搜索（搜「哈吉米 / 哈基米 / gemini」命中 `g_api_mail` AnyMail 万能通用邮箱，因为 5mail 上游无独立 Gemini 项目）。
- **脱敏中转网关与并发自动发货**（`cb669ec9` → `1829977a`）：
  - 发货处理器 `lib/providers/fivemail/fulfillment.ts` 已与生产库真实 RPC `claim_supplier_fulfillment` / `record_supplier_fulfillment_outcome` 完全对齐，按并发上限 5 自动申请原生 Gmail，写入 `public.api_otp_mailboxes` 并生成高熵不可预测 `public_token`。
  - 买家交付格式为 `邮箱<分隔符>https://www.jianlian.shop/api/otp/<token>`，绝不暴露上游 5mail Token / `uid`。
  - 自有中转接口 `/api/otp/[token]` 内置格式校验、限流与上游最小轮询间隔保护。
- **支付成功后自动直跳「批量接码工作台」并导入发货内容**（`13e8c58d`）：
  - 余额支付（`ApiOtpWorkspaceClient.tsx`）以及支付宝 / 微信支付 / USDT（`app/order-success/page.tsx`、`hooks/payment/useOrderPayment.ts`）支付成功后，API 接码订单均直接跳转至 `/api-otp?tab=workbench&order=<订单号>`。
  - 工作台自动轮询等待 5mail 并发出号落库，完成后自动选中并展示该笔订单的全部原生 Gmail 与中转 API 链接，支持一键全部并发取码、单条取码、复制与导出 TXT；点击「打开完整发货单」自动附带 `&stay=1` 避免循环跳转。
- **`/api-otp` 与 `/api-docs` 交互精修**（`30d1d91c` → `7bdcdfa3` → `d43e9d1c`）：
  - `/api-otp` 主容器上下高度与 `/products/account-recharge` 统一（`publicMainPanelHeightClassName`），双 Tab 顶栏统一高度并使用 `useSlidingIndicator` 平滑滑块。
  - 右侧下单台复用全站官方 `PaymentMethodSelect`、已删冗余单价胶囊，并提交标准 `REQUIRED_AGREEMENT_TYPES` 协议对象数组。
  - 基于 CSS `@property` 与 `hooks/use-dynamic-scroll-fade.ts` 实现动态顶底渐隐滚动遮罩（未滚动无顶罩、滚到顶部/底部平滑退场）。
  - `/api-docs` 左上角 Logo 统一为 `<JianlianBrandLockup>`，新增「API 邮箱接码中转（`GET /api/otp/{token}`）」文档章节。

### 2. 客服体验升级与后台经营数据精修
- **悬浮在线客服与三端消息撤回/删除**（`1a1de233`）：
  - `LiveChatBubbleWidget.tsx` 默认侧边半隐藏（露出一半），支持鼠标近场自动弹出、自由拖拽并吸附左右侧边持久保存位置。
  - 在线客服、用户工单中心、后台工单三端统一接入右键菜单 `ChatMessageContextMenu.tsx`（复制 / 撤回 / 删除），服务端校验归属权并记录后台审计日志。
- **后台 `/admin` 核心经营数据重构**（`cb669ec9` → `7bdcdfa3`）：
  - 优化核心 KPI 卡片视觉与趋势对比，新增用户卡片副文案明确为 `受邀注册 X · 累计用户 Y`（经生产只读核验：`profiles` 非游客累计用户 45 人、`referrals` 历史受邀注册 1 人，消除歧义）。

### 3. 生产数据库与环境变更记录（全部已执行并通过 Postcheck）
- **生产 Supabase 项目**：`Jianlian-shop`（Project ref：`qvbovrvybirscaurwuov`）
  1. `20261207200000_fivemail_api_otp_system.sql`：创建 `public.fivemail_services` 与 `public.api_otp_mailboxes`（均开启 RLS，仅服务端可读写敏感列）。
  2. `20261207221500_fivemail_order_binding_freeze.sql`：在 `public.create_order_with_item` 加入 `'fivemail'` 供应商白名单，跳过本地 `digital_inventory` 预留并冻结 `supplier_binding`。
  3. `20261207224500_fivemail_null_category_compatibility.sql`（已与单行锚点执行版本对齐，提交 `262b1e4c`）：仅对 `supplier = 'fivemail'` 的桥接商品放行 `category_id IS NULL` 并填充 `'API 接码专区'`。
  - 最终只读 Postcheck 实测：`create_order_with_item | prosecdef=true | has_fivemail=true | has_api_otp_category_fallback=true`。
- **生产环境配置与上游账户**：
  - 生产持久环境 `/www/jianlian-shop/.env.local` 已配置 `FIVEMAIL_API_KEY` 与 `FIVEMAIL_AUTO_PURCHASE_ENABLED=true`（`chmod 600`），且已做本地零明文 DPAPI 加密备份。
  - 5mail 上游账户 `gac000189` 实时余额验活正常（`$5.10`，此前旧短代码失败测试单 `JL202612071456317525` / `JL202612071508061718` 上游零扣费）。

---

## 二、公网线上验收结果（2026-12-07 23:39）

| 检查项 | 结果 | 详情 |
| --- | --- | --- |
| `GET https://www.jianlian.shop/api/health` | `200 OK` | `status=ok`, `commit_sha=13e8c58d1703` |
| `GET https://www.jianlian.shop/api/api-otp/catalog` | `200 OK` | `source=database`, `autoPurchaseReady=true`, `total=134`, `withSku=134`, `gapi=134`, `rate=6.7` |
| `GET https://www.jianlian.shop/api-otp` | `200 OK` | 正常渲染 |
| `GET https://www.jianlian.shop/api-docs` | `200 OK` | 正常渲染 |
| 本地单元测试 `tests/unit/fivemail-api-otp.test.mjs` | `3/3 PASS` | 覆盖 134 项唯一 `g_api_*` 代码、定价无浮点漂移、直跳工作台与安全契约 |
| 本地类型检查 `tsc --noEmit` | `0 errors` | 全仓通过 |

---

## 三、待办事项与下次接手建议

1. **实测一笔新 API 接码订单（低成本验证全闭环）**：
   - 在 https://www.jianlian.shop/api-otp 任选库存充足的真实项目（如 `Telegram` ¥0.24 或 `Claude` ¥0.34），下单 1 个用余额支付，验证：
     - 支付成功后直接跳入 `/api-otp?tab=workbench&order=<订单号>`；
     - 自动导入原生 Gmail 与 `https://www.jianlian.shop/api/otp/<token>`；
     - 发送一封测试验证码邮件后点击「一键全部并发取码」成功回显验证码。
2. **（可选）清理/退款两笔历史失败测试单**：
   - 订单 `JL202612071456317525`（¥0.37）与 `JL202612071508061718`（¥0.37）为切换 `g_api_*` 前的测试单，状态为 `processing / delivery_status=failed`，上游 5mail 未扣费，如需处理可在后台按标准退款流程退回账户余额。
3. **（可选）为 `POST /api/internal/fivemail/sync` 增加每日定时任务**：
   - 可参考现有 `jianlian-bitrefill-weekly-sync.timer`，在生产机配置每日 `00:03 Asia/Shanghai` 自动调用 `/api/internal/fivemail/sync`，让 134 项 API 接码售价自动跟随币安 C2C 汇率日更。
4. **（可选）修复历史基线 8 项单测漂移**：
   - 与本轮无关的历史提交（`45838f11` / `e47519d4`）残留少量单测断言漂移，后续可择机统一对齐。

---

## 四、安全与协作红线（保持不变）
- 严禁触碰或重启 `jianlian-telegram-poller`。
- 严禁对已通过 SQL Editor 手动执行的 Migration 运行 `supabase db push`、`migration up`、`migration repair` 或 `db reset`。
- 严禁在 Git、日志、文档或前端代码中暴露任何密钥、Token、源站 IP、密码或完整收款地址。
- 生产环境任何后续部署、环境修改或 SQL 执行须经用户针对具体目标、范围和回滚基线明确授权。
