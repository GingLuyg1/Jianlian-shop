项目执行原则：能由 Codex 自动完成的操作一律交给 Codex；仅在输入私密口令、必要授权或确实无法自动完成时要求用户操作，避免重复确认、反复测试和耗时等待。

# Jianlian Shop 深度底层交接与避坑指南

更新时间：2026-12-07（北京时间）  
适用范围：Jianlian Shop、生产项目 `qvbovrvybirscaurwuov`、测试项目 `czuoivbfxzachiobdohw`、本地多工作区及生产机外部依赖。  
安全要求：本文不记录任何 API Key、Token、密码、Cookie、私钥、完整收款地址、完整支付密文或完整客户隐私。本文中的 UUID、项目 ref、提交 SHA 和文件路径仅用于定位工程资产，不是凭证。

## 0. 阅读方法：先看证据等级

接任工程师不得把“仓库里有文件”当成“生产已执行”，也不得把“测试通过”当成“生产已开启”。本指南使用三个标签：

- **[已核验]**：本轮从当前仓库、当前新服务器或 Supabase 只读接口直接看到。
- **[历史]**：有日期、有交接或真实验收证据，但可能不是当前运行版本；使用前必须重新做只读复核。
- **[未核验]**：没有足够的当前生产证据。必须先补证据，不能靠猜测或补跑迁移“试一下”。

当前新生产机只读基线（2026-12-07）：`47.79.91.235`，Ubuntu 22.04.5，Node `20.20.2`，npm `10.8.2`，PM2 `/usr/bin/pm2`，Nginx `1.18.0`；`jianlian-shop` PM2 online，运行 release 为 `/www/releases/jianlian-shop-f5ca1fd5a108a4d9297f69324148260bbfbe511f`，持久仓库和 origin/main 均为 `f5ca1fd5a108a4d9297f69324148260bbfbe511f`，本地及公网 health 均为 200。[已核验]

新机 `/www` 余量约 38,137,452 KiB、inode 使用约 5%，当前不再沿用旧 Nube VPS 的 release 目录、PM2 dump、环境文件或回滚判断。[已核验]

---

## 1. 数据库与 Migration 真实台账（最关键）

### 1.1 当前生产 Migration History

2026-12-07 通过 `supabase_list_migrations` 只读取得生产 history。当前 history 中有以下 19 条（只列 version/name，不列任何密钥）：

| History version | History name | 对仓库文件的解释 |
|---|---|---|
| 20261001145506 | admin_catalog_sku_readiness_v1 | 历史基础迁移 |
| 20261001151216 | admin_catalog_sku_readiness_v1 | 同名第二版；不要按 name 去重 |
| 20261004044024 | admin_catalog_transactional_bulk_status_p2_2 | 历史后台批量状态 |
| 20261004093910 | admin_catalog_transactional_bulk_activation_p2_3 | 历史后台批量激活 |
| 20261004151522 | admin_catalog_transactional_sku_workspace_save_p2_4 | 历史 SKU 工作区 |
| 20261007103739 | snpay_late_payment_manual_review_v1 | SNPay 晚到人工复核 |
| 20261007161757 | payment_session_failed_retry_guard_v1 | 支付会话失败重试护栏 |
| 20261008090820 | payment_sessions_deeplink_contract | 支付会话 deeplink 合同 |
| 20261008120125 | paid_before_expiry_expired_state_completion | 到期前付款兼容 |
| 20261009125458 | order_reconciliation_inventory_boundary | 订单对账/库存边界 |
| 20261009194048 | profiles_insert_privilege_hardening | profile 插入权限 |
| 20261015063415 | supplier_purchase_persistence_v1_3 | 供应商采购持久化 V1.3 |
| 20261101064049 | bitrefill_pin_order_entry_v2 | **旧交接曾写过 0；当前生产 history 已显示存在，旧结论已被覆盖** |
| 20261102100746 | bitrefill_pin_atomic_budget_personal_runtime | Bitrefill PIN 预算/个人运行时 |
| 20261103054024 | account_recharge_ttl10_order_scanner_compat | 充值 TTL10 与订单扫描兼容 |
| 20261104093110 | bitrefill_pin_local_inventory_first | 对应仓库文件 `20261104084434_bitrefill_pin_local_inventory_first.sql`，history version 不同 |
| 20261116065315 | daju_v2_attempt_delivery | 对应仓库文件 `20261116053543_daju_v2_attempt_delivery.sql`，history version 不同 |
| 20261118100230 | kuajingzy_order_binding_freeze_v1 | 对应仓库文件 `20261117184700_kuajingzy_order_binding_freeze_v1.sql`，history version 不同 |
| 20261121135258 | kuajingzy_atomic_sellable_cap_v1 | 对应仓库文件 `20261121034312_kuajingzy_atomic_sellable_cap_v1.sql`，history version 不同 |

**最容易出事故的四个映射：**

1. `20261104084434_...sql` 不是“没执行”，它曾经通过受控 MCP 执行并登记为 `20261104093110`。
2. `20261116053543_...sql` 当前生产 history 对应 `20261116065315`；早期交接中的 `NOT_RUN` 是旧时点，不得继续引用。
3. `20261117184700_...sql` 当前生产 history 对应 `20261118100230`。
4. `20261121034312_...sql` 当前生产 history 对应 `20261121135258`，即 KuajingZY atomic sellable cap；**绝对不能重跑**。

### 1.2 已知“生产手工执行、但不在 Migration History”的迁移

`20260728230700_bep20_phase1_privilege_hardening.sql` 是已知的特殊项：旧正式交接明确记录它在 Test 和 Production 均由 SQL Editor 手工执行，但生产 history 没有相应记录。[历史/已知] 因此：

- 不得 `supabase db push`、`migration up`、`migration repair` 或 `db reset --linked` 来“补齐”它。
- 任何接任工程师都必须把它视为**生产已存在、仓库 history 不完整**，先做对象指纹/RLS/ACL 只读核对。
- 若要最终治理，应在隔离分支生成“只记录事实的 reconciliation 方案”，不能直接把旧 SQL 再执行一遍。

### 1.3 仓库有文件、生产没有当前 history 的项目

以下 2026-11-24 至 2026-12-06 的文件在本次生产 history 输出中没有对应记录：

`20261124_bitrefill_live_order_binding_freeze.sql`、`20261125010000_admin_security_and_state_machine.sql`、`20261125020000_agent_distribution_tables.sql`、`20261125030000_coupons_system.sql`、`20261125233000_usdt_trc20_closed_loop.sql`、`20261127191500_promotion_center_and_admin_order_refund.sql`、`20261128143000_usdt_trc20_order_closed_loop.sql`、`20261128223000_promotion_recharge_commission_and_ip_risk.sql`、`20261201150000_referral_commission_freeze_period.sql`、`20261201210000_alipay_invoice_channel_and_limits.sql`、`20261202093000_guest_direct_rpc_and_promo_acl_hardening.sql`、`20261202150000_xingxuan_didipifa_order_binding_freeze.sql`、`20261202153000_legal_publish_atomic_rpc.sql`、`20261202190500_promotion_rpc_service_role_compat.sql`、`20261202234000_phase_b_security_and_lifecycle_hardening.sql`、`20261203095000_phase_b_batch2_delivery_and_logistics_atomicity.sql`、`20261203110000_phase_c_final_security_hardening.sql`、`20261203154500_payment_anti_abuse_and_rpc_hardening.sql`、`20261206163500_fix_sku_workspace_40001_and_suppliers.sql`。[已核验为“当前 history 未出现”]

它们的最终状态不能简单写成“从未执行”：可能是候选、局部手工 SQL、另一项目执行，或者尚未发布。本指南把它们归类为：

> **CURRENT_PRODUCTION_EXECUTION=UNVERIFIED；按未执行处理；禁止手滑补跑。**

执行前必须先取得目标项目 history、对象指纹、函数/策略/约束差异和发布授权。尤其不要因为文件名日期连续，就把整批文件顺序执行。

### 1.4 测试库与生产库漂移

测试项目 `czuoivbfxzachiobdohw` 本轮 `supabase_list_migrations` 两次连接超时，因此**当前测试 history 未核验**。旧交接可确认：BEP20 privilege hardening 曾在 Test 手工执行，且 Test 真实加密备份/恢复曾有过阶段性 PASS，但恢复完整性和当前 schema 不能由旧快照代替。[历史]

已知漂移类型：

- Production 有 history version 与仓库文件名不一致的受控迁移映射；Test 不应默认同样映射。
- Production 的 supplier purchase persistence、BEP20、Bitrefill PIN、KuajingZY binding/cap 对象比早期 Test 快照新。
- Production 有真实业务数据、历史订单、支付会话和供应商尝试；测试/隔离库只适合合成场景，不能拿测试计数代替生产账本。
- `DATABASE_HANDOFF.md` 中“PIN schema 不存在”“20261101064049=0”等均是旧时点证据，已被当前 production history 输出覆盖。

接任时第一条只读命令应是分别列出 Production/Test 的 migration history；Test 连接失败时保留 `UNVERIFIED`，不要用 `migration repair` 解决。

### 1.5 SQL Editor 手工漂移、RLS、触发器、索引、RPC、site_settings

生产当前确实存在大量支付、供应商、充值和订单 RPC，例如 `complete_payment_session`、`pay_order_with_balance`、`internal_supplier_purchase_claim`、`internal_supplier_purchase_transition`、`claim_account_recharge_bep20_transfer`、`claim_account_recharge_trc20_transfer` 等。[已核验对象存在]

但“对象存在”不等于“完全回落到仓库”。已知风险：

- `20260728230700` 的 privilege hardening 是手工 SQL，RLS/ACL 必须视为可能漂移。
- 早期 PR/恢复报告保存过函数 owner、ACL、RLS、索引和迁移 history 指纹；这些指纹是回滚证据，不是可直接覆盖生产的脚本。
- `site_settings` 至少有 `setting_key/setting_value/setting_type/setting_group/is_public` 等列；当前值可能包含运营开关，**不要在交接或日志输出 setting_value**。
- `payment_channels` 含 provider、API URL、merchant/app 标识、callback、masked key 和 secret_config；只读审计只看 code/provider/enabled/configured 和脱敏掩码，不能导出 secret_config。

当前没有完成一份“Production vs 仓库每个 RLS/trigger/index/function/site_settings 的全量 diff”证据。因此这一问的准确结论是：**存在已知手工漂移风险，完整清单未核验**。后续应先在只读事务中导出对象名、owner、ACL、策略名、触发器名、索引定义摘要和函数 hash，再逐项映射到迁移，不要直接 `db diff` 覆盖生产。

### 1.6 BEP20 与 TRON/TRC20 台账

**BEP20：**

- 已有自动扫描、充值 claim、指纹占用、under/over-payment disposition、TTL 和订单扫描控制表/RPC。[Production 对象已核验]
- 新服务器有 `jianlian-recharge-bep20-scan.timer`，但它只证明调度存在，不证明链 RPC、区块进度和自动入账当前健康。
- 历史上遇到过扫描器“无进度/误告警/分段进度”的边界；不要因为 HTTP 200 或邮件恢复就重置 `last_scanned_block`。
- `receive_address`、token contract、chain id 属于敏感/资金配置，交接中只记录存在性和网络，不记录完整地址。

**TRON/TRC20：**

- 仓库已有 `claim_account_recharge_trc20_transfer` 及 TRC20 closed-loop / order closed-loop 候选迁移。[Production 是否已执行：未核验]
- 不能因为 RPC 文件已合并就宣称 TRC20 自动结算已开通；必须核对 production history、channel enabled、扫描器/调度和入账 ledger。
- 目前没有在新服务器 systemd 列表中看到一个明确命名的 TRC20 scanner timer；这是需要补证的运维缺口。

**冻结状态：**BEP20 的已执行对象继续冻结，TRC20 候选迁移和任何资金开关在完成生产 history、回归、无付款验收和回滚证据前保持关闭。任何“恢复扫描”必须具备链、合约、确认数、幂等指纹、TTL、人工复核和告警状态的全套证据。

---

## 2. 支付与资金防线的“保命补丁”

### 2.1 四条支付线的兼容代码

**SNPay**

- 保留 API base、签名/验签分离、晚到支付 `manual_review`、provider pinning、订单号与金额/币种/过期时间交叉核对。
- 历史 merchant ID 曾不匹配，后来通过受保护配置修正并完成“查询不到订单”的只读验证；这不是死代码，不能删掉查询失败和人工复核分支。[历史]
- 供应商签名验证当时未取得完整生产证据；不要把“请求成功”当成“签名验证通过”。

**刘好义支付宝/微信**

- 生产机有两个独立 watcher 和 systemd timer，分别使用 release-pinned 脚本、EnvironmentFile 和 flock 锁；不要把两条线合并成一个“通用充值脚本”。[已核验]
- watcher 必须检查 provider/channel/identity/amount/expiry、ledger 去重和执行开关；出现不确定状态时落 `manual_review`，不能自动重放。
- 支付宝/微信回调的旧会话必须按创建时 provider/channel pinning 处理，不能读取当前 `payment_channels` 后迁移到新 provider。

**USDT-BEP20**

- 链、token、确认数、under/overpayment、交易指纹、金额快照和 TTL 都是安全边界；不要把显示汇率、钱包余额或当前 site setting 当作历史订单事实。
- 自动入账必须经过 reserve/claim/complete 的原子 RPC；重复扫描只能得到幂等结果，不能重复 credit。
- scanner 的“无进度”与“无新交易”不同；不要为消除告警而手工推进区块。

**余额支付**

- `pay_order_with_balance`、余额流水、订单 payment 状态和交付状态必须同一业务事实链；不要用前端返回“成功”代替 ledger 回读。
- 当前 main 最近的支付约束包含“单笔本金/充值 ¥500 上限，手续费不计入本金上限”。不要把总支付金额、手续费和本金混为一个字段。[已核验代码历史]
- 微信当前总费率合同为 provider fee 加站点 1.5% site fee（内部还保留 +0.5% merchant surplus 的分拆记录），对外展示和内部结算不能随意合并。[已核验当前 main 历史提交]

### 2.2 历史线上事件与兜底

- **Giffgaff 本地 PIN：**曾完成一次真实上游余额采购、内存导入一张 PIN、本地库存优先交付；首次商城正常订单路径反而因把本地 PIN 错送进关闭的采购 gate 而失败，未扣款。PR99 修复了本地库存分支、NULL supplier predicate 和空白 SKU 误参与激活。[历史真实事故]
- **SNPay：**曾遇到 merchant ID 不匹配和 provider 查询不到订单；通过受保护配置和人工复核兜底，没有将“查不到”重试成重复付款。[历史]
- **BEP20：**曾有 scanner 进度/告警误判和分段续跑问题；已用 progress/lease/claim 设计兜底，但当前新机和 TRC20 状态仍需重验。[历史/部分已核验]
- **重复入账：**没有证据表明生产发生过“已确认重复入账”；代码和迁移专门围绕指纹、ledger 唯一性、claim 幂等设计，接任者不能将“有重复请求”误报为“重复资金入账”。

### 2.3 Provider pinning 尚未闭环的边缘场景

重点检查：

1. 旧 `payment_sessions.channel_code/provider/network` 与当前 `payment_channels` 被改名、禁用或换 provider 后，回调仍按旧会话解析。
2. 同一业务单重复创建 session 时，旧 session 过期、失败、已付和新 session 的竞态。
3. 供应商/支付网络超时后，HTTP 结果未知；不得因客户端超时直接重试外部扣款。
4. 手工复核后回写 paid/failed 的权限、审计日志和 ledger 唯一性。
5. 费用变化后，历史会话的 `requested_amount/fee_amount/payable_amount` 不能被当前费率重算。

---

## 3. 全量上游供应商自动采购与履约暗坑

先记住全局规则：`SUPPLIER_AUTO_PURCHASE_ENABLED=true` 只是总闸，不代表任何 provider 都能 POST。Daju、Didi、Xingxuan、KuajingZY、Bitrefill 都有独立门禁；当前新机是否打开这些 env 必须从受保护 env 只读检查，不能在聊天输出值。

### 3.1 大桔（daju）

- Daju V2 policy 要求 global gate、`DAJU_AUTO_PURCHASE_MODE`、正数 `DAJU_AUTO_PURCHASE_MAX_ORDER_CNY`；canary 还必须有精确 `DAJU_AUTO_PURCHASE_CANARY_ORDER_ID`，否则拒绝。[已核验代码]
- 旧协议可能在 GET 中省略 request/product/SKU 回显，代码因此以冻结 attempt identity 为权威，但回显存在时必须匹配；不能把“字段缺失”自动当成匹配。
- 供应商没有真正 price-lock primitive；POST 后价格只允许在每个冻结 max cost 和总额合同内继续对账。
- V1.3 schema 有 CLAIMED→SUBMITTING→UNCERTAIN/EXTERNAL_CREATED/MANUAL_REVIEW 等持久状态；历史运行时曾使用旧 PENDING/PURCHASING/RECONCILIATION 状态，不能混读。[历史，当前 runtime 需重审]
- 大桔即将换新站：必须重新确认 API base、商品/SKU identity、IP 白名单、request_id 幂等和 GET 对账字段，不能直接换域名或复制旧 token。

### 3.2 嘀嘀（didi / didipifa）

- 运行需要 global gate **同时**满足 `DIDIPIFA_AUTO_PURCHASE_ENABLED=true`、凭证、supplier product identity；仅开 global 不够。[已核验代码]
- 库存兼容字段顺序为 `stock/in_stock/available_stock/carmi_count`，无效值归零并截断为非负整数；上游字段变化会导致“看似有响应、实际库存 0”。[已核验代码]
- 客户端有短超时和 401/403/409/429 分类；不要把 429 当成缺货，也不要无界重试。
- POST `/orders` 以唯一 `request_id` 幂等；网络超时后必须重用原 request_id，不能新造一个 ID。
- Plan C 可在主供应商缺货时切备份，但有备份库存、成本熔断和恢复回主规则；切换必须保留审计，不要人工改 SKU stock 伪造切换。

### 3.3 星选（xingxuan）

- 需要 global gate、`XINGXUAN_AUTO_PURCHASE_ENABLED=true`、API key/secret、product/SKU identity；独立门禁不能省略。[已核验代码]
- 使用 Dujiao-Next 风格 HMAC：method、path、timestamp、body MD5 组成签名；回调时间窗约 60 秒，时钟漂移会造成签名失败。
- 有回调路径 `/api/v1/upstream/callback`；webhook 和轮询不可同时把同一事件记成两次成功。
- 库存同步脚本是 GET catalog/snapshot，实际启用前必须重新核对 API base、出口 IP、secret 轮换、SKU 映射和限流。
- Muse invite boost 有单笔 30 件限制；不要把普通星选 SKU 的 quantity 规则套过去。

### 3.4 跨境（kuajingzy）

- 历史链路经历 `public-sale-safety`、`binding-freeze`、atomic sellable cap、Outlook SKU9 单用户 canary；这些是历史发布与安全合同，不等于当前仍是 canary。
- 当前 origin/main 的源码已从旧 single-user canary 演进为 `full_production` wiring，且 KuajingZY literal release gate 为 true；因此必须以**当前运行 SHA + 当前 env + 当前 binding**为准，不能拿 11 月 Outlook SKU9 交接直接宣称现状。[已核验代码/历史交接]
- 供应商报价必须 fresh GET，核对 product/SKU identity、库存、quantity、实时成本、最大单件成本、净利润和订单总成本；GET 成功不等于允许 POST。
- atomic sellable cap 迁移曾在生产以 history version `20261121135258` 执行；不得因仓库文件日期不同重复执行。
- binding freeze 的核心是冻结 supplier product/SKU、cost cap、margin floor、本地可售额度和 purchase attempt identity；不能只改数据库 binding 绕过编译 scope（旧 canary 阶段尤其如此）。
- 当前“哪些商品半开启/冻结”未在本轮生产 DB 全量读取；必须导出 supplier/binding 的 enabled count、产品/SKU 状态、cap 和最近 attempt 后再判断。

### 3.5 Bitrefill

- 代码仍有明确的 production literal gate `REAL_BITREFILL_PURCHASE_ENABLED=false`；即使 env 或 binding 看起来打开，生产购买仍应 fail closed。[已核验代码]
- PIN 自动采购与本地 inventory-first 已有多层持久化、预算、fresh quote、cost cap、supplier attempt claim 和 delivery 对账；`MCP balance purchase` 自动扣上游余额，不能再跟 REST pay 重复付款。
- 2026-11 的历史工作曾准备成本/汇率同步、失败重试和“连续失败/报价过期后下架”策略，但 PR165/相关候选在旧交接时并未形成当前生产完成证据；不能把邮件告警当成已部署合同。
- 需要全自动跑通的缺口：生产专用凭证、固定 release 的 worker、单实例锁、有效成本/汇率源、上游库存/下架状态映射、失败状态转移、人工恢复和真实但受控的非资金 smoke。当前新机只看到 email/SNPay/充值等 timer，没有明确 Bitrefill 自动采购 timer。[已核验/未核验组合]

### 3.6 Giffgaff / 本地卡密库存优先

- Giffgaff PIN 是数字库存交付，不是手机号充值；本地 inventory 可用时应优先本地预留，不得因 supplier binding 缺失把本地卡重新送去供应商采购。
- 预留必须按 SKU、状态 available、过期时间和数量原子完成；订单取消/过期才释放，已交付不能回滚成 available。
- 真实历史中 SKU stock 曾与 product stock 短暂不同，最终按真实 inventory 对账为 0；不要为了页面展示手工补 stock。
- 自动缺货采购仍需独立的硬预算、供应商交付状态和资金授权；个人余额采购成功不代表自动兜底已经合格。[历史]

---

## 4. 本地多仓库与 409 个历史目录的清理红线

### 4.1 绝对不能直接删除

以下目录优先视为证据/恢复资产：

- `D:\Jianlian\_secure`：包含 PostgreSQL CA、生产备份、恢复沙盒和受保护凭证目录；不枚举、不移动、不清理。
- `D:\Jianlian\_kuajingzy_readonly_acceptance_20261105`：含受保护验收脚本/DPAPI 资料；不读取秘密正文、不删除。
- `D:\Jianlian\_project_handoffs`：正式交接、迁移台账、发布回执；永远保留。
- `D:\Jianlian\_local-evidence`：CI、隔离 PostgreSQL、Bitrefill 和发布证据；先做保留期和 hash 清单。
- `D:\Jianlian\isolated-pg-tools-20261008`：隔离数据库工具、`run-real-db.cjs` 和日志；在 DB 证据归档前保留。
- `D:\Jianlian\manual-sql`：历史 SQL 证据，只能审阅，不能当待执行队列。
- `D:\Jianlian\secrets`：禁止枚举和复制。
- `D:\Jianlian\tools`：可能含私有 PostgreSQL 二进制和恢复工具；恢复链未关闭前保留。
- `provider-network-test`、所有带 provider/acceptance/restore/recovery 的目录：先检查是否保存独特协议证据。
- `D:\Jianlian\Jianlian-KeyRecovery`、`D:\Jianlian-shop-wechat-parity`、`D:\Jianlian-shop`：本次清点时在 `D:\Jianlian` 下不存在；不要据此重建、删除或宣称内容已迁移。

### 4.2 可候选归档，但不能直接 rm

根目录旧 `.log`、`.cjs`、`.mjs`、临时截图和重复验证脚本，只有在以下条件全部满足后才能移到带日期的归档目录：

1. `rg` 查不到任何 handoff、CI、package script 或 release script 引用。
2. 与仓库/服务器脚本做 SHA256 比对，确认不是唯一版本。
3. 里面没有 env、密文、客户数据、上传文件、数据库备份或支付证据。
4. 已建立 manifest、保留期和可恢复路径。

本指南不授权清理；接任者应优先“只读清点→manifest→可恢复移动”，不要递归删除。

### 4.3 为什么主力在 `Jianlian-checkout-polish-20261123`

`D:\Jianlian\Jianlian-checkout-polish-20261123` 当前跟踪 origin/main，HEAD 与当前 main 一致；`D:\Jianlian-shop` 当前不存在。过去的主力工作区是 Git worktree，原因是把 UI/checkout、Bitrefill、数据库验收、KuajingZY 等分支隔离，避免在生产仓库直接 checkout/重写。worktree 不是生产 release，也不自动互相同步。

残留依赖主要是：共享 `_project_handoffs`、`_local-evidence`、`manual-sql`、备份/恢复目录以及服务器 release；删除一个 worktree 前必须先确认它没有唯一脚本、唯一证据或未合并分支。不要用“能编译”判断可以删除。

---

## 5. 外部基础设施与隐性配置（仓库外）

### 5.1 Cloudflare

当前没有从 Cloudflare Dashboard/API 完成只读导出，因此以下均标为 **UNVERIFIED**：自定义 WAF、缓存规则、redirect rules、Turnstile、源站限制、Access/Tunnel、rate limit、Origin Rules、SSL mode 和 DNS 记录。[未核验]

换源站到 `47.79.91.235` 后必须逐项复核：

- DNS A/AAAA、裸域到 www 的 canonical redirect 是否只发生一次。
- Cloudflare 到源站的 allowlist、Nginx `real_ip`、健康检查和防火墙是否仍允许 Cloudflare egress。
- `/api/*` 是否被缓存，登录/订单/支付/交付响应是否明确 `no-store`。
- Turnstile site key/secret 的域名绑定和后台路径是否仍正确；secret 不能进客户端。
- WAF 是否把管理员、供应商回调、支付回调误挡或误缓存。

不要在 Cloudflare 侧“临时关 WAF”排错后忘记恢复。

### 5.2 邮件系统

新服务器有 `jianlian-email-worker.timer`/service，入口 `/usr/local/bin/jianlian-email-worker.sh`。[已核验]

需要补证的项目：实际发送服务（Resend/Postmark/SMTP 等）、发件域、SPF、DKIM、DMARC、bounce/complaint、限额、退信重试和模板版本。代码/发布脚本只证明会读取某些服务端 env，不证明域名 DNS 已全部通过。

常见暗坑：

- worker 和应用同时发送同一订单通知，缺少幂等键会造成重复邮件。
- 失败重试应有指数退避和最大次数，不应重复发送含敏感交付内容的邮件。
- DMARC 从 `p=none` 改到 `quarantine/reject` 前，先确认所有合法发信源。
- 日志只记录 message/order 摘要，不记录 SMTP token、完整收件人隐私或卡密。

### 5.3 Telegram Bot、告警、定时巡检

新服务器 PM2 有 `jianlian-telegram-poller`，入口 `/usr/local/sbin/jianlian-telegram-poller.mjs`；它是 poller，不应与同一 bot 的 webhook 同时运行。[已核验]

隐性耦合包括 bot token、chat ID、告警去重状态、Bitrefill/供应商余额告警、VPS health monitor、订单扫描器和邮件通知。接任者要确认：

- webhook 与 poller 只保留一种模式；切换前先清旧 webhook。
- chat ID 和管理员身份从服务端 env/数据库读取，不写入前端和公共日志。
- 告警恢复邮件/Telegram 必须有 transition-only 去重，不因每次轮询重复轰炸。
- poller 的 restart 不应触发订单、付款或供应商 POST。

### 5.4 外部 IP/回调依赖

Didi、Xingxuan、KuajingZY、SNPay、Bitrefill 均可能依赖 API base、回调域名或出口 IP；当前代码能看到 provider 配置点，但本轮没有登录各供应商后台核对 `47.79.91.235` 是否已加入白名单。[未核验]

迁移服务器后必须在每个后台做“只读/配置审计”，重点检查：IP allowlist、回调 URL、TLS 证书、签名时间窗、DNS cache、供应商通知邮箱和 rate limit。不要用供应商 POST 作为连通性测试。

---

## 6. 已知技术债、半成品与“千万别动”清单

### P0：高风险隐患

1. **Migration/对象漂移台账未完全闭环。** 生产有手工执行且无 history 的 BEP20 privilege hardening；测试库本轮超时；Dec 迁移未核验。任何补跑都可能破坏支付/RLS。
2. **新服务器外部边界未全量复核。** Cloudflare WAF/cache/源站限制、供应商 IP 白名单、邮件 DNS 和 Telegram webhook 状态未形成单一证据包。
3. **自动采购总闸与 provider 独立门禁复杂。** 不能用 binding 数量或 env 单项判断“已安全”；必须逐 provider 做 fail-closed 证明。
4. **支付回调和供应商 POST 的未知结果。** 超时后不能盲目重试；必须依赖 provider pinning、request_id、attempt 状态和人工复核。
5. **备份恢复闭环不足。** 有加密备份/隔离恢复历史，但当前平台 Auth、Storage 对象、Secrets、ACL/RLS 和迁移 history 的全量可恢复性不能假定 PASS。

### P1：已有临时补丁，待根治

1. Bitrefill 成本/库存连续失败、报价过期、上游下架与邮件通知策略需要在当前生产 worker 上闭环；PR165 相关候选不要当成已部署。
2. Daju V1.3 持久状态与历史 runtime 状态可能并存，需要一次当前 runtime/DB 状态机审计。
3. TRC20 closed-loop 候选迁移、调度、RPC ACL 和无付款验收仍未形成生产证据。
4. 供应商库存字段兼容过多（stock/in_stock/available_stock/carmi_count），应建立每个 provider 的字段合同和异常告警。
5. npm audit/Next/PostCSS/Zod 等依赖历史上有高危告警；升级必须单独分支、锁文件、回归和发布，不要在生产机临时 npm install。

### P2：优化项

1. 将当前、历史、未核验 handoff 合并为按日期的短索引，避免 700KB 交接文件成为唯一真相。
2. 为每个 provider 生成脱敏 capability matrix、env presence matrix、timer matrix。
3. 归档 400+ worktree，但保留可恢复 manifest。
4. 完善 sitemap/canonical/无索引页面的 SEO 观测，区分 noindex、404、重复 canonical 和 Cloudflare challenge。
5. 后台长表格、移动端布局、Bitrefill 目录/售后/履约滚动体验继续独立于支付/供应商主线处理。

### 6.4 看起来冗余、实际不能删的 5 处

1. **`scripts/production-release.sh` 的 exact SHA、tree clean、env 0600、PM2 cwd、health commit 校验。** 它看似啰嗦，但防止把“目录名 SHA”和实际 Git HEAD 混淆。
2. **`payment_sessions` 的 provider/channel/network 快照和旧回调 pinning。** 不能改成每次回调读取当前 payment_channels。
3. **BEP20 reserve/claim/complete、fingerprint、under/overpayment disposition。** 不能用一次简单 UPDATE 代替。
4. **`supplier_purchase_attempts` / items 的冻结 identity、max cost、request hash 和 UNKNOWN/MANUAL_REVIEW。** 这是防止 POST 超时重复采购的核心，不是过度设计。
5. **游客订单邮箱解析、guest 角色显示和私密交付 DTO 分离。** `guest_...@guest.jianlian.shop` 等系统标识不能直接当作后台真实客户邮箱展示，也不能把 delivery secret 放入普通订单列表。

---

## 7. 构建、CRLF/LF 与发布踩坑史

### 7.1 Windows 开发 / Linux 发布

- 曾有多次 `crlf-fix`、`node24-verify` 工作区。PowerShell 重写 SQL/TS 容易把 LF 变 CRLF，导致迁移 hash、shell shebang、CI snapshot 和大 diff 变化。
- 修改后至少运行 `git diff --check`、`git status --short`、目标测试和构建；不要用格式化工具顺手重写整个 `supabase/migrations`。
- 生产当前 Node 是 20.20.2；Node 24 验证属于历史兼容试验，不能把本机 Node 24 当成生产要求。CI、构建机、生产应尽量统一 Node major。
- Linux 构建偶有 `next/font/google` 网络超时；标准发布只允许一次有界重试，不能无限循环或绕过 build 失败。
- `/www` 空间和 inode 是 release gate；不要并行启动多个 full build，不要删除唯一回滚 release 来换磁盘。
- 原生依赖必须在目标 Linux 构建环境安装；不要把 Windows `node_modules` 打包到生产。

### 7.2 生产金标准脚本

**唯一推荐：**

- `scripts/production-release.sh`：exact SHA → preflight → prepare/build/import-prebuilt → 3002 smoke → switch → PM2 save → health/canonical 验收 → 保留回滚。
- `scripts/pre-deploy-check.mjs`、`scripts/staging-preflight.mjs`：作为发布前只读预检，不代替 production-release。
- `scripts/backup-database.ps1/.sh`、`scripts/verify-backup.sh`、`scripts/restore-database-example.sh`：只按当前交接授权使用；普通逻辑备份不等于完整 Supabase 平台恢复。
- `scripts/ops/liuhaoyi-*`、`snpay-reconciliation-watcher.mjs`、`recharge-order-scan-monitor-production.mjs`、`sync-*-stock-snapshots.mjs`：按 systemd/受控 timer 调用，禁止手工并发跑。

**已废弃/不应使用：**

- 在 `/www/jianlian-shop` 原地 `git pull && npm install && pm2 restart`。
- 依赖“latest main”的模糊发布、临时 nested legacy release、手工复制 env 到任意目录。
- `manual-sql` 中没有当前授权和对象指纹的历史 SQL；它们是证据，不是发布队列。
- 任何绕过 exact SHA、canonical redirect、PM2 cwd 或 health commit 的快捷脚本。

---

## 8. 产品红线与运营隐性约定

这些约定不一定写在代码注释里，但接任者必须当作产品合同：

1. **没有明确 binding、fresh quote、成本上限、利润门槛、库存和 provider 独立 gate，就不能上架或自动采购。** 有 API Key、能 GET、历史买成功都不等于可以开销售。
2. **利润口径是净销售毛利率。** `NET_MARGIN=(销售收入-实际供应商成本-已验证订单级手续费)/销售收入`；最低 15% 即 1500 bps，另保留最低正利润 0.01。最低售价按 `cost/0.85` 向上取到分，不能把 15%误解成成本×1.15。
3. **未知供应商成本不猜价。** 旧售价可暂时保留，但连续 3 次取价失败或超过 24 小时没有成功报价时应下架/暂停展示并发通知；恢复报价后再上架。该策略是否已经在当前生产 worker 全量部署，需以当前 release 复核。
4. **上游下架或明确无库存，站内跟随下架；不能把供应商库存写成 Jianlian 本地可售额度。** 本地数字库存、SKU sellable cap、供应商库存是三个不同概念。
5. **Giffgaff PIN 优先本地库存。** 不因为自动采购 gate 关闭就拦截已有本地 PIN，也不因页面想显示有货而伪造 stock。
6. **KuajingZY 历史 canary 不能当作当前 scope。** Outlook SKU9/Hotmail SKU16 是历史验收目标；当前 main 已演进到 full production wiring，必须重新核验 runtime、env、binding 和 DB。
7. **支付只做受控 canary。** 不用真实付款打开支付渠道做“连通性测试”；Alipay/WeChat/USDT/余额各自有独立账本、TTL、provider pinning 和人工复核边界。
8. **游客下单邮箱要可追踪但不误当注册用户。** 后台应区分 guest 角色和真实用户，不能向运营人员展示系统生成的 guest 邮箱乱码，也不能把查单邮箱校验降级为任意字符串。
9. **商品文案、slug、图片、价格和品牌素材要尊重来源。** 供应商商品 ID/SKU ID 是追踪字段，不应被随意修改；商品图片/品牌 logo 的使用范围必须有来源证据。
10. **生产默认 fail closed。** 失败时下架/人工复核/关闭 gate 是正确结果；不要为“让页面能买”“让 CI 变绿”“让告警消失”放宽成本、身份、数量、库存或支付限制。

---

## 9. 接任后的首日检查清单（只读顺序）

1. 读取本文件、`CURRENT_HANDOFF.md`、`DATABASE_HANDOFF.md`、`PAYMENT_HANDOFF.md`、`KUAJINGZY_HANDOFF.md`，按日期取最新段落。
2. 记录当前生产 SHA、PM2 cwd/exec、health、磁盘/inode；不要从旧 VPS 复制 release。
3. 分别列 Production/Test migration history；Test 超时就标 `UNVERIFIED`，不 repair、不 reset。
4. 只读导出对象名/owner/ACL/RLS/trigger/index/function hash/site_settings key 名；绝不输出 value/secret。
5. 只读确认 systemd timer、service、flock、release-pinned 脚本，尤其 email、BEP20、SNPay、Liuhaoyi、Telegram。
6. 对每个 supplier 只读确认 capability、独立 gate、库存字段、限流/幂等合同和 IP 白名单状态。
7. 最后才看是否存在任何待合并 PR、候选迁移、未部署 worker；不要把 PR/候选当生产。

**本指南完成时的明确结论：**当前新服务器应用和支付/充值基础服务已经有可核验运行基线；生产 migration 存在历史手工漂移，测试 history 本轮未核验，TRC20/Bitrefill 自动采购/Cloudflare/IP 白名单/邮件 DNS 仍有未闭环证据。任何接任工程师在补齐这些证据之前，都不应补跑迁移、打开自动采购、修改支付渠道或删除历史目录。

### 2026-12-07 · CI 基线遗留修复

- 独立 PR #176：修复 Node 20 直接加载 `.ts` 测试、风险测试硬编码 Windows 路径、支付工作流引用已删除历史测试，以及 Bitrefill 离线 fixture 的 `data:` URL alias 解析问题。
- PR #176 当前 HEAD `8ebf5e3867b4f8e2af735274b9591174bdd4028d`，本地 `npm test` 1738/1738、typecheck/build PASS；已补齐 Bitrefill 离线 delivery fixture 的全部 fulfillment 无网络桩、payment-session harness 的 payment/readiness、guest 与 stale-expiry 无网络桩，修正微信手续费 fixture 与 deeplink 金额断言，清理支付 workflow 对已删除 regression 测试的引用，并为支付完成/对账/订单隔离测试补齐 Telegram、推广、手续费快照、Daju purchase-v2/purchase-capability 以及 Didi/KuajingZY/Xingxuan router 测试映射；此前 run #24 在 Daju purchase-v2、run #25 在 Didi fulfillment 映射处报 `UNMOCKED_IMPORT`，已在该 HEAD 修复；等待新 CI 回执，未合并、未部署。

### 2026-12-08 · PR176 基线修复最终收口

- PR #176 最新 HEAD `fa6321794abca7d8a2262af4916095b849c7851c`，未合并、未部署。
- 补齐 current main 合并后暴露的测试合同漂移，并将订单查询用户输入转义为 ILIKE literal，避免通配符扩大后台订单搜索范围。
- 本地最终：`npm test` 1776/1776 PASS；SEO + red-team 定向 11/11 PASS；typecheck PASS；build PASS（仅既有非阻塞 warning）。
- 未修改 Production DB、Migration、env、PM2、支付渠道、采购 gate、订单、付款或 supplier POST；等待 GitHub required checks。

### 2026-12-08 · PR176 CI 隔离桩补齐

- 最新 HEAD `f47024a22aaef47c8597a3509bbdcdb953da180c`；补齐 customer-trust、fivemail 和 Bitrefill fulfillment 的离线测试桩，避免新 provider 注册后 CI `UNMOCKED_IMPORT`。
- 相关安全/风险定向测试 10/10 PASS，`git diff --check` PASS；已推送 GitHub，等待 required checks。
- 上一轮 Bitrefill PG 失败为既有 `BITREFILL_PIN_ORDER_BASELINE_DRIFT`，不修改迁移 hash、不放宽基线、不触碰 Production。

### 2026-12-08 · PR176 Bitrefill fixture 路由桩补齐

- 最新 HEAD `911c76a351160a48b7e6a550746f2cefc67b8f9c`；Bitrefill 离线 delivery fixture 已替换新注册 fivemail fulfillment，避免 data URL 解析真实相对 import。
- 本地装载 smoke PASS；已推送 GitHub，等待 required checks。Bitrefill PG baseline drift 继续 fail-closed，不改 migration/hash。

### 2026-12-08 · PR176 payment-isolation 依赖桩补齐

- 最新 HEAD `817d8cc65ba2cf29441d750bd82fd4a30e7628fc`；补齐 payment-expired/snpay order DB matrix 的 email delivery 与 customer-trust 离线桩，避免 provider/支付隔离脚本因模块装载而中止。
- 已通过 `node --check` 与 `git diff --check`，已推送 GitHub；等待 required checks。Production、Migration、env、支付与采购业务均未修改。

### 2026-12-08 · PR176 payment route trust stub 补齐

- 最新 HEAD `5cf8e0e8bfdc0b504b5a72ca33f2903aa6c50978`；补齐支付创建/充值路由在 Node 20 隔离 harness 中直接加载 customer-trust service 的离线桩。
- 上一轮隔离失败为 `UNMOCKED_IMPORT:@/lib/risk/customer-trust-service`，不是支付运行时回归；已最小修复并重新推送，生产与数据库仍未改动。

### 2026-12-08 · PR176 reconciliation matrix 依赖桩补齐

- 最新 HEAD `6f2cc344fef6d047d0f980bc669c32fbfa5f3dba`；补齐 SNPay reconciliation DB matrix 的 email delivery 与 customer-trust 离线桩。
- 上一轮 paid-before-expiry 隔离失败同样是 `UNMOCKED_IMPORT` 装载问题；已最小修复并重新推送，未修改支付逻辑、Migration 或 Production。

### 2026-12-08 · PR176 最终 GitHub 验收完成

- PR #176：https://github.com/GingLuyg1/Jianlian-shop/pull/176；最终 HEAD `6415becd5aa886ca781971df96473ed78750b0c9`，state=open，merged=false，deployed=false。
- GitHub required workflows 全部 PASS：CI、Backend Operations Profile Security、KuajingZY atomic binding freeze、Bitrefill Personal production wiring、Payment session failed guard isolated acceptance、Paid-before-expiry expired-state isolated acceptance。
- 最终改动限于 CI/测试隔离与订单查询 ILIKE literal 转义安全修复；未修改生产代码、数据库、Migration、env、支付、采购或部署。


