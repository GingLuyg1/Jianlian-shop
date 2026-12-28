"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Gauge,
  KeyRound,
  Layers,
  Lock,
  MessageCircle,
  Package,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wallet,
  Zap,
} from "lucide-react";

import { JianlianBrandLockup } from "@/components/brand/JianlianBrandLockup";
import AcgSharedDocsSection from "@/components/docs/AcgSharedDocsSection";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import glass from "@/components/docs/ApiDocsGlass.module.css";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import {
  API_CUSTOM_ONBOARDING_STEPS,
  API_DOCS_BASE_URL,
  API_DOCS_VERSION,
  API_ERROR_CODES,
  API_HARD_PITFALL_RULES,
  API_NOT_PUBLIC_ENDPOINTS,
  API_POLLING_RECOMMENDATIONS,
  API_RATE_LIMIT_LAYERS,
  buildAiIntegrationMarkdown,
  DELIVERY_TYPE_GUIDE,
  DUJIAO_NEXT_FIELD_MAPPINGS,
  DUJIAO_NEXT_SIGNING_SPEC,
  LIVE_ACG_SHARED_ENDPOINTS,
  LIVE_BATCH10_ENDPOINTS,
  LIVE_BATCH11_OTP_ENDPOINTS,
  LIVE_V1_ENDPOINTS,
  OTP_PROXY_ENDPOINT,
  type ApiCodeLang,
  type ApiEndpointDoc,
} from "@/lib/docs/api-v1-spec";
import { useStorefrontLocale, type StorefrontLocale } from "@/lib/i18n/storefront-translator";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

type TocGroupTone = "guide" | "live" | "roadmap";

const TOC_GROUPS: ReadonlyArray<{
  group: string;
  groupEn: string;
  tone: TocGroupTone;
  items: ReadonlyArray<{ id: string; label: string; labelEn: string }>;
}> = [
  {
    group: "接入指南",
    groupEn: "Getting Started",
    tone: "guide",
    items: [
      { id: "getting-started", label: "5 分钟快速上手", labelEn: "5-Min Quick Start" },
      { id: "auth-rules", label: "鉴权与防坑 6 条", labelEn: "Auth & 6 Hard Rules" },
      { id: "ip-whitelist", label: "IP 白名单三态", labelEn: "IP Whitelist States" },
    ],
  },
  {
    group: "已开放接口 · Live",
    groupEn: "Live Endpoints · 30",
    tone: "live",
    items: [
      { id: "acg-shared", label: "异次元 V3.1.2 直连 (10 接口)", labelEn: "ACG-Faka V3.1.2 (10 Live)" },
      { id: "v1-endpoints", label: "REST API v1 (6 接口)", labelEn: "REST API v1 (6 Live)" },
      { id: "delivery-guide", label: "三种交付状态机", labelEn: "Delivery State Machine" },
      { id: "rate-limits", label: "限流、轮询与错误码", labelEn: "Rate Limits & Errors" },
      { id: "billing-settlement", label: "价格、余额与充值", labelEn: "Pricing & Balance" },
      { id: "api-otp-proxy", label: "API 接码短链 (2 接口)", labelEn: "OTP Shortlinks (2 Live)" },
    ],
  },
  {
    group: "发卡网与全渠道矩阵",
    groupEn: "Storefronts & Matrix",
    tone: "roadmap",
    items: [
      { id: "dujiao-guide", label: "独角兽 Dujiao-Next 指南", labelEn: "Dujiao-Next Guide" },
      { id: "custom-protocols", label: "全渠道 30 接口与流程", labelEn: "All 30 Endpoints & Flow" },
    ],
  },
];

const FLAT_TOC_ITEMS = TOC_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, tone: g.tone })));
type TocId = (typeof FLAT_TOC_ITEMS)[number]["id"];

// Legacy anchor compatibility so bookmarks like /api-docs#generic or #errors keep working smoothly.
const LEGACY_HASH_ALIAS: Record<string, TocId> = {
  generic: "v1-endpoints",
  endpoints: "v1-endpoints",
  orders: "delivery-guide",
  delivery: "delivery-guide",
  errors: "rate-limits",
  dujiao: "dujiao-guide",
  acg: "acg-shared",
};

const CODE_LANG_OPTIONS: ReadonlyArray<{ id: ApiCodeLang; label: string }> = [
  { id: "curl", label: "cURL" },
  { id: "node", label: "Node.js" },
  { id: "python", label: "Python" },
  { id: "php", label: "PHP" },
];

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-md border border-orange-200/80 bg-orange-50/85 px-1.5 py-0.5 font-mono text-[12px] font-medium text-orange-900">
      {children}
    </code>
  );
}

function MethodBadge({ method }: { method: "GET" | "POST" | "WEBHOOK" }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-[48px] items-center justify-center rounded-md px-2 py-0.5 font-mono text-[11px] font-bold",
        method === "GET"
          ? "bg-sky-100 text-sky-800"
          : method === "POST"
            ? "bg-amber-100 text-amber-800"
            : "bg-slate-200 text-slate-700"
      )}
    >
      {method}
    </span>
  );
}

function StatusDot({ tone }: { tone: TocGroupTone }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block h-2 w-2 shrink-0 rounded-full",
        tone === "live"
          ? "bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.16)]"
          : tone === "guide"
            ? "bg-orange-500 shadow-[0_0_0_3px_rgba(249,115,22,0.16)]"
            : "bg-amber-400 shadow-[0_0_0_3px_rgba(245,158,11,0.16)]"
      )}
    />
  );
}

function CodeBlock({
  title,
  lang,
  code,
  isEn = false,
}: {
  title: string;
  lang?: string;
  code: string;
  isEn?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className={glass.codeFrame}>
      <div className={glass.codeHeader}>
        <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
          <Terminal className="h-3.5 w-3.5 text-orange-400 shrink-0" />
          <span className="truncate">{title}</span>
          {lang ? (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
              {lang}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/75 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-orange-400/50 hover:text-white cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              {isEn ? "Copied" : "已复制"}
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              {isEn ? "Copy" : "复制"}
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function MultiLangCodeBlock({
  title,
  samples,
  activeLang,
  onLangChange,
  isEn = false,
}: {
  title: string;
  samples: Record<ApiCodeLang, string>;
  activeLang: ApiCodeLang;
  onLangChange: (lang: ApiCodeLang) => void;
  isEn?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const currentCode = samples[activeLang];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className={glass.codeFrame}>
      <div className={glass.codeHeader}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 font-mono text-xs text-slate-300 mr-1">
            <Code2 className="h-3.5 w-3.5 text-orange-400 shrink-0" />
            <span>{title}</span>
          </div>
          <div className="inline-flex rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5">
            {CODE_LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onLangChange(opt.id)}
                className={cn(
                  "rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold transition cursor-pointer",
                  activeLang === opt.id
                    ? "bg-orange-500/90 text-white shadow-xs"
                    : "text-slate-400 hover:text-slate-200"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/75 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-orange-400/50 hover:text-white cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              {isEn ? "Copied" : "已复制"}
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              {isEn ? "Copy Code" : "复制代码"}
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-slate-200">
        <code>{currentCode}</code>
      </pre>
    </div>
  );
}

function EndpointDetailCard({
  endpoint,
  activeLang,
  onLangChange,
  isEn = false,
}: {
  endpoint: ApiEndpointDoc;
  activeLang: ApiCodeLang;
  onLangChange: (lang: ApiCodeLang) => void;
  isEn?: boolean;
}) {
  return (
    <article
      id={endpoint.id}
      className={cn(glass.insetCard, "scroll-mt-24 p-5 sm:p-6 space-y-4")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <MethodBadge method={endpoint.method} />
            <code className="font-mono text-sm font-bold text-slate-950 break-all">
              {endpoint.path}
            </code>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
              {endpoint.authMode === "merchant_bearer"
                ? (isEn ? "Live · Dual Headers" : "已上线 · 双头鉴权")
                : (isEn ? "Live · Public Token" : "已上线 · 免鉴权短链")}
            </span>
            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10.5px] text-slate-600">
              {endpoint.namingStyle}
            </span>
          </div>
          <h3 className="text-base font-bold text-slate-900 pt-0.5">
            {isEn ? (endpoint.titleEn ?? endpoint.title) : endpoint.title}
          </h3>
          <p className="text-xs leading-6 text-slate-600">
            {isEn ? (endpoint.summaryEn ?? endpoint.summary) : endpoint.summary}
          </p>
        </div>
      </div>

      {/* Path / Query 参数表 */}
      {(endpoint.pathParams?.length || endpoint.queryParams?.length) ? (
        <div className={glass.tableWrap}>
          <table className="w-full min-w-[520px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-orange-100/90">
                <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Parameter" : "参数位置 / 名称"}</th>
                <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Type" : "类型"}</th>
                <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Required" : "必填"}</th>
                <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Description" : "说明"}</th>
              </tr>
            </thead>
            <tbody className="divide-y text-slate-700">
              {(endpoint.pathParams ?? []).map((p) => (
                <tr key={`path-${p.name}`}>
                  <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-900">
                    <span className="mr-1.5 rounded bg-orange-100 px-1 py-0.5 text-[10px] text-orange-800">path</span>
                    {p.name}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-slate-600">{p.type}</td>
                  <td className="px-3.5 py-2.5 font-semibold text-rose-700">{isEn ? "Yes" : "必填"}</td>
                  <td className="px-3.5 py-2.5">{isEn ? (p.descriptionEn ?? p.description) : p.description}</td>
                </tr>
              ))}
              {(endpoint.queryParams ?? []).map((p) => (
                <tr key={`query-${p.name}`}>
                  <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-900">
                    <span className="mr-1.5 rounded bg-sky-100 px-1 py-0.5 text-[10px] text-sky-800">query</span>
                    {p.name}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-slate-600">{p.type}</td>
                  <td className="px-3.5 py-2.5 text-slate-500">
                    {p.required ? (isEn ? "Yes" : "必填") : (isEn ? "No" : "可选")}
                  </td>
                  <td className="px-3.5 py-2.5">{isEn ? (p.descriptionEn ?? p.description) : p.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* 响应字段表 */}
      <div className={glass.tableWrap}>
        <table className="w-full min-w-[540px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-orange-100/90">
              <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Response Field" : "响应字段"}</th>
              <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Type" : "类型"}</th>
              <th className="px-3.5 py-2.5 font-semibold">{isEn ? "Description" : "说明"}</th>
            </tr>
          </thead>
          <tbody className="divide-y text-slate-700">
            {endpoint.responseFields.map((field) => (
              <tr key={field.name}>
                <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-900">{field.name}</td>
                <td className="px-3.5 py-2.5 font-mono text-orange-800">{field.type}</td>
                <td className="px-3.5 py-2.5">{isEn ? (field.descriptionEn ?? field.description) : field.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 多语言请求示例 */}
      <MultiLangCodeBlock
        title={`${endpoint.method} ${endpoint.path} · ${isEn ? "Production Request Example" : "生产级调用示例"}`}
        samples={endpoint.codeSamples}
        activeLang={activeLang}
        onLangChange={onLangChange}
        isEn={isEn}
      />

      {/* 标准 JSON 响应示例 */}
      <CodeBlock
        title={`${endpoint.method} ${endpoint.path} · ${isEn ? "200 OK Example (Valid JSON)" : "200 OK 响应示例 (合法 JSON)"}`}
        lang="json"
        code={endpoint.responseExampleJson}
        isEn={isEn}
      />

      {endpoint.secondaryResponseExampleJson ? (
        <CodeBlock
          title={
            isEn
              ? (endpoint.secondaryResponseTitleEn ?? endpoint.secondaryResponseTitle ?? "Additional Response Example")
              : (endpoint.secondaryResponseTitle ?? "补充响应结构示例")
          }
          lang="json"
          code={endpoint.secondaryResponseExampleJson}
          isEn={isEn}
        />
      ) : null}
    </article>
  );
}

export default function ApiDocsClient({
  initialLocale = "zh-CN",
}: {
  initialLocale?: StorefrontLocale;
}) {
  const router = useRouter();
  const { locale } = useStorefrontLocale();
  const [mounted, setMounted] = useState(false);
  const effectiveLocale: StorefrontLocale = mounted ? locale : initialLocale;
  const isEn = effectiveLocale === "en";

  const [activeId, setActiveId] = useState<TocId>("getting-started");
  const [activeCodeLang, setActiveCodeLang] = useState<ApiCodeLang>("curl");
  const [dujiaoLocale, setDujiaoLocale] = useState<"zh" | "en">(initialLocale === "en" ? "en" : "zh");
  const [dujiaoSignLang, setDujiaoSignLang] = useState<"node" | "php">("node");
  const [copiedAiMd, setCopiedAiMd] = useState(false);
  const [heroPreviewTab, setHeroPreviewTab] = useState<"acg" | "rest">("acg");
  const [roadmapExpanded, setRoadmapExpanded] = useState(false);
  const [pageLeaving, setPageLeaving] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);
  const tocNavRef = useRef<HTMLElement>(null);
  const tocItemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const scrollLockUntilRef = useRef<number>(0);
  const tocPlacedRef = useRef<boolean>(false);
  const [tocIndicator, setTocIndicator] = useState({
    top: 0,
    height: 0,
    visible: false,
    animated: false,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setDujiaoLocale(isEn ? "en" : "zh");
    if (typeof document !== "undefined") {
      document.title = isEn
        ? "Open Platform API Docs (ACG-Faka V3.1.2, REST v1 & OTP Proxy) - Jianlian"
        : "开放平台 API 开发文档 (异次元 V3.1.2 / REST v1 / 接码短链) - Jianlian";
    }
  }, [isEn]);

  const aiMarkdownContext = useMemo(() => buildAiIntegrationMarkdown(), []);

  const {
    containerRef: mobileTocRef,
    setItemRef: setMobileTocRef,
    indicator: mobileTocIndicator,
  } = useSlidingIndicator<TocId>(activeId);

  useEffect(() => {
    try {
      router.prefetch("/account/api");
      router.prefetch("/products/account-recharge");
      router.prefetch("/api-otp");
      router.prefetch("/");
    } catch {}
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
    };
  }, [router]);

  const navigateWithPanelMorph = useCallback(
    (event: MouseEvent<HTMLElement>, href: string) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
        router.push(href);
        return;
      }
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
      setPageLeaving(true);
      leaveTimerRef.current = window.setTimeout(() => {
        leaveTimerRef.current = null;
        router.push(href);
      }, 170);
    },
    [router]
  );

  const handleSelectSection = useCallback((event: MouseEvent<HTMLAnchorElement>, id: TocId) => {
    event.preventDefault();
    scrollLockUntilRef.current = Date.now() + 700;
    setActiveId(id);
    if (id === "custom-protocols") {
      setRoadmapExpanded(true);
    }
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${id}`);
    }
  }, []);

  const handleCopyAiContext = async () => {
    try {
      await navigator.clipboard.writeText(aiMarkdownContext);
      setCopiedAiMd(true);
      window.setTimeout(() => setCopiedAiMd(false), 2200);
    } catch {
      // Clipboard API unavailable
    }
  };

  const measureTocIndicator = useCallback(() => {
    const nav = tocNavRef.current;
    const item = tocItemRefs.current[activeId];
    if (!nav || !item || nav.getBoundingClientRect().width === 0) return;
    const top = item.offsetTop;
    const height = item.offsetHeight;
    if (height <= 0) return;
    const alreadyPlaced = tocPlacedRef.current;
    tocPlacedRef.current = true;
    setTocIndicator((prev) => {
      if (
        prev.visible &&
        Math.abs(prev.top - top) < 0.5 &&
        Math.abs(prev.height - height) < 0.5 &&
        prev.animated === alreadyPlaced
      ) {
        return prev;
      }
      return { top, height, visible: true, animated: alreadyPlaced };
    });
  }, [activeId]);

  useIsomorphicLayoutEffect(() => {
    measureTocIndicator();
    const nav = tocNavRef.current;
    if (!nav) return;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measureTocIndicator);
      ro.observe(nav);
    }
    window.addEventListener("resize", measureTocIndicator);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measureTocIndicator);
    };
  }, [measureTocIndicator]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash) {
      const rawHash = window.location.hash.replace(/^#/, "");
      const mapped = LEGACY_HASH_ALIAS[rawHash] ?? rawHash;
      if (FLAT_TOC_ITEMS.some((item) => item.id === mapped)) {
        setActiveId(mapped as TocId);
        if (mapped === "custom-protocols") setRoadmapExpanded(true);
        const el = document.getElementById(mapped);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }

    const elements = FLAT_TOC_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (!elements.length || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < scrollLockUntilRef.current) return;
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const matchedId = visible[0]?.target?.id;
        if (matchedId && FLAT_TOC_ITEMS.some((item) => item.id === matchedId)) {
          setActiveId(matchedId as TocId);
        }
      },
      { rootMargin: "-18% 0px -65% 0px", threshold: 0.05 }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div
      id="top"
      data-no-translate="true"
      className={cn(glass.pageCanvas, pageLeaving ? "auth-panel-leave" : "auth-panel-enter")}
    >
      {/* 顶部暖瓷玻璃粘性导航栏 */}
      <header className={glass.topBar}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <JianlianBrandLockup
              iconSize={30}
              fontSize={18}
              animated={true}
              className="!px-1 !py-0.5"
            />
            <span className="hidden h-4 w-px bg-orange-200/90 sm:inline-block" />
            <span className="hidden text-sm font-semibold text-stone-600 sm:inline-block">
              {isEn ? "Open Platform API Docs" : "开放平台开发文档"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <StorefrontLocaleToggle variant="auth" className="h-8 px-2 text-[11px] sm:px-2.5 sm:text-xs" />
            <button
              type="button"
              onClick={openPublicSupport}
              className="hidden items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/80 px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-700 cursor-pointer md:inline-flex"
            >
              <MessageCircle className="h-3.5 w-3.5 text-orange-600" />
              {isEn ? "Live Support" : "在线客服"}
            </button>
            <Link
              href="/products/account-recharge"
              onClick={(event) => navigateWithPanelMorph(event, "/products/account-recharge")}
              className="hidden items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/80 px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-700 lg:inline-flex"
            >
              <Wallet className="h-3.5 w-3.5 text-orange-600" />
              {isEn ? "Top Up" : "账户充值"}
            </Link>
            <Link
              href="/account/api"
              onClick={(event) => navigateWithPanelMorph(event, "/account/api")}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-300/80 bg-gradient-to-r from-orange-50 to-amber-50/90 px-2.5 py-1.5 text-[11px] font-bold text-orange-800 shadow-2xs transition hover:from-orange-100 hover:to-amber-100 active:scale-[0.98] sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {isEn ? "API Console" : "API 控制台"}
            </Link>
            <Link
              href={isEn ? "/en" : "/"}
              onClick={(event) => navigateWithPanelMorph(event, isEn ? "/en" : "/")}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-1.5 text-[11px] font-medium text-stone-600 transition hover:bg-white/80 hover:text-stone-900 active:scale-[0.98] sm:gap-1 sm:px-2.5 sm:text-xs"
            >
              {isEn ? "Back to Store" : "返回商城"}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero + AI-Ready 工具栏 + 能力范围速览 */}
      <section className="mx-auto max-w-6xl px-4 pt-7 pb-4 sm:px-6 lg:pt-10">
        <div className={cn(glass.heroCard, "p-5 sm:p-8 lg:p-10")}>
          <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:items-center">
            <div className="min-w-0 space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-orange-200/90 bg-white/85 px-3 py-1 text-xs font-semibold text-orange-800 shadow-2xs">
                <BookOpen className="h-3.5 w-3.5 text-orange-600" />
                {isEn
                  ? `Jianlian Open Platform · REST API v${API_DOCS_VERSION} · AI-Ready`
                  : `Jianlian 开放平台 · REST API v${API_DOCS_VERSION} · AI-Ready`}
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-stone-950 sm:text-4xl">
                {isEn ? "Open Platform API Docs" : "开放平台 API 开发文档"}
              </h1>
              <p className="max-w-xl text-sm leading-7 text-stone-600 sm:text-[15px]">
                {isEn ? (
                  <>
                    Single-source-of-truth production API contracts covering{" "}
                    <strong>30 live production endpoints</strong>:{" "}
                    <strong>10 native ACG-Faka V3.1.2</strong> (<code>/shared/*</code>),{" "}
                    <strong>6 Bearer REST v1</strong>,{" "}
                    <strong>5 Dujiao-Next upstream</strong>,{" "}
                    <strong>7 Phone/Email OTP APIs</strong>, and{" "}
                    <strong>2 public OTP/TG code relays</strong> — with a local MD5 debugger, OpenAPI 3.1, and AI context.
                  </>
                ) : (
                  <>
                    由代码单一事实来源自动驱动的真实生产接口契约。涵盖{" "}
                    <strong>30 个已上线公网接口</strong>：{" "}
                    <strong>10 个原生异次元 V3.1.2 货源直连</strong>（<code>/shared/*</code>，免改源码秒发卡密）、
                    <strong>6 个通用 Bearer REST v1 接口</strong>、
                    <strong>5 个独角兽上游网关</strong>、
                    <strong>7 个全球手机/邮箱接码 API</strong>与{" "}
                    <strong>2 个免鉴权取码短链</strong>，内置本地签名调试器、OpenAPI 3.1 与 AI 上下文。
                  </>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href="#acg-shared"
                  onClick={(event) => handleSelectSection(event, "acg-shared")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-700 hover:to-teal-700 active:scale-[0.98]"
                >
                  <Sparkles className="h-4 w-4" />
                  {isEn ? "ACG-Faka V3.1.2 Setup" : "异次元 V3.1.2 一键接入"}
                </a>
                <a
                  href="#getting-started"
                  onClick={(event) => handleSelectSection(event, "getting-started")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:from-orange-700 hover:to-amber-700 active:scale-[0.98]"
                >
                  {isEn ? "5-Min Quick Start" : "5 分钟快速上手"}
                  <ArrowDown className="h-4 w-4" />
                </a>
                <a
                  href="#v1-endpoints"
                  onClick={(event) => handleSelectSection(event, "v1-endpoints")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200/90 bg-white/85 px-4 py-2.5 text-sm font-semibold text-stone-800 transition hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-800"
                >
                  REST API v1
                </a>
                <a
                  href="#api-otp-proxy"
                  onClick={(event) => handleSelectSection(event, "api-otp-proxy")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200/90 bg-orange-50/75 px-4 py-2.5 text-sm font-semibold text-orange-800 transition hover:bg-orange-100/80"
                >
                  <Zap className="h-4 w-4" />
                  {isEn ? "OTP Shortlinks" : "API 接码短链"}
                </a>
              </div>
            </div>

            {/* 右侧深色响应预览（双 Tab 切换：异次元 /shared 与 REST /api/v1） */}
            <div className={glass.codeFrame}>
              <div className={glass.codeHeader}>
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setHeroPreviewTab("acg")}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-mono text-[11px] font-bold transition cursor-pointer",
                      heroPreviewTab === "acg"
                        ? "bg-emerald-500/25 text-emerald-300"
                        : "text-slate-400 hover:text-slate-200"
                    )}
                  >
                    POST /shared/connect
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroPreviewTab("rest")}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-mono text-[11px] font-bold transition cursor-pointer",
                      heroPreviewTab === "rest"
                        ? "bg-sky-500/25 text-sky-300"
                        : "text-slate-400 hover:text-slate-200"
                    )}
                  >
                    GET /api/v1/assets
                  </button>
                </div>
                <span className="text-[11px] font-mono text-emerald-400 shrink-0">200 OK</span>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-slate-200">
                <code>
                  {heroPreviewTab === "acg"
                    ? LIVE_ACG_SHARED_ENDPOINTS[0].responseExampleJson
                    : LIVE_V1_ENDPOINTS[0].responseExampleJson}
                </code>
              </pre>
            </div>
          </div>

          {/* AI 一键接入工具栏 */}
          <div className={cn(glass.aiToolbar, "mt-7 p-4 sm:p-5")}>
            <div className="flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-3">
                <span className={cn(glass.iconTile, "h-10 w-10")}>
                  <Bot className="h-5 w-5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-stone-950">
                      {isEn ? "AI Quick-Connect Toolbar" : "AI 一键接入工具栏"}
                    </h2>
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                      {isEn ? "30 Live Contracts" : "30 个真实在线契约"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-5 text-stone-600">
                    {isEn
                      ? "Copy structured Markdown for Cursor / Claude / GPT, or import OpenAPI 3.1 and llms.txt directly."
                      : "复制结构化 Markdown 喂给 Cursor / Claude / GPT，或直接导入 OpenAPI 3.1 / llms.txt，快速生成完整集成代码。"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="api-docs-copy-ai-markdown"
                  onClick={() => void handleCopyAiContext()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.98] cursor-pointer"
                >
                  {copiedAiMd ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      {isEn ? "AI Context Copied" : "已复制 AI 上下文"}
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5 text-orange-400" />
                      {isEn ? "Copy for AI (Markdown)" : "复制给 AI (Markdown)"}
                    </>
                  )}
                </button>
                <a
                  href="/api-docs/openapi.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-white/90 px-3 py-2 text-xs font-semibold text-stone-800 transition hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-800"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-orange-600" />
                  {isEn ? "View OpenAPI 3.1" : "查看 OpenAPI 3.1"}
                </a>
                <a
                  href="/api-docs/openapi.json"
                  download="jianlian-openapi-3.1.json"
                  className="inline-flex items-center gap-1 rounded-xl border border-orange-200 bg-white/90 px-2.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-orange-300 hover:bg-orange-50/70"
                  title={isEn ? "Download OpenAPI 3.1 JSON spec" : "下载 OpenAPI 3.1 JSON 规范"}
                >
                  <Download className="h-3.5 w-3.5" />
                  {isEn ? "Download" : "下载"}
                </a>
                <a
                  href="/api-docs/llms.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-white/90 px-3 py-2 text-xs font-semibold text-stone-800 transition hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-800"
                >
                  <FileText className="h-3.5 w-3.5 text-orange-600" />
                  {isEn ? "Open llms.txt" : "打开 llms.txt"}
                </a>
              </div>
            </div>
          </div>

          {/* 3 条接入路径速选卡 */}
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <a
              href="#acg-shared"
              onClick={(event) => handleSelectSection(event, "acg-shared")}
              className={cn(glass.insetCard, "group border-emerald-200/80 bg-emerald-50/40 p-4 transition hover:border-emerald-300 hover:bg-emerald-50/75")}
            >
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                  {isEn ? "For Card Storefronts" : "推荐发卡站站长"}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-emerald-600 transition group-hover:translate-x-0.5" />
              </div>
              <div className="mt-2 text-sm font-bold text-stone-950">
                {isEn ? "ACG-Faka V3.1.2 Direct" : "异次元 V3.1.2 零代码直连"}
              </div>
              <p className="mt-1 text-xs leading-5 text-stone-600">
                {isEn
                  ? "Enter base URL, AppID, and secret to sync catalog and fulfill automatically (10 /shared/* endpoints)."
                  : "填网址、AppID、密钥 30 秒拉商品自动发货（10 个 /shared/* 接口）。"}
              </p>
            </a>
            <a
              href="#v1-endpoints"
              onClick={(event) => handleSelectSection(event, "v1-endpoints")}
              className={cn(glass.insetCard, "group p-4 transition hover:border-orange-300 hover:bg-orange-50/50")}
            >
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-bold text-sky-800">
                  {isEn ? "For Custom Developers" : "推荐自研开发者"}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-orange-600 transition group-hover:translate-x-0.5" />
              </div>
              <div className="mt-2 text-sm font-bold text-stone-950">
                {isEn ? "REST API v1 Suite" : "REST API v1 通用查询与下单"}
              </div>
              <p className="mt-1 text-xs leading-5 text-stone-600">
                {isEn
                  ? "Dual-header Bearer auth covering balance, catalog, SKU details, order list, lookup, and auto-order (6 endpoints)."
                  : "Bearer 双头鉴权，含余额、目录、SKU 详情、订单列表、查单与自动下单（6 个接口）。"}
              </p>
            </a>
            <a
              href="#api-otp-proxy"
              onClick={(event) => handleSelectSection(event, "api-otp-proxy")}
              className={cn(glass.insetCard, "group p-4 transition hover:border-orange-300 hover:bg-orange-50/50")}
            >
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10.5px] font-bold text-orange-800">
                  {isEn ? "For Polling Scripts" : "推荐取码脚本"}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-orange-600 transition group-hover:translate-x-0.5" />
              </div>
              <div className="mt-2 text-sm font-bold text-stone-950">
                {isEn ? "Public OTP & TG Shortlinks" : "免鉴权接码短链 (2 个接口)"}
              </div>
              <p className="mt-1 text-xs leading-5 text-stone-600">
                {isEn
                  ? "GET /api/otp/{token} and GET /api/tg-code/{token} with JSON & plain-text modes (2 public endpoints)."
                  : "GET /api/otp/{token} 与 GET /api/tg-code/{token} 支持 JSON 与纯文本秒回验证码（2 个接口）。"}
              </p>
            </a>
          </div>

          {/* 当前能力范围速览 */}
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className={cn(glass.insetCard, "p-4 space-y-2.5")}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
                  <StatusDot tone="live" />
                  {isEn ? "Live Endpoints (30 Production Endpoints)" : "已开放接口（30 个公网在线接口）"}
                </div>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 border border-emerald-200">
                  Production Live
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-stone-600">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <Pill>POST /shared/* (10)</Pill>{" "}
                    {isEn ? "Native ACG-Faka V3.1.2 direct supply & fulfillment" : "原生异次元 V3.1.2 货源直连、自动发货与查单"}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <Pill>/api/v1/* (6)</Pill>{" "}
                    {isEn ? "Assets, catalog, SKU detail, orders list/detail & create" : "余额、商品目录、SKU 详情、订单列表/查单与自动下单"}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <Pill>/api/v1/upstream/* (5)</Pill>{" "}
                    {isEn ? "Dujiao-Next native HMAC-SHA256 upstream gateway" : "独角兽 Dujiao-Next 原生 HMAC-SHA256 上游网关"}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <Pill>/api/v1/temp-phone/* (5)</Pill>{" "}
                    {isEn ? "Global phone OTP API (max 50 concurrent)" : "全球手机接码 API（单商户并发上限 50）"}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <Pill>/api/v1/email-otp/* (2)</Pill>{" "}
                    {isEn ? "Email OTP catalog & balance order creation" : "邮箱接码实时目录与余额采购接口"}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                  <span>
                    <Pill>/api/otp/* & /api/tg-code/* (2)</Pill>{" "}
                    {isEn ? "Public tokenized OTP & brand-free TG code relays" : "免鉴权邮箱接码与白标 TG 取码短链"}
                  </span>
                </li>
              </ul>
            </div>

            <div className={cn(glass.insetCard, "p-4 space-y-2.5 border-amber-200/80")}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
                  <StatusDot tone="live" />
                  {isEn ? "Advanced Distribution & Automation" : "高阶分销与自动化能力"}
                </div>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 border border-emerald-200">
                  Production Live
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-stone-600">
                {API_NOT_PUBLIC_ENDPOINTS.map((item) => (
                  <li key={item.path} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      <code className="font-mono font-semibold text-stone-800">{item.path}</code>
                      {" — "}
                      {isEn ? `${item.nameEn} (${item.statusEn})` : `${item.name}（${item.status}）`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 移动端横向滑动目录条 */}
      <div className="sticky top-[53px] z-30 border-y border-orange-200/70 bg-[#fbf7f2]/95 px-4 py-2 backdrop-blur-md lg:hidden">
        <div
          ref={mobileTocRef}
          className="relative flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {mobileTocIndicator.visible ? (
            <span
              aria-hidden="true"
              data-testid="api-docs-mobile-toc-indicator"
              className={cn(
                "pointer-events-none absolute top-0 bottom-0 rounded-lg border border-[#f0d1b4] bg-gradient-to-r from-[#ffdec5]/80 to-[#fcf0e7]/95 shadow-[inset_0_1px_0_#fff]",
                mobileTocIndicator.animated && "transition-all duration-300 ease-apple"
              )}
              style={{
                left: `${mobileTocIndicator.left}px`,
                width: `${mobileTocIndicator.width}px`,
              }}
            />
          ) : null}
          {FLAT_TOC_ITEMS.map((item) => {
            const isActive = activeId === item.id;
            return (
              <a
                key={item.id}
                ref={setMobileTocRef(item.id)}
                href={`#${item.id}`}
                aria-current={isActive ? "location" : undefined}
                onClick={(event) => handleSelectSection(event, item.id)}
                className={cn(
                  "relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors duration-200",
                  isActive
                    ? "font-semibold text-orange-900"
                    : "font-medium text-stone-600 hover:text-stone-900"
                )}
              >
                <StatusDot tone={item.tone} />
                {isEn ? item.labelEn : item.label}
              </a>
            );
          })}
        </div>
      </div>

      {/* 主体：左侧分组粘性 TOC + 右侧文档内容 */}
      <div className="mx-auto grid max-w-6xl gap-7 px-4 py-6 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:py-8">
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-4">
            <div className={cn(glass.tocCard, "p-3.5")}>
              <div className="px-2.5 pb-2 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                {isEn ? "Contents" : "文档目录"}
              </div>
              <nav
                ref={tocNavRef}
                aria-label={isEn ? "API documentation contents" : "开发文档目录"}
                className="relative space-y-3"
              >
                {tocIndicator.visible ? (
                  <span
                    aria-hidden="true"
                    data-testid="api-docs-toc-indicator"
                    className={cn(
                      "pointer-events-none absolute left-0 right-0 top-0 rounded-xl border border-[#f0d1b4] bg-[linear-gradient(125deg,rgba(255,222,197,0.74),rgba(252,240,231,0.96))] shadow-[inset_0_1px_0_#fff,0_4px_12px_-3px_rgba(161,92,42,0.14)]",
                      tocIndicator.animated &&
                        "transition-[transform,height,opacity] duration-350 ease-apple"
                    )}
                    style={{
                      transform: `translate3d(0, ${tocIndicator.top}px, 0)`,
                      height: `${tocIndicator.height}px`,
                    }}
                  >
                    <span className="absolute left-1.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-gradient-to-b from-orange-500 to-amber-500" />
                  </span>
                ) : null}

                {TOC_GROUPS.map((group) => (
                  <div key={group.group} className="space-y-0.5">
                    <div className="flex items-center gap-1.5 px-2.5 pt-1 pb-1 text-[11px] font-bold text-stone-400">
                      <StatusDot tone={group.tone} />
                      <span>{isEn ? group.groupEn : group.group}</span>
                    </div>
                    {group.items.map((item) => {
                      const isActive = activeId === item.id;
                      return (
                        <a
                          key={item.id}
                          ref={(el) => {
                            tocItemRefs.current[item.id] = el;
                          }}
                          href={`#${item.id}`}
                          aria-current={isActive ? "location" : undefined}
                          onClick={(event) => handleSelectSection(event, item.id)}
                          className={cn(
                            "relative z-10 block rounded-xl py-2 pl-4 pr-3 text-[13px] transition-colors duration-200",
                            isActive
                              ? "font-semibold text-orange-900"
                              : "font-medium text-stone-600 hover:bg-white/70 hover:text-stone-950"
                          )}
                        >
                          {isEn ? item.labelEn : item.label}
                        </a>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </div>

            <div className={cn(glass.tocCard, "p-4 text-xs text-stone-600 space-y-2")}>
              <div className="font-bold text-stone-900">
                {isEn ? "Need help or IP whitelisting?" : "需要技术协助或白名单配置？"}
              </div>
              <p className="leading-5 text-stone-500">
                {isEn
                  ? "Contact support for egress IP updates, debugging errors, or ACG-Faka / Dujiao-Next integration guidance."
                  : "出口 IP 加白、排查联调错误，或独角兽 / 异次元 / 自动下单接入协助，均可直接联系客服。"}
              </p>
              <div className="flex flex-col gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={openPublicSupport}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-orange-700 cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  {isEn ? "Live Support" : "联系在线客服"}
                </button>
                <Link
                  href="/products/account-recharge"
                  onClick={(event) => navigateWithPanelMorph(event, "/products/account-recharge")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-orange-200 bg-white/85 px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-orange-50/70 hover:text-orange-800"
                >
                  <Wallet className="h-3.5 w-3.5 text-orange-600" />
                  {isEn ? "Top Up Balance" : "前往账户充值"}
                </Link>
              </div>
            </div>
          </div>
        </aside>

        {/* 右侧文档主区 */}
        <main className="min-w-0 space-y-7">
          {/* 1. 5 分钟快速上手 */}
          <section id="getting-started" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex items-center gap-3">
              <span className={cn(glass.iconTile, "h-10 w-10")}>
                <Sparkles className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-2xl font-bold text-stone-950">
                  {isEn ? "5-Minute Quick Start" : "5 分钟快速上手"}
                </h2>
                <p className="text-xs text-stone-500">
                  {isEn
                    ? "Complete credential issuance, IP whitelisting, and your first connectivity check in 4 steps"
                    : "按以下 4 步完成凭证签发、白名单绑定与首次接口连通性校验"}
                </p>
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                <div className="text-xs font-bold text-orange-700">STEP 01</div>
                <h3 className="text-sm font-bold text-stone-900">
                  {isEn ? "Submit Merchant Application" : "提交商户接入申请"}
                </h3>
                <p className="text-xs leading-6 text-stone-600">
                  {isEn ? (
                    <>
                      Sign in and open{" "}
                      <Link
                        href="/account/api"
                        onClick={(event) => navigateWithPanelMorph(event, "/account/api")}
                        className="font-semibold text-orange-700 underline underline-offset-2"
                      >
                        Account → API Console
                      </Link>
                      , then enter your website/platform name & URL, use case, and at least one server public IP / CIDR to whitelist.
                    </>
                  ) : (
                    <>
                      注册并登录官网，前往{" "}
                      <Link
                        href="/account/api"
                        onClick={(event) => navigateWithPanelMorph(event, "/account/api")}
                        className="font-semibold text-orange-700 underline underline-offset-2"
                      >
                        「个人中心 → API 开放平台」
                      </Link>{" "}
                      填写承接网站 / 对接平台（名称及网址）、业务对接场景与至少 1 个拟加白的服务器公网 IP / CIDR（必填，支持后续联系客服增删）。
                    </>
                  )}
                </p>
              </div>

              <div className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                <div className="text-xs font-bold text-orange-700">STEP 02</div>
                <h3 className="text-sm font-bold text-stone-900">
                  {isEn ? "Issue One-Time AppSecret After Approval" : "审核通过后获取明文 AppSecret"}
                </h3>
                <p className="text-xs leading-6 text-stone-600">
                  {isEn ? (
                    <>
                      Approval emails contain only your <Pill>AppID</Pill> (secrets are never emailed). Sign in at{" "}
                      <Link
                        href="/account/api"
                        onClick={(event) => navigateWithPanelMorph(event, "/account/api")}
                        className="font-semibold text-orange-700 underline underline-offset-2"
                      >
                        /account/api
                      </Link>{" "}
                      and click <strong>&ldquo;Reset Secret&rdquo;</strong> to issue a one-time <Pill>jl_live_...</Pill> secret and store it in your server env.
                    </>
                  ) : (
                    <>
                      审核通过邮件仅发送 <Pill>AppID</Pill>（密钥永不经邮件明文发送）。请登录{" "}
                      <Link
                        href="/account/api"
                        onClick={(event) => navigateWithPanelMorph(event, "/account/api")}
                        className="font-semibold text-orange-700 underline underline-offset-2"
                      >
                        /account/api
                      </Link>{" "}
                      点击<strong>「重置密钥」</strong>签发一次性的 <Pill>jl_live_...</Pill> 明文密钥并存入服务端环境变量。
                    </>
                  )}
                </p>
              </div>

              <div className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                <div className="text-xs font-bold text-orange-700">STEP 03</div>
                <h3 className="text-sm font-bold text-stone-900">
                  {isEn ? "Bind Fixed Egress IP Whitelist" : "绑定固定出口 IP 白名单"}
                </h3>
                <p className="text-xs leading-6 text-stone-600">
                  {isEn ? (
                    <>
                      Valid IPs submitted during application are whitelisted automatically. To add or update IPs later, share your <Pill>AppID</Pill> with{" "}
                      <button
                        type="button"
                        onClick={openPublicSupport}
                        className="font-semibold text-orange-700 underline underline-offset-2 cursor-pointer"
                      >
                        Live Support
                      </button>
                      .
                    </>
                  ) : (
                    <>
                      申请时填写的有效 IP 会自动加白；如需后续新增或变更出口 IP，请携带 <Pill>AppID</Pill> 联系{" "}
                      <button
                        type="button"
                        onClick={openPublicSupport}
                        className="font-semibold text-orange-700 underline underline-offset-2 cursor-pointer"
                      >
                        在线客服
                      </button>{" "}
                      由平台后台统一管控。
                    </>
                  )}
                </p>
              </div>

              <div className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                <div className="text-xs font-bold text-orange-700">STEP 04</div>
                <h3 className="text-sm font-bold text-stone-900">
                  {isEn ? "Verify Balance, Then Sync Catalog" : "先验余额，再同步目录与查单"}
                </h3>
                <p className="text-xs leading-6 text-stone-600">
                  {isEn ? (
                    <>
                      Call <Pill>GET /api/v1/user/assets</Pill> with dual headers to confirm <Pill>code === 200</Pill> and{" "}
                      <Pill>ipWhitelistEnforced</Pill>, then sync catalog and variants via <Pill>GET /api/v1/products</Pill>.
                    </>
                  ) : (
                    <>
                      携带双请求头调用 <Pill>GET /api/v1/user/assets</Pill> 确认返回 <Pill>code === 200</Pill> 与{" "}
                      <Pill>ipWhitelistEnforced</Pill>，再调用 <Pill>GET /api/v1/products</Pill> 同步全量目录与子规格。
                    </>
                  )}
                </p>
              </div>
            </div>
          </section>

          {/* 2. 鉴权与防坑 6 条硬规则 */}
          <section id="auth-rules" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex items-center gap-3">
              <span className={cn(glass.iconTile, "h-10 w-10")}>
                <ShieldAlert className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-2xl font-bold text-stone-950">
                  {isEn ? "Authentication & 6 Hard Rules" : "鉴权规范与防坑 6 条硬规则"}
                </h2>
                <p className="text-xs text-stone-500">
                  {isEn
                    ? "Verified directly against production server validation logic"
                    : "对照真实服务端校验代码整理，上线前务必逐条核对"}
                </p>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {API_HARD_PITFALL_RULES.map((rule) => (
                <div key={rule.id} className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                  <div className="text-xs font-bold text-stone-950">
                    {isEn ? (rule.titleEn ?? rule.title) : rule.title}
                  </div>
                  <p className="text-xs leading-6 text-stone-600">
                    {isEn ? (rule.detailEn ?? rule.detail) : rule.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 3. IP 白名单三态与 CIDR 实操 */}
          <section id="ip-whitelist" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={cn(glass.iconTile, "h-10 w-10")}>
                  <Lock className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-2xl font-bold text-stone-950">
                    {isEn ? "IP Whitelist 3-State Behavior & CIDR" : "IP 白名单三态与 CIDR 实操"}
                  </h2>
                  <p className="text-xs text-stone-500">
                    {isEn
                      ? "Validated via node:net for IPv4 / IPv6 under strict fail-closed enforcement"
                      : "服务端基于 node:net 精确校验 IPv4 / IPv6，并默认遵循 Fail-Closed 安全边界"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openPublicSupport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/90 px-3 py-1.5 text-xs font-semibold text-orange-800 transition hover:bg-orange-100 cursor-pointer"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {isEn ? "Request Whitelist Update" : "联系客服增删白名单"}
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/70 p-4 text-xs leading-6 text-emerald-950 space-y-1">
                <div className="font-bold">
                  {isEn ? "State A · Active IPs Bound (Recommended)" : "态 A · 已绑定有效 IP（推荐）"}
                </div>
                <p>
                  <Pill>ipWhitelistEnforced: true</Pill>.{" "}
                  {isEn
                    ? <>Only listed IPs/CIDRs pass; all other sources receive HTTP <Pill>403</Pill>.</>
                    : <>仅放行白名单内的出口 IP / CIDR，非白名单一律返回 HTTP <Pill>403</Pill>。</>}
                </p>
              </div>
              <div className="rounded-2xl border border-rose-200/90 bg-rose-50/75 p-4 text-xs leading-6 text-rose-900 space-y-1">
                <div className="font-bold">
                  {isEn ? "State B · Not Configured (Fail-Closed)" : "态 B · 尚未配置白名单 (Fail-Closed)"}
                </div>
                <p>
                  {isEn ? (
                    <>At least one valid public IP/CIDR is required. Unconfigured merchants receive HTTP <Pill>403</Pill> (<Pill>Merchant IP whitelist is required</Pill>).</>
                  ) : (
                    <>服务端强制要求至少绑定 1 条有效公网 IP / CIDR；未配置时拒绝全部调用并返回 HTTP <Pill>403</Pill>（<Pill>Merchant IP whitelist is required</Pill>）。</>
                  )}
                </p>
              </div>
              <div className="rounded-2xl border border-rose-200/90 bg-rose-50/70 p-4 text-xs leading-6 text-rose-950 space-y-1">
                <div className="font-bold">
                  {isEn ? "State C · All Entries Disabled (Fail-Closed)" : "态 C · 白名单全停用 (Fail-Closed)"}
                </div>
                <p>
                  {isEn ? (
                    <>If historical whitelist entries exist but all are disabled, all requests fail closed with HTTP <Pill>403</Pill>.</>
                  ) : (
                    <>若商户存在历史白名单记录但全部被停用，服务端按 fail-closed 原则拒绝所有调用（HTTP <Pill>403</Pill>）。</>
                  )}
                </p>
              </div>
            </div>

            <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-700 space-y-1.5")}>
              <div className="font-bold text-stone-900">
                {isEn ? "Supported IP / CIDR Formats" : "支持的 IP / CIDR 格式规范"}
              </div>
              <ul className="list-disc pl-5 space-y-1">
                {isEn ? (
                  <>
                    <li><strong>IPv4 single IP</strong>: e.g. <Pill>203.0.113.10</Pill> (automatically matches <Pill>::ffff:203.0.113.10</Pill> mapped format).</li>
                    <li><strong>IPv4 CIDR</strong>: masks <Pill>/24</Pill> through <Pill>/32</Pill> only (e.g. <Pill>203.0.113.0/24</Pill>). Overly broad <Pill>/0–/23</Pill> and private ranges are rejected.</li>
                    <li><strong>IPv6 IP / CIDR</strong>: public IPv6 (e.g. <Pill>2001:db8::1</Pill>) or <Pill>/64</Pill>–<Pill>/128</Pill> CIDR (IPv4-mapped ranges require <Pill>/120–/128</Pill>).</li>
                  </>
                ) : (
                  <>
                    <li><strong>IPv4 单 IP</strong>：例如 <Pill>203.0.113.10</Pill>（自动兼容代理传递的 <Pill>::ffff:203.0.113.10</Pill> 映射格式）。</li>
                    <li><strong>IPv4 CIDR 网段</strong>：仅允许掩码 <Pill>/24</Pill> 至 <Pill>/32</Pill>（例如 <Pill>203.0.113.0/24</Pill>）；明确拒绝 <Pill>/0~/23</Pill> 等超宽泛网段与私网地址。</li>
                    <li><strong>IPv6 单 IP / CIDR</strong>：支持公网 IPv6 单 IP（例如 <Pill>2001:db8::1</Pill>）或 <Pill>/64</Pill> 至 <Pill>/128</Pill> 网段（例如 <Pill>2001:db8::/64</Pill>；IPv4 映射地址需 <Pill>/120~/128</Pill>），自动规范展开比对。</li>
                  </>
                )}
              </ul>
            </div>
          </section>

          {/* 异次元发卡 V3.1.2 零代码货源直连（主推已上线） */}
          <AcgSharedDocsSection isEn={isEn} />

          {/* 4. 已上线 REST API v1 核心契约 */}
          <section id="v1-endpoints" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-6")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={cn(glass.iconTile, "h-10 w-10")}>
                  <Layers className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-2xl font-bold text-stone-950">
                    {isEn ? "REST API v1 Core Contracts (6 Live)" : "已上线 REST API v1（6 接口在线）"}
                  </h2>
                  <p className="text-xs text-stone-500">
                    {isEn ? (
                      <>Base URL <Pill>{API_DOCS_BASE_URL}/api/v1</Pill> · Dual headers required · Core 4 GET contracts below + order list/create in the full matrix</>
                    ) : (
                      <>基地址 <Pill>{API_DOCS_BASE_URL}/api/v1</Pill> · 全部强制双头鉴权 · 下表详列 4 个核心查询契约，订单列表与下单见下方全渠道矩阵</>
                    )}
                  </p>
                </div>
              </div>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                {isEn ? "6 / 6 Production Live" : "6 / 6 生产在线"}
              </span>
            </div>

            {/* 总览索引表 */}
            <div className={glass.tableWrap}>
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-orange-100/90">
                    <th className="px-4 py-3 font-semibold">{isEn ? "Method" : "方法"}</th>
                    <th className="px-4 py-3 font-semibold">{isEn ? "Endpoint" : "接口路径"}</th>
                    <th className="px-4 py-3 font-semibold">{isEn ? "Capability" : "核心能力"}</th>
                    <th className="px-4 py-3 font-semibold">{isEn ? "Naming" : "命名风格"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-stone-700">
                  {LIVE_V1_ENDPOINTS.map((ep) => (
                    <tr key={ep.id}>
                      <td className="px-4 py-3"><MethodBadge method={ep.method} /></td>
                      <td className="px-4 py-3 font-mono font-semibold text-stone-950">
                        <a href={`#${ep.id}`} className="hover:text-orange-700 hover:underline">
                          {ep.path}
                        </a>
                      </td>
                      <td className="px-4 py-3">{isEn ? (ep.titleEn ?? ep.title) : ep.title}</td>
                      <td className="px-4 py-3 font-mono text-stone-500">{ep.namingStyle}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 逐接口详情卡片 */}
            <div className="space-y-6">
              {LIVE_V1_ENDPOINTS.map((ep) => (
                <EndpointDetailCard
                  key={ep.id}
                  endpoint={ep}
                  activeLang={activeCodeLang}
                  onLangChange={setActiveCodeLang}
                  isEn={isEn}
                />
              ))}
            </div>
          </section>

          {/* 5. 三种 delivery_type 分销对接状态机指南 */}
          <section id="delivery-guide" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex items-center gap-3">
              <span className={cn(glass.iconTile, "h-10 w-10")}>
                <Package className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-2xl font-bold text-stone-950">
                  {isEn ? "Delivery Types (delivery_type) State Machine" : "三种交付类型（delivery_type）对接状态机"}
                </h2>
                <p className="text-xs text-stone-500">
                  {isEn
                    ? "Tailor polling intervals and credential extraction by fulfillment type"
                    : "按商品交付类型采取不同履约轮询与凭据提取策略"}
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {DELIVERY_TYPE_GUIDE.map((item) => (
                <div key={item.type} className={cn(glass.insetCard, "p-4 space-y-2.5")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-orange-800">
                      {isEn ? item.labelEn : item.label}
                    </span>
                  </div>
                  <div className="inline-block rounded-full bg-orange-50 border border-orange-200/80 px-2 py-0.5 text-[10.5px] font-semibold text-orange-700">
                    {isEn ? item.badgeEn : item.badge}
                  </div>
                  <div className="text-xs text-stone-700 space-y-1.5 leading-6">
                    <p>
                      <strong>{isEn ? "Flow: " : "状态流转："}</strong>
                      <code className="font-mono text-[11px]">{item.flow}</code>
                    </p>
                    <p>
                      <strong>{isEn ? "Extraction: " : "提取方式："}</strong>
                      {isEn ? item.extractionEn : item.extraction}
                    </p>
                    <p className="text-stone-500">{isEn ? item.adviceEn : item.advice}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-orange-200/90 bg-orange-50/75 p-4 text-xs leading-6 text-orange-950 flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
              <div>
                {isEn ? (
                  <>
                    <strong>Blocked-Status Safety Guard: </strong>
                    <Pill>GET /api/v1/orders/&#123;orderNo&#125;</Pill> returns <Pill>cards[]</Pill>, <Pill>deliveries[]</Pill>, and{" "}
                    <Pill>logistics</Pill> only when <Pill>payment_status</Pill> is <Pill>paid</Pill> or <Pill>partially_refunded</Pill> and{" "}
                    <Pill>status</Pill> is <strong>not</strong> in <Pill>cancelled / expired / failed / refunded</Pill>. Blocked orders always return empty arrays and <Pill>null</Pill>.
                  </>
                ) : (
                  <>
                    <strong>阻断状态安全拦截规则：</strong>
                    只有当 <Pill>payment_status</Pill> 为 <Pill>paid</Pill> 或 <Pill>partially_refunded</Pill> 且订单{" "}
                    <Pill>status</Pill> <strong>不属于</strong> <Pill>cancelled / expired / failed / refunded</Pill> 时，
                    <Pill>GET /api/v1/orders/&#123;orderNo&#125;</Pill> 才会返回已交付的 <Pill>cards[]</Pill>、<Pill>deliveries[]</Pill> 与{" "}
                    <Pill>logistics</Pill>；任何取消、过期、失败或全额退款订单均严格返回空数组与 <Pill>null</Pill>。
                  </>
                )}
              </div>
            </div>
          </section>

          {/* 6. 多层限流与完整错误码对照表 */}
          <section id="rate-limits" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex items-center gap-3">
              <span className={cn(glass.iconTile, "h-10 w-10")}>
                <Gauge className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-2xl font-bold text-stone-950">
                  {isEn ? "Multi-Layer Rate Limits & Error Codes" : "多层限流体系与完整错误码"}
                </h2>
                <p className="text-xs text-stone-500">
                  {isEn
                    ? "All 4xx/5xx responses emit Cache-Control: no-store; all 429 responses use a unified body and Retry-After header"
                    : "所有 4xx / 5xx 均强制携带 Cache-Control: no-store，所有 429 均使用统一结构与标准重试头"}
                </p>
              </div>
            </div>

            <div className={glass.tableWrap}>
              <table className="w-full min-w-[580px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-orange-100/90">
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Layer" : "限流层级"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Default Quota" : "默认配额"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Scope" : "统计维度"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Notes" : "说明"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-stone-700">
                  {API_RATE_LIMIT_LAYERS.map((layer) => (
                    <tr key={layer.policy}>
                      <td className="px-4 py-2.5 font-semibold text-stone-900">
                        {isEn ? (layer.layerEn ?? layer.layer) : layer.layer}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold text-orange-800">
                        {isEn ? (layer.quotaEn ?? layer.quota) : layer.quota}
                      </td>
                      <td className="px-4 py-2.5">{isEn ? (layer.scopeEn ?? layer.scope) : layer.scope}</td>
                      <td className="px-4 py-2.5 text-stone-600">{isEn ? (layer.notesEn ?? layer.notes) : layer.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <CodeBlock
              title={
                isEn
                  ? "HTTP 429 Too Many Requests · Unified Body & Retry-After"
                  : "HTTP 429 Too Many Requests · 统一限流响应体与响应头"
              }
              lang="json"
              code={JSON.stringify(
                {
                  code: 429,
                  message: "Rate limit exceeded (60 requests/min per merchant).",
                  retryAfter: 42,
                },
                null,
                2
              )}
              isEn={isEn}
            />

            <div className={glass.tableWrap}>
              <table className="w-full min-w-[580px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-orange-100/90">
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Scenario" : "调用场景"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Endpoint" : "对应接口"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Recommended Interval" : "推荐轮询 / 同步间隔"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Stop Rule & Tips" : "终止与防限流建议"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-stone-700">
                  {API_POLLING_RECOMMENDATIONS.map((item) => (
                    <tr key={item.scenario}>
                      <td className="px-4 py-2.5 font-semibold text-stone-900">
                        {isEn ? item.scenarioEn : item.scenario}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-orange-800">{item.endpoint}</td>
                      <td className="px-4 py-2.5 font-mono font-bold text-stone-900">
                        {isEn ? item.intervalEn : item.interval}
                      </td>
                      <td className="px-4 py-2.5 text-stone-600">
                        {isEn ? item.stopRuleEn : item.stopRule}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={glass.tableWrap}>
              <table className="w-full min-w-[580px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-orange-100/90">
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "HTTP Status" : "HTTP 状态"}</th>
                    <th className="px-4 py-2.5 font-semibold">Body Code</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Meaning" : "原因说明"}</th>
                    <th className="px-4 py-2.5 font-semibold">{isEn ? "Recommended Action" : "建议处理策略"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-stone-700">
                  {API_ERROR_CODES.map((err) => (
                    <tr key={err.httpStatus}>
                      <td className="px-4 py-2.5 font-mono font-bold text-rose-700">{err.httpStatus}</td>
                      <td className="px-4 py-2.5 font-mono text-stone-800">{err.bodyCode}</td>
                      <td className="px-4 py-2.5">{isEn ? (err.meaningEn ?? err.meaning) : err.meaning}</td>
                      <td className="px-4 py-2.5 text-stone-600">{isEn ? (err.actionEn ?? err.action) : err.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 7. 价格、余额与充值结算说明 */}
          <section id="billing-settlement" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={cn(glass.iconTile, "h-10 w-10")}>
                  <Wallet className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-2xl font-bold text-stone-950">
                    {isEn ? "Pricing, Balance & Settlement" : "价格、余额与充值结算"}
                  </h2>
                  <p className="text-xs text-stone-500">
                    {isEn
                      ? "Unified CNY settlement, exact decimal math, and instant balance top-up"
                      : "统一 CNY 结算、精确十进制存储与余额即时充值入口"}
                  </p>
                </div>
              </div>
              <Link
                href="/products/account-recharge"
                onClick={(event) => navigateWithPanelMorph(event, "/products/account-recharge")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-700"
              >
                <Wallet className="h-3.5 w-3.5" />
                {isEn ? "Top Up Balance" : "前往账户充值"}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-600 space-y-1")}>
                <div className="font-bold text-stone-900">
                  {isEn ? "Exact Decimal Currency" : "精确十进制金额"}
                </div>
                <p>
                  {isEn ? (
                    <>All prices and balances are billed in <Pill>CNY</Pill> to 2 decimal places. Use <Pill>Decimal</Pill> or integer cents on your backend to avoid float drift.</>
                  ) : (
                    <>所有价格与余额均以 <Pill>CNY</Pill> 计价并保留两位小数。商户后端请使用 <Pill>Decimal</Pill> 或分为单位的整数存储，避免二进制浮点误差。</>
                  )}
                </p>
              </div>
              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-600 space-y-1")}>
                <div className="font-bold text-stone-900">
                  {isEn ? "Live Pricing & Stock Sync" : "实时查价与库存同步"}
                </div>
                <p>
                  {isEn ? (
                    <>List APIs show the lowest active SKU price and aggregated stock. Always confirm per-SKU live pricing via <Pill>/api/v1/products/&#123;identifier&#125;</Pill>.</>
                  ) : (
                    <>多规格商品在列表接口返回在售 SKU 最低价与汇总库存；下单或展示前请以 <Pill>/api/v1/products/&#123;identifier&#125;</Pill> 返回的子规格实价为准。</>
                  )}
                </p>
              </div>
              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-600 space-y-1")}>
                <div className="font-bold text-stone-900">
                  {isEn ? "Balance Monitoring & Top-Up" : "余额监控与充值"}
                </div>
                <p>
                  {isEn ? (
                    <>Poll <Pill>GET /api/v1/user/assets</Pill> to alert on low balance and top up anytime at the{" "}
                      <Link href="/products/account-recharge" className="font-semibold text-orange-700 underline">Recharge page</Link>.</>
                  ) : (
                    <>可定时调用 <Pill>GET /api/v1/user/assets</Pill> 监控余额水位，低于阈值时触发告警并在{" "}
                      <Link href="/products/account-recharge" className="font-semibold text-orange-700 underline">账户充值页</Link>{" "}
                      补充余额。</>
                  )}
                </p>
              </div>
            </div>
          </section>

          {/* 8. API 接码短链全文档 */}
          <section id="api-otp-proxy" className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={cn(glass.iconTile, "h-10 w-10")}>
                  <Zap className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-2xl font-bold text-stone-950">
                    {isEn ? "Public Email OTP & TG Shortlinks" : "API 邮箱接码与 TG 短链（免鉴权）"}
                  </h2>
                  <p className="text-xs text-stone-500">
                    {isEn ? (
                      <>Format <Pill>email----https://www.jianlian.shop/api/otp/&#123;token&#125;</Pill> · White-label TG relay at <Pill>/api/tg-code/&#123;token&#125;</Pill></>
                    ) : (
                      <>适用于「API 接码专区」所购原生 Gmail，发货格式 <Pill>邮箱----https://www.jianlian.shop/api/otp/&#123;token&#125;</Pill></>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={isEn ? "/en/api-otp" : "/api-otp"}
                  onClick={(event) => navigateWithPanelMorph(event, isEn ? "/en/api-otp" : "/api-otp")}
                  className="inline-flex items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-800 transition hover:bg-orange-100"
                >
                  {isEn ? "Open Email OTP" : "前往选购接码邮箱"}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/tools?tool=api-otp"
                  onClick={(event) => navigateWithPanelMorph(event, "/tools?tool=api-otp")}
                  className="inline-flex items-center gap-1 rounded-xl border border-orange-200/80 bg-white/85 px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:border-orange-300 hover:text-orange-800"
                >
                  {isEn ? "Batch OTP Tool" : "在线批量取码工具"}
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-600")}>
                <div className="font-bold text-stone-900">
                  {isEn ? "1. JSON & Plain-Text Modes" : "1. 状态与纯文本准确值"}
                </div>
                <p className="mt-1">
                  {isEn ? (
                    <>Waiting returns JSON <Pill>status: &quot;waiting&quot;</Pill> (<Pill>?format=text</Pill> returns <Pill>WAITING</Pill>); delivered returns <Pill>status: &quot;done&quot;</Pill> and raw code.</>
                  ) : (
                    <>等待中返回 JSON <Pill>status: &quot;waiting&quot;</Pill>（<Pill>?format=text</Pill> 返回 <Pill>WAITING</Pill>）；已出码返回 <Pill>status: &quot;done&quot;</Pill> 及纯验证码字符串。</>
                  )}
                </p>
              </div>
              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-600")}>
                <div className="font-bold text-stone-900">
                  {isEn ? "2. 7-Day Poll Window / 30-Day TTL" : "2. 7 天取码窗 / 30 天有效期"}
                </div>
                <p className="mt-1">
                  {isEn ? (
                    <>After <strong>7 days</strong> returns <Pill>410 · poll_window_expired</Pill>; after <strong>30 days</strong> returns <Pill>410 · link_expired</Pill>; refunded/cancelled returns <Pill>410 · revoked</Pill>.</>
                  ) : (
                    <>超过 <strong>7 天</strong> 仍未收码返回 <Pill>410 · poll_window_expired</Pill>；超过 <strong>30 天</strong> 最长有效期返回 <Pill>410 · link_expired</Pill>；订单全额退款/取消返回 <Pill>410 · revoked</Pill>。</>
                  )}
                </p>
              </div>
              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-600")}>
                <div className="font-bold text-stone-900">
                  {isEn ? "3. 2.5s Cooldown & 60s Cache" : "3. 2.5s 冷却与 60s 终态缓存"}
                </div>
                <p className="mt-1">
                  {isEn ? (
                    <>Poll every <strong>3 seconds</strong>. Terminal states (<Pill>done</Pill> / <Pill>expired</Pill>) are cached for 60s; inbox services include subject & verify URL.</>
                  ) : (
                    <>建议脚本每 <strong>3 秒</strong> 轮询一次；终态（<Pill>done</Pill> / <Pill>expired</Pill>）在服务端缓存 60 秒直接返回，收件箱类（如 AnyMail）附带邮件主题与验证链接。</>
                  )}
                </p>
              </div>
            </div>

            <EndpointDetailCard
              endpoint={OTP_PROXY_ENDPOINT}
              activeLang={activeCodeLang}
              onLangChange={setActiveCodeLang}
              isEn={isEn}
            />
          </section>

          {/* 9. 独角兽（Dujiao-Next）/ 发卡网对接指南（中英双语） */}
          <section
            id="dujiao-guide"
            data-testid="api-docs-dujiao-guide"
            className={cn(glass.surface, "scroll-mt-24 p-6 sm:p-8 space-y-6")}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className={cn(glass.iconTile, "h-10 w-10")}>
                  <Code2 className="h-5 w-5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-bold text-stone-950">
                      {dujiaoLocale === "zh"
                        ? "独角兽（Dujiao-Next）/ 发卡网对接指南"
                        : "Dujiao-Next / Card-Storefront Integration Guide"}
                    </h2>
                    <span className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-orange-800">
                      {dujiaoLocale === "zh" ? "中英双语 · 字段映射与签名规范" : "Bilingual · Mapping & Signing Spec"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-6 text-stone-600">
                    {dujiaoLocale === "zh"
                      ? "面向自建独角兽（Dujiao-Next）或其他发卡网商户：提供当前立即可用的 REST API v1 同步映射方案，以及原生上游网关的 HMAC-SHA256 签名协议规范。"
                      : "For Dujiao-Next and custom digital storefronts: covers both the live REST API v1 sync & mapping flow and the native HMAC-SHA256 upstream gateway signing spec."}
                  </p>
                </div>
              </div>

              <div className="inline-flex shrink-0 rounded-xl border border-orange-200/90 bg-white/85 p-1 text-xs font-semibold">
                <button
                  type="button"
                  data-testid="dujiao-lang-zh"
                  aria-pressed={dujiaoLocale === "zh"}
                  onClick={() => setDujiaoLocale("zh")}
                  className={cn(
                    "rounded-lg px-3 py-1 transition cursor-pointer",
                    dujiaoLocale === "zh"
                      ? "bg-orange-600 text-white shadow-xs"
                      : "text-stone-600 hover:text-stone-950"
                  )}
                >
                  中文指南
                </button>
                <button
                  type="button"
                  data-testid="dujiao-lang-en"
                  aria-pressed={dujiaoLocale === "en"}
                  onClick={() => setDujiaoLocale("en")}
                  className={cn(
                    "rounded-lg px-3 py-1 transition cursor-pointer",
                    dujiaoLocale === "en"
                      ? "bg-orange-600 text-white shadow-xs"
                      : "text-stone-600 hover:text-stone-950"
                  )}
                >
                  English
                </button>
              </div>
            </div>

            {/* 推荐对接双模式 */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className={cn(glass.insetCard, "p-4 space-y-2 border-emerald-200/80")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-950">
                    {dujiaoLocale === "zh"
                      ? "模式 A · 立即可用（公开 REST API v1 同步 + 查单）"
                      : "Mode A · Live Today (Public REST API v1 Sync & Fulfillment)"}
                  </span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    Live
                  </span>
                </div>
                <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-6 text-stone-600">
                  {dujiaoLocale === "zh" ? (
                    <>
                      <li>前往 <Pill>/account/api</Pill> 申请商户并获取 <Pill>AppID</Pill> / <Pill>AppSecret</Pill>，通过 <Pill>GET /api/v1/user/assets</Pill> 校验连通与白名单。</li>
                      <li>定时调用 <Pill>GET /api/v1/products</Pill> 与 <Pill>GET /api/v1/products/&#123;identifier&#125;</Pill> 同步去上游化的商品、子规格 <Pill>skus[]</Pill>、成本价与库存。</li>
                      <li>在官网完成下单后，轮询 <Pill>GET /api/v1/orders/&#123;orderNo&#125;</Pill> 自动拉取脱敏 <Pill>cards[]</Pill> / <Pill>deliveries[]</Pill> / <Pill>logistics</Pill> 回填下游订单。</li>
                    </>
                  ) : (
                    <>
                      <li>Apply at <Pill>/account/api</Pill>, issue your <Pill>AppID</Pill> & <Pill>AppSecret</Pill>, and verify connectivity via <Pill>GET /api/v1/user/assets</Pill>.</li>
                      <li>Schedule catalog sync with <Pill>GET /api/v1/products</Pill> and <Pill>GET /api/v1/products/&#123;identifier&#125;</Pill> to import sanitized titles, <Pill>skus[]</Pill>, CNY prices, and live stock.</li>
                      <li>Place orders on <Pill>jianlian.shop</Pill>, then poll <Pill>GET /api/v1/orders/&#123;orderNo&#125;</Pill> to deliver sanitized <Pill>cards[]</Pill>, <Pill>deliveries[]</Pill>, or <Pill>logistics</Pill>.</li>
                    </>
                  )}
                </ol>
              </div>

              <div className={cn(glass.insetCard, "p-4 space-y-2 border-amber-200/90")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-950">
                    {dujiaoLocale === "zh"
                      ? "模式 B · 原生上游签名网关（Dujiao-Next HMAC-SHA256）"
                      : "Mode B · Native Upstream Gateway (Dujiao-Next HMAC-SHA256)"}
                  </span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {dujiaoLocale === "zh" ? "已上线 · 审核加白可用" : "Live · After Approval"}
                  </span>
                </div>
                <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-6 text-stone-600">
                  {dujiaoLocale === "zh" ? (
                    <>
                      <li>先在官网 <Pill>/account/api</Pill> 提交商户 API 申请并等待平台后台审核通过。</li>
                      <li>审核通过并添加公网出口 IP 白名单后，即可携带专属凭证直接对接 5 个原生上游网关接口。</li>
                      <li><strong>提示</strong>：<Pill>/api/v1/upstream/*</Pill> 与 <Pill>POST /api/v1/orders/create</Pill> 均已公网在线运行，未加白或签名过期（超 ±300s）将返回 401/403。</li>
                    </>
                  ) : (
                    <>
                      <li>Submit your merchant application at <Pill>/account/api</Pill> and wait for admin review approval.</li>
                      <li>Once approved and your fixed egress IP is whitelisted, connect directly to the 5 live native upstream endpoints.</li>
                      <li><strong>Note</strong>: <Pill>/api/v1/upstream/*</Pill> and <Pill>POST /api/v1/orders/create</Pill> are LIVE in production; unwhitelisted IPs or timestamps outside ±300s receive 401/403.</li>
                    </>
                  )}
                </ol>
              </div>
            </div>

            {/* 商品 / SKU / 库存 / 价格字段映射表 */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-stone-950">
                {dujiaoLocale === "zh"
                  ? "1. 商品 / SKU / 库存 / 价格字段映射表"
                  : "1. Product / SKU / Stock / Price Field Mapping"}
              </h3>
              <div className={glass.tableWrap}>
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-orange-100/90">
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "Jianlian 返回字段" : "Jianlian Response Field"}
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "来源接口" : "Source Endpoint"}
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "发卡网 / Dujiao-Next 映射目标" : "Storefront / Dujiao-Next Target"}
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "同步与精度说明" : "Sync & Precision Notes"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-stone-700">
                    {DUJIAO_NEXT_FIELD_MAPPINGS.map((row) => (
                      <tr key={row.jianlianField}>
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-stone-950">{row.jianlianField}</td>
                        <td className="px-3.5 py-2.5 font-mono text-orange-800">{row.sourceEndpoint}</td>
                        <td className="px-3.5 py-2.5 font-mono text-stone-800">{row.dujiaoTarget}</td>
                        <td className="px-3.5 py-2.5 text-stone-600">
                          {dujiaoLocale === "zh" ? row.noteZh : row.noteEn}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Dujiao-Next 原生上游网关签名规范 */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-stone-950">
                  {dujiaoLocale === "zh"
                    ? "2. Dujiao-Next 原生上游网关签名规范（HMAC-SHA256）"
                    : "2. Dujiao-Next Native Upstream Signature Spec (HMAC-SHA256)"}
                </h3>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-800">
                  {dujiaoLocale === "zh" ? "已审核加白商户可用" : "Approved & Whitelisted Merchants"}
                </span>
              </div>

              <div className={glass.tableWrap}>
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-orange-100/90">
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "请求头名称" : "HTTP Header"}
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "格式要求" : "Format"}
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        {dujiaoLocale === "zh" ? "说明" : "Description"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-stone-700">
                    {DUJIAO_NEXT_SIGNING_SPEC.headers.map((header) => (
                      <tr key={header.name}>
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-stone-950">{header.name}</td>
                        <td className="px-3.5 py-2.5 font-mono text-orange-800">{header.format}</td>
                        <td className="px-3.5 py-2.5 text-stone-600">
                          {dujiaoLocale === "zh" ? header.descriptionZh : header.descriptionEn}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={cn(glass.insetCard, "p-4 text-xs leading-6 text-stone-700 space-y-1.5")}>
                <div className="font-bold text-stone-950">
                  {dujiaoLocale === "zh" ? "规范化待签名串构造规则（精确逐字节）" : "Canonical Signing String Construction"}
                </div>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <Pill>body_md5</Pill> ={" "}
                    {dujiaoLocale === "zh" ? "原始请求体字节流的 32 位小写十六进制 MD5；空请求体固定为 " : "lowercase 32-char hex MD5 of raw UTF-8 body bytes; empty body is fixed as "}
                    <Pill>{DUJIAO_NEXT_SIGNING_SPEC.emptyBodyMd5}</Pill>
                  </li>
                  <li>
                    <Pill>sign_string</Pill> = <Pill>METHOD + &quot;\n&quot; + PATH + &quot;\n&quot; + TIMESTAMP + &quot;\n&quot; + body_md5</Pill>
                    {dujiaoLocale === "zh"
                      ? "（METHOD 全大写；PATH 仅保留不含 query string 的路径部分，如 /api/v1/upstream/products）"
                      : " (uppercase METHOD; PATH without query string, e.g. /api/v1/upstream/products)"}
                  </li>
                  <li>
                    <Pill>signature</Pill> = <Pill>lowercase_hex(HMAC_SHA256(apiSecret, sign_string))</Pill>
                  </li>
                  <li>
                    {dujiaoLocale === "zh" ? (
                      <>
                        <strong>回调验签</strong>：对异步回调固定使用 <Pill>POST</Pill> 与固定路径{" "}
                        <Pill>{DUJIAO_NEXT_SIGNING_SPEC.callbackSignPath}</Pill>，校验时间窗{" "}
                        <Pill>±{DUJIAO_NEXT_SIGNING_SPEC.maxSkewSeconds}s</Pill>，并使用常量时间比较（如{" "}
                        <Pill>crypto.timingSafeEqual</Pill> / <Pill>hash_equals</Pill>）核对 API Key 与签名。
                      </>
                    ) : (
                      <>
                        <strong>Callback Verification</strong>: verify incoming callbacks with method <Pill>POST</Pill>, fixed path{" "}
                        <Pill>{DUJIAO_NEXT_SIGNING_SPEC.callbackSignPath}</Pill>, timestamp skew{" "}
                        <Pill>±{DUJIAO_NEXT_SIGNING_SPEC.maxSkewSeconds}s</Pill>, and constant-time comparison (
                        <Pill>crypto.timingSafeEqual</Pill> / <Pill>hash_equals</Pill>).
                      </>
                    )}
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-700">
                    {dujiaoLocale === "zh" ? "签名与回调验签参考实现" : "Reference Signature & Callback Verifier"}
                  </span>
                  <div className="inline-flex rounded-lg border border-orange-200 bg-white p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setDujiaoSignLang("node")}
                      className={cn(
                        "rounded-md px-2.5 py-0.5 transition cursor-pointer",
                        dujiaoSignLang === "node" ? "bg-stone-900 text-white" : "text-stone-600 hover:text-stone-950"
                      )}
                    >
                      Node.js
                    </button>
                    <button
                      type="button"
                      onClick={() => setDujiaoSignLang("php")}
                      className={cn(
                        "rounded-md px-2.5 py-0.5 transition cursor-pointer",
                        dujiaoSignLang === "php" ? "bg-stone-900 text-white" : "text-stone-600 hover:text-stone-950"
                      )}
                    >
                      PHP
                    </button>
                  </div>
                </div>
                <CodeBlock
                  title={
                    dujiaoSignLang === "node"
                      ? "Dujiao-Next 1.0 HMAC-SHA256 Signing & Callback Verification (Node.js)"
                      : "Dujiao-Next 1.0 HMAC-SHA256 Signing & Callback Verification (PHP)"
                  }
                  lang={dujiaoSignLang}
                  code={
                    dujiaoSignLang === "node"
                      ? DUJIAO_NEXT_SIGNING_SPEC.nodeExample
                      : DUJIAO_NEXT_SIGNING_SPEC.phpExample
                  }
                  isEn={dujiaoLocale === "en"}
                />
              </div>
            </div>
          </section>

          {/* 10. 全渠道 30 接口矩阵与接入核对表（默认折叠明细） */}
          <section id="custom-protocols" className={cn(glass.roadmapCard, "scroll-mt-24 p-6 sm:p-8 space-y-5")}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-0.5 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                  {isEn
                    ? "Production Live · 14 Added Endpoints + Self-Service Webhooks"
                    : "已上线生产 · Batch 10–11 新增（14 接口 + 异步 Webhook）"}
                </div>
                <h2 className="text-xl font-bold text-stone-950">
                  {isEn
                    ? "Omnichannel Distribution & OTP APIs (30 Live Endpoints)"
                    : "全渠道分销与接码开放 API 已上线（共 30 个生产接口）"}
                </h2>
                <p className="text-xs leading-6 text-stone-600 max-w-2xl">
                  {isEn ? (
                    <>
                      Approved merchants with whitelisted public IPs can directly call order listing, REST ordering, Dujiao-Next native upstream, global phone OTP (max 50 concurrent), email OTP, and self-service Webhooks. Existing merchants should rotate their secret once at <code className="font-mono">/account/api</code> to activate Dujiao-Next HMAC-SHA256 signing.
                    </>
                  ) : (
                    <>
                      已审核通过并配置公网 IP 白名单的 API 商户，现可直接使用订单列表、REST 下单、独角兽原生网关、全球手机接码（并发上限 50）、邮箱接码与自助 Webhook 推送（老商户请在 <code className="font-mono">/account/api</code> 重置一次密钥以同步激活独角兽 HMAC-SHA256 签名密钥）。
                    </>
                  )}
                </p>
                <div className="pt-2 grid gap-2 sm:grid-cols-2">
                  {[...LIVE_BATCH10_ENDPOINTS, ...LIVE_BATCH11_OTP_ENDPOINTS].map((ep) => (
                    <div key={ep.id} className="rounded-xl border border-stone-200/80 bg-white/90 p-2.5 text-[11.5px]">
                      <div className="flex items-center gap-1.5 font-mono font-semibold text-stone-900">
                        <span className={ep.method === "POST" ? "rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800" : "rounded bg-sky-100 px-1.5 py-0.5 text-[10px] text-sky-800"}>
                          {ep.method}
                        </span>
                        <span className="truncate">{ep.path}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-4 text-stone-600">
                        {isEn ? ep.summaryEn : ep.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  href="/account/api"
                  onClick={(event) => navigateWithPanelMorph(event, "/account/api")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-white/90 px-3.5 py-2 text-xs font-bold text-orange-800 transition hover:bg-orange-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {isEn ? "Apply for API Access" : "提交 API 申请"}
                </Link>
                <button
                  type="button"
                  onClick={openPublicSupport}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700 cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  {isEn ? "Live Support" : "联系在线客服"}
                </button>
                <button
                  type="button"
                  data-testid="api-docs-toggle-roadmap"
                  aria-expanded={roadmapExpanded}
                  onClick={() => setRoadmapExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl border border-amber-300/90 bg-white/85 px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-50 cursor-pointer"
                >
                  {roadmapExpanded ? (
                    <>
                      {isEn ? "Collapse Matrix" : "收起核对表"}
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      {isEn ? "Expand Protocol & Onboarding Matrix" : "展开全量协议与接入核对表"}
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 开通与接入三步流程 */}
            <div className="grid gap-3 md:grid-cols-3">
              {API_CUSTOM_ONBOARDING_STEPS.map((item) => (
                <div key={item.step} className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                  <div className="text-[11px] font-bold text-amber-700">STEP {item.step}</div>
                  <div className="text-xs font-bold text-stone-950">
                    {isEn ? item.titleEn : item.titleZh}
                  </div>
                  <p className="text-xs leading-5 text-stone-600">
                    {isEn ? item.detailEn : item.detailZh}
                  </p>
                </div>
              ))}
            </div>

            {roadmapExpanded ? (
              <div className="space-y-4 pt-2 border-t border-amber-200/80">
                <div className={glass.tableWrap}>
                  <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-orange-100/90">
                        <th className="px-4 py-2.5 font-semibold">{isEn ? "Type" : "类型"}</th>
                        <th className="px-4 py-2.5 font-semibold">{isEn ? "Path / Protocol" : "接口路径 / 协议"}</th>
                        <th className="px-4 py-2.5 font-semibold">{isEn ? "Status" : "状态"}</th>
                        <th className="px-4 py-2.5 font-semibold">{isEn ? "Notes" : "说明"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y text-stone-700">
                      {API_NOT_PUBLIC_ENDPOINTS.map((item) => (
                        <tr key={item.path}>
                          <td className="px-4 py-2.5"><MethodBadge method={item.method} /></td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-stone-800">{item.path}</td>
                          <td className="px-4 py-2.5">
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-900">
                              {isEn ? item.statusEn : item.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-stone-600">{isEn ? item.noteEn : item.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-3 md:grid-cols-2 text-xs leading-6 text-stone-600">
                  <div className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                    <div className="font-bold text-stone-900">
                      {isEn ? "Dujiao-Next Native Upstream Protocol (Live)" : "独角兽（Dujiao-Next）原生上游协议（已上线）"}
                    </div>
                    <p>
                      {isEn ? (
                        <>Uses <Pill>/api/v1/upstream/*</Pill> with HMAC-SHA256 headers (<Pill>Dujiao-Next-Api-Key</Pill>, <Pill>Dujiao-Next-Timestamp</Pill>, <Pill>Dujiao-Next-Signature</Pill>, ±300s window) once approved and IP-whitelisted.</>
                      ) : (
                        <>使用 <Pill>/api/v1/upstream/*</Pill> 与 HMAC-SHA256 签名头（<Pill>Dujiao-Next-Api-Key</Pill>、<Pill>Dujiao-Next-Timestamp</Pill>、<Pill>Dujiao-Next-Signature</Pill>，±300s 时间窗），审核开通并加白 IP 后即可同步商品与幂等下单。</>
                      )}
                    </p>
                  </div>
                  <div className={cn(glass.insetCard, "p-4 space-y-1.5")}>
                    <div className="font-bold text-stone-900">
                      {isEn ? "REST Auto-Order & Async Webhooks (Live)" : "REST 自动下单与异步 Webhook（已上线）"}
                    </div>
                    <p>
                      {isEn ? (
                        <>For custom integrations, <Pill>POST /api/v1/orders/create</Pill> and HMAC-signed <Pill>order.delivered</Pill> / <Pill>order.refunded</Pill> Webhooks are live in production (ACG-Faka operators can use <Pill>/shared/commodity/trade</Pill>).</>
                      ) : (
                        <>面向非异次元自研系统，已上线 <Pill>POST /api/v1/orders/create</Pill> 与常量时间验签的 <Pill>order.delivered</Pill> / <Pill>order.refunded</Pill> 自助 Webhook 推送（异次元站长亦可直接使用 <Pill>/shared/commodity/trade</Pill>）。</>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* 页脚 */}
          <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-orange-200/70 pt-6 pb-8 text-xs text-stone-500">
            <div>
              © {new Date().getFullYear()} Jianlian ·{" "}
              {isEn ? `Open Platform API Docs (v${API_DOCS_VERSION})` : `开放平台开发文档 (v${API_DOCS_VERSION})`}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <a href="/api-docs/openapi.json" target="_blank" rel="noopener noreferrer" className="hover:text-orange-700">
                OpenAPI 3.1
              </a>
              <a href="/api-docs/llms.txt" target="_blank" rel="noopener noreferrer" className="hover:text-orange-700">
                llms.txt
              </a>
              <Link href="/account/api" className="hover:text-orange-700">
                {isEn ? "API Console" : "API 控制台"}
              </Link>
              <button type="button" onClick={openPublicSupport} className="hover:text-orange-700 cursor-pointer">
                {isEn ? "Live Support" : "在线客服"}
              </button>
              <a
                href="#top"
                className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-orange-700"
              >
                {isEn ? "Back to Top" : "返回顶部"}
                <ArrowUp className="h-3.5 w-3.5" />
              </a>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
