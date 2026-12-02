"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  KeyRound,
  Loader2,
  Play,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText, downloadTextFile } from "./ToolGlassModalShell";
import { cn } from "@/lib/utils";

type ProviderPresetId = "openai" | "deepseek" | "openrouter" | "gemini" | "claude" | "custom";

type ProviderPreset = {
  id: ProviderPresetId;
  label: string;
  baseUrl: string;
  placeholder: string;
  hint: string;
};

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    placeholder: "sk-proj-...（支持每行粘贴一个 Key 批量测活）",
    hint: "直连官方 /v1/models 核验有效性与可用模型列表",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    placeholder: "sk-...（支持自动查询可用模型与余额）",
    hint: "直连 /models 与 /user/balance 查询模型和账户余额",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    placeholder: "sk-or-v1-...（支持查询剩余额度与限速）",
    hint: "直连 /auth/key 查询账户已用/剩余额度与速率限制",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    placeholder: "AIzaSy...（每行一个 Gemini API Key）",
    hint: "直连 Gemini /v1beta/models 列出可用模型",
  },
  {
    id: "claude",
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    placeholder: "sk-ant-api03-...",
    hint: "注：Anthropic 官方默认开启严格 CORS，若浏览器拦截建议换中转 Base URL 测试",
  },
  {
    id: "custom",
    label: "自定义中转 (OneAPI/NewAPI)",
    baseUrl: "https://api.example.com/v1",
    placeholder: "sk-...（适用于任意 OpenAI 兼容中转站 / 代理站）",
    hint: "自动请求 /models 并尝试探测常见中转站余额接口",
  },
];

type KeyCheckResult = {
  rawKey: string;
  maskedKey: string;
  status: "valid" | "invalid" | "quota" | "cors_or_network";
  httpStatus: number | null;
  latencyMs: number;
  summary: string;
  balanceText: string | null;
  models: string[];
};

function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}****`;
  return `${trimmed.slice(0, 8)}****${trimmed.slice(-4)}`;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const latencyMs = Math.round(performance.now() - start);
    const data = await res.json().catch(() => null);
    return { res, data, latencyMs };
  } finally {
    window.clearTimeout(timer);
  }
}

async function testSingleKey(
  provider: ProviderPresetId,
  baseUrl: string,
  rawKey: string
): Promise<KeyCheckResult> {
  const key = rawKey.trim();
  const masked = maskKey(key);
  const cleanBase = normalizeBaseUrl(baseUrl);

  try {
    if (provider === "gemini") {
      const { res, data, latencyMs } = await fetchJsonWithTimeout(
        `${cleanBase}/models?key=${encodeURIComponent(key)}`,
        { method: "GET" }
      );
      if (res.ok && data && Array.isArray(data.models)) {
        const models = data.models
          .map((m: { name?: string }) => String(m.name ?? "").replace(/^models\//, ""))
          .filter(Boolean);
        return {
          rawKey: key,
          maskedKey: masked,
          status: "valid",
          httpStatus: res.status,
          latencyMs,
          summary: `Key 有效 · 检测到 ${models.length} 个可用模型`,
          balanceText: null,
          models,
        };
      }
      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      return {
        rawKey: key,
        maskedKey: masked,
        status: res.status === 429 ? "quota" : "invalid",
        httpStatus: res.status,
        latencyMs,
        summary: String(errMsg).slice(0, 140),
        balanceText: null,
        models: [],
      };
    }

    if (provider === "openrouter") {
      const { res, data, latencyMs } = await fetchJsonWithTimeout(`${cleanBase}/auth/key`, {
        method: "GET",
        headers: { Authorization: `Bearer ${key}` },
      });
      if (res.ok && data?.data) {
        const info = data.data as {
          label?: string;
          usage?: number;
          limit?: number | null;
          limit_remaining?: number | null;
          is_free_tier?: boolean;
        };
        const usage = typeof info.usage === "number" ? `$${info.usage.toFixed(4)}` : "—";
        const remain =
          typeof info.limit_remaining === "number"
            ? `$${info.limit_remaining.toFixed(4)}`
            : info.limit === null
              ? "无上限 / 按账户余额"
              : "—";
        return {
          rawKey: key,
          maskedKey: masked,
          status: "valid",
          httpStatus: res.status,
          latencyMs,
          summary: `OpenRouter Key 有效${info.is_free_tier ? "（Free Tier）" : ""}`,
          balanceText: `已用 ${usage} · 剩余 ${remain}`,
          models: [],
        };
      }
      return {
        rawKey: key,
        maskedKey: masked,
        status: res.status === 402 || res.status === 429 ? "quota" : "invalid",
        httpStatus: res.status,
        latencyMs,
        summary: String(data?.error?.message ?? `校验失败 (HTTP ${res.status})`).slice(0, 140),
        balanceText: null,
        models: [],
      };
    }

    if (provider === "claude") {
      const { res, data, latencyMs } = await fetchJsonWithTimeout(`${cleanBase}/models`, {
        method: "GET",
        headers: {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
      });
      if (res.ok && Array.isArray(data?.data)) {
        const models = data.data.map((m: { id?: string }) => String(m.id ?? "")).filter(Boolean);
        return {
          rawKey: key,
          maskedKey: masked,
          status: "valid",
          httpStatus: res.status,
          latencyMs,
          summary: `Claude Key 有效 · ${models.length} 个可用模型`,
          balanceText: null,
          models,
        };
      }
      return {
        rawKey: key,
        maskedKey: masked,
        status: res.status === 429 ? "quota" : "invalid",
        httpStatus: res.status,
        latencyMs,
        summary: String(data?.error?.message ?? `HTTP ${res.status}`).slice(0, 140),
        balanceText: null,
        models: [],
      };
    }

    // OpenAI / DeepSeek / Custom OpenAI-compatible
    const modelsUrl = cleanBase.endsWith("/models") ? cleanBase : `${cleanBase}/models`;
    const { res, data, latencyMs } = await fetchJsonWithTimeout(modelsUrl, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    });

    if (res.ok) {
      const rawModels = Array.isArray(data?.data) ? data.data : [];
      const models = rawModels
        .map((m: { id?: string }) => String(m.id ?? ""))
        .filter(Boolean)
        .sort();

      let balanceText: string | null = null;
      if (provider === "deepseek") {
        try {
          const balBase = cleanBase.replace(/\/v1$/, "");
          const balRes = await fetchJsonWithTimeout(`${balBase}/user/balance`, {
            method: "GET",
            headers: { Authorization: `Bearer ${key}` },
          }, 6000);
          if (balRes.res.ok && Array.isArray(balRes.data?.balance_infos)) {
            const parts = (balRes.data.balance_infos as Array<{ currency?: string; total_balance?: string }>).map(
              (b) => `${b.total_balance ?? "0"} ${b.currency ?? ""}`.trim()
            );
            if (parts.length > 0) balanceText = `余额：${parts.join(" / ")}`;
          }
        } catch {
          // Best effort
        }
      } else if (provider === "custom") {
        try {
          const rootBase = cleanBase.replace(/\/v1$/, "");
          const subRes = await fetchJsonWithTimeout(`${rootBase}/v1/dashboard/billing/subscription`, {
            method: "GET",
            headers: { Authorization: `Bearer ${key}` },
          }, 5000);
          if (subRes.res.ok && typeof subRes.data?.hard_limit_usd === "number") {
            const totalUsd = Number(subRes.data.hard_limit_usd);
            balanceText = `总额度：$${totalUsd.toFixed(2)}`;
          }
        } catch {
          // Best effort
        }
      }

      return {
        rawKey: key,
        maskedKey: masked,
        status: "valid",
        httpStatus: res.status,
        latencyMs,
        summary: `Key 有效 · 获取到 ${models.length} 个模型`,
        balanceText,
        models,
      };
    }

    const msg = data?.error?.message || `请求失败 (HTTP ${res.status})`;
    const isQuota = res.status === 402 || res.status === 429 || /quota|insufficient|balance/i.test(String(msg));
    return {
      rawKey: key,
      maskedKey: masked,
      status: isQuota ? "quota" : "invalid",
      httpStatus: res.status,
      latencyMs,
      summary: String(msg).slice(0, 140),
      balanceText: null,
      models: [],
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      rawKey: key,
      maskedKey: masked,
      status: "cors_or_network",
      httpStatus: null,
      latencyMs: 0,
      summary: isAbort
        ? "连接超时（请检查当前网络代理是否可达该 API）"
        : "网络无法直连或目标站未开启浏览器 CORS（请确认代理开启且 Base URL 正确）",
      balanceText: null,
      models: [],
    };
  }
}

export default function AiKeyCheckToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [provider, setProvider] = useState<ProviderPresetId>("openai");
  const [baseUrl, setBaseUrl] = useState(PROVIDER_PRESETS[0].baseUrl);
  const [keysInput, setKeysInput] = useState("");
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<KeyCheckResult[]>([]);
  const [selectedModelFilter, setSelectedModelFilter] = useState("");
  const [expandedKeyIdx, setExpandedKeyIdx] = useState<number | null>(0);

  const activePreset = useMemo(
    () => PROVIDER_PRESETS.find((p) => p.id === provider) ?? PROVIDER_PRESETS[0],
    [provider]
  );

  const parsedKeys = useMemo(() => {
    const seen = new Set<string>();
    return keysInput
      .split(/[\r\n,;]+/)
      .map((line) => line.trim())
      .filter((line) => {
        if (!line || seen.has(line)) return false;
        seen.add(line);
        return true;
      })
      .slice(0, 30);
  }, [keysInput]);

  const handleSelectPreset = (preset: ProviderPreset) => {
    setProvider(preset.id);
    setBaseUrl(preset.baseUrl);
    setResults([]);
  };

  const handleRunCheck = async () => {
    if (parsedKeys.length === 0) {
      toast.warning("请先粘贴至少 1 个 API Key");
      return;
    }
    if (!/^https?:\/\/.+/i.test(baseUrl.trim())) {
      toast.error("Base URL 必须以 https:// 或 http:// 开头");
      return;
    }
    setRunning(true);
    setResults([]);
    setExpandedKeyIdx(0);
    try {
      const output: KeyCheckResult[] = [];
      for (const key of parsedKeys) {
        const res = await testSingleKey(provider, baseUrl, key);
        output.push(res);
        setResults([...output]);
      }
      const validCount = output.filter((r) => r.status === "valid").length;
      toast.success(`测活完成：${validCount} / ${output.length} 个有效`);
    } finally {
      setRunning(false);
    }
  };

  const validResults = useMemo(() => results.filter((r) => r.status === "valid"), [results]);

  const handleCopyValidKeys = async () => {
    if (validResults.length === 0) {
      toast.info("暂无可用 Key");
      return;
    }
    const ok = await copyToolText(validResults.map((r) => r.rawKey).join("\n"));
    if (ok) toast.success(`已复制 ${validResults.length} 个可用 Key`);
  };

  const handleExportReport = () => {
    if (results.length === 0) return;
    const lines = [
      `# AI API Key 本地测活报告 (${activePreset.label} | ${baseUrl})`,
      ...results.map(
        (r) =>
          `${r.status.toUpperCase()} | ${r.maskedKey} | ${r.latencyMs}ms | ${r.balanceText ?? "-"} | ${r.summary}`
      ),
    ];
    downloadTextFile(`ai-key-check-${Date.now()}.txt`, lines.join("\n"));
    toast.success("已导出脱敏测活报告");
  };

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="AI API Key 在线测活 & 余额/模型查询"
      subtitle="浏览器直连目标 API 端点测活 · Key 全程留在本地内存，绝不经过本站服务器"
      badge="浏览器直连 · Key 不经本站"
      icon={<Cpu className="h-5 w-5" />}
      iconGradient="from-violet-500 to-fuchsia-600"
      shareToolId="ai-key-check"
      testId="tool-modal-ai-key-check"
    >
      <div className="space-y-4">
        {/* 厂商预设 */}
        <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 shadow-sm">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">1. 选择接口厂商 / 中转类型</span>
            <span className="text-[11px] text-emerald-700">🔒 所有请求直接从您的浏览器发往目标 API，本站无日志</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PROVIDER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={cn(
                  "rounded-xl border px-3 py-1.5 text-xs font-semibold transition",
                  provider === preset.id
                    ? "border-[#df7334] bg-[#df7334] text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-orange-300"
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                API Base URL（可修改为任意中转站地址）
              </label>
              <input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 font-mono text-xs text-slate-900 outline-none focus:border-[#df7334] focus:bg-white"
              />
              <p className="mt-1 text-[11px] text-slate-400">{activePreset.hint}</p>
            </div>
          </div>

          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-500">
                2. 粘贴 API Key（支持多行批量，单次最多 30 个，已识别 {parsedKeys.length} 个）
              </label>
              {keysInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setKeysInput("");
                    setResults([]);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空
                </button>
              ) : null}
            </div>
            <textarea
              rows={3}
              value={keysInput}
              onChange={(e) => setKeysInput(e.target.value)}
              placeholder={activePreset.placeholder}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-xs text-slate-900 outline-none focus:border-[#df7334] focus:bg-white"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={running || parsedKeys.length === 0}
              onClick={() => void handleRunCheck()}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-5 text-xs font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {running ? "正在直连检测..." : `开始测活（${parsedKeys.length || 0} 个）`}
            </button>

            {results.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyValidKeys()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制可用 Key（{validResults.length}）
                </button>
                <button
                  type="button"
                  onClick={handleExportReport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-orange-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出脱敏报告
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* 测活结果列表 */}
        {results.length > 0 ? (
          <div className="space-y-2.5 rounded-2xl border border-orange-100/90 bg-white/85 p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                检测结果（有效 {validResults.length} / 共 {results.length}）
              </h3>
              <div className="relative w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={selectedModelFilter}
                  onChange={(e) => setSelectedModelFilter(e.target.value)}
                  placeholder="筛选模型名（如 gpt-5 / claude）"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs outline-none focus:border-[#df7334] focus:bg-white"
                />
              </div>
            </div>

            <div className="space-y-2">
              {results.map((item, idx) => {
                const filteredModels = selectedModelFilter.trim()
                  ? item.models.filter((m) => m.toLowerCase().includes(selectedModelFilter.trim().toLowerCase()))
                  : item.models;
                const expanded = expandedKeyIdx === idx;
                return (
                  <div
                    key={`${item.maskedKey}-${idx}`}
                    className={cn(
                      "rounded-xl border p-3 transition",
                      item.status === "valid"
                        ? "border-emerald-200 bg-emerald-50/40"
                        : item.status === "quota"
                          ? "border-amber-200 bg-amber-50/40"
                          : "border-rose-200 bg-rose-50/40"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {item.status === "valid" ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        ) : item.status === "quota" ? (
                          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                        )}
                        <code className="font-mono text-xs font-bold text-slate-900">{item.maskedKey}</code>
                        {item.latencyMs > 0 ? (
                          <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                            {item.latencyMs}ms
                          </span>
                        ) : null}
                        {item.balanceText ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            {item.balanceText}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {item.models.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setExpandedKeyIdx(expanded ? null : idx)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-orange-300"
                          >
                            {expanded ? "收起模型" : `查看模型 (${item.models.length})`}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void copyToolText(item.rawKey).then((ok) => ok && toast.success("已复制该 Key"))}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-orange-300"
                        >
                          <KeyRound className="h-3 w-3" />
                          复制
                        </button>
                      </div>
                    </div>
                    <div className="mt-1.5 text-xs text-slate-700">{item.summary}</div>

                    {expanded && item.models.length > 0 ? (
                      <div className="mt-2.5 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-emerald-100 bg-white/85 p-2.5 sidebar-scroll">
                        {filteredModels.length === 0 ? (
                          <span className="text-xs text-slate-400">没有匹配「{selectedModelFilter}」的模型</span>
                        ) : (
                          filteredModels.map((model) => (
                            <button
                              key={model}
                              type="button"
                              onClick={() => void copyToolText(model).then((ok) => ok && toast.success(`已复制模型名：${model}`))}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-[#c85e22]"
                            >
                              {model}
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </ToolGlassModalShell>
  );
}
