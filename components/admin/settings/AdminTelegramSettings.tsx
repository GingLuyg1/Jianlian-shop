"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Megaphone, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AdminSiteSettings } from "@/lib/settings/types";

export type TelegramRuntimeInfo = {
  hasBotToken: boolean;
  hasEnvChatId: boolean;
  envChatIdMasked: string;
  hasEnvBroadcastChatIds?: boolean;
  envBroadcastCount?: number;
  hasRelayUrl: boolean;
  hasRelaySecret: boolean;
  transportMode: "relay" | "direct";
  customApiBaseConfigured: boolean;
};

type Props = {
  settings: AdminSiteSettings;
  runtime: TelegramRuntimeInfo | null;
  saving: boolean;
  dirty: boolean;
  onChange: (patch: Partial<AdminSiteSettings>) => void;
  onSave: (patch: Partial<AdminSiteSettings>) => void;
};

export default function AdminTelegramSettings({
  settings,
  runtime,
  saving,
  dirty,
  onChange,
  onSave,
}: Props) {
  const [testingTarget, setTestingTarget] = useState<"admin" | "broadcast" | null>(null);

  async function handleSendTest(target: "admin" | "broadcast") {
    if (testingTarget) return;
    setTestingTarget(target);
    try {
      const response = await fetch("/api/admin/notifications/telegram-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          target === "broadcast"
            ? { target: "broadcast", broadcastChatIds: settings.telegram_broadcast_chat_ids.trim() || undefined }
            : { target: "admin", chatId: settings.telegram_chat_id.trim() || undefined }
        ),
      });
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
      if (!response.ok || !payload?.ok) {
        toast.error(payload?.error ?? "测试消息发送失败，请检查环境变量与 Chat ID");
        return;
      }
      toast.success(payload.message ?? "测试消息发送成功");
    } catch {
      toast.error("测试消息发送请求失败，请检查网络连接");
    } finally {
      setTestingTarget(null);
    }
  }

  return (
    <div className="w-full max-w-4xl space-y-4 pb-6">
      <div className="rounded-xl border border-slate-200/90 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">服务端凭据与总开关</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              同一个机器人支持双通道隔离：私密业务/告警只发给你个人，公开公告变动才广播到客户群组与频道。
            </p>
          </div>
          <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-[11px] text-emerald-700">
            <ShieldCheck className="h-3 w-3" />
            仅服务端持有 Token
          </Badge>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-3">
              <span className="text-xs font-medium text-slate-700">TELEGRAM_BOT_TOKEN</span>
              <Badge
                variant="outline"
                className={
                  runtime?.hasBotToken
                    ? "border-emerald-200 bg-emerald-50 text-[11px] text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-[11px] text-amber-700"
                }
              >
                {runtime?.hasBotToken ? "已配置（不展示、不编辑）" : "未配置环境变量"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-3">
              <span className="text-xs font-medium text-slate-700">推送传输模式</span>
              <Badge variant="outline" className="bg-white text-[11px] font-normal text-slate-600">
                {runtime?.transportMode === "relay" ? "经 infra/telegram-bot 中继" : "直连 Telegram Bot API"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-3">
              <span className="text-xs font-medium text-slate-700">环境变量管理员 ID</span>
              <Badge variant="outline" className="bg-white text-[11px] font-normal text-slate-600">
                {runtime?.hasEnvChatId ? `已配置（${runtime.envChatIdMasked}）` : "未设置（由下方后台项指定）"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-3">
              <span className="text-xs font-medium text-slate-700">环境变量客户广播目标</span>
              <Badge variant="outline" className="bg-white text-[11px] font-normal text-slate-600">
                {runtime?.hasEnvBroadcastChatIds ? `已配置 ${runtime.envBroadcastCount} 个目标` : "未设置（由下方后台项指定）"}
              </Badge>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
            <div>
              <div className="text-sm font-medium text-slate-950">启用 Telegram 机器人通知与广播</div>
              <div className="mt-0.5 text-xs text-slate-500">
                关闭后所有自动推送与公告广播将暂停，不影响网站下单、支付与自动发货主流程。
              </div>
            </div>
            <Switch
              checked={settings.telegram_notifications_enabled}
              onCheckedChange={(checked) => onChange({ telegram_notifications_enabled: checked })}
            />
          </div>
        </div>
      </div>

      {/* 通道一：管理员私密通知 */}
      <div className="rounded-xl border border-slate-200/90 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">通道一：管理员私密通知（发给你个人）</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              接收订单、收款、低库存、工单、退款、支付安全风控与上游余额预警。请勿填写公开客户群 ID。
            </p>
          </div>
          <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700">
            <CheckCircle2 className="h-3 w-3" />
            仅内部可见
          </Badge>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">管理员个人 Chat ID（纯数字）</span>
              <Input
                placeholder="例如 123456789（先给机器人点 Start，再用 @userinfobot 获取）"
                value={settings.telegram_chat_id}
                onChange={(e) => onChange({ telegram_chat_id: e.target.value })}
              />
              <span className="block text-[11px] text-slate-400">
                留空则读取服务端 TELEGRAM_ADMIN_CHAT_ID；只建议填你的个人数字 ID 或私密内部群 ID。
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">库存不足告警阈值</span>
              <Input
                type="number"
                min={0}
                max={9999}
                value={settings.telegram_low_stock_threshold}
                onChange={(e) => onChange({ telegram_low_stock_threshold: Number(e.target.value || 0) })}
              />
              <span className="block text-[11px] text-slate-400">
                发货后剩余可用本地库存 ≤ 该阈值时触发告警（0 表示仅耗尽时告警）。
              </span>
            </label>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <EventToggle
              title="新订单提醒"
              description="买家创建新订单后立即私聊通知你"
              checked={settings.telegram_notify_new_order}
              onCheckedChange={(checked) => onChange({ telegram_notify_new_order: checked })}
            />
            <EventToggle
              title="支付成功提醒"
              description="订单支付（余额/支付宝/微信/USDT）与充值到账后通知"
              checked={settings.telegram_notify_payment_success}
              onCheckedChange={(checked) => onChange({ telegram_notify_payment_success: checked })}
            />
            <EventToggle
              title="库存不足告警"
              description="自动发货库存不足失败，或发货后余量低于阈值时告警"
              checked={settings.telegram_notify_low_stock}
              onCheckedChange={(checked) => onChange({ telegram_notify_low_stock: checked })}
            />
            <EventToggle
              title="新工单提醒"
              description="用户提交新售后工单时附带工单号、优先级与内容摘要"
              checked={settings.telegram_notify_new_ticket}
              onCheckedChange={(checked) => onChange({ telegram_notify_new_ticket: checked })}
            />
            <EventToggle
              title="退款动态通知"
              description="管理员发起直退或处理退款申请流转时推送审计摘要"
              checked={settings.telegram_notify_refund}
              onCheckedChange={(checked) => onChange({ telegram_notify_refund: checked })}
            />
            <EventToggle
              title="管理员系统与安全告警（替代原管理员邮件）"
              description="支付安全熔断/回调异常、上游供应商余额预警、Bitrefill 成本与调价简报"
              checked={settings.telegram_notify_admin_alerts}
              onCheckedChange={(checked) => onChange({ telegram_notify_admin_alerts: checked })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3">
            <div className="text-xs text-slate-600">
              验证机器人是否能给你发私聊消息（需先在 Telegram 打开机器人点过一次 Start）。
            </div>
            <Button type="button" variant="outline" size="sm" disabled={testingTarget !== null} onClick={() => handleSendTest("admin")}>
              {testingTarget === "admin" ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  发送中...
                </>
              ) : (
                <>
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                  测试私聊通知
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* 通道二：客户群组 / 频道公开公告广播 */}
      <div className="rounded-xl border border-slate-200/90 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">通道二：客户群组 / 频道公告广播（对外公开）</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              仅当你在「公告设置」发布、修改、启用公告或更新顶部公告时同步广播，绝不发送任何订单或后台敏感数据。
            </p>
          </div>
          <Badge variant="outline" className="gap-1 border-blue-200 bg-blue-50 text-[11px] font-medium text-blue-700">
            <Megaphone className="h-3 w-3" />
            仅发公开公告
          </Badge>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          <EventToggle
            title="公告变动自动同步到客户群组 / 频道"
            description="开启后，每次在后台发布或更新启用状态的站点公告，机器人会自动广播到下方全部群组与频道"
            checked={settings.telegram_broadcast_announcements}
            onCheckedChange={(checked) => onChange({ telegram_broadcast_announcements: checked })}
          />

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">客户群组 / 频道 Chat ID（支持多个，用逗号或换行分隔）</span>
            <Textarea
              rows={3}
              placeholder={"例如：\n-1005711044159\n@Jianlianshop"}
              value={settings.telegram_broadcast_chat_ids}
              onChange={(e) => onChange({ telegram_broadcast_chat_ids: e.target.value })}
            />
            <span className="block text-[11px] text-slate-400">
              支持 -100 开头的群组/频道数字 ID、@公开名或 https://t.me/公开名（需先把机器人加为该群/频道管理员）。留空则读取 TELEGRAM_PUBLIC_BROADCAST_CHAT_IDS。
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3">
            <div className="text-xs text-slate-600">
              向上述客户群组/频道发送一条公开测试公告，验证机器人管理员发消息权限是否正常。
            </div>
            <Button type="button" variant="outline" size="sm" disabled={testingTarget !== null} onClick={() => handleSendTest("broadcast")}>
              {testingTarget === "broadcast" ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  发送中...
                </>
              ) : (
                <>
                  <Megaphone className="mr-1.5 h-3.5 w-3.5" />
                  测试公告广播
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* 通道三：AI 智能客服、0 消耗关键词回复与交流群群管 */}
      <div className="rounded-xl border border-slate-200/90 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">通道三：AI 控制中心、0 消耗固定词回复与群管保护</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              所有开关保存后立即生效（无需重启服务器）；同时支持在 TG 私聊点击「⚙️ 功能开关」用手机一键切换。
            </p>
          </div>
          <Badge variant="outline" className="gap-1 border-violet-200 bg-violet-50 text-[11px] font-medium text-violet-700">
            自助控制 · 实时生效
          </Badge>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <EventToggle
              title="AI 能力总开关"
              description="总控站长私聊 AI、交流群 AI 客服及异常 AI 诊断；关闭后 0 API 消耗"
              checked={settings.telegram_ai_enabled}
              onCheckedChange={(checked) => onChange({ telegram_ai_enabled: checked })}
            />
            <EventToggle
              title="站长私聊 AI 助理"
              description="在和机器人的私聊中直接打字提问、写公告、翻译工单或润色话术"
              checked={settings.telegram_ai_private_enabled}
              onCheckedChange={(checked) => onChange({ telegram_ai_private_enabled: checked })}
            />
            <EventToggle
              title="交流群智能客服（按冷却触发）"
              description="仅在冷却期过后捕捉买货/支付/售后关键词，自动引用网站实时在售价格与链接"
              checked={settings.telegram_ai_group_enabled}
              onCheckedChange={(checked) => onChange({ telegram_ai_group_enabled: checked })}
            />
            <EventToggle
              title="交流群入群算术验证"
              description="新成员进群先自动禁言并弹出算术按钮验证，答对解禁，2 分钟超时移出"
              checked={settings.telegram_group_captcha_enabled}
              onCheckedChange={(checked) => onChange({ telegram_group_captcha_enabled: checked })}
            />
            <EventToggle
              title="交流群防外链与垃圾广告拦截"
              description="自动删除普通群友发送的非本站外链与垃圾广告词（放行 jianlian.shop 及群管理员）"
              checked={settings.telegram_group_anti_spam_enabled}
              onCheckedChange={(checked) => onChange({ telegram_group_anti_spam_enabled: checked })}
            />
            <EventToggle
              title="交流群呼叫管理员私信提醒"
              description="群友发「找管理员 / 转人工 / 呼叫管理」时立刻私聊提醒你"
              checked={settings.telegram_group_call_admin_enabled}
              onCheckedChange={(checked) => onChange({ telegram_group_call_admin_enabled: checked })}
            />
            <EventToggle
              title="自动清理进退群系统提示"
              description="自动删掉「某某加入/退出群聊」等系统消息，保持交流群整洁"
              checked={settings.telegram_group_clean_service_msg_enabled}
              onCheckedChange={(checked) => onChange({ telegram_group_clean_service_msg_enabled: checked })}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">AI 模型名称</span>
              <Input
                placeholder="gpt-5.6-sol"
                value={settings.telegram_ai_model}
                onChange={(e) => onChange({ telegram_ai_model: e.target.value })}
              />
              <span className="block text-[11px] text-slate-400">API Key 仅保存在服务器安全环境变量中。</span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">交流群 AI 冷却（分钟）</span>
              <Input
                type="number"
                min={1}
                max={1440}
                value={settings.telegram_ai_group_cooldown_minutes}
                onChange={(e) => onChange({ telegram_ai_group_cooldown_minutes: Number(e.target.value || 10) })}
              />
              <span className="block text-[11px] text-slate-400">距离上次 AI 回复满该分钟后再抓取关键词。</span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">每日 AI 调用上限（次）</span>
              <Input
                type="number"
                min={10}
                max={5000}
                value={settings.telegram_ai_daily_max_calls}
                onChange={(e) => onChange({ telegram_ai_daily_max_calls: Number(e.target.value || 200) })}
              />
              <span className="block text-[11px] text-slate-400">防刷预算保险丝，北京时间零点自动清零。</span>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">启用 AI 客服与群管的交流群 ID（留空则沿用服务端默认值）</span>
            <Input
              placeholder="例如：-1005711044159（多个群用逗号分隔）"
              value={settings.telegram_ai_group_chat_ids}
              onChange={(e) => onChange({ telegram_ai_group_chat_ids: e.target.value })}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">0 消耗固定关键词自动回复（每行一条，优先于 AI，完全不扣 API 额度）</span>
            <Textarea
              rows={4}
              placeholder={
                "格式：关键词1|关键词2 => 固定回复内容（用 \\n 换行）\n示例：\n官网|网址|买货链接 => 官方唯一购买地址：https://www.jianlian.shop\\n付款后自动发货！\n客服|人工|售后 => 官方客服 @Efiliil，工作时间 12:00-24:00 (GMT+8)"
              }
              value={settings.telegram_group_fixed_replies}
              onChange={(e) => onChange({ telegram_group_fixed_replies: e.target.value })}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">自定义群管广告违禁词（可选，逗号或换行分隔）</span>
            <Textarea
              rows={2}
              placeholder="例如：低价代充, 免费撸货, 跑分渠道"
              value={settings.telegram_group_spam_keywords}
              onChange={(e) => onChange({ telegram_group_spam_keywords: e.target.value })}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">AI 客服自定义知识库（FAQ / 售前话术 / 售后规则）</span>
            <Textarea
              rows={6}
              placeholder={
                "示例：\n1. 美区 Apple ID 仅支持在 App Store 登录下载，切勿在系统设置登录 iCloud。\n2. 礼品卡售出后 24 小时内有效，兑换问题请在官网「我的工单」提交订单号与截图。\n3. 批量拿货或 API 对接请联系站长 @Efiliil。"
              }
              value={settings.telegram_ai_knowledge_base}
              onChange={(e) => onChange({ telegram_ai_knowledge_base: e.target.value })}
            />
            <span className="block text-[11px] text-slate-400">
              最多支持 12000 字；同时你可在 TG 里点「📥 导出记录」复盘历史回答，随时来这里补强口径。
            </span>
          </label>
        </div>
      </div>

      {/* 通道四：每日经营日报与网站异常自动巡检 */}
      <div className="rounded-xl border border-slate-200/90 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">通道四：每日经营日报与网站异常自动巡检</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              每日日报纯程序汇总（0 AI 消耗）；异常巡检每 15 分钟静默排查发货失败、USDT 异常、节点断连与上游低余额，仅在发现异常时呼叫 AI 诊断。
            </p>
          </div>
          <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700">
            纯只读监控 · 零资金写权限
          </Badge>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <EventToggle
              title="每日经营日报自动推送（0 消耗）"
              description="按下方北京时间自动私聊发送：当日实收净额、订单数、待处理工单、5 家上游余额与 AI 调用次数"
              checked={settings.telegram_daily_report_enabled}
              onCheckedChange={(checked) => onChange({ telegram_daily_report_enabled: checked })}
            />
            <EventToggle
              title="网站异常定时巡检 + AI 诊断"
              description="每 15 分钟静默体检；正常时不打扰且 0 消耗，发现异常时推送原因诊断提醒（纯只读不自动发货）"
              checked={settings.telegram_anomaly_monitor_enabled}
              onCheckedChange={(checked) => onChange({ telegram_anomaly_monitor_enabled: checked })}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">每日经营日报推送时间（北京时间 HH:mm）</span>
              <Input
                placeholder="23:55 或 00:00"
                value={settings.telegram_daily_report_time}
                onChange={(e) => onChange({ telegram_daily_report_time: e.target.value })}
              />
              <span className="block text-[11px] text-slate-400">
                支持填写 00:00（也可写 24:00 会自动归整为 00:00，零点推送时会自动汇总前一天完整数据）。
              </span>
            </label>
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 text-xs leading-5 text-amber-900">
              <b>资金安全红线：</b>TG 机器人对订单与资金严格保持<b>纯只读监控与查单</b>（支持发订单号 <code>JL2026...</code> 秒查状态与异常告警），绝不在 TG 内执行发货、补单、改余额或退款；所有订单与资金操作一律在网页后台安全完成。
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3">
        <span className="text-xs text-slate-500">
          {dirty ? "检测到未保存更改，点击保存后立即刷新双通道 Telegram 配置并记录审计日志。" : "当前分组配置与线上保持一致。"}
        </span>
        <Button
          disabled={saving}
          size="sm"
          onClick={() =>
            onSave({
              telegram_notifications_enabled: settings.telegram_notifications_enabled,
              telegram_chat_id: settings.telegram_chat_id.trim(),
              telegram_broadcast_chat_ids: settings.telegram_broadcast_chat_ids.trim(),
              telegram_low_stock_threshold: settings.telegram_low_stock_threshold,
              telegram_notify_new_order: settings.telegram_notify_new_order,
              telegram_notify_payment_success: settings.telegram_notify_payment_success,
              telegram_notify_low_stock: settings.telegram_notify_low_stock,
              telegram_notify_new_ticket: settings.telegram_notify_new_ticket,
              telegram_notify_refund: settings.telegram_notify_refund,
              telegram_notify_admin_alerts: settings.telegram_notify_admin_alerts,
              telegram_broadcast_announcements: settings.telegram_broadcast_announcements,
              telegram_ai_knowledge_base: settings.telegram_ai_knowledge_base,
              telegram_group_captcha_enabled: settings.telegram_group_captcha_enabled,
              telegram_group_anti_spam_enabled: settings.telegram_group_anti_spam_enabled,
              telegram_ai_enabled: settings.telegram_ai_enabled,
              telegram_ai_private_enabled: settings.telegram_ai_private_enabled,
              telegram_ai_group_enabled: settings.telegram_ai_group_enabled,
              telegram_ai_model: settings.telegram_ai_model.trim(),
              telegram_ai_group_chat_ids: settings.telegram_ai_group_chat_ids.trim(),
              telegram_ai_group_cooldown_minutes: settings.telegram_ai_group_cooldown_minutes,
              telegram_ai_daily_max_calls: settings.telegram_ai_daily_max_calls,
              telegram_group_call_admin_enabled: settings.telegram_group_call_admin_enabled,
              telegram_group_clean_service_msg_enabled: settings.telegram_group_clean_service_msg_enabled,
              telegram_group_spam_keywords: settings.telegram_group_spam_keywords,
              telegram_group_fixed_replies: settings.telegram_group_fixed_replies,
              telegram_daily_report_enabled: settings.telegram_daily_report_enabled,
              telegram_daily_report_time: settings.telegram_daily_report_time.trim(),
              telegram_anomaly_monitor_enabled: settings.telegram_anomaly_monitor_enabled,
            })
          }
        >
          {saving ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              保存中...
            </>
          ) : (
            "保存设置"
          )}
        </Button>
      </div>
    </div>
  );
}

function EventToggle({
  title,
  description,
  checked,
  onCheckedChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
      <div>
        <div className="text-sm font-medium text-slate-950">{title}</div>
        <div className="mt-0.5 text-xs text-slate-500">{description}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
