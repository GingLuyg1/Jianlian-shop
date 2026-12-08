# Jianlian Shop 交接文档（2026-12-07 晚间同步）

> **同步时间**：2026-12-07 17:22 (Asia/Shanghai)  
> **当前分支**：`main`（已与 `origin/main` 同步，基线 `fc97416` + 本次交接提交）  
> **生产运行机**：新阿里云东京生产机（SSH 别名 `jianlian-prod`，旧机配置已彻底清除）

---

## 一、今日已完成成果汇总

### 1. 线上已发布与运维修复（均已实测通过）
- **生产环境 & 定时任务整理**：
  - 彻底清除旧停用机 SSH/known_hosts 残留，确认 `jianlian-prod` 正常免密发布；全程未触碰 `jianlian-telegram-poller`。
  - 修复生产库 8 款美国 `sch-*` SIM 商品短描述 `$number` 截断问题（线上 `BROKEN_DOLLAR_HITS: 0`，确认库存巡检脚本不会回写短描述）。
  - 修复生产 Supabase `pg_net` 定时任务 `expire-unpaid-orders-every-5-minutes`（`jobid=2`）指向规范域名 `https://www.jianlian.shop/api/internal/orders/expire?limit=10`。
  - 调整新机 systemd 定时器：
    - `jianlian-recharge-daily-rate.timer` → 每天 **`00:01:00 Asia/Shanghai`**，升级脚本 `/usr/local/sbin/jianlian-recharge-daily-rate.mjs` 为刷新**当日汇率**（`shanghaiDateOffset(0)`，保留人工覆盖不误改，已通过 `--probe-sources` 验活）。
    - `jianlian-bitrefill-weekly-sync.timer` → 每天 **`00:02:00 Asia/Shanghai`**，修复 `/usr/local/bin/jianlian-bitrefill-weekly-sync.sh` 中 `curl | head` 触发的 `curl (23)` SIGPIPE 报错。
- **教程、客服与转化体验**（`750c698` / `3ca32ef` / `cd2fafa` / `ca6926d`）：
  - Apple ID 教程更名为「Apple ID异常处理」，新增左图右文排查模块、调整 01/02 章节顺序、规范化链接与售后提醒断行。
  - 侧边栏「在线客服」更名为「联系我们」，接入 TG 群组/频道入口并隐藏裸链；新增持久化于根布局的工单式浮动在线客服气泡（支持细腻进出场动画、点外自动收起与切路由收起）。
  - 为 11 款在售 Gemini / Antigravity / Claude 商品补充自然 `metadata.sales_boost`（零假订单）。
- **Bitrefill 动态定价与单笔/每日风控**（`e985ac7` / `9338798`）：
  - 接入币安 C2C 认证商家 USDT/CNY 买入中位价并向上取整至 0.1（`6.71 → 6.8`），全量重算 1,188 个 SKU（哥伦比亚 20000 COP 已实测 `¥45.80`）。
  - 全链路实施 Bitrefill **单笔限购 15 张**：商品详情 API 仅下发安全公开字段 `max_order_quantity: 15`（零上游敏感字段泄漏），前端下单步进器/输入锁 15 张并展示提示，`/api/orders` 服务端硬拦截（`BITREFILL_QUANTITY_EXCEEDED`）。
  - 补充 Bitrefill 每日采购张数统计与北京时间 00:00 自动清零重置，接入履约限额与 Telegram 巡检日报。
- **动态一级分类全端展示 + 后台空分类残留修复**（`9338798`）：
  - 后台新增启用一级分类（如「其他服务」`q`）现已自动同步到桌面侧边栏、移动端抽屉、首页分类卡片与「分类直达」、`/products/category/[slug]` 与 `sitemap.xml`，且兼容 0 二级分类直属商品单栏展示。
  - 修复 `/admin/categories` 切换至空二级分类时右侧残留上一分类商品的 Bug。
- **人工代采发货完结（零利润记账）**：
  - 客户 `xuanyingziming@gmail.com` 订单 `JL202612070632461303`（Google Play 哥伦比亚区 20000 COP × 10，实付 ¥458.00）：已通过 Resend 发送含全部 10 组兑换码 + 10 份原始 PDF 附件的正式发货邮件，平台订单完结为 `completed / delivered`（`10/10`），并在 `supplier_fulfillment_requests` 录入代采成本 ¥458.00（`manual_proxy`，毛利记 ¥0.00）。

> 注：同期另一窗口已合并推送至 `origin/main` 的提交包括 `4c576b4`、`45838f1`、`e47519d`、`b2db5ef`、`fc97416`（单笔限额、用户风控、英文多语言等）。当前生产机运行版本为 `93387980f2cf`，下次发布时按需统一推进至最新 `origin/main`。

---

## 二、当前进行中成果：「API 接码」新业务线（5mail.io）

### 1. 上游接口调研已完成（`https://5mail.io/docs`）
- **API 网关**：`https://gapi.mailsapi.com`（全为 `GET`，Query 参数 `token=...`，返回 `{ code, message, data }`，`code === 0` 成功）。
- **品类覆盖**：仅原生 Gmail，共 **134 个** `Gmail API` 接码项目（ChatGPT、Claude、Cursor、Perplexity、Grok、OpenRouter、Apple、Amazon、AWS、Telegram、X、TikTok、Discord、AnyMail 通用等）+ 2 款 `Gmail Account` 成品号。
- **核心接口**：
  - `GET /api/code/email?token=...&productCode=...` → 返回 `{ uid, account, url }`（单次 1 个；简联后端并发调用 N 次实现批量出号）。
  - `GET /api/code/fetch?token=...&uid=...&codetime=...` → 返回 `{ code }`（每 3 秒轮询，`code=601` 表示等待验证码；错误码 `101` 缺货、`204` 未开通、`401` 余额不足、`502/503` 订单异常、`602` 账号不可用）。
  - `GET /api/user/balance?token=...` → 查询积分余额。
- **安全发货架构定案**：
  - 发货格式为 `邮箱----API链接`（支持自定义分隔符，多行输出）。
  - **关键安全原则**：绝不把 5mail 上游主 Token 直接发给客户！由简联服务端为每条邮箱生成不可预测独立短码，发货链接指向简联自有中转网关 `https://www.jianlian.shop/api/otp/<token>`，由服务端安全代理调用 5mail `/api/code/fetch`。

### 2. 本地全链路可交互原型已入库（可直接浏览器打开体验）
- **预览文件**：`docs/prototypes/api-code-ui-preview.html`（零依赖、纯本地打开、支持 `localStorage` 落单持久化、不含任何真实密钥）
- **包含完整 5 页联动体验**：
  1. **「API 接码」选购页（V1～V6 共 6 版无二三级侧栏 UI，位于侧边栏「其他服务」上方）**：
     - `V1` 卡片墙目录风 / `V2` 分屏极速下单台 / `V3` 工作室批采表格（支持多项目合并结算） / `V4` 聚光灯搜索+标签墙 / `V5` 买号+接码一体化 Tab / `V6` 暖玉 Bento+右侧指南。
  2. **API 接码专属下单结算页**：单品/多品批采、自定义 `邮箱----API` 分隔符、测试券 `API10`、多渠道支付 + 模拟并发出号进度条。
  3. **支付成功 & 实时出码页**：一键切换复制格式（`邮箱----API` / 仅邮箱 / 仅 API / `邮箱----验证码`）、导出 TXT、**页内直接一键全部并发轮询出码**。
  4. **API 接码专属订单查询页（Q1～Q3 共 3 版，区别于普通商城订单）**：
     - `Q1` 主从分栏工作台（推荐）/ `Q2` 可展开订单卡片流 / `Q3` 工作室全量邮箱总表（跨订单聚合取码与导出）。
  5. **「实用工具」新增「API 批量接码工作台」**：支持粘贴多行 `邮箱----API` 并发轮询、单刷、一键复制 `邮箱----验证码` 与导出 TXT。

---

## 三、下一阶段目标与直接接手步骤

1. **【待老板拍板】确认 UI 定稿**：
   - 打开 `docs/prototypes/api-code-ui-preview.html` 走一遍全流程，选定：
     - 选购页方案（`V1`～`V6` 选一版或指定融合方案）
     - API 订单查询页方案（`Q1`～`Q3` 选一版）
   - 同步确认加价/定价倍率规则（5mail 积分折合人民币售价规则）。
2. **正式开发与落地上线**：
   - **前端**：新增一级分类「API 接码」（排序置于「其他服务」上方）、专属下单/支付成功页、专属 API 订单查询页、以及 `/tools` 中「API 批量接码工作台」。
   - **数据库 & 后端**：新建 API 接码邮箱交付映射表（记录 `order_id`、`uid`、`email`、`public_fetch_token`、缓存验证码与状态），实现服务端并发取号、简联安全中转 `/api/otp/[token]`（带限流与缓存）、以及每日同步 5mail 134 个项目目录与余额预警。
   - **密钥安全配置**：将 5mail API Key 仅写入生产机 `/www/jianlian-shop/.env.local`（如 `FIVEMAIL_API_KEY`），严禁写入 Git、文档或前端 bundle。
3. **生产统一发版**：
   - 上线前核对 `origin/main` 含 `fc97416` 及新功能，走 `scripts/production-release.sh`（`prepare → smoke → switch`）无感切流，并验证 `jianlian-telegram-poller` 不受影响。

---

## 四、交接红线提醒
- 严禁触碰或重启 `jianlian-telegram-poller`（独立窗口维护）。
- 严禁在 Git、文档或前端代码中出现任何源站 IP、私钥、密码或 5mail API Key。
- 严禁运行 `supabase db push` 或重跑 Phase 1 权限收紧脚本。
