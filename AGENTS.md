# Jianlian Shop 仓库协作规则

## BEP20 Phase 1 权限加固基线（2026-07-29）

- PR #14 已合并：原始提交为 `53b2b87333fd16c74c4e67fbfcd6c4f3a971ddf7`，merge commit 为 `0a76d1051057d2bac6524a9eb5018f226f198ad8`。
- `supabase/migrations/20260728230700_bep20_phase1_privilege_hardening.sql` 已由用户在测试项目 Jianlian-shop-test / `czuoivbfxzachiobdohw` 和正式项目 Jianlian-shop / `qvbovrvybirscaurwuov` 通过 SQL Editor 手动执行；两个环境均返回 `Success. No rows returned`，最终只读 postcheck 均通过。
- 本次权限加固未修改订单、余额、支付状态或链上交易业务数据，未部署，也未开启自动结算。
- 不应重复执行该 Migration。SQL Editor 手动执行不会写入 Supabase Migration History；禁止对已手动执行的 Migration 使用 `supabase db push`、`migration up`、`migration repair` 或 `db reset --linked`。
- 下一任务仅对后续 BEP20 自动结算相关 Migration 做只读代码和数据库依赖审计，暂不执行。

## BEP20 欠额确认状态 Hotfix（2026-07-23）

- `confirmed_at` 表示服务端在达到要求确认数后完成链上核验的首次时间；链上实际发生时间继续只使用 `chain_transactions.block_timestamp`。
- 金额分类必须晚于区块时间、支付截止时间和确认数检查；未达到确认数时不得提前进入 `underpaid` 或 `overpaid`。
- 历史补录只能由独立 Migration 对证据唯一、金额和归属精确匹配、确认数达标且未迟到账的记录补写 `confirmed_at`，不得顺带结算、入账、释放库存或改变订单/支付状态。

## 项目结构与技术栈

- `app/`：Next.js 15 App Router 页面与 Route Handlers。
- `components/`、`hooks/`：React 18 UI 与交互逻辑。
- `lib/`：订单、支付、Supabase、风控、供应商与服务端共享逻辑。
- `supabase/migrations/`：PostgreSQL / Supabase Migration；文件存在不代表任何环境已经执行。
- `scripts/`：发布（`production-release.sh`）、运维守护进程与就绪检查脚本。
- `tests/`：Node 单元/契约回归测试（`*.test.mjs`）与 Playwright E2E 测试。
- `docs/`：架构、验证、运维和项目交接文档。
- `.agents/skills/`：本项目按需加载的工程 Skills（架构导航、安全与 DB 红线、重构瘦身、生产发布）。
- 主要技术：TypeScript、Next.js 15.5、React 18、Supabase/PostgreSQL、Tailwind CSS、PM2 + Nginx + Cloudflare。

## 省额度协作与按需技能（Skills）

- **默认忽略 `docs/` 目录**：检索或阅读代码时，**默认跳过 `docs/` 下的 342 个历史文档**（除非用户明确要求查阅历史文档或更新指定交接文档），避免历史文档污染上下文与浪费额度。
- **修改前先读 `ARCHITECTURE.md`**：新增功能、排查跨页 Bug 或修改任意业务模块前，**必须先查阅根目录 [`ARCHITECTURE.md`](./ARCHITECTURE.md)** 定位精确文件路径，禁止盲目全仓通读 16.5 万行代码。
- **A → 桥梁（Bridge）→ B 全链路对齐铁律**：凡涉及修改数据结构、状态枚举、API 返回格式或核心业务规则（A），**动刀前必须先全局检索并输出《A → 桥梁 → B 映射表》**（源头 A / 中间转换、校验、SQL 映射、TS 类型与 `.d.mts`、`infra/payment-callback-relay/` 桥梁 / 前台、后台、`scripts/ops/`、`tests/` 下游消费端 B）；严禁保留两套口径不一致的平行桥梁，严禁用 `any` 或强改 `.d.mts` 掩盖类型不匹配，必须让 `tsc --noEmit` 暴露并逐一同步所有受影响的 B 端调用点。
- 按任务类型读取 `.agents/skills/` 对应 Skill 再定向读取目标文件切片：
  - 新增功能 / 改 API / 改库表 / 改订单支付供应商 → **`fullstack-impact-sync`**（强制 A→桥梁→B 映射表 + 6 处全链路联动排查）
  - 找文件 / 跨页排查 → `jianlian-architecture-map`
  - 瘦身 / 拆大文件 / 跑 Knip → `jianlian-refactor-slimming`
  - 改订单 / 交付 / 支付 / 风控 / 后台接口 / SQL → `jianlian-security-and-db-invariants`
  - 线上发布 / 回滚 / 排查 404 静态资源 → `jianlian-production-release`
- 高频硬红线摘要：
  - `order_deliveries.delivery_note` 仅 `service_role` 可读；用户态用 `userOrderSelect`，后台用 `getSupabaseServiceRoleClient()`。
  - 严禁在后台或搜索中泄露 `guest_*@guest.jianlian.shop`（统一经 `lib/admin/guest-email.ts` 解析）。
  - 拆分超大文件前必须先查 `tests/` 源码契约测试；发布必须走 `scripts/production-release.sh` 干净工作树。

## 常用只读检查与测试命令

```powershell
git status --short --branch
git log --oneline -15
node .\node_modules\typescript\bin\tsc --noEmit
node --test tests\*.test.mjs tests\unit\*.test.mjs tests\integration\*.test.mjs
node .\node_modules\next\dist\bin\next build
npx.cmd knip --no-progress
```

- 修改任何文件前，必须先执行 `git status --short --branch`，确认分支、基线和已有未提交修改。
- 按改动范围选择检查；涉及关键支付或订单生命周期时，除类型检查外还应执行对应就绪检查和相关测试。
- 就绪脚本的通过只证明其检查范围，不等于数据库已迁移、调度已创建或生产环境已上线。

## 安全与操作边界

- 先检查现有实现、Migration、测试和文档，不重复开发已经完成的功能。
- 不自动执行 SQL 或 Migration；不得根据文件存在推断数据库已执行。
- 不自动部署，不自动 `commit` 或 `push`。
- 不创建、删除或修改环境变量及环境变量文件。
- 不执行真实支付，不提交真实 TxHash，不触发真实订单过期任务。
- 对正式数据库进行任何操作前，必须再次确认项目名和 Project ref；写操作还必须取得用户明确授权。
- 输出、日志和文档中不得暴露密钥、令牌、完整收款地址或环境变量值；必要时仅显示脱敏摘要。
- 数据库状态必须来自目标项目的只读审计或可信执行记录；无法核实时明确标注“待确认”。
