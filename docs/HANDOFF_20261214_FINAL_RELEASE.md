# Jianlian Shop 项目收尾交接文档（2026-12-14）

> **生产线上基线**：`b457bc88d583a666ea194aa4647a9540a7ff9804`（`www.jianlian.shop` 已部署并全部验证 HTTP 200）  
> **GitHub 主分支**：`origin/main`（干净无冲突，与线上完全一致）  
> **独立守护进程**：`jianlian-telegram-poller` 未受任何影响，稳定运行中  

---

## 一、本阶段已完成核心交付总览

### 1. 前台旗舰 UI / 布局全面对齐（Warm Ceramic + Apple Liquid Glass）
- **品牌独立卡片 & 顶栏严格等高齐平**（`a681b28` → `27c5a48` → `a18245f`）：
  - 左侧品牌区拆分出独立液态玻璃卡片（`top: 12px`，`height: 38px`，`border-radius: 20px`），与顶部公告栏及右侧工具岛严格等高齐平。
  - 左侧菜单框与右侧主内容区统一对齐至顶部 `60px`、底部 `24px`（高度一致 `calc(100dvh - 84px)`），释放 32px 纵向可视空间。
- **侧边栏分类重构**（`a681b28`）：
  - 将「API 接码」与「全球接码」从「资源中心 / Catalog」抽离，独立设立 **「接码中心 / OTP & SMS」** 分组（桌面端 + 移动端同步）。
- **「联系我们 / Contact Us」弹窗高定重构**（`a681b28`）：
  - 暖瓷柔光头部 + 翠绿「在线响应」状态点 + 站内在线客服主推卡 + Telegram 客服卡 + 双列 Bento 社群卡 + 邮箱一键复制反馈条。
- **全站统一订单详情 & 发货交付页**（`d1c42f5`）：
  - 修复 `/order-success` 礼品卡独立交付页双栏嵌套挤压 Bug（传入 `compactGiftCardView`）。
  - `/order-success` 与 `/payment/demo` 桌面端锁定高度严格不超过左侧栏，实现「左侧独立滚动翻页 + 右侧指南始终垂直居中」。
  - 订单详情弹窗（已登录 & 游客）去重重构，合并冗余金额与发货方式卡片；已登录、游客邮箱查单、游客凭证查单全部统一为同款暖瓷液态玻璃凭证卡与礼品卡交付视图。
  - 新增零数据库污染的 **8 类管理员演示订单**（`lib/orders/admin-demo-orders.ts`，仅 `localhost` 与管理员账号可见）。
  - API 接码列表右侧购物车按钮在有加购数量时切换为深炭色（`#241B15`）高亮。
- **最终 6 项收尾体验升级**（`80bb75f`）：
  - 新增 `GlassConfirmDialog`，替换个人中心/隐私/取消订单共 4 处原生 `window.confirm()`。
  - `/forgot-password`、`/reset-password`、`/terms`、`/privacy` 统一升级为暖瓷液态玻璃卡片与 `1490px` 宽。
  - `/faq` 工单中心桌面/平板响应式防裁切；`/tools` 顶部与 `60px` 顶栏齐平。

### 2. 全站英文覆盖（除数字/社媒账号外 100% 英文）
- **旗舰首页 + 礼品卡 + SIM 运营商充值 + 交互式教程全覆盖**（`30c0829`、`990524c`、`80bb75f`、`b457bc8`）：
  - 新增 `lib/i18n/dictionaries/sim-topup-details.ts`（962 条 SIM 运营商充值详情全量英文）。
  - 实机登录 `www.jianlian.shop` 逐页巡检全部 16 个页面与弹窗，补全全站页脚、首页实时计数、全球接码 32 个应用别名、工单/工具/订单/推广/VIP 折扣等全部动态正则与静态漏译。
  - 英文价格自动按后台币安 C2C 汇率折算 USD，且不向前台客户展示内部汇率条。

### 3. 低配电脑（核显 / 4–8GB 内存）流畅度深度优化（`b457bc8`）
- 停止 `StorefrontCeramicReliefBg` 5 枚大型背景雕塑 60fps 无限空转动画（静置 GPU 占用直降至近 0%）。
- 清除首页、API 接码、全球接码共 **86 处**冗余/嵌套 `backdrop-blur` GPU 渲染通道；顶栏模糊轻量降至 `blur(10px)`。
- 关闭侧栏 Logo 无限 SVG `stroke-dashoffset` 主线程重绘；顶栏与首页鼠标事件改为 rAF 节流；首页滚动视差改为批量读/写分离（零强制同步回流）。
- 精简 `useDynamicScrollFade` 的 `MutationObserver` 监听，并将 `storefront-translator` 英文模式升级为 32ms 合并 + 脏子树增量更新。

### 4. 运营与订单收尾
- **反重力 Antigravity 商品**：已停用剩余 9 张废弃数字卡密，切换为 `manual` 人工发货模式并上线双选项（扫码 + 扫脸）示例图与中英文警示说明。
- **老单 `JL202612090735459309`（ChatGPT Go）**：已核实收款并完成收尾标记（`status=completed`、`payment_status=paid`、`fulfillment_status=delivered`），无残留预留库存。
- **后台操作手册与重构**：`docs/ADMIN_OPERATIONS_GUIDE.md`、`docs/ADMIN_SETTINGS_AUDIT.md` 及 Liquid Glass 后台 P1–P5 已全部合入 `main` 并上线。

---

## 二、当前项目健康状态与注意事项

| 项目 | 当前状态 | 说明 |
|---|---|---|
| 线上主站 `www.jianlian.shop` | **Healthy (HTTP 200)** | 运行 `b457bc88d583`，`/api/health` 正常 |
| 后台管理 `/admin` | **Healthy** | Liquid Glass 重构版已上线，具备操作手册 |
| 英文模式 (`/en` & 切换) | **Complete** | 除数字/社媒账号商品文案外全站 100% 英文 |
| 低配电脑流畅度 | **Optimized** | 消除 60fps 背景空转与 86 处嵌套毛玻璃 |
| 生产发版纪律 | **必须遵守** | 仅允许通过 `scripts/production-release.sh` 串行发版（禁止并发 `next build` 防爆内存），严禁改动 `jianlian-telegram-poller` |

---

## 三、后续可选事项（非阻塞）
- **数字 / 社媒账号英文详情**：按当前运营策略暂不展开英文，后续如拓展纯海外流量可按需补全。
- **更多海外支付通道**：按业务节奏后续接入，当前支付宝 / 微信 / 余额 / USDT (BEP20/TRC20) 全闭环稳定运行。
