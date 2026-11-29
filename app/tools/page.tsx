"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import TwoFactorToolModal from "@/components/tools/TwoFactorToolModal";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";

type ToolCardItem = {
  id: "2fa";
  title: string;
  subtitle: string;
  badge: string;
  description: string;
  tags: string[];
  actionLabel: string;
};

const TOOL_CARDS: ToolCardItem[] = [
  {
    id: "2fa",
    title: "2FA 验证码在线解码",
    subtitle: "全协议两步验证动态口令工具",
    badge: "纯本地零上传",
    description:
      "粘贴任意 Base32 密钥、otpauth:// 链接、Google Authenticator 迁移导出码、Steam 令牌或整行账号发货文本，即可在浏览器本地实时解码 6/7/8 位动态验证码，并支持转手机扫码备份。",
    tags: ["TOTP / HOTP", "SHA-1 / 256 / 512", "Google 迁移码", "Steam 5位令牌", "发货行智能提取", "多行批量"],
    actionLabel: "打开 2FA 解码器",
  },
];

function ToolsPageContent() {
  const { isMobile } = useMobileStorefront();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTool, setActiveTool] = useState<"2fa" | null>(() =>
    searchParams.get("tool") === "2fa" ? "2fa" : null
  );

  useEffect(() => {
    setRouteDocumentTitle("实用工具 | Jianlian Shop");
  }, []);

  useEffect(() => {
    if (searchParams.get("tool") === "2fa") {
      setActiveTool("2fa");
    }
  }, [searchParams]);

  const openTool = useCallback(
    (toolId: "2fa") => {
      setActiveTool(toolId);
      const url = new URL(window.location.href);
      url.searchParams.set("tool", toolId);
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    },
    []
  );

  const closeTool = useCallback(() => {
    setActiveTool(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("tool")) {
        url.searchParams.delete("tool");
        const nextSearch = url.searchParams.toString();
        router.replace(nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname, { scroll: false });
      }
    }
  }, [router]);

  return (
    <div
      data-testid="tools-center-page"
      className={cn(
        "mx-auto flex w-full max-w-[1540px] flex-col gap-4 overflow-y-auto pb-8 sidebar-scroll",
        publicMainPanelHeightClassName,
        isMobile && "!h-auto !overflow-visible"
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
                  纯浏览器本地运算 · 隐私零上传
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-6 text-slate-600 sm:text-sm">
                专为数字账号与跨境服务打造的轻量级本地工具箱，点击任意工具卡片即可在液态玻璃弹窗中快速使用。
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 工具卡片矩阵 */}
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
              "group relative flex flex-col justify-between rounded-2xl p-5 text-left transition-all duration-200 hover:-translate-y-1 hover:border-primary/45 hover:shadow-[0_20px_42px_-20px_rgba(186,96,38,0.34)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            )}
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#df7334] to-[#ea580c] text-white shadow-md shadow-orange-600/20 transition-transform duration-200 group-hover:scale-105">
                  <ShieldCheck className="h-6 w-6" />
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                  <Sparkles className="h-3 w-3" />
                  {tool.badge}
                </span>
              </div>

              <div className="mt-4">
                <h2 className="text-lg font-bold tracking-tight text-slate-950 transition-colors group-hover:text-primary">
                  {tool.title}
                </h2>
                <p className="mt-0.5 text-xs font-medium text-primary/85">{tool.subtitle}</p>
                <p className="mt-2.5 text-[13px] leading-6 text-slate-600">{tool.description}</p>
              </div>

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
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <QrCode className="h-3.5 w-3.5 text-primary/80" />
                支持一键复制与手机扫码导入
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-transform duration-200 group-hover:translate-x-0.5">
                <span>{tool.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        ))}
      </section>

      <TwoFactorToolModal open={activeTool === "2fa"} onClose={closeTool} />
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
