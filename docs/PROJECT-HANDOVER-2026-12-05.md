项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# Jianlian Shop 项目交接文档（2026-12-05）

> **更新时间**：2026-12-05 01:35 (GMT+8)  
> **主开发工作区**：`D:\Jianlian\Jianlian-checkout-polish-20261123`（分支 `feat/checkout-automatic-no-address-and-detail-order`，同步至远端 `origin/main`）  
> **生产网站**：`https://www.jianlian.shop`  
> **生产 Supabase**：项目 `Jianlian-shop` / Project ref `qvbovrvybirscaurwuov`  
> **生产 VPS**：`216.195.204.32`（标准 immutable release 流程 `scripts/production-release.sh`）

---

## 一、当前线上生产基线

| 项目 | 当前值 | 状态 |
| --- | --- | --- |
| 线上运行 Commit | `cdb5d7d1e95a9f87190fcce6a8e7075b3bad87fc`（短 SHA `cdb5d7d1`） | 已上线验证 `200 OK` |
| 公网健康接口 | `https://www.jianlian.shop/api/health` | `status: "ok"` |
| 回滚基线 Release | `/www/releases/jianlian-shop-92928654d32b9ca5a27640e0d693505f0dd0790e` | 已保留 |
| 自动化测试基线 | 全仓 `node --test` **1634 / 1634** 通过，`tsc --noEmit` 0 错误 | 全绿 |
| 新版静态图标验证 | `/favicon-v2.ico?v=20261205`、`/assets/jianlian-brand-logo-96-v2.webp` | 均返回 `200 OK` |

---

## 二、本周期已完成并上线的全部成果（2026-12-04 ~ 2026-12-05）

### 1. 后台运营系统全面升级（`db3e40f9` ~ `7b736341`）
- **液态玻璃视觉统一**：完成商品管理、数字库存、订单、售后退款、经营报表（集成开源日期范围组件）、供应商采购订单、用户管理（合并隐私与导出）、邮件发送记录与系统运维 8 大后台模块的液态玻璃 UI 升级。
- **数据准确性与核心指标补强**：
  - 余额流水筛选栏压缩为单行紧凑布局；
  - 彻底清理并隐藏 `guest_xxx@guest.jianlian.shop` 合成游客邮箱残留；
  - 侧边栏菜单按运营高频顺序重排，合并「用户管理」与「隐私与导出」；
  - 后台控制台与经营趋势新增「成功订单数」指标并置入订单数旁；
  - 修复商品编辑弹窗中 `didipifa` / `xingxuan` 供应商 SKU 绑定状态显示；
  - 控制台「核心经营数据」右上角替换为随时间组件联动的 **`{时段}网站收藏量`** + **`累计收藏量`**（排除 `/__event/%`，绝不污染 UV/PV）。

### 2. 前台核心交互、视觉与品牌全面焕新（`13687573` ~ `cdb5d7d1`）
- **新版动态品牌 Logo 与全站资产换新**：
  - 集成圆角方印 + JL 钴蓝节点描边动画组件 `components/brand/JianlianBrandLockup.tsx`，支持 `sessionStorage` 跨页无缝续播（切换页面从离开进度继续动画），放大 20%（图标 `41px` / 字号 `26px`），左侧栏顶部与公告栏顶部 `13px` 严格齐平且品牌居中。
  - 使用新版高清 Logo 生成 v2 文件名资产（`favicon-v2.ico`、`apple-touch-icon-v2.png`、`jianlian-brand-logo-96-v2.webp`、`jianlian-brand-logo-v2.png`），全面替换前后台及浏览器标签页图标，彻底破除 Cloudflare / 浏览器旧图缓存。
- **顶部信息栏新增「收藏本站」与「中英直切」**：
  - 缩减公告栏横向宽度，新增「收藏本站」按钮（写入 `page_visit_events` 的 `/__event/bookmark`，按访客去重统计并提示 `Ctrl+D` / `⌘+D`）。
  - 新增「语言切换」单按钮点击直切（仅保留 **简体中文 ↔ English**），升级 `lib/i18n/storefront-translator.ts` 实现全站词库 + 动态数字模板 + 短语级兜底 + `placeholder`/`title`/`aria-label` 属性翻译，切回中文 100% 还原。
- **分类筛选、置顶排序与视觉细节**：
  - 分类搜索栏旁新增「仅看有货」与排序下拉（推荐按近 30 天曝光点击率 / 销量 / 价格）；
  - 修复全子分类强制置顶排序（`app/api/catalog/products/route.ts` 与 `SupabaseMallContent.tsx`）：带 `pin_all_subcategories` / `pinned_top` 的有货商品在二级分类及任意三级子分类下均稳居第 1 位；
  - 二级分类点击默认展示全部商品（取消 TG 自动跳 30 天+），减弱二三级及全部商品图标阴影；
  - `HoverMarqueeText` 增加 `ResizeObserver` 溢出检测，静止溢出时右侧显示 `14px` 窄羽化渐变遮罩，消除生硬半字截断；
  - 个人中心侧边栏选中与悬停动效对齐一级菜单；
  - 推广中心重构：容器宽度与顶部栏 `1490px` 严格齐平、取消固定高度底部裁切、统一 4 条规则卡片并消除左右拉伸白缝。
- **Apple ID / 定制商品详情页与红字警示**：
  - 统一所有 Apple ID 商品复用新版详情页并关联站内 3 篇 Apple ID 图文教程；
  - 新增 `AppleIdCustomDetails` 专属定制详情页（人工发货 24 小时内交付、按需定制、质保首次登录、建议 7 天后再改密）；
  - 全站详情页中的「重要使用限制（严禁登录系统设置 / iCloud / 查找我的 iPhone）」「严禁 / 切勿 / 绝不」等风控警示统一升级为醒目红字警示样式。

### 3. 生产数据库商品与目录变更（`Jianlian-shop / qvbovrvybirscaurwuov`）
- 清理已下线且零订单的 `FB BM/ADS/主页与解限号` 子分类及其唯一商品。
- 新增并统一置顶以下 3 款定制商品（均配置 `delivery_type: manual`、`stock: 999`、`sort_order: -1000`、`pin_all_subcategories: true`、`pinned_top: true` 与新版品牌标 `/assets/jianlian-brand-logo-96-v2.webp`）：
  1. `dig-apple-id-custom`：`【定制】Apple ID 账号 | 按需定制 · 下单联系客服`（`¥19.90`）
  2. `dig-gmail-mail-custom`：`【定制】Google Gmail 谷歌邮箱账号 | 按需定制 · 下单联系客服`（`¥24.90`）
  3. `dig-outlook-mail-std`：`【定制】 微软 Outlook 邮箱账号 | 按需定制 · 下单联系客服`（`¥19.90`）

---

## 三、本地工作区待关注项（未提交改动）

当前 `D:\Jianlian\Jianlian-checkout-polish-20261123` 工作区有以下 3 个非本次交接任务修改的文件处于未提交状态（已按协作规范保留未动、未回滚、未混入交接提交）：
- `app/globals.css`
- `app/page.tsx`
- `components/layout/PublicLayout.tsx`

下次继续开发前请先执行 `git diff` 确认是否需要保留或继续完善。

---

## 四、下一阶段建议目标

1. **定制商品生态完善**：
   - 如需为「Google Gmail 定制（¥24.90）」和「Outlook 定制（¥19.90）」也制作专属详情页模板（类似 `AppleIdCustomDetails`），可直接复用红字警示 + 客服提交定制 + 24 小时人工交付结构。
2. **深度英文化按反馈迭代**：
   - 收集海外/英文用户高频访问页面（如结算页、订单查询、Apple ID / 礼品卡详情页）中残余长句，持续补充至 `lib/i18n/storefront-translator.ts`。
3. **BEP20 自动结算只读审计（遵循既定安全基线）**：
   - 按 `AGENTS.md` 规定，2026-07-28 Phase 1 权限加固 Migration 已手动执行完毕且严禁重复执行；下一阶段如启动 BEP20 自动结算，仅先做只读代码与数据库依赖审计，暂不开启自动结算。
4. **日常运营监控**：
   - 在后台控制台持续观察「网站收藏量 / 累计收藏量」、成功订单数与近 30 天点击率推荐排序效果。

---

## 五、安全门禁与操作红线（继续保留）

- 不暴露任何密钥、Token、完整收款地址或环境变量值；
- 禁止对已手动执行的 Migration 使用 `supabase db push` / `migration repair` / `db reset`；
- 生产环境写操作前必须核对项目名与 Project ref（`Jianlian-shop / qvbovrvybirscaurwuov`），发布严格走 `scripts/production-release.sh` 四步流程并保留上一版回滚目录。
