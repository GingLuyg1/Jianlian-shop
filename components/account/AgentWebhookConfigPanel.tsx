"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Loader2, RefreshCw, Send, ShieldCheck, Webhook, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type WebhookDeliveryRow = {
  id: string;
  order_no: string;
  event_type: string;
  target_url: string;
  status: "pending" | "succeeded" | "failed";
  attempt_count: number;
  max_attempts: number;
  last_http_status: number | null;
  last_error: string | null;
  delivered_at: string | null;
  created_at: string;
  next_retry_at: string | null;
};

type WebhookConfigState = {
  webhookUrl: string;
  webhookEnabled: boolean;
  webhookEvents: string[];
  webhookSecretPrefix: string;
  updatedAt?: string | null;
};

export function AgentWebhookConfigPanel({ appId }: { appId: string }) {
  const [loading, setLoading] = useState(true);
  const [schemaReady, setSchemaReady] = useState(true);
  const [hmacSynced, setHmacSynced] = useState(false);
  const [config, setConfig] = useState<WebhookConfigState>({
    webhookUrl: "",
    webhookEnabled: false,
    webhookEvents: ["order.delivered", "order.refunded"],
    webhookSecretPrefix: "",
  });
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRow[]>([]);
  const [issuedSecret, setIssuedSecret] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [testing, setTesting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/account/agent-api/webhook", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "读取 Webhook 配置失败");
        return;
      }
      setSchemaReady(data?.schemaReady !== false);
      setHmacSynced(Boolean(data?.hmacSynced));
      if (data?.config) {
        setConfig({
          webhookUrl: String(data.config.webhookUrl ?? ""),
          webhookEnabled: Boolean(data.config.webhookEnabled),
          webhookEvents: Array.isArray(data.config.webhookEvents)
            ? data.config.webhookEvents
            : ["order.delivered", "order.refunded"],
          webhookSecretPrefix: String(data.config.webhookSecretPrefix ?? ""),
          updatedAt: data.config.updatedAt ?? null,
        });
      }
      setDeliveries(Array.isArray(data?.deliveries) ? data.deliveries : []);
    } catch {
      toast.error("网络异常，读取 Webhook 配置失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const toggleEvent = (eventKey: string) => {
    setConfig((prev) => {
      const exists = prev.webhookEvents.includes(eventKey);
      const next = exists
        ? prev.webhookEvents.filter((e) => e !== eventKey)
        : [...prev.webhookEvents, eventKey];
      return { ...prev, webhookEvents: next };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/account/agent-api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_config",
          webhookUrl: config.webhookUrl.trim(),
          webhookEnabled: config.webhookEnabled,
          webhookEvents: config.webhookEvents,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "保存 Webhook 配置失败");
        return;
      }
      setConfig((prev) => ({
        ...prev,
        webhookUrl: String(data?.webhookUrl ?? prev.webhookUrl),
        webhookEnabled: Boolean(data?.webhookEnabled),
        webhookEvents: Array.isArray(data?.webhookEvents) ? data.webhookEvents : prev.webhookEvents,
        webhookSecretPrefix: String(data?.webhookSecretPrefix ?? prev.webhookSecretPrefix),
      }));
      if (data?.issuedWebhookSecret) {
        setIssuedSecret(String(data.issuedWebhookSecret));
      }
      toast.success("Webhook 配置已保存");
      await loadState();
    } catch {
      toast.error("网络异常，保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      const res = await fetch("/api/account/agent-api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate_secret" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "轮换密钥失败");
        return;
      }
      if (data?.issuedWebhookSecret) {
        setIssuedSecret(String(data.issuedWebhookSecret));
      }
      setConfig((prev) => ({
        ...prev,
        webhookSecretPrefix: String(data?.webhookSecretPrefix ?? prev.webhookSecretPrefix),
      }));
      toast.success("已生成新 Webhook 签名密钥，请立即复制保存");
    } catch {
      toast.error("网络异常，轮换失败");
    } finally {
      setRotating(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await fetch("/api/account/agent-api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_test" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "发送测试推送失败");
        return;
      }
      if (data?.status === "succeeded") {
        toast.success(`测试推送成功（HTTP ${data.httpStatus ?? 200}）`);
      } else {
        toast.warning(`测试推送失败：${data?.error || `HTTP ${data?.httpStatus ?? "-"}`}`);
      }
      await loadState();
    } catch {
      toast.error("网络异常，测试推送失败");
    } finally {
      setTesting(false);
    }
  };

  const handleRedeliver = async (deliveryId: string) => {
    setRetryingId(deliveryId);
    try {
      const res = await fetch("/api/account/agent-api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "redeliver", deliveryId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "重推失败");
        return;
      }
      if (data?.status === "succeeded") {
        toast.success(`重推成功（HTTP ${data.httpStatus ?? 200}）`);
      } else {
        toast.warning(`重推失败：${data?.error || `HTTP ${data?.httpStatus ?? "-"}`}`);
      }
      await loadState();
    } catch {
      toast.error("网络异常，重推失败");
    } finally {
      setRetryingId(null);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`已复制${label}`);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-orange-600" />
            <h3 className="text-sm font-bold text-slate-900">独角兽（Dujiao-Next 1.0）原生直连参数</h3>
          </div>
          <span
            className={
              hmacSynced
                ? "rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700"
                : "rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700"
            }
          >
            {hmacSynced ? "HMAC 密钥已激活" : "需重置一次密钥以激活 HMAC"}
          </span>
        </div>
        <div className="mt-3 grid gap-3 text-xs text-slate-600 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <div className="text-[11px] text-slate-500">货源网址（Base URL）</div>
            <div className="mt-1 flex items-center justify-between gap-2 font-mono font-semibold text-slate-800">
              <span>https://www.jianlian.shop</span>
              <button
                type="button"
                onClick={() => void copyText("https://www.jianlian.shop", "货源网址")}
                className="text-orange-600 hover:text-orange-700"
                aria-label="复制货源网址"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <div className="text-[11px] text-slate-500">Dujiao-Next API Key（App ID）</div>
            <div className="mt-1 flex items-center justify-between gap-2 font-mono font-semibold text-slate-800">
              <span className="truncate">{appId}</span>
              <button
                type="button"
                onClick={() => void copyText(appId, "API Key")}
                className="text-orange-600 hover:text-orange-700"
                aria-label="复制 API Key"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
        {!hmacSynced ? (
          <p className="mt-2.5 text-[11px] text-amber-700">
            提示：老商户请点击上方「重置 API 密钥」一次，系统会自动同步加密 HMAC-SHA256 密钥以启用独角兽 `/api/v1/upstream/*` 接口。
          </p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Webhook className="h-4 w-4 text-orange-600" />
            <h3 className="text-sm font-bold text-slate-900">异步 Webhook 回调配置</h3>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadState()}
            disabled={loading}
            className="h-7 text-xs text-slate-500"
          >
            <RefreshCw className={`mr-1 h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            刷新
          </Button>
        </div>

        {!schemaReady ? (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Webhook 扩展数据表尚未初始化，请联系站长完成数据库迁移后即可自助启用。
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={config.webhookEnabled}
                  onChange={(e) => setConfig((prev) => ({ ...prev, webhookEnabled: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                />
                启用异步 Webhook 主动推送（发货完成 / 退款时自动签名回调）
              </label>
              <span className="text-[11px] text-slate-500">仅支持公网 HTTPS（默认 443/8443）</span>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="agent-webhook-url" className="text-xs font-semibold text-slate-700">
                HTTPS 回调网址
              </Label>
              <Input
                id="agent-webhook-url"
                value={config.webhookUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, webhookUrl: e.target.value }))}
                placeholder="https://your-shop.example.com/api/webhooks/jianlian"
                className="font-mono text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <span className="font-semibold text-slate-600">订阅事件：</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config.webhookEvents.includes("order.delivered")}
                  onChange={() => toggleEvent("order.delivered")}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
                />
                order.delivered（发货完成）
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config.webhookEvents.includes("order.refunded")}
                  onChange={() => toggleEvent("order.refunded")}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
                />
                order.refunded（订单退款）
              </label>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-slate-500">签名密钥（HMAC-SHA256）：</span>
                  <span className="ml-1 font-mono font-semibold text-slate-800">
                    {config.webhookSecretPrefix || "保存回调地址后自动生成"}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={rotating}
                  onClick={() => void handleRotate()}
                  className="h-7 text-xs"
                >
                  {rotating ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                  轮换密钥
                </Button>
              </div>
              {issuedSecret ? (
                <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                  <div className="text-[11px] font-semibold">新签名密钥仅展示本次，请立即保存：</div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono text-xs break-all">
                    <span>{issuedSecret}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(issuedSecret, "Webhook 签名密钥")}
                      className="shrink-0 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                    >
                      复制
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => void handleSave()}
                className="bg-orange-600 text-xs text-white hover:bg-orange-700"
              >
                {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                保存配置
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={testing || !config.webhookUrl.trim()}
                onClick={() => void handleTest()}
                className="text-xs"
              >
                {testing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                发送测试推送
              </Button>
            </div>

            {deliveries.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">状态</th>
                      <th className="px-3 py-2">事件</th>
                      <th className="px-3 py-2">订单号</th>
                      <th className="px-3 py-2">重试</th>
                      <th className="px-3 py-2">结果/原因</th>
                      <th className="px-3 py-2 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="px-3 py-2">
                          {d.status === "succeeded" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              成功
                            </span>
                          ) : d.status === "pending" ? (
                            <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700">
                              待重试
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700">
                              <XCircle className="h-3 w-3" />
                              失败
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{d.event_type}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{d.order_no}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {d.attempt_count}/{d.max_attempts}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-500">
                          {d.last_http_status ? `HTTP ${d.last_http_status}` : ""}
                          {d.last_error ? ` · ${d.last_error}` : d.status === "succeeded" ? " 投递完成" : ""}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            disabled={retryingId === d.id}
                            onClick={() => void handleRedeliver(d.id)}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {retryingId === d.id ? "重推中..." : "重推"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">暂无投递记录，保存配置后可点击「发送测试推送」验证连通性。</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
