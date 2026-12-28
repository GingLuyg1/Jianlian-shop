"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";

import glass from "@/components/docs/ApiDocsGlass.module.css";
import {
  ACG_PREFLIGHT_CHECKLIST,
  API_DOCS_BASE_URL,
  LIVE_ACG_SHARED_ENDPOINTS,
} from "@/lib/docs/api-v1-spec";
import { computeAcgSignatureClient } from "@/lib/docs/browser-md5";
import { cn } from "@/lib/utils";

const DEBUGGER_PRESETS: ReadonlyArray<{
  path: string;
  labelZh: string;
  labelEn: string;
  fields: readonly string[];
}> = [
  { path: "/shared/authentication/connect", labelZh: "连通校验 / 查余额 (connect)", labelEn: "Connectivity / Balance (connect)", fields: [] },
  { path: "/shared/commodity/items", labelZh: "拉取商品树 (items)", labelEn: "Fetch Product Tree (items)", fields: [] },
  { path: "/shared/commodity/item", labelZh: "商品详情 (item)", labelEn: "Product Detail (item)", fields: ["code"] },
  { path: "/shared/commodity/inventoryState", labelZh: "库存预检 (inventoryState)", labelEn: "Inventory Pre-check (inventoryState)", fields: ["shared_code", "num", "race"] },
  { path: "/shared/commodity/valuation", labelZh: "实时询价 (valuation)", labelEn: "Live Price Quote (valuation)", fields: ["code", "num", "race"] },
  { path: "/shared/commodity/queryByRequest", labelZh: "按请求号查单 (queryByRequest)", labelEn: "Query by request_no (queryByRequest)", fields: ["request_no"] },
];

export default function AcgSharedDocsSection({ isEn = false }: { isEn?: boolean }) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string>("acg-connect");

  // Local-only signature debugger state (strictly client-side, never uploaded)
  const [debugPath, setDebugPath] = useState<string>(DEBUGGER_PRESETS[0].path);
  const [appId, setAppId] = useState<string>("MCH_EXAMPLE001");
  const [appKey, setAppKey] = useState<string>("jl_live_your_secret_placeholder");
  const [code, setCode] = useState<string>("00000000-0000-4000-8000-000000000101");
  const [num, setNum] = useState<string>("1");
  const [race, setRace] = useState<string>("");
  const [requestNo, setRequestNo] = useState<string>("REQ20260101001");

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  const activePreset = DEBUGGER_PRESETS.find((p) => p.path === debugPath) ?? DEBUGGER_PRESETS[0];

  const signResult = useMemo(() => {
    const params: Record<string, string> = {
      app_id: appId.trim(),
      app_key: appKey.trim(),
    };
    if (activePreset.fields.includes("code")) params.code = code.trim();
    if (activePreset.fields.includes("shared_code")) params.shared_code = code.trim();
    if (activePreset.fields.includes("num")) params.num = num.trim();
    if (activePreset.fields.includes("race") && race.trim()) params.race = race.trim();
    if (activePreset.fields.includes("request_no")) params.request_no = requestNo.trim();

    const { signBase, sign } = computeAcgSignatureClient(params, appKey.trim());
    const formParts = Object.entries({ ...params, sign })
      .filter(([, v]) => v !== "")
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);

    const curlCmd = [
      `curl -sS -X POST "${API_DOCS_BASE_URL}${activePreset.path}" \\`,
      `  -H "Content-Type: application/x-www-form-urlencoded" \\`,
      `  -d "${formParts.join("&")}"`,
    ].join("\n");

    return { signBase, sign, curlCmd };
  }, [activePreset, appId, appKey, code, num, race, requestNo]);

  return (
    <section
      id="acg-shared"
      className={cn(glass.sectionCard, "scroll-mt-24 border-emerald-200/90 p-5 sm:p-7 space-y-6")}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-0.5 text-[11px] font-bold text-emerald-700">
            <Sparkles className="h-3.5 w-3.5" />
            {isEn
              ? "Production Live · 10 /shared/* Endpoints"
              : "Production Live · 10 个 /shared/* 接口已上线"}
          </div>
          <h2 className="text-xl font-extrabold text-stone-950 sm:text-2xl">
            {isEn
              ? "ACG-Faka (V3.1.2) No-Code Direct Supply"
              : "异次元发卡 (V3.1.2) 零代码货源直连"}
          </h2>
          <p className="max-w-2xl text-xs leading-6 text-stone-600 sm:text-sm">
            {isEn ? (
              <>
                No source changes or glue scripts needed. In your ACG-Faka admin panel, select{" "}
                <strong>&ldquo;ACG-Faka (V3.1.2 Refactored)&rdquo;</strong> and fill in the 4 fields below to sync products and fulfill orders automatically.
              </>
            ) : (
              <>
                无需修改源码、无需写对接脚本。在异次元后台直接选择<strong>「异次元(V3.1.2 重构后全新版)」</strong>填入以下 4 项即可一键拉取自动发货商品并完成余额扣款秒发卡密。
              </>
            )}
          </p>
        </div>
      </div>

      {/* 4-cell quick setup card */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={cn(glass.insetCard, "p-3.5 space-y-1 border-emerald-200/70")}>
          <div className="text-[11px] font-medium text-stone-500">
            {isEn ? "1. Select Protocol" : "1. 选择对接协议"}
          </div>
          <div className="text-xs font-extrabold text-emerald-700">
            {isEn ? "ACG-Faka (V3.1.2 Refactored)" : "异次元(V3.1.2 重构后全新版)"}
          </div>
        </div>
        <div className={cn(glass.insetCard, "p-3.5 space-y-1 border-emerald-200/70")}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-stone-500">
              {isEn ? "2. Base URL (no /api/v1)" : "2. 货源网址（别加 /api/v1）"}
            </span>
            <button
              type="button"
              onClick={() => void copyText("base-url", API_DOCS_BASE_URL)}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
            >
              {copiedKey === "base-url" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedKey === "base-url" ? (isEn ? "Copied" : "已复制") : (isEn ? "Copy" : "复制")}
            </button>
          </div>
          <div className="font-mono text-xs font-bold text-stone-950 truncate">{API_DOCS_BASE_URL}</div>
        </div>
        <div className={cn(glass.insetCard, "p-3.5 space-y-1 border-emerald-200/70")}>
          <div className="text-[11px] font-medium text-stone-500">
            {isEn ? "3. Merchant ID (app_id)" : "3. 对接 ID (app_id)"}
          </div>
          <div className="font-mono text-xs font-bold text-stone-950">
            {isEn ? "Console AppID (MCH_...)" : "填写控制台 AppID (MCH_...)"}
          </div>
        </div>
        <div className={cn(glass.insetCard, "p-3.5 space-y-1 border-emerald-200/70")}>
          <div className="text-[11px] font-medium text-stone-500">
            {isEn ? "4. Secret Key (app_key)" : "4. 对接密钥 (app_key)"}
          </div>
          <div className="font-mono text-xs font-bold text-stone-950">
            {isEn ? "AppSecret (jl_live_...)" : "填写 AppSecret (jl_live_...)"}
          </div>
        </div>
      </div>

      {/* 4 preflight checklist items */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {ACG_PREFLIGHT_CHECKLIST.map((item) => (
          <div key={item.step} className="rounded-xl border border-orange-100/90 bg-white/80 p-3.5 space-y-1">
            <div className="text-[10.5px] font-bold text-orange-700">
              {isEn ? `Check ${item.step}` : `必查 ${item.step}`}
            </div>
            <div className="text-xs font-bold text-stone-900">{isEn ? item.titleEn : item.title}</div>
            <p className="text-[11.5px] leading-5 text-stone-600">{isEn ? item.detailEn : item.detail}</p>
          </div>
        ))}
      </div>

      {/* 10 endpoints expandable table */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-stone-950">
            {isEn
              ? "All 10 Live /shared/* Endpoints (click a row for example JSON)"
              : "全部 10 个已上线 /shared/* 接口清单（点击行查看响应示例）"}
          </h3>
          <span className="text-[11px] text-stone-500 font-mono">POST · form-urlencoded · HTTP 200</span>
        </div>
        <div className="divide-y divide-orange-100/80 overflow-hidden rounded-2xl border border-orange-200/80 bg-white/85">
          {LIVE_ACG_SHARED_ENDPOINTS.map((ep) => {
            const isOpen = expandedId === ep.id;
            return (
              <div key={ep.id}>
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? "" : ep.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-orange-50/50 cursor-pointer"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="inline-flex min-w-[48px] items-center justify-center rounded-md bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                      POST
                    </span>
                    <code className="font-mono text-xs font-bold text-stone-950 break-all">{ep.path}</code>
                    <span className="text-xs text-stone-600">— {isEn ? (ep.titleEn ?? ep.title) : ep.title}</span>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-stone-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" />
                  )}
                </button>
                {isOpen ? (
                  <div className="border-t border-orange-100/70 bg-stone-50/70 px-4 py-3.5 space-y-2.5">
                    <p className="text-xs text-stone-600">{isEn ? (ep.summaryEn ?? ep.summary) : ep.summary}</p>
                    {ep.businessParams.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {ep.businessParams.map((p) => (
                          <span
                            key={p.name}
                            className="inline-flex items-center gap-1 rounded-md border border-orange-200/80 bg-white px-2 py-0.5 text-stone-700"
                          >
                            <code className="font-mono font-bold text-orange-800">{p.name}</code>
                            <span className="text-stone-400">
                              ({p.required ? (isEn ? "required" : "必填") : (isEn ? "optional" : "可选")})
                            </span>
                            <span>{isEn ? (p.descriptionEn ?? p.description) : p.description}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-stone-500">
                        {isEn ? (
                          <>
                            No extra business params. Only common auth fields are required:{" "}
                            <code className="font-mono">app_id</code>, <code className="font-mono">app_key</code>,{" "}
                            <code className="font-mono">sign</code>.
                          </>
                        ) : (
                          <>
                            无额外业务参数，仅需公共鉴权字段：<code className="font-mono">app_id</code>、<code className="font-mono">app_key</code>、<code className="font-mono">sign</code>。
                          </>
                        )}
                      </div>
                    )}
                    <div className={glass.codeFrame}>
                      <div className={glass.codeHeader}>
                        <span className="font-mono text-[11px] text-slate-300">
                          {isEn ? "HTTP 200 OK · Example Response" : "HTTP 200 OK · 响应示例"}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyText(ep.id, ep.responseExampleJson)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10.5px] text-slate-200 hover:text-white cursor-pointer"
                        >
                          {copiedKey === ep.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === ep.id ? (isEn ? "Copied" : "已复制") : (isEn ? "Copy" : "复制")}
                        </button>
                      </div>
                      <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-5 text-slate-200">
                        <code>{ep.responseExampleJson}</code>
                      </pre>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* Pure-browser interactive MD5 signature debugger */}
      <div
        data-testid="acg-local-sign-debugger"
        className={cn(glass.insetCard, "border-orange-200/90 p-4 sm:p-5 space-y-4")}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-orange-600" />
            <h3 className="text-sm font-bold text-stone-950">
              {isEn ? "ACG-Faka Local MD5 Signature Debugger" : "异次元 MD5 本地签名调试器"}
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-700">
            <ShieldCheck className="h-3 w-3" />
            {isEn
              ? "Pure browser computation · Never uploads or stores keys"
              : "纯浏览器本地计算 · 绝不上传或保存任何密钥"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-stone-700">{isEn ? "Endpoint" : "测试接口"}</span>
            <select
              value={debugPath}
              onChange={(e) => setDebugPath(e.target.value)}
              className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
            >
              {DEBUGGER_PRESETS.map((preset) => (
                <option key={preset.path} value={preset.path}>
                  {isEn ? preset.labelEn : preset.labelZh}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-stone-700">app_id</span>
            <input
              type="text"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              placeholder="MCH_EXAMPLE001"
              className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-stone-700">
              {isEn ? "app_key (local placeholder)" : "app_key (本地占位测试)"}
            </span>
            <input
              type="text"
              value={appKey}
              onChange={(e) => setAppKey(e.target.value)}
              placeholder="jl_live_..."
              className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
            />
          </label>

          {(activePreset.fields.includes("code") || activePreset.fields.includes("shared_code")) ? (
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-stone-700">
                {activePreset.fields.includes("shared_code") ? "shared_code" : "code"}
              </span>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
              />
            </label>
          ) : null}

          {activePreset.fields.includes("num") ? (
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-stone-700">num (1~50)</span>
              <input
                type="text"
                value={num}
                onChange={(e) => setNum(e.target.value)}
                className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
              />
            </label>
          ) : null}

          {activePreset.fields.includes("race") ? (
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-stone-700">
                {isEn ? "race (optional variant)" : "race (可选规格名)"}
              </span>
              <input
                type="text"
                value={race}
                onChange={(e) => setRace(e.target.value)}
                placeholder={isEn ? "e.g. 500 JPY" : "例如 500 JPY"}
                className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
              />
            </label>
          ) : null}

          {activePreset.fields.includes("request_no") ? (
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-stone-700">request_no</span>
              <input
                type="text"
                value={requestNo}
                onChange={(e) => setRequestNo(e.target.value)}
                className="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-mono text-stone-900 outline-none focus:border-orange-400"
              />
            </label>
          ) : null}
        </div>

        <div className={glass.codeFrame}>
          <div className={glass.codeHeader}>
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-300 min-w-0">
              <Terminal className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">
                {isEn ? `Local sign = ${signResult.sign}` : `本地计算 sign = ${signResult.sign}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void copyText("debug-curl", signResult.curlCmd)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white cursor-pointer shrink-0"
            >
              {copiedKey === "debug-curl" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copiedKey === "debug-curl" ? (isEn ? "Copied cURL" : "已复制 cURL") : (isEn ? "Copy cURL" : "复制 cURL")}
            </button>
          </div>
          <pre className="overflow-x-auto p-3.5 font-mono text-[11.5px] leading-5 text-slate-200">
            <code>{signResult.curlCmd}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
