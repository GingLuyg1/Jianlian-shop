# Jianlian Telegram Bot（独立子项目）

本目录是与网站代码解耦的独立 Telegram 机器人子项目（零第三方 npm 依赖，纯 Node.js 20+ ESM），位于 `infra/telegram-bot/`。

## 核心能力

1. **网站 5 类业务消息推送中继（`POST /notify`）**
   - 网站本体（`lib/notifications/telegram.ts`）既可以**直连** `api.telegram.org` 发通知，也可以配置 `TELEGRAM_BOT_RELAY_URL` 把消息转发到本服务（适合网站服务器无法直连 Telegram，需要海外节点转发的场景）。
   - 支持通知：新订单、支付成功（订单/充值）、库存不足告警、新工单、退款动态。
2. **一键获取群组 / 个人 Chat ID（`/chatid`）**
   - 把机器人拉进管理群后，在群里发 `/chatid`，机器人直接回复该群的数字 `chat_id`（例如 `-100xxxxxxxxxx`），复制到网站后台「系统设置 → TG 机器人通知」即可。
3. **群里接大模型 API 聊天（可选）**
   - 支持 **OpenAI 兼容 API**（OpenAI / DeepSeek / OpenRouter / NewAPI 等）与 **Google Gemini 原生 API**。
   - 群聊中默认只在 `@机器人`、`/ask 问题` 或回复机器人消息时触发，防止刷屏；支持 `/clear` 清空上下文与群组白名单 `TELEGRAM_ALLOWED_CHAT_IDS`。
   - **重要**：如需在群里接收 `@机器人` 消息，请在 `@BotFather` 执行 `/setprivacy` → 选中你的 Bot → 选择 `Disable`（或将机器人设为群管理员）。

## 快速启动

1. 复制环境变量示例文件并填入真实配置（**严禁将 `.env` 或真实 Token 提交到 Git**）：
   ```bash
   cp .env.example .env
   ```
2. 本地 / 海外 VPS 启动（长轮询模式无需配置公网 HTTPS 域名）：
   ```bash
   # 加载环境变量后启动
   node --env-file=.env src/server.mjs
   ```
3. 如果你使用 **Webhook 模式**（`TELEGRAM_BOT_MODE=webhook`），将 HTTPS 域名反代到 `http://127.0.0.1:8788/webhook` 后，执行一次：
   ```text
   https://api.telegram.org/bot<你的BOT_TOKEN>/setWebhook?url=https://你的域名/webhook&secret_token=<你的TELEGRAM_WEBHOOK_SECRET>
   ```

## 自检命令

```bash
npm test
npm run typecheck
```
