项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# 简联商城 · 2026-12-14 旗舰 E 版首页与移动端重构上线交接文档

> **交接时间**：2026-12-14 11:16（北京时间）
> **远端仓库**：`git@github.com:GingLuyg1/Jianlian-shop.git`
> **同步分支**：`main` 与 `feat/admin-liquid-glass-redesign` 已同步至 GitHub 最新提交
> **线上当前运行版本（Live Release）**：`477384ffd056b6ed1d21f4e3e1ced29ff6fa8864`
> **线上运行目录**：`/www/releases/jianlian-shop-477384ffd056b6ed1d21f4e3e1ced29ff6fa8864`
> **回滚锚点（上一版 Live）**：`/www/releases/jianlian-shop-d9633dd765c9dbea186c87356c8725789efd5c67`

---

## 一、已完成并正式上线至 `https://www.jianlian.shop/` 的全部变更

### 1. 旗舰首页 E 版正式定版与动效降噪
- **核心文件**：`components/home/FlagshipHomeExperience.tsx`、`components/home/FlagshipHomeExperience.module.css`、`components/home/FlagshipHeroVariants.tsx`、`components/layout/PublicLayout.tsx`、`lib/home-showcase-projects.ts`。
- **正式上线特性**：
  - **首屏正式定版 E 版（3D 弧面立体轮盘）**：默认 `useState<HeroTemplateVariant>("E")`，主标定版为「**全球数字服务，一站直达。**」；SIM 卡 / AI 会员 / 礼品卡卡片右侧统一升级为**严格 2×2 等宽规格铭牌**；已彻底删除「实时库存同步」文案与底部临时 `首屏 C/E/F/G` 预览切换条。
  - **全首页克制降噪**：移除主标永动流光闪烁、滚屏 `blur(4px)` 发糊闪影、多处脉冲红/绿点动画与第 2 屏卡片底部反向二次跑马灯；放缓丝绸光带与收官三行品牌墙滚动速度，视差位移减半。
  - **第 2 屏拆分为上下两段独立 Sticky 剧场**：
    - 上段 4 大商品类（国际 SIM 卡 / 数字账号 / AI 会员 / 礼品卡）：左文右卡 + `SyncedProductConveyorStage` 纯 GPU 匀速连续滚动 + 随机起点 + 完整露卡即时触发下方详情「左滑离开 / 右滑进入」双阶段同步动画；
    - 下段通信镜像段（`API 接码` / `全球接码`）：独立**左 7 列 Sticky 卡片 × 右 5 列滚动文案**，晨雾香槟暖瓷配色统一；其中 `SyncedGlobalSmsStage` 接入同款像素级连续滚动与下方实时收件箱同步切换引擎。
  - **高定焦糖竖签（`caramel`）与液态玻璃顶栏**：首页默认收起左侧栏、边缘焦糖签展开/收回、滚至最后一页底端居中自动弹出左侧栏；全站悬浮液态玻璃顶栏实现下滚搜索 / 上滚公告平滑切换，统一双喇叭图标与放大 30% 双栏暖瓷公告弹窗（保留 `2026-05-15` 起始留痕）；背景保留 5 件陶瓷浮雕雕塑平滑换位。

### 2. 移动端全面重构（真机 390×844 与 430px 预览双端验收通过）
- **全部商品页（`components/products/AllProductsContent.tsx`）**：手机端强制**一行一个产品卡片**，下方采用严格 **2×2 网格**（左上分类标签、右上价格、左下库存状态、右下销量位于价格正下方）；修复移动端外层定高导致的列表溢出遮挡分页条问题，热搜与分页单行化。
- **全球接码页（`components/temp-phone/TempPhoneWorkspaceClient.tsx`）**：消灭三层嵌套滚动盒，改为「第 1 步 · 已选应用 + 14 个热门应用横滑 + 全部应用吸底抽屉」→「第 2 步 · 单列国家与运营商通道筛选排序」→「吸底取号坞 + 吸底确认下单抽屉」；并同步接入 `origin/main` 的满幅品牌真标 **`TempPhoneAppLogo`**（`components/temp-phone/TempPhoneAppLogo.tsx`）。
- **API 邮箱接码页（`components/api-otp/ApiOtpWorkspaceClient.tsx`）**：紧凑暖瓷顶卡 + 5 大分类横滑筛选 + 单列自然项目流（含实时库存）+ 固定吸底结算坞 + 吸底选量抽屉 + 卡片式取码工作台（桌面端原貌保持不动）。

### 3. `origin/main` 领先提交完整融合与生产机构建内存优化
- 完整融合了此前 `origin/main` 领先的 7 个提交（包含 `35e1fd25` NULL 守卫 SQL 迁移文件、`d9633dd7` 礼品卡/推广/API 页精修、`4ffe1208` 满幅品牌图标 `TempPhoneAppLogo`、`3492d500` API 接码暖瓷交付预览、`4400289c` 层级修复、`4bdf39b2` SWR 缓存与排序滑块、`824aa9be` 小火箭详情，且 `CheckoutInlineProductDetails.tsx` 冲突已无损融合）。
- **构建防 OOM 优化（`477384ff`）**：
  - `next.config.js` 开启 `experimental.webpackMemoryOptimizations: true`（大幅降低构建内存峰值并加速编译）；
  - `scripts/production-release.sh` 在 `prepare` 与 `retry_build` 运行 `npm run build` 时默认注入 `NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=3072}"`，解决生产机 3.5 GiB RAM 默认 V8 堆上限（1748 MB）在类型检查阶段触发 OOM 的问题。

---

## 二、生产上线与双端验收实况（2026-12-14 11:03–11:06）

- **发布执行路径**：严格遵循 `scripts/production-release.sh`（`preflight → prepare + 3002 smoke → switch`），**未修改 `.env.local`、未修改 Nginx、未触碰 `jianlian-telegram-poller`（运行 7D，0 重启）、未执行任何 SQL/Migration**。
- **验证结果**：
  - 本地 `tsc --noEmit`：0 错误；
  - 单元与契约回归：核心单测 38/38 + 全站契约 90/90 = **128/128 PASS**，`production-release-contract` 15/15 PASS，`git diff --check` 0 异常；
  - 本地 & 生产机 `next build`：112/112 页面全部生成；
  - 生产 3002 冒烟：`SMOKE__api_health=200`、`SMOKE__=200`、`SMOKE__login=200`、`SMOKE_ASSESSMENT=PASS`；
  - 生产切流：`PM2_STATUS=online`（PID `1932769`）、`PUBLIC_BARE_REDIRECT__=PASS`、`PUBLIC_CANONICAL__=200`、`PM2_SAVE=PASS`、`PRODUCTION_SWITCH=PASS`；
  - 上线后只读 HTTP 复核：`127.0.0.1:3001/api/health`、`https://www.jianlian.shop/`、`/products/all`、`/api-otp`、`/temp-phone`、`/login` 全部返回 `200`；
  - 公网实景浏览器核图（桌面 `1440×900` + 手机 `390×844`）：**0 Console Error / 0 4xx-5xx / 0 破图 / 0 横向溢出**，E 版首屏、通信镜像段、手机端 2×2 全部商品、手机端全球接码与 API 接码均已亲眼核图通过。

---

## 三、公司电脑无缝接力操作指南

### 1. 拉取最新代码与交接上下文
```powershell
git fetch origin
git checkout main
git pull --ff-only origin main
git status --short --branch
git log --oneline -8
```
> 若继续在特性分支开发（或切新特性分支）：
> ```powershell
> git checkout -B feat/admin-liquid-glass-redesign origin/feat/admin-liquid-glass-redesign
> ```
> 本次文档同步提交未改动任何应用业务代码；线上 Production 当前已运行完整旗舰首页 E 版与移动端重构代码 `477384ffd056b6ed1d21f4e3e1ced29ff6fa8864`。另注：`origin/main` 在上线后已合入 Wave 6 英文教程翻译提交 `a589bd4d`（18 篇教程英文翻译与路由按需加载），该提交已同步在 `main` 但尚未部署至生产机，后续在公司电脑按需统一走 `scripts/production-release.sh` 发布即可。

### 2. 后续待办与运维状态（2026-12-14 11:35 跟进更新）
1. **待人工核对执行的 SQL Migration（已完成只读代码审计，未自动执行）**：
   - `supabase/migrations/20261214093000_fix_create_order_null_supplier_delivery_guard.sql`（用于修复空 SKU/商品 `metadata` 时 `v_supplier_delivery` 为 `NULL` 导致跳过本地 `digital_inventory` 预占的故障）。经只读审计确认：全事务安全、带 `lock_timeout='5s'` / `statement_timeout='60s'`、幂等跳过、零业务数据写入、校验 `proacl`/`prosecdef`/`proconfig` 不变；按红线严禁自动执行，待用户在正式项目 `Jianlian-shop`（`qvbovrvybirscaurwuov`）Supabase SQL Editor 手工执行。
2. **生产机 `/www` 磁盘空间清理（已完成 ✅）**：
   - 2026-12-14 11:29 已通过 `scripts/production-release.sh cleanup ... --confirm` 安全移除 9 个历史 release（含上次 OOM 半成品 `1c652f28`），磁盘占用由 **`93%`（可用 `3.7G`）降至 `56%`（可用 `21G`）**；仅保留线上版本与单一回滚锚点，`jianlian-telegram-poller` 零重启不受影响。
3. **首页关联生态项目广告位填充（等待业务素材）**：
   - 第 4 屏「关联生态项目」（`API Token 中转站` 与 `高速跨境网络`）已在 `lib/home-showcase-projects.ts` 预留好结构与样式模板，待真实项目文案、配图与外链就绪后直接替换即可。
4. **首屏历史候选代码瘦身（已完成 F/G 清理，保留 C 版 ✅）**：
   - 已按需求仅移除未采用的 `F`（双栏画报）与 `G`（水平手风琴及 `.accordionPane` 样式），**保留现网默认 `E` 版（3D 弧面立体轮盘）与保留候选 `C` 版（居中大搜索栏 + 6 大分类卡片展廊）**，同步收窄 `?hero=C|E` 预览参数与单测契约。

### 3. 线上紧急回滚命令（不重新构建）
```bash
cd /www/jianlian-shop
bash scripts/production-release.sh rollback /www/releases/jianlian-shop-d9633dd765c9dbea186c87356c8725789efd5c67
```
