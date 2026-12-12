# 2026-12-12 后台经营与客服交接

基线 `63e3adb`。独立分支供审阅。未合并、部署或执行数据库操作。未改支付入账、退款执行、供应商采购或发货流程。

## 变更与验收

| 数据来源 | 处理链路 | 预期 |
| --- | --- | --- |
| 售后工单和咨询 | lib/tickets → 用户与管理员 API、消息回执、客服界面、Telegram | 同一用户合并查看，按原工单回复。客服回复不自动关闭。手动解决后保留 90 天，用户追问重开，未解决售后不按时间或条数淘汰 |
| 无订单的普通在线咨询 | 消息时间 → 保留策略 → 服务端读写 | 连续 7 天没有新对话才到期。标记已读不续期。读写时清理，不依赖新定时任务 |
| 订单与成功充值 | 看板 summary、series、Hook、财务页 | 同周期有效净支付金额 ÷ 成功订单数。没有成功订单时显示横线。总营收流水为 GMV 减余额支付再加成功充值 |
| 系统版本、支付就绪、数据序列、审计表 | dashboard-health → 系统状态 | 可见页面约 90 秒刷新，本页保留最近成功时间，超过 3 分钟标过期。检查结果不代表真实交易成功 |
| 支付异常、库存、退款、工单 | 只读 attention 接口 → 顶栏铃铛 | 点击加载、手动刷新、跳转处理。无权限隐藏退款，读取失败不显示假零。Telegram 仍使用已有配置，不新增重复发送 |

## 本地验证

在独立副本使用项目依赖，执行 `node node_modules/typescript/bin/tsc --noEmit --incremental false` 和 `git diff --cached --check`。Node 相关回归 162 项通过，0 跳过。测试包含合成的 87 笔下单、37 笔成交、净额 ¥3462.28，对应旧算法 ¥39.80、新算法 ¥93.58。此样例不代表线上账目。管理测试去除特定机器绝对路径并补齐用户信任服务模拟。

```sh
node --test tests/unit/ticket-*.test.mjs tests/unit/admin-*.test.mjs tests/unit/payment-ops-hardening.test.mjs tests/unit/order-revenue-metrics.test.mjs tests/unit/contact-us-and-live-chat-bubble.test.mjs tests/delivery-attention-consistency.test.mjs tests/regression/admin-navigation.test.mjs tests/cross-page-linkage-sweep.test.mjs tests/unit/server-egress-cache.test.mjs tests/unit/fivemail-api-otp.test.mjs
```

## CI 复验补充

GitHub 首轮 3 条工作流失败。主测试、支付回归和晚到账全量测试的 Node 20 无法直接导入 TypeScript，调整这些测试使用 Node 22。恢复被移除但仍由工作流调用的三个测试，更新当前组件及支付策略的测试数据。修正历史测试中的源码路径和断言，隔离 Bitrefill 测试中的外部通知与供应商调用。业务代码不随此补充提交更改。

本地 Node 26 在合成测试配置下运行 `node --test --test-concurrency=4`，1,879 项通过，0 失败、0 跳过。另补普通管理员不得审批、失败支付后重试两项验证。CI 函数提取器支持已纳入仓库的 20261008103916 迁移中的命名美元引号及重载签名，仍校验来源、余额锁、入账和依赖范围。不修改迁移或生产函数。远端构建及 PostgreSQL 隔离任务以 PR 最新检查为准。独立审查已验证旧记录保护、数据截断和首个提交的交接范围。

## 上线前与回滚

- 在测试环境分别用普通管理员及超级管理员验证铃铛、退款可见性、监控失败与恢复、工单选择、已读标记和跨端回复。核对所选日期订单及退款口径。未进行生产登录、真实支付或 Telegram 试发。
- 90 天为本次选用的售后期限。旧 completed 不能区分人工关闭和过去的自动关闭，缺少明确结单时间时保留。旧聊天只有可验证的系统回执才认定为在线咨询，用户自填标题不能触发清理。上线前先抽查历史记录并做受控备份。未增加私有存储附件物理清除任务。到期记录随下次符合条件的读写清理，长期无访问时不会在整点触发。
- 工单仍使用共享 JSON 存储。长期应按会话分表，设置单独的附件生命周期和可追踪的归档策略。健康检查成功时间如需跨会话，应由服务端持久化并限定访问权限。
- 合并前可直接关闭 PR。发布前准备可回滚版本，旧版工单逻辑有提前清理风险，回退需保留未解决保护。代码回滚无法恢复已清理记录。
