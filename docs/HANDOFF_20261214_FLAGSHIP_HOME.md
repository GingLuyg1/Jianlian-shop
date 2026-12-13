项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# 简联商城 · 2026-12-14 旗舰首页与全站液态玻璃改版交接文档

> **交接时间**：2026-12-14 02:35（北京时间）
> **工作分支**：`feat/admin-liquid-glass-redesign`（已推送至 `origin/feat/admin-liquid-glass-redesign`）
> **生产状态**：**未合并 `main`、未部署 Production、未修改数据库 / Migration / 环境变量**。

---

## 一、已完成并定版的核心能力

### 1. 全站悬浮液态玻璃顶栏与站内公告系统
- **文件**：`components/layout/PublicTopInfoBar.tsx`、`components/layout/LiquidGlassTopBar.module.css`、`components/layout/LiquidGlobalSearchBar.tsx`、`components/layout/StorefrontAnnouncementModal.tsx`。
- **定版特性**：
  - 下滚切换全局实时搜索，上滚切换跑马灯公告；纯 GPU `transform` / `opacity` 与 Grid `1fr ⇄ 0fr` 收缩（零 `filter: blur` 掉帧）。
  - 统一双喇叭图标（`Megaphone`）；站内公告弹窗放大 30%（`max-w-[1020px]`）双栏暖瓷液态玻璃设计，内置 `2026-05-15` 运营起始时间留痕，直连 `/api/settings/public`。
- **背景雕塑**：`components/layout/StorefrontCeramicReliefBg.tsx` 5 件确定性陶瓷雕塑随首页章节与路由平滑换位（零 `Math.random()`）。

### 2. 首页默认隐藏侧栏与正式定版「高定焦糖竖签」
- **文件**：`components/layout/PublicSidebar.tsx`、`components/layout/PublicSidebarGlass.module.css`、`components/layout/PublicLayout.tsx`。
- **定版特性**：
  - **正式确认并精修「焦糖签」（`caramel`）** 为唯一默认侧栏呼出件，已清理底部临时 `1..6` 侧栏件对比切换按钮。
  - 收起态：贴附左缘高定焦糖釉面渐变 + 顶珠微光 + 双折向右箭头 + 竖排「分类」+ 悬停微探身流光（无 `backdrop-filter: blur`，保证 120fps）。
  - 展开态：无缝贴扣侧栏外右缘（`x = 251px` 贴合侧栏右缘 `252px`），切换为暖白瓷釉 + 焦糖描边收起插销。
  - 触底联动：滚动至最后一页底部居中自动弹出左侧栏，往上滚带迟滞区间自动收回，并与手动开关和 `Esc` 兼容。

### 3. 旗舰首页 5 幕体验（v21）
- **文件**：`components/home/FlagshipHomeExperience.tsx`、`components/home/FlagshipHomeExperience.module.css`、`components/home/FlagshipHeroVariants.tsx`、`lib/home-showcase-projects.ts`。
- **5 幕固定顺序**：
  1. **第 1 屏（首屏）**：提供 4 套候选范式供最终拍板：
     - **C 巨幕直搜（默认）**：居中雕塑大标 + 液态玻璃直搜 + 6 大核心业务展廊 + 精修三段均衡服务与实时履约底带；
     - **E 高定橱窗**：左无框大数字实时库存柱 × 右两阶建筑感主展台与热销/接码微窗；
     - **F 实盘流廊**：极净雕塑巨幕 + 搜索/双按钮 + 两排无框错向流动实盘商品长廊；
     - **G 场景选品**：按买家真实场景（外区 App / 前沿 AI / 海外保号 / 游戏影音）一键配齐 + 6 大专区目录 + 接码与结账背书。
  2. **第 2 屏（全部分类 6 幕无序号 Sticky 剧场）**：
     - 前 4 类（`国际 SIM 卡` / `数字 / 社媒账号` / `AI 会员充值` / `礼品卡 / 充值卡`）：`SyncedProductConveyorStage` 纯 GPU `requestAnimationFrame`（`58px/s`）从右向左匀速连续滚动、每次进站/刷新客户端随机起点、品牌 Logo 最先露头、整张卡片完整入场瞬间触发下方商品详情「左滑退出 + 右滑进入」双阶段细腻同步动画（悬停暂停、点卡直看）。
     - 6 大分类选项卡点击切换接入程序化滚动锁（`chapterLockRef`）与 Sticky 吸顶区间钳位，实测跨 4 格直点 **0 回弹、0 途经闪烁、`maxTopDriftPx = 0px`**。
     - 切至 `API 接码` / `全球接码` 时，左右两栏纯 GPU 平滑镜像互换（展台滑至左侧 7 列、文案滑至右侧 5 列），且两类面板配色完全统一为**晨雾香槟暖瓷风格**。
  3. **第 3 屏**：`推广返佣、余额预存与 API 接口。`（三联展台 + 4 项快捷入口）。
  4. **第 4 屏（倒数第二页）**：`关联生态项目`（`API Token 中转站` + `全球高速跨境网络` 双联预留引流广告位模板）。
  5. **第 5 屏（最后一页）**：`选好即买，全程安心交付。` + 放大版无框三行错向滚动品牌墙（已加大视口上下留白 `padding-block: 18px; margin-block: -12px;`，彻底消除底部阴影裁切硬边）+ 官方翠绿 Tether USDT 图标（`/assets/usdt-icon.svg`）。

### 4. 其他一并同步的商城与支付体验优化
- 结账弹窗 Cloudflare Turnstile 隔离与 Apple ID 无密保/带密保副标题动态对齐。
- 商品列表桌面端将库存绿胶囊与销量收至价格下方，扩大商品标题展示宽度。
- 法币支付页与独立演示付款页（`/payment/demo?channel=wechat|alipay`，仅非生产环境可访问）内置防投诉提示弹窗 `FiatPaymentSafetyNoticeModal`。
- 仅开发环境只读公共商品镜像 `lib/dev/public-storefront-mirror.ts`（生产态强制关闭）。
- 同步更新仓库协作规范 `AGENTS.md` 与全局架构地图 `ARCHITECTURE.md`。

---

## 二、本地拉取与续做指南

```bash
git fetch origin
git checkout -B feat/admin-liquid-glass-redesign origin/feat/admin-liquid-glass-redesign
```

### 下一步待确认与上线前收尾
1. **用户最终拍板首屏模板（`C / E / F / G` 四选一）**。
2. 定版后清理：移除 `PublicLayout.tsx` 中仅开发环境的临时首屏切换按钮与 `FlagshipHeroVariants.tsx` 中未选中的候选首屏代码。
3. 移动端（375 / 390 / 430）与笔记本（1366）实景终验，确认 `typecheck`、完整单元测试、`next build` 全绿。
4. 取得明确授权后合并并通过 `scripts/production-release.sh` 受控发布，**禁止未授权直接推送 `main` 或发布生产**。

---

## 三、本次同步前已执行的验证记录

- `tsc --noEmit`：通过（退出码 `0`）
- 目标单元与契约测试（`flagship-home-and-modal-polish`、`storefront-ceramic-bg-and-home-c2`、`public-layout-mobile-shell`、`public-catalog-loading`、`public-product-count-preload`、`seo-indexing-and-ssr-product` 共 29 项）：**29/29 PASS**
- 全仓库单元与契约回归（`tests/*.test.mjs` + `tests/unit/*.test.mjs` 共 1,470 项）：**1,468 PASS / 2 既有无关失败**（`admin-list-pagination.test.mjs` 与 `admin-refund-response-race.test.mjs` 均指向本次未改动的 `app/admin/refunds/page.tsx` 原有基线）
- `next build`：因本地 `next dev -p 3005` 预览服务持续运行中以避免占用 `.next/` 目录，留待首屏定版清理后停服执行最终生产构建校验
- 本地浏览器（`http://localhost:3005/`，`1440×900`）实景核验与像素核图：**0 Console Error / 0 HTTP ≥ 400 / 161 张图片 0 破图**，左右镜像互换坐标、随机起点、展开态焦糖签贴合、按钮单行不折行与底部无裁切阴影均已核实。
