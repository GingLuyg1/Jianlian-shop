# Cloudflare 边缘静默防脚本 + 无感 Turnstile + 业务防误伤风控复刻手册

> **适用范围**：本手册基于 `jianlian.shop`（Cloudflare Free 免费套餐 + Next.js + 支付/鉴权接口）2026-12-19 实战落地并验收通过的方案整理，可直接复制到 **NaifuAir (`naifuair-web`)、WeaveTok (`weavetok-web`) 及其他 Web / 电商 / SaaS 项目**。
>
> **核心原则**：**把脚本与扫描器挡在暗处（Cloudflare 边缘 + 静默协议核验），真实浏览器买家 0 感知，同时完整放行 Google / Bing / Gemini / ChatGPT / Meta AI 等自然搜索与 AI 推荐流量。**

---

## 一、三层静默纵深架构总览

```text
[访客请求]
   │
   ▼
第 1 层：Cloudflare 边缘精准 WAF（5 条自定义规则）+ 仅限 POST 速率限制 + AI 迷宫
   ├─ 拦截：curl / Python / Playwright / HeadlessChrome / 扫描器 / 敏感路径探针 / 写接口洪水
   ├─ 放行：正常浏览器、微信/App 内置浏览器、Googlebot、Gemini / ChatGPT / Meta AI 检索、/api/payments/callback*、/api/webhooks/*、/api/v1/*、/api/health*
   └─ 避坑：Cloudflare Free 套餐切勿开启全局 Bot Fight Mode（会无差别拦截机房 IP 支付回调与 Webhook，且免费版不支持 WAF Skip 绕过）
   ▼
第 2 层：Cloudflare Turnstile 静默无感模式（Managed + interaction-only）
   ├─ 正常真人：后台静默拿 Token，页面完全不显示验证码框，无任何点击阻力
   ├─ 可疑流量：自动弹出交互核验；服务端强制一次性 siteverify，绝不放行未校验 Token
   ▼
第 3 层：应用服务端暗处脚本盾（cf-bot-guard）+ 防误伤业务风控（risk-service）
   ├─ 仅挂载在浏览器写入接口（下单、充值、拉起支付、注册/找回/游客 OTP），绝不挂在第三方回调或开放 API
   └─ 业务风控区分「小额换面额/误点重试」与「真实拆单洗钱/刷死通道」，不误伤真实买家
```

---

## 二、第 1 层：Cloudflare 控制台标准配置（Free 免费套餐即可全套落地）

Cloudflare Free 免费套餐包含：**5 条自定义规则（Custom Rules）+ 1 条速率限制规则（Rate Limiting Rule）+ AI 迷宫 + Cloudflare 托管规则集**。直接按下面逐项勾选/粘贴即可。

### 2.1 Bot 设置与 AI 检索策略（⚠️ 关键实测避坑）
路径：`站点 → 安全性 (Security) → 设置 (Settings)`（或 `Bots`）
1. **⚠️ Bot Fight Mode（Bot Fight 模式）— 免费版务必保持关闭（OFF）**：
   - **血泪实测结论（2026-12-19 线上验证）**：Cloudflare **Free 免费套餐**的全局 `Bot Fight Mode` 会对来自机房 / 云服务器 IP 的自动化 TLS 指纹全站返回 `403 (cf-mitigated: challenge)`，且**免费版无法通过 WAF Custom Rules（Skip）为回调路径放行**！
   - 若项目存在**支付宝/微信/第三方支付异步回调（`/api/payments/callback*`）、上游 Webhook（`/api/webhooks/*`，如 Bitrefill/Telegram/Stripe）、开放 API（`/api/v1/*`）或 VPS 探活**，开启 Free 版 Bot Fight Mode 会直接把回调全拦死（返回 403）。
   - **正确做法**：
     - **Free 免费套餐**：保持 `Bot Fight Mode = OFF`，完全依靠下文 **5 条精准自定义 WAF 规则 + 仅限 POST 速率限制 + Turnstile `interaction-only` + 服务端 `cf-bot-guard.ts`**（既能拦死脚本，又能精准豁免回调/Webhook/V1 API）。
     - **Pro / Business 付费套餐**：可开启 `Super Bot Fight Mode`，但务必先配置 WAF `Skip` 规则放行 `/api/payments/callback*`、`/api/webhooks/*` 与 `/api/v1/*`。
2. **AI 迷宫（AI Labyrinth）& Cloudflare 托管规则集**：保持 **开启（ON）**（对不守规矩的恶意爬虫有效，对正常浏览器和守规矩搜索引擎 0 影响）。
3. **AI 爬网程序与代理访问策略（AI Crawl Control / Bots）**：
   - `搜索 (Search)`：**允许（不阻止）**
   - `Gemini Tasks (Google)` / `dots (OpenAI)` / `Claude Duet (Anthropic)` / `Muse (Meta)`：**全部保持允许**
   - ⚠️ **不要一键开启“阻止所有 AI 爬虫”**——实测 `gemini.google.com`、`l.meta.ai`、`chatgpt.com` 已在直接向站内输送高转化买家流量。

### 2.2 5 条自定义 WAF 规则（满配利用 Free 套餐 5/5 额度）
路径：`站点 → 安全性 (Security) → 安全规则 (Security rules) → 自定义规则`（新建或编辑时点击「编辑表达式 / Edit expression」直接粘贴）：

#### 规则 1：`Silent Anti-Bot API POST Guard`（核心静默质询）
- **操作 (Action)**：`托管质询 (Managed Challenge)`
- **状态**：启用
- **表达式**（按目标项目的下单/充值/鉴权路由前缀调整）：
  ```text
  (http.request.method eq "POST" and (starts_with(http.request.uri.path, "/api/orders") or starts_with(http.request.uri.path, "/api/recharges") or starts_with(http.request.uri.path, "/api/payments/create") or starts_with(http.request.uri.path, "/api/auth/")) and not starts_with(http.request.uri.path, "/api/payments/callback") and not starts_with(http.request.uri.path, "/api/v1/") and (not http.user_agent contains "Mozilla/" or cf.threat_score gt 10))
  ```
  > 💡 **新项目提示**：Cloudflare 正在逐步提示 `cf.threat_score` 即将弃用；如果新站点编辑时提示不支持 `cf.threat_score`，删掉 `or cf.threat_score gt 10`，只保留 `not http.user_agent contains "Mozilla/"` 即可（规则 #4 + 服务端 `cf-bot-guard.ts` + Turnstile 会继续兜底拦截脚本）。

#### 规则 2：`Protect Admin Portal`（后台应急保护开关）
- **操作 (Action)**：`托管质询 (Managed Challenge)`
- **状态**：平时可设为 `已禁用`，遇到后台扫描或攻击时一键打开
- **表达式**：
  ```text
  (starts_with(http.request.uri.path, "/admin")) or (starts_with(http.request.uri.path, "/api/admin"))
  ```

#### 规则 3：`Block Scanner UAs`（拦截漏洞扫描器）
- **操作 (Action)**：`阻止 (Block)`
- **状态**：启用
- **表达式**：
  ```text
  (not starts_with(http.request.uri.path, "/api/payments/callback")) and ((lower(http.user_agent) contains "sqlmap") or (lower(http.user_agent) contains "nikto") or (lower(http.user_agent) contains "nmap") or (lower(http.user_agent) contains "dirsearch") or (lower(http.user_agent) contains "masscan") or (lower(http.user_agent) contains "zgrab") or (lower(http.user_agent) contains "acunetix"))
  ```

#### 规则 4：`Block Bad API Automation`（拦截脚本库与无头浏览器直打 API）
- **操作 (Action)**：`阻止 (Block)`
- **状态**：启用
- **表达式**（⚠️ 必须排除支付回调 `/api/payments/callback`、上游 Webhook `/api/webhooks/`、开放平台 `/api/v1/` 和健康探活 `/api/health`）：
  ```text
  (starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/api/payments/callback") and not starts_with(http.request.uri.path, "/api/webhooks/") and not starts_with(http.request.uri.path, "/api/v1/") and not starts_with(http.request.uri.path, "/api/health") and (http.user_agent eq "" or lower(http.user_agent) contains "python" or lower(http.user_agent) contains "scrapy" or lower(http.user_agent) contains "headlesschrome" or lower(http.user_agent) contains "go-http-client" or lower(http.user_agent) contains "httpclient" or lower(http.user_agent) contains "curl/" or lower(http.user_agent) contains "wget/" or lower(http.user_agent) contains "playwright" or lower(http.user_agent) contains "puppeteer" or lower(http.user_agent) contains "axios"))
  ```

#### 规则 5：`Block WebShell & Secret Probes`（合并拦截全部敏感文件与后台探针）
- **操作 (Action)**：`阻止 (Block)`
- **状态**：启用
- **表达式**：
  ```text
  (lower(http.request.uri.path) contains ".php") or (lower(http.request.uri.path) contains ".phtml") or (lower(http.request.uri.path) contains ".asp") or (lower(http.request.uri.path) contains "wp-config") or (lower(http.request.uri.path) contains "wp-login") or (lower(http.request.uri.path) contains "wp-admin") or (lower(http.request.uri.path) contains "phpmyadmin") or (lower(http.request.uri.path) contains ".htpasswd") or (lower(http.request.uri.path) contains "/.env") or (lower(http.request.uri.path) contains "/.git") or ends_with(lower(http.request.uri.path), ".map")
  ```
  > 💡 把 `.env / .git / phpmyadmin / .map / wp-* / .php` 合并在 1 条规则内，避免浪费宝贵的 5 条免费额度。

### 2.3 1 条速率限制规则（⚠️ 仅限 `POST`，切勿误伤 `GET` 状态轮询）
路径：`站点 → 安全性 (Security) → 安全规则 (Security rules) → 速率限制规则`
- **名称**：`Rate Limit Sensitive APIs`
- **特征 (Characteristics)**：`IP`
- **速率 (Threshold)**：**20 次请求 / 10 秒钟**
- **操作 (Action)**：`阻止 (Block)` 持续 `10 秒钟`（Free 套餐仅提供 Block；Pro+ 可改 Managed Challenge）
- **表达式**：
  ```text
  (http.request.method eq "POST" and (starts_with(http.request.uri.path, "/api/orders") or starts_with(http.request.uri.path, "/api/coupons") or starts_with(http.request.uri.path, "/api/recharges") or starts_with(http.request.uri.path, "/api/payments/create") or starts_with(http.request.uri.path, "/api/auth/")))
  ```
  > ⚠️ **踩坑提醒**：如果忘记写 `http.request.method eq "POST"`，前端支付页轮询 `GET /api/orders/...` 或 `GET /api/recharges/...` 会被误限流。

---

## 三、第 2 层：Turnstile 无感模式 + 必须服务端 Siteverify

1. **Cloudflare Dashboard → Turnstile 小组件模式**：保持 **`托管 (Managed)`**（不要改成纯前端展示）。
2. **前端组件调用（静默无感）**：
   - 参考本仓 [TurnstileWidget.tsx](../components/security/TurnstileWidget.tsx) 与 [CheckoutPurchasePanel.tsx](../components/checkout/CheckoutPurchasePanel.tsx)：
   - 渲染参数传入 `appearance: "interaction-only"` 与 `action: "guest_checkout"`（或 `"signup"` / `"login"`）。
   - 监听 `before-interactive-callback` / `after-interactive-callback` / `error-callback`：正常真人全程不显示任何边框或验证码 UI，后台静默拿到 Token；只有 CF 要求交互或组件加载失败时，才自动展开提示框。
3. **服务端必须校验 `siteverify`（重要）**：
   - 参考 [turnstile-verify.mjs](../lib/security/turnstile-verify.mjs)：浏览器提交的 `turnstileToken` 必须在后端 POST `https://challenges.cloudflare.com/turnstile/v0/siteverify`（带上 `secret`、`response`、`remoteip`），绝不能只靠前端存在 Token 就放行。
   - ⚠️ **附带排查提醒**：2026-12-19 在同账号 Turnstile 面板观察到 **`weavetok-web` 提示“Siteverify 未被调用”**——后续给 WeaveTok 安排加固时，务必补齐后端 `siteverify` 校验并开启上述 WAF 规则。

---

## 四、第 3 层：应用服务端暗处脚本盾 + 防误伤风控模板

### 4.1 服务端暗处脚本盾（可直接复制进其他 Next.js / Node 项目）
- 纯逻辑核心：[lib/security/cf-bot-guard-core.mjs](../lib/security/cf-bot-guard-core.mjs)
- Next.js 路由守卫：[lib/security/cf-bot-guard.ts](../lib/security/cf-bot-guard.ts)
- **检测项（对普通浏览器 0 误伤）**：
  1. 明确脚本/无头 UA（`curl` / `wget` / `python-requests` / `httpx` / `Go-http-client` / `axios` / `Playwright` / `Puppeteer` / `HeadlessChrome` / `Postman` 等）
  2. 走 Cloudflare（带 `cf-ray`）但无 `User-Agent` 的 POST 写入请求
  3. 声明为 `cf-verified-bot: true` 的爬虫尝试调用写接口
  4. Cloudflare 边缘传入低 Bot 分（`cf-bot-score < 15`）或高威胁分（`cf-threat-score >= 40`）
  5. 跨站伪造写请求（`sec-fetch-site: cross-site` 或非受信 `Origin`）
- **推荐接入点**：
  - `POST /api/orders`、`POST /api/recharges`、`POST /api/payments/create`
  - `POST /api/auth/guest-session`、`POST /api/auth/register/send-code`、`POST /api/auth/forgot-password/send-code`
- **禁止接入点**：
  - ❌ 支付网关异步回调（`/api/payments/callback/*`）
  - ❌ 开放平台/代理 API（`/api/v1/*`）
  - ❌ 运维健康检查（`/api/health`）与内部 cron 任务（`/api/internal/*`）

### 4.2 支付/下单风控防误伤铁律（参考 [lib/risk/risk-service.ts](../lib/risk/risk-service.ts)）
1. **拆单规则必须带金额门槛**：`AML_FIAT_STRUCTURING_BURST` 不能仅凭「30 分钟 ≥ 3 笔」就拦截（否则买家选错面额退回重拍 2 次、总共才 ¥10 就会被拦死）；改为 **30 分钟 ≥ 3 笔且累计 ≥ ¥300**（小额测卡底线设为 30 分钟 ≥ 6 笔）。
2. **区分真实买家与共享海外 VPN 出口**：
   - 同 IP 多账号规则（`AML_FIAT_SHARED_IP_MULTI_ACCOUNT`）仅统计**实际已付款账号**，且阈值设在 `>= 6 账号/24h`（避免共享机场节点的普通海外用户互相连坐）。
   - 同 IP 并发未付会话阈值设宽（12 活跃 / 18 次 15m），个人单账号保留严格保护（4 活跃 / 6 次 15m）防刷死通道。
3. **本金限额排除手续费 & 上游超时死单**：单笔/累计限额只算订单或充值**本金**，不计入渠道手续费；上游网关超时未返回收银台链接的失败会话不得扣占用户风控额度。
4. **客户端 IP 严格信任 CF / Nginx 透传头**：统一复用 [lib/security/client-ip.ts](../lib/security/client-ip.ts)（优先 `cf-connecting-ip` → `x-real-ip`，绝不信任可伪造的 `x-forwarded-for[0]`）。

---

## 五、新项目 10 分钟上线与验收清单

1. 复制 `lib/security/cf-bot-guard-core.mjs`、`lib/security/cf-bot-guard.ts` 与单测 `tests/unit/risk-and-cf-silent-bot-guard.test.mjs`。
2. 在浏览器写入接口入口加 2 行：`const botBlocked = checkSilentBotGuard(request, "route.tag"); if (botBlocked) return botBlocked;`。
3. 前端 Turnstile 切到 `appearance="interaction-only"`，并确认后端真实调用 `siteverify`。
4. 在 Cloudflare 控制台按本文第 2 节配好 5 条 Custom Rules + 1 条 POST-only Rate Limit Rule（Free 套餐保持 `Bot Fight Mode = OFF`，防止误杀机房 IP 支付回调与 Webhook）。
5. **用 6 条命令验收边缘防护与回调放行生效**（把域名替换成目标站点，建议在服务端/VPS 机房 IP 下也跑一遍）：
   ```bash
   # 1) 正常浏览器读公开接口 -> 期望 200
   curl -sS -o /dev/null -w "browser_catalog=%{http_code}\n" -A "Mozilla/5.0 Chrome/131.0" "https://YOUR_DOMAIN/api/catalog/categories"
   # 2) Python 脚本读 API -> 期望 403（CF 边缘直接拦下）
   curl -sS -o /dev/null -w "python_catalog=%{http_code}\n" -A "python-requests/2.31.0" "https://YOUR_DOMAIN/api/catalog/categories"
   # 3) curl POST 下单接口 -> 期望 403（CF 边缘静默质询/拦截）
   curl -sS -o /dev/null -w "curl_orders=%{http_code}\n" -X POST -H "Content-Type: application/json" -d '{}' "https://YOUR_DOMAIN/api/orders"
   # 4) curl 探测健康检查 -> 期望 200（运维探活不受影响）
   curl -sS -o /dev/null -w "health=%{http_code}\n" "https://YOUR_DOMAIN/api/health"
   # 5) 支付回调与 Webhook -> 期望返回应用层 JSON（如 400/401），绝不能返回 Cloudflare HTML 403！
   curl -sS -i -X POST -H "Content-Type: application/json" -d '{}' "https://YOUR_DOMAIN/api/payments/callback/alipay" | head -n 5
   curl -sS -i -X POST -H "Content-Type: application/json" -d '{}' "https://YOUR_DOMAIN/api/webhooks/bitrefill" | head -n 5
   ```
