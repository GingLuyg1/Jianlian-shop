项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# 2026-12-17 工单伪造图片投递 PHP WebShell 试探事件复盘与三站举一反三二次优化建议

> - **生成时间**：2026-12-17 21:00 (GMT+8)
> - **归属项目**：Jianlian 发卡网（`GingLuyg1/Jianlian-shop`）· 同步抄送总控 Agent（`project-master-control`）统筹三站（`Jianlian` / `Weave Tok` / `奶芙云 NaifuAir`）与宿主机/边缘层二次加固
> - **线上基线**：`c82cf4666053`（生产健康，零入侵、零数据泄露、零资金损失）
> - **配套代码修复 PR 分支**：`fix/ticket-upload-magic-bytes-20261217`（补齐 `P0-8` 工单魔数/多态马/禁外链/PDF 沙盒 + 封堵 `@blogwoman.com`，已通过全套测试，待审合入与发版）
> - **脱敏声明**：本文不含任何密钥、Token、服务器 IP、完整攻击者 IP、完整木马源码或真实客户隐私数据。

---

## 一、事件定性与完整证据链（100% 只读实证）

### 1.1 攻击者画像与手法复原
- **来源标识**：IP 段 `218.190.x.x`（Chrome 158 UA）、一次性临时域名邮箱 `j***2@blogwoman.com`（0 订单、0 余额、普通 `user` 角色），工单号 `GD-20261217-203131-29G5`。
- **完整行为时间线（2026-12-17 20:28 – 20:41，共 147 条请求，仅命中发卡网，未触碰同机其他站点）**：
  1. **20:29:09 – 20:29:48（SQL 注入单引号试探）**：
     - 对商品搜索接口连续注入单引号测试：`GET /api/catalog/products?keyword=%27xbox`、`keyword=xbox%27`、`pageSize=48%27`、`page=%271`。
     - **防御结果**：全部由参数化查询与输入规范化兜住，返回 `200` 正常空/常规结果，无报错、无泄露。
  2. **20:30:16 – 20:30:52（一次性邮箱注册 + 功能面摸排）**：
     - 使用未被现有静态黑名单收录的临时邮箱域名 `@blogwoman.com` 完成注册；依次浏览 `/account`、`/account/security`、`/account/privacy`、`/account/api`、`/promotion`、`/api/eco-transfer/status?targetSite=weavetok` 寻找写入口。
  3. **20:31:31（核心试探：工单图片伪造投递 PHP WebShell）**：
     - 在工单 `GD-20261217-203131-29G5`（标题/正文 `test test`）中提交一张声明为 `data:image/jpeg;base64,` 的 3.38 KB 文件。
     - 实际解码字节为**印尼语报错文案（`Direktori tidak ditemukan!`）的 PHP 文件管理 WebShell**（具备 `scandir`/`realpath` 目录遍历、`$_FILES`/`move_uploaded_file` 文件上传、删除功能，无执行结果）。因内容并非真实 JPEG，后台缩略图渲染为裂图并被站长发现。
  4. **20:32:57（二次探测上传落点）**：
     - 上传一张 63 KB 的真实图库 JPEG 照片（已逐字节核验 `FFD8FFE0...FFD9`、含正常 Nikon EXIF、无 `<?php`/`<script>`/`eval`），用于探测真实大图转存路径（实际落入鉴权代理 `/api/tickets/media?path=...`）。
  5. **20:41:02 后停止活动**：全量 147 条请求无 `500` 报错，**0 次访问 `/admin`、`/api/admin`、`/api/internal`、`/api/v1`**。

### 1.2 零入侵核验结论
1. **无执行环境**：发卡网为 Next.js (Node.js)，宿主机无 `php` / `php-fpm` 可执行路径（`NO_PHP_INSTALLED_IN_PATH`）。
2. **未落盘**：3.38 KB 文本仅以 JSON 字符串保存在云端 Supabase `site_settings` 中，`/www/current` 近 30 分钟 **0 个新增或篡改文件**，进程列表 **0 个异常进程**。
3. **存储与代理隔离**：大图仅写入 Supabase 私有桶 `payment-proofs`，经 `/api/tickets/media` 鉴权代理输出并带 `X-Content-Type-Options: nosniff`。
4. **数据库与资金零异常**：该账号余额 `0`、订单 `0`、资金流水 `0`。

---

## 二、本次已完成的应急止血与代码加固

### 2.1 宿主机 Nginx 全站 IP 封禁（已生效）
- 确认 `218.190.x.x` 在全站访问日志中 `ADMIN_HITS = 0`（零管理员误伤）后，在生产机新增独立可回滚规则文件 `/etc/nginx/conf.d/01-blocked-attackers.conf`（位于 `00-cloudflare-real-ip.conf` 之后，直接基于 Cloudflare 还原的真实访客 `$remote_addr` 生效）。
- 已通过 `nginx -t` 并完成 `systemctl reload nginx`，站外访问 `https://www.jianlian.shop/api/health` 返回 `200 OK`；该 IP 访问同机全部站点（发卡网 / Weave Tok / 奶芙云）统一返回 `403 Forbidden`。
- **回滚边界**：删除 `/etc/nginx/conf.d/01-blocked-attackers.conf` 并执行 `systemctl reload nginx`。

### 2.2 发卡网代码层加固（分支 `fix/ticket-upload-magic-bytes-20261217`，待审合并发版）
完整关闭 `docs/PENDING_TASKS_20261217.md` 中的 **P0-8**，并顺带修补 3 处关联隐患：
1. **真实文件头魔数强校验 + 多态马拦截**（`lib/tickets/media-validation.mjs`、`lib/tickets/server.ts`）：
   - 对新提交的工单图片与附件强制解码验证真实魔数：PNG (`89 50 4E 47 0D 0A 1A 0A`)、JPEG (`FF D8 FF`)、WebP (`RIFF....WEBP`)、GIF (`GIF87a`/`GIF89a`)、PDF (`%PDF-`)、XLSX (`PK\x03\x04`)、XLS (OLE2/ZIP/CSV 兼容)，并校验检测出的 MIME 与声明 MIME 严格一致；
   - 图片字节扫描拦截 `<?php` 标签（阻断 GIF89a/JPEG + PHP 多态马）；纯文本/CSV 拒绝 NUL 字节及 `<?php` / `<!doctype html` / `<html` / `<script` / `<svg` 开头；
   - 拒绝危险扩展名与双扩展（`.php`、`.phtml`、`.phar`、`.html`、`.svg`、`.js`、`*.php.jpg` 等）；
   - 校验不通过直接抛出面向用户的 `400` 错误（不再静默存裂图）；写入 Supabase Storage 前二次复核魔数；读取旧记录时自动剥离历史伪造 `data:` 图片。
2. **阻断任意外链图片嗅探管理员 IP（Admin IP Leak 防护）**：
   - 新提交工单图片与附件严禁接受任意外部 `https://` URL（`allowExternalHttps: false`），仅允许已验魔数的 `data:` 上传或站内 `/api/tickets/media` 代理路径，防止攻击者投递 `https://evil.example/pixel.png` 探测后台管理员真实 IP。
3. **PDF 同源沙盒与强制下载**（`app/api/tickets/media/route.ts`）：
   - 响应头统一强制 `Content-Security-Policy: sandbox; default-src 'none'` 与 `X-Frame-Options: DENY`；
   - PDF 与未知二进制由 `inline` 改为强制 `Content-Disposition: attachment; filename="..."`，彻底消除同源 PDF 主动脚本执行面。
4. **补充一次性邮箱封堵**（`lib/auth/disposable-email-policy.ts`）：
   - 将本次实战观测到的临时邮箱域名 `"blogwoman.com"` 加入静态黑名单。

---

## 三、举一反三：交由总控统筹的 7 项跨站与纵深二次优化清单

> 以下清单按风险优先级排序，建议总控 Agent 跨三站（**奶芙云 / Weave Tok / Jianlian**）与**边缘层（Cloudflare + Nginx）**统一排查落盘。

### 【P0 · 跨站头号警报】1. 奶芙云（NaifuAir / Xboard PHP 运行时）上传面与 Nginx PHP 解析边界专项体检
- **风险本质**：发卡网首页 **Xilu Hub** 板块直接展示并导流至 `naifuair.com`；Jianlian（Node.js）与 Weave Tok（Go）天然无 PHP 执行器，但 **奶芙云 Xboard 后端运行在真实 PHP-FPM / Laravel 环境**。今天这名熟悉 PHP WebShell 的攻击者一旦沿 Xilu Hub 跳转扫到奶芙云，任何缺失魔数/扩展名限制的上传口或宽松 Nginx `.php` 规则都将直接升级为 **RCE（远程代码执行）**！
- **建议总控核查动作**：
  1. 审计奶芙云全部 Nginx server 块（`naifuair-panel` / `naifuair-web` / `naifuair-pay` / `naifuair-sub`），确认上传/静态目录（`/storage/`、`/uploads/`、`/public/assets/` 等）显式禁止传递至 `php-fpm`（`location ~* ^/(storage|uploads)/.*\.php$ { return 403; }`），且 `cgi.fix_pathinfo=0`；
  2. 核查 Xboard 及自研 `naifuair-bridge` 所有上传入口（工单附件、头像、充值凭证、公告/知识库图片），确认具备**真实魔数校验 + 禁用原始扩展名 + 随机文件名 + 不可执行目录存储**。

### 【P0 · 跨站隐私/风控】2. 三站后台「外链图片 / 管理员 IP 泄露（Admin IP Leak / Blind SSRF）」全量排查
- **风险本质**：本次复盘顺藤摸瓜发现，工单允许 `https://` 图片外链会导致攻击者无需任何漏洞，仅发一条含 `https://attacker.tld/track.png` 的工单，只要管理员在后台打开工单即可直接获取管理员真实 IP 与浏览器指纹。
- **建议总控核查动作**：
  1. 排查 **Weave Tok（Go）** 与 **奶芙云（Xboard / 自研客服与工单）** 的工单、客服聊天、头像 URL、Markdown/富文本渲染是否允许用户直接传入任意第三方 `http(s)://` 图片地址；
  2. 收紧三站后台 `/admin/*` 的 `Content-Security-Policy`：`img-src` 避免对后台页面放开裸 `https:`（当前 Jianlian `next.config.js` 全站 `img-src 'self' data: blob: https:`，建议评估为 `/admin/:path*` 收紧至仅允许 `'self' data: blob:` + 明确的 Supabase / R2 / 受信 CDN 域名，同步避免影响前台外部商品图）。

### 【P1 · 三站统一上传基线】3. 全站上传入口逐一对齐「魔数 + 重写扩展名 + 沙盒响应头」
- **Jianlian 其余上传口盘点结果**：
  - `app/api/recharges/[rechargeNo]/proof/route.ts`：已有基础魔数校验（`detectProofMimeFromMagicBytes`），但第 46 行 `safeFileName()` 仍从 `file.name` 提取后缀而非由检测出的 MIME 反推后缀；建议二期改为**强制按检测 MIME 映射扩展名**，并补 `<?php` 多态马检测；
  - `lib/media/media-service.ts`：已有基础魔数校验且不回退到不可信 `declaredType`，建议补齐多态马检测与导出/下载安全头统一；
  - `app/api/tickets/*`：已由本分支 `fix/ticket-upload-magic-bytes-20261217` 补齐。
- **Weave Tok / 奶芙云对齐项**：统一建立「四件套」上传门禁（`Magic Bytes 校验` + `由检测 MIME 决定扩展名` + `私有存储/不可执行目录` + `响应带 nosniff + CSP: sandbox + 非图片强制 attachment`）。

### 【P1 · 边缘层省流量 + 省源站】4. Cloudflare WAF 边缘规则拦截明显 SQLi / PHP 路径探针 & 同步黑名单 IP
- **现场证据**：
  - 今天日志中除了 `218.190.x.x` 对 `/api/catalog/products?keyword=%27xbox` 的单引号试探直达 Next.js + Supabase 外，19:01 还有另一扫描源（`35.195.x.x`）连续扫了近 30 条 `/.htpasswd.bak`、`/wp-config.php`、`/aws_credentials.php` 等 PHP 敏感路径全部打到源站。
  - 当前 Supabase Free Plan 周期内 **Egress 已达 `8.203 / 5 GB (164%)`、Log Ingestion 已达 `1.427 / 1 GB (143%)`**，让垃圾扫描打穿到源站直接放大数据库流量与日志账单。
- **建议总控核查动作**：
  1. 利用 Cloudflare 免费版 5 条 Custom WAF Rules，在边缘层直接 `Block` 明显无效探针路径（`*.php`, `*.phtml`, `*.asp`, `*.aspx`, `wp-config`, `.htpasswd`, `.env`）与高频 SQLi 特征（仅对非必要 API/参数谨慎匹配，避免误伤正常用户），**不让垃圾请求触达源站和 Supabase**；
  2. 将宿主机 `/etc/nginx/conf.d/01-blocked-attackers.conf` 中的确认恶意 IP 同步镜像至 Cloudflare IP Access Rules，形成「Cloudflare 边缘拦截 + Nginx 兜底」双层闭环。

### 【P1 · 注册风控联动】5. 一次性临时邮箱黑名单三站同步 + 零订单新号工单附件分级限流
- **现状**：攻击者利用 `@blogwoman.com` 绕过静态黑名单完成秒注册。Jianlian 虽已具备 `site_settings.blocked_email_domains` 热更新能力（60s TTL 缓存，无需改代码发版），但三站黑名单目前各自维护、尚未互通。
- **建议总控核查动作**：
  1. 在总控维护一份**三站共享的高危一次性邮箱域名增量清单**（至少同步更新 `blogwoman.com` 及近期活跃临时邮箱池），Jianlian 可优先通过后台 `blocked_email_domains` 热生效；
  2. 对**注册未满 24h 且 0 已付订单**的新账号，考虑对工单附件实行更严格限额（例如单条最多 2 张图片、禁用非图片文档附件、每 10 分钟最多提交 2 次含附件工单），既不影响真实首单咨询，又显著抬高恶意扫描成本。

### 【P1 · 主动安全可观测性】6. 恶意上传/探针事件自动上浮至安全告警（不再依赖人工肉眼看裂图）
- **教训**：本次若非站长在后台点开工单看到异常裂图并追问，攻击者伪造上传木马的行为会静默沉淀在工单里。
- **建议总控核查动作**：
  - 在三站魔数校验失败（`MAGIC_BYTES_MISMATCH` / `ACTIVE_SCRIPT_PAYLOAD_BLOCKED` / `DANGEROUS_FILENAME`）时，写入脱敏安全审计日志（含脱敏 IP 段、用户 ID、触发原因码，**绝不落盘攻击载荷原文**），并通过低噪聚合渠道推送 Telegram 安全提醒，实现“一试探即现形”。

### 【P2 · 本仓收尾与上线动作】7. 发卡网后续闭环清单（待老板授权）
1. 审核并合并 `fix/ticket-upload-magic-bytes-20261217`（同步可与 `docs/PENDING_TASKS_20261217.md` 其他 P0 项合并批次或单独优先发版，上线后即刻关闭 `P0-8` 并自动剥离旧工单残留裂图）；
2. 在发卡网后台「用户管理」封禁 `j***2@blogwoman.com` 账号，并在「工单处理中心」删除 `GD-20261217-203131-29G5` 恶意消息；
3. 按 `docs/CURRENT_TASK.md` 既有运维节奏，择机执行 `scripts/production-release.sh cleanup` 释放服务器磁盘空间（当前 `78%`，剩 `11G`）。

---

## 四、配套分支自动化验收记录（`fix/ticket-upload-magic-bytes-20261217`）
- 专项单测、一次性邮箱与安全回归：`node --test tests/unit/ticket-media-magic-bytes.test.mjs tests/red-team-anti-channel-death-and-security.test.mjs tests/unit/disposable-email-policy.test.mjs` → **15/15 PASS**
- 仓库全量契约测试：`npm run test:contracts` → **91/91 PASS**
- TypeScript 严格类型检查：`tsc --noEmit` → **0 errors**
- 格式检查：`git diff --check` → **0 warnings**
