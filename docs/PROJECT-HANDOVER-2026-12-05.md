项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# Jianlian Shop 项目交接文档（2026-12-05）

> **更新时间**：2026-12-05 17:27 (GMT+8)  
> **主开发工作区**：`d:\Jian\Jianlian-shop-git`（分支 `main`，与远端 `origin/main` 实时同步）  
> **生产网站**：`https://www.jianlian.shop`  
> **生产 Supabase**：项目 `Jianlian-shop` / Project ref `qvbovrvybirscaurwuov`  
> **生产 VPS**：`216.195.204.32`（标准 immutable release 流程 `scripts/production-release.sh`）

---

## 一、当前线上生产基线

| 项目 | 当前值 | 状态 |
| --- | --- | --- |
| 线上运行 Commit | `1fe3f23cb592e7dde13da63a78b7dcc71549b722`（短 SHA `1fe3f23c`） | 已上线验证 `200 OK` |
| 线上运行目录 | `/www/releases/jianlian-shop-1fe3f23cb592e7dde13da63a78b7dcc71549b722` | PM2 `PID 2201792` (`online`) |
| 公网健康接口 | `https://www.jianlian.shop/api/health` | `status: "ok"` (`build_time: 2026-12-05T09:26:06.188Z`) |
| 回滚基线 Release | `/www/releases/jianlian-shop-83f1de38f8ee64a9b16163712f12b933c7bf6508` | 已保留 |
| 自动化测试基线 | `tsc --noEmit` 0 错误 · 全量单元测试 **213 / 213** 通过 · `next build` **85 / 85** 通过 | 全绿 |
| 今日工作日志 | `docs/HANDOFF_20261205.md` | 已同步 |

---

## 二、本周期已完成并上线的全部成果（2026-12-04 ~ 2026-12-05）

### 1. 前台浮雕质感、45% 外框半透、透明页脚、流畅度与细腻动效（`1ac993d` ~ `1fe3f23`）
- **分类切换体验**：修复一级资源中心分类切换偶发二次刷新（`1ac993d`）。
- **B1 轻盈浮雕立体背景**：新增 `StorefrontCeramicReliefBg` 固定轻盈浮雕背景，路由切换自动随机落位，并移除高开销 SVG `feTurbulence` 滤镜与嵌套 `backdrop-filter`。
- **全站最外层内容框统一 45% 不透明度**：
  - 使用 Tailwind v3.3 合法任意透明度写法 `bg-white/[0.45]` / `bg-amber-50/[0.45]` 与 CSS `rgb(... / 45%)`，统一资源中心双主外框、全部商品、顶部滚动字幕公告栏（含桌面端、常规移动端与 Pro Max 内联胶囊）、顶部其余胶囊、左侧导航栏与个人中心/帮助页外框，彻底规避 Tailwind v3.3 缺少 `/65`、`/45` 内置刻度导致的未编译全透明问题。
  - 完整保留/还原商品详情弹窗（`0.74 / 0.78`）与独立商品详情页不透明度。
- **底部页脚优化**：移除横贯底部与侧栏重叠的浅米白背景条，桌面端改为纯透明并限定于主内容列，与顶部栏及卡片 `1490px` 宽幅精确对齐，留出 `24px` 舒适底距。
- **滚动流畅度与遮罩**：移除列表顶/底实色 `#fffdfa` 白条遮罩并升级为纯 Alpha 通道 `.scroll-fade-y` 动态渐隐；去除大面积滚动容器实时 `backdrop-filter` 与 `use-progressive-wheel-motion.ts` 的无效逐帧 `scroll` 循环。
- **全站进入/离开动效细腻化**：统一采用丝滑指数缓停入场（`cubic-bezier(0.19, 1, 0.22, 1)`）与轻柔退场（`cubic-bezier(0.32, 0, 0.67, 0)`），融入微缩放与微位移，缩短内页退场耗时（`400ms → 220ms`），去除登录面板 `filter: blur(2px)` 掉帧。

### 2. 后台充值人工审核、风控拦截与财务口径修复（`baf45be`、`f0cdaf9`、`fbda33c`、`e680f1b`、`f7d93ed`）
- **充值「人工审核」过滤与交互升级（`e680f1b`）**：
  - 修复 `lib/recharges/admin-attention.ts` 未排除 `支付已超时自动过期` / `充值已超时自动过期` 的规则缺口，`/admin/recharges?view=review` 与 `/admin` 概览仅展示真正需人工处理的异常单；
  - 审核弹窗新增分状态处理指引、全量切换为 `AdminConfirmDialog`（移除原生 `window.prompt/confirm`），为可处理异常过期单突出 `去审核` 操作。
- **临时邮箱全链路拦截（`f0cdaf9`、`fbda33c`）**：
  - 在服务端同步拦截「注册」「重发验证邮件」「个人中心换绑新邮箱发验证码」中的临时邮箱域名（覆盖 `euploading.com` 等 200+ 域名）；
  - 已在线上直接禁用并封禁此前使用临时邮箱注册的账号 `jli9eduyd0ak@euploading.com`。
- **财务费率与运维巡检**：
  - 法币渠道费率修正为 `3%` 通道费 + `1%` 提现费（买家承担 `3%`，平台净承担 `1%`）；
  - 供应商巡检改为连续 2 次超时失败后才触发告警，减少偶发超时误报。

### 3. Telegram Bot 运营控制中心与 AI 客服体系（`8d547ee` ~ `66b7161`）
- 独立部署 `infra/telegram-bot` 并合入 `main`：覆盖 5 类商城事件通知、管理员告警转接、私密告警与公开频道双通道隔离、工单双向回复、中文快捷面板、供应商余额与 USDT 核验、入群验证与群管、商品实时 RAG + 知识库、私聊管理员 AI 助手与群聊 10 分钟冷却关键词客服、0 成本日报、异常巡检、6 层安全重发与 3 层 AI 防越狱/模型身份保密护盾，并严格保持订单只读。

### 4. 前期已完成基线（2026-12-04 ~ 2026-12-05 凌晨）
- 完成后台 8 大核心模块液态玻璃升级、访客收藏统计、大文件拆分（checkout/payment/admin/products）及新版品牌动态 Logo（v2 静态图标资产）；
- 完成全站中英直切、全子分类强制置顶排序、3 款定制商品（Apple ID / Gmail / Outlook）上线与红字警示强化。

---

## 三、VPS 安全巡检与待处理运维项

- **安全排查结论**：线上 VPS 无入侵、无 DDoS，仅常规公网扫描且已拦截。
- **待优化项**：
  1. **Supabase `pg_net` 过期订单定时任务 URL**：当前请求裸域 `https://jianlian.shop/api/internal/orders/expire?limit=10` 会被 `301` 跳转至 `www.` 并转为 GET 触发 401，需修正为 `https://www.jianlian.shop/api/internal/orders/expire?limit=10`；
  2. **VPS `fail2ban`**：当前生效 jail 数为 `0`，建议按需启用 `sshd` 与 Nginx 基础防护。

---

## 四、下一阶段建议目标

1. **运维与风控补齐**：
   - 修复 Supabase `pg_net` 过期任务域名至 `www.jianlian.shop`；按需启用 VPS `fail2ban` 基础 jail；
   - 在后台「用户管理」抽屉补充「禁用 / 风控封禁」与「解除封禁」快捷按钮（联动 Supabase Auth ban 与 `profiles` 状态）。
2. **定制商品与国际化迭代**：
   - 按需为 Gmail / Outlook 定制商品复用专属详情页模板；持续补充海外用户高频页面的英文长句翻译。
3. **BEP20 自动结算只读审计（遵循既定安全基线）**：
   - 2026-07-28 Phase 1 权限加固 Migration 已手动执行完毕且严禁重复执行；如启动 BEP20 自动结算，仅先做只读代码与数据库依赖审计，暂不开启自动结算。

---

## 五、安全门禁与操作红线（继续保留）

- 不暴露任何密钥、Token、完整收款地址或环境变量值；
- 禁止对已手动执行的 Migration 使用 `supabase db push` / `migration repair` / `db reset`；
- 生产环境写操作前必须核对项目名与 Project ref（`Jianlian-shop / qvbovrvybirscaurwuov`），发布严格走 `scripts/production-release.sh` 流程并保留上一版回滚目录；
- Windows 端使用直连 SSH（`-o ProxyCommand=none`）避免本地失效代理阻塞，且执行远端脚本前统一清除 `\r` 并将 PM2 相关发布日志重定向至 `/tmp/release-*.log`。
