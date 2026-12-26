"use client";

import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Columns3,
  Cpu,
  Globe,
  Link2,
  Lock,
  Mail,
  MapPin,
  QrCode,
  ShieldCheck,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";

import dynamic from "next/dynamic";
import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";

const TwoFactorToolModal = dynamic(() => import("@/components/tools/TwoFactorToolModal"), { ssr: false });
const TaxFreeAddressToolModal = dynamic(() => import("@/components/tools/TaxFreeAddressToolModal"), { ssr: false });
const EsimLpaToolModal = dynamic(() => import("@/components/tools/EsimLpaToolModal"), { ssr: false });
const AccountFormatterToolModal = dynamic(() => import("@/components/tools/AccountFormatterToolModal"), { ssr: false });
const GmailAliasToolModal = dynamic(() => import("@/components/tools/GmailAliasToolModal"), { ssr: false });
const NetworkCheckToolModal = dynamic(() => import("@/components/tools/NetworkCheckToolModal"), { ssr: false });
const AiKeyCheckToolModal = dynamic(() => import("@/components/tools/AiKeyCheckToolModal"), { ssr: false });
const UsdtChainCheckToolModal = dynamic(() => import("@/components/tools/UsdtChainCheckToolModal"), { ssr: false });
const ApiBatchOtpToolModal = dynamic(() => import("@/components/tools/ApiBatchOtpToolModal"), { ssr: false });

type ToolId =
  | "2fa"
  | "address"
  | "esim-lpa"
  | "account-formatter"
  | "gmail-alias"
  | "ip-check"
  | "ai-key-check"
  | "usdt-check"
  | "api-otp";

const VALID_TOOL_IDS = new Set<string>([
  "2fa",
  "address",
  "esim-lpa",
  "account-formatter",
  "gmail-alias",
  "ip-check",
  "ai-key-check",
  "usdt-check",
  "api-otp",
]);

type ToolCardItem = {
  id: ToolId;
  title: string;
  subtitle: string;
  badge: string;
  description: string;
  tags: string[];
  footerHint: string;
  actionLabel: string;
  icon: ReactNode;
  iconGradient: string;
};

const TOOL_CARDS: ToolCardItem[] = [
  {
    id: "2fa",
    title: "2FA 验证码解码",
    subtitle: "全协议两步验证动态口令工具",
    badge: "纯本地",
    description:
      "粘贴任意 Base32 密钥、otpauth:// 链接、Google Authenticator 迁移码、Steam 令牌或整行账号发货文本，浏览器本地实时解码 6/7/8 位验证码，支持转手机扫码备份。",
    tags: ["TOTP / HOTP", "Google 迁移码", "Steam 令牌", "发货行提取", "多行批量"],
    footerHint: "支持一键复制与手机扫码导入",
    actionLabel: "打开解码器",
    icon: <ShieldCheck className="h-5 w-5" />,
    iconGradient: "from-[#df7334] to-[#ea580c]",
  },
  {
    id: "address",
    title: "海外免税州地址",
    subtitle: "美区五大免税州 · 日 / 英 / 港 / 土",
    badge: "纯本地",
    description:
      "一键生成符合当地邮编与区号格式的海外账单地址与英文姓名，覆盖俄勒冈、特拉华、蒙大拿、新罕布什尔、阿拉斯加等免税州，适配 Apple ID、AI 订阅与礼品卡兑换。",
    tags: ["美国5大免税州", "日 / 英 / 港 / 土", "真实格式邮编", "单项一键复制"],
    footerHint: "点击任意字段即可单独复制",
    actionLabel: "生成地址",
    icon: <MapPin className="h-5 w-5" />,
    iconGradient: "from-amber-500 to-orange-600",
  },
  {
    id: "esim-lpa",
    title: "eSIM 二维码解析",
    subtitle: "GSMA 标准 eSIM 扫码安装助手",
    badge: "纯本地",
    description:
      "粘贴 LPA:1$SM-DP+$激活码 字符串或整段发货文本，自动拆分 SM-DP+ 服务器地址与激活码，并本地实时生成高清可扫二维码，支持下载 PNG 给 iPhone / Android 直接扫描安装。",
    tags: ["LPA 自动提取", "SM-DP+ 解析", "高清二维码", "PNG 下载"],
    footerHint: "适配 iOS 17+ 与 Android eSIM",
    actionLabel: "生成二维码",
    icon: <QrCode className="h-5 w-5" />,
    iconGradient: "from-sky-500 to-blue-600",
  },
  {
    id: "account-formatter",
    title: "卡密批量分列清洗",
    subtitle: "多格式发货文本一键整理与导出",
    badge: "纯本地",
    description:
      "批量整理账号----密码----密保----2FA 等任意分隔符文本，自动识别分隔符，支持按列勾选提取、批量替换分隔符、自动去重与导出 TXT / CSV，账号密码全程不离开本地浏览器。",
    tags: ["自动识别分隔符", "按列提取", "一键去重", "导出 CSV / TXT"],
    footerHint: "内存本地处理，敏感账号零上传",
    actionLabel: "打开清洗器",
    icon: <Columns3 className="h-5 w-5" />,
    iconGradient: "from-violet-500 to-indigo-600",
  },
  {
    id: "gmail-alias",
    title: "Gmail 无限别名",
    subtitle: "点号变体（.）与业务标签（+）批量派生",
    badge: "纯本地",
    description:
      "使用 1 个主力 Gmail 邮箱一键批量生成几十至上百个点号分身（a.b.c@gmail.com）或业务标签别名（name+ai01@gmail.com），支持切换 @googlemail.com，全部邮件直达原收件箱。",
    tags: ["点号变体", "加号标签", "googlemail.com", "批量导出 TXT"],
    footerHint: "官方等效收信，无需额外注册",
    actionLabel: "生成别名",
    icon: <Mail className="h-5 w-5" />,
    iconGradient: "from-rose-500 to-orange-500",
  },
  {
    id: "ip-check",
    title: "网络与 IP 自检",
    subtitle: "出口归属 · 时区语言匹配 · WebRTC 检测",
    badge: "无日志",
    description:
      "一键检测当前出口 IP 归属国、ISP 与 ASN 机房特征，对比本地浏览器时区、语言是否与代理节点冲突，并执行 WebRTC 泄漏自检，快速排查 AI / 海外账号登录风控原因。",
    tags: ["IP 归属与 ASN", "时区冲突诊断", "WebRTC 自检", "风控排查"],
    footerHint: "实时检测不留存任何访问日志",
    actionLabel: "开始检测",
    icon: <Globe className="h-5 w-5" />,
    iconGradient: "from-emerald-500 to-teal-600",
  },
  {
    id: "ai-key-check",
    title: "AI Key 在线测活",
    subtitle: "OpenAI / DeepSeek / OpenRouter / Gemini / 中转站",
    badge: "直连测活",
    description:
      "支持批量粘贴 API Key 浏览器直连目标接口测活，实时检测有效状态、响应延迟、可用模型列表与账户余额（DeepSeek / OpenRouter / 兼容中转站），Key 绝不经过本站服务器。",
    tags: ["批量测活", "模型列表搜索", "余额探测", "支持任意中转站"],
    footerHint: "一键复制可用 Key 与脱敏测活报告",
    actionLabel: "开始测活",
    icon: <Cpu className="h-5 w-5" />,
    iconGradient: "from-violet-500 to-fuchsia-600",
  },
  {
    id: "usdt-check",
    title: "USDT 地址查账",
    subtitle: "BEP20 / TRC20 真校验和识别 · 区块浏览器直达",
    badge: "真校验",
    description:
      "自动识别 BEP20 (0x) 与 TRC20 (T) 收款地址及 64 位交易哈希，内置 TRON Base58Check 双重 SHA-256 真校验和防打错字母丢币，并支持一键直达 BscScan / TronScan 核对到账。",
    tags: ["TRC20 真校验和", "BEP20 识别", "TxHash 判链", "浏览器一键查账"],
    footerHint: "转账前核对链类型，彻底防跨链丢币",
    actionLabel: "校验查账",
    icon: <Link2 className="h-5 w-5" />,
    iconGradient: "from-amber-500 to-orange-600",
  },
  {
    id: "api-otp",
    title: "API 批量接码",
    subtitle: "粘贴多行 邮箱----API 并发轮询极速取码",
    badge: "并发取码",
    description:
      "专为批量购买 API 接码邮箱的工作室打造，粘贴多行 邮箱----https://www.jianlian.shop/api/otp/... 即可一键并发轮询验证码，支持单行刷新、复制 邮箱----验证码 与导出 TXT。",
    tags: ["多行并发轮询", "单行刷新", "一键复制", "导出 TXT"],
    footerHint: "配套「API 接码」专区，零跳转批量出码",
    actionLabel: "打开工作台",
    icon: <Zap className="h-5 w-5" />,
    iconGradient: "from-[#df7334] to-[#ea580c]",
  },
];

function parseToolParam(value: string | null): ToolId | null {
  return value && VALID_TOOL_IDS.has(value) ? (value as ToolId) : null;
}

function ToolsPageContent() {
  const { isMobile } = useMobileStorefront();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTool, setActiveTool] = useState<ToolId | null>(() =>
    parseToolParam(searchParams.get("tool")),
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || isMobile) {
      setScrollEdges({ top: false, bottom: false });
      return;
    }
    const updateEdges = () => {
      const top = el.scrollTop > 6;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 6;
      setScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    updateEdges();
    const rafId = window.requestAnimationFrame(updateEdges);
    el.addEventListener("scroll", updateEdges, { passive: true });
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", updateEdges);
      ro.disconnect();
    };
  }, [isMobile]);

  useEffect(() => {
    setRouteDocumentTitle("实用工具 | Jianlian Shop");
  }, []);

  useEffect(() => {
    const syncFromLocation = () => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      setActiveTool(parseToolParam(params.get("tool")));
    };
    syncFromLocation();
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, []);

  useEffect(() => {
    const paramTool = parseToolParam(searchParams.get("tool"));
    if (paramTool) {
      setActiveTool(paramTool);
    }
  }, [searchParams]);

  const openTool = useCallback((toolId: ToolId) => {
    setActiveTool(toolId);
    const url = new URL(window.location.href);
    url.searchParams.set("tool", toolId);
    window.history.pushState({ jianlianTool: toolId }, "", `${url.pathname}${url.search}`);
  }, []);

  const closeTool = useCallback(() => {
    setActiveTool(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("tool")) {
        url.searchParams.delete("tool");
        const nextSearch = url.searchParams.toString();
        window.history.replaceState(null, "", nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname);
      }
    }
  }, []);

  return (
    <div
      ref={scrollRef}
      data-testid="tools-center-page"
      style={
        !isMobile
          ? ({
              "--scroll-fade-top": scrollEdges.top ? "26px" : "0px",
              "--scroll-fade-bottom": scrollEdges.bottom ? "32px" : "0px",
            } as CSSProperties)
          : undefined
      }
      className={cn(
        "w-full overflow-y-auto sidebar-scroll",
        !isMobile && "scroll-fade-y",
        publicMainPanelHeightClassName,
        isMobile && "!h-auto !overflow-visible",
      )}
    >
      <div
        className={cn(
          "mx-auto flex w-full max-w-[1540px] flex-col gap-4 pb-10",
          isMobile && "!w-full !px-0 !py-0 !pb-6",
        )}
      >
      {/* 顶部标题横幅 */}
      <section className={cn(glass.surface, "rounded-2xl p-4 sm:p-5")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#df7334] to-[#ea580c] text-white shadow-sm">
              <Wrench className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-950 sm:text-2xl">实用工具</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <Lock className="h-3 w-3" />
                  纯浏览器本地优先 · 隐私零留存
                </span>
                <span className="rounded-full border border-orange-200/80 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-700">
                  共 {TOOL_CARDS.length} 款跨境常用工具
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-6 text-slate-600 sm:text-sm">
                专为数字账号、海外订阅与国际 eSIM 打造的轻量级工具箱，点击任意卡片即可在液态玻璃弹窗中即时使用。
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 工具卡片矩阵（3×2 完美对称） */}
      <section
        data-testid="tools-card-grid"
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
      >
        {TOOL_CARDS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            data-testid={`tool-card-${tool.id}`}
            onClick={() => openTool(tool.id)}
            className={cn(
              glass.surface,
              "group relative flex flex-col justify-between rounded-2xl p-5 text-left transition-all duration-200 hover:-translate-y-1 hover:border-primary/45 hover:shadow-[0_20px_42px_-20px_rgba(186,96,38,0.34)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
            )}
          >
            <div>
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-200 group-hover:scale-105",
                    tool.iconGradient,
                  )}
                >
                  {tool.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="min-w-0 truncate text-[15px] font-bold tracking-tight text-slate-950 transition-colors group-hover:text-primary sm:text-base">
                      {tool.title}
                    </h2>
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                      <Sparkles className="h-2.5 w-2.5 shrink-0" />
                      {tool.badge}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs font-medium text-primary/85">{tool.subtitle}</p>
                </div>
              </div>

              <p className="mt-3 text-[13px] leading-6 text-slate-600">{tool.description}</p>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {tool.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-orange-100/90 bg-white/85 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-orange-100/80 pt-3.5">
              <span className="truncate pr-2 text-xs text-slate-500">{tool.footerHint}</span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-transform duration-200 group-hover:translate-x-0.5">
                <span>{tool.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        ))}
      </section>

      {activeTool === "2fa" ? <TwoFactorToolModal open onClose={closeTool} /> : null}
      {activeTool === "address" ? <TaxFreeAddressToolModal open onClose={closeTool} /> : null}
      {activeTool === "esim-lpa" ? <EsimLpaToolModal open onClose={closeTool} /> : null}
      {activeTool === "account-formatter" ? <AccountFormatterToolModal open onClose={closeTool} /> : null}
      {activeTool === "gmail-alias" ? <GmailAliasToolModal open onClose={closeTool} /> : null}
      {activeTool === "ip-check" ? <NetworkCheckToolModal open onClose={closeTool} /> : null}
      {activeTool === "ai-key-check" ? <AiKeyCheckToolModal open onClose={closeTool} /> : null}
      {activeTool === "usdt-check" ? <UsdtChainCheckToolModal open onClose={closeTool} /> : null}
      {activeTool === "api-otp" ? <ApiBatchOtpToolModal open onClose={closeTool} /> : null}
      </div>
    </div>
  );
}

export default function ToolsPage() {
  const { isMobile } = useMobileStorefront();
  return (
    <PublicLayout
      mobileNavigationUntilLg
      contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-3 !py-2.5")}
    >
      <Suspense fallback={null}>
        <ToolsPageContent />
      </Suspense>
    </PublicLayout>
  );
}
