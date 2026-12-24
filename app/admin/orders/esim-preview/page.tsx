"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Code2,
  Eye,
  FileText,
  Mail,
  QrCode,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";

import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { EsimDeliveryView } from "@/components/orders/EsimDeliveryView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  parseEsimDeliveryBlocks,
  type ParsedEsimDeliveryItem,
} from "@/lib/orders/esim-delivery";
import { cn } from "@/lib/utils";

type PreviewEmailArtifact = {
  subject: string;
  html: string;
  text: string;
};

type EsimPreviewResponse = {
  isPreview: true;
  readOnly: true;
  senderEmail: string;
  order: {
    orderNo: string;
    productName: string;
    skuTitle: string;
    quantity: number;
    totalAmount: number;
    currency: string;
    deliveredAtIso: string;
    deliveredAtText: string;
    queryUrl: string;
    queryToken: string;
  };
  deliveryContent: string;
  deliveryNote: string;
  parsedItems: ParsedEsimDeliveryItem[];
  email: PreviewEmailArtifact;
  emailFullContent?: PreviewEmailArtifact;
};

type PreviewTab = "delivery-page" | "delivery-email";
type EmailVariant = "masked" | "full";

export default function AdminEsimPreviewPage() {
  const [data, setData] = useState<EsimPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<PreviewTab>("delivery-page");
  const [emailVariant, setEmailVariant] = useState<EmailVariant>("masked");
  const [showPlainText, setShowPlainText] = useState(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/orders/esim-preview", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as (EsimPreviewResponse & { error?: string }) | null;
      if (!response.ok || !payload?.isPreview) {
        throw new Error(payload?.error || "eSIM 预览数据读取失败");
      }
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "eSIM 预览数据读取失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const parsedItems = useMemo(() => {
    if (!data) return [];
    if (Array.isArray(data.parsedItems) && data.parsedItems.length > 0) {
      return data.parsedItems;
    }
    return parseEsimDeliveryBlocks(
      [
        {
          id: "preview-esim-fallback",
          product_name: `${data.order.productName} · ${data.order.skuTitle}`,
          content: data.deliveryContent,
          delivered_at: data.order.deliveredAtIso,
          delivery_note: data.deliveryNote,
        },
      ],
      data.order.productName
    );
  }, [data]);

  const activeEmail = useMemo(() => {
    if (!data) return null;
    if (emailVariant === "full" && data.emailFullContent) {
      return data.emailFullContent;
    }
    return data.email;
  }, [data, emailVariant]);

  return (
    <AdminPageShell
      variant="v2"
      title="eSIM 发货页面与邮件预览"
      description="管理员专属只读双视图预览：实时校验客户在前台订单页看到的离线 eSIM 二维码卡片与真实发卡邮件渲染效果。"
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <Link
            prefetch={false}
            href="/admin/orders"
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white/90 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:h-9"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>返回订单管理</span>
          </Link>
          <Button
            className="h-10 whitespace-nowrap sm:h-9"
            variant="outline"
            size="sm"
            onClick={() => void loadPreview()}
            disabled={loading}
          >
            <RefreshCcw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
            刷新预览
          </Button>
        </div>
      )}
    >
      <div className="space-y-4 pb-8">
        {/* 顶部明显只读演示提示条 */}
        <div
          data-testid="esim-preview-readonly-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/90 bg-gradient-to-r from-amber-50 via-orange-50/80 to-white px-4 py-3 text-xs text-amber-950 shadow-sm"
        >
          <div className="flex items-start gap-2.5 sm:items-center">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 sm:mt-0" />
            <div className="space-y-0.5">
              <div className="font-bold text-amber-950">
                只读演示预览（零真实订单 / 零资金写入 / 零邮件外发）
              </div>
              <div className="text-amber-800/90">
                使用脱敏演示单号 <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-semibold">{data?.order.orderNo ?? "JL-PREVIEW-ESIM-001"}</code> 与标准 5 行白标 LPA 样例，直接驱动线上真实的 <code className="font-mono">EsimDeliveryView</code> 与 <code className="font-mono">buildOrderDeliveryEmailContent</code>。
              </div>
            </div>
          </div>
          <Badge variant="outline" className="border-amber-300 bg-white text-amber-800">
            只读安全沙箱
          </Badge>
        </div>

        {/* 双视图切换栏 */}
        <div className={cn(glass.liquidCard, "flex flex-wrap items-center justify-between gap-3 rounded-2xl border-white/75 p-3")}>
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100/90 p-1">
            <button
              type="button"
              data-testid="esim-preview-tab-delivery"
              onClick={() => setActiveTab("delivery-page")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all",
                activeTab === "delivery-page"
                  ? "bg-white text-sky-700 shadow-sm ring-1 ring-sky-200/80"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>前台发货页面效果</span>
            </button>
            <button
              type="button"
              data-testid="esim-preview-tab-email"
              onClick={() => setActiveTab("delivery-email")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all",
                activeTab === "delivery-email"
                  ? "bg-white text-orange-700 shadow-sm ring-1 ring-orange-200/80"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>客户发货邮件效果</span>
            </button>
          </div>

          {data ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>演示商品：<strong className="text-slate-800">{data.order.productName}</strong></span>
              <span>·</span>
              <span>规格：<strong className="text-slate-700">{data.order.skuTitle}</strong></span>
              <span>·</span>
              <span>演示金额：<strong className="font-mono text-slate-800">¥{data.order.totalAmount.toFixed(2)}</strong></span>
            </div>
          ) : null}
        </div>

        {loading ? (
          <div className={cn(glass.liquidCard, "rounded-2xl border-white/75 p-10 text-center text-sm text-slate-500")}>
            正在生成 eSIM 发货页面与真实邮件预览...
          </div>
        ) : error ? (
          <AdminErrorState title="预览加载失败" description={error} onRetry={() => void loadPreview()} />
        ) : data ? (
          activeTab === "delivery-page" ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-sky-600" />
                    <h2 className="text-sm font-bold text-slate-900">
                      买家订单详情页真实组件渲染（EsimDeliveryView）
                    </h2>
                  </div>
                  <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700">
                    100% 离线本地 Canvas 二维码 · 零外链
                  </Badge>
                </div>

                <EsimDeliveryView
                  summary={{
                    orderNo: data.order.orderNo,
                    productName: `${data.order.productName} · ${data.order.skuTitle}`,
                  }}
                  items={parsedItems}
                />
              </div>

              <details className="rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 text-xs text-slate-700">
                <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-800">
                  <Code2 className="h-3.5 w-3.5 text-slate-500" />
                  <span>查看后端 5 行白标 LPA 原始交付文本（与自动履约输出严格一致）</span>
                </summary>
                <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs leading-6 text-slate-900">
                  {data.deliveryContent}
                </pre>
              </details>
            </div>
          ) : activeEmail ? (
            <div className="space-y-4">
              {/* 邮件元数据与模式切换 */}
              <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-16 shrink-0 text-slate-500">发件人：</span>
                      <code className="rounded-md bg-orange-50 px-2 py-0.5 font-mono font-semibold text-orange-800">
                        {data.senderEmail}
                      </code>
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                      <span className="w-16 shrink-0 text-slate-500">邮件主题：</span>
                      <span className="font-semibold text-slate-900">{activeEmail.subject}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {data.emailFullContent ? (
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setEmailVariant("masked")}
                          className={cn(
                            "rounded-md px-2.5 py-1 font-medium transition-colors",
                            emailVariant === "masked"
                              ? "bg-white text-orange-700 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          自动发货脱敏版（默认）
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmailVariant("full")}
                          className={cn(
                            "rounded-md px-2.5 py-1 font-medium transition-colors",
                            emailVariant === "full"
                              ? "bg-white text-orange-700 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          完整内容版
                        </button>
                      </div>
                    ) : null}

                    <Button
                      type="button"
                      size="sm"
                      variant={showPlainText ? "default" : "outline"}
                      className="h-8 text-xs"
                      data-testid="esim-preview-toggle-plaintext"
                      onClick={() => setShowPlainText((prev) => !prev)}
                    >
                      <FileText className="mr-1.5 h-3.5 w-3.5" />
                      {showPlainText ? "切回 HTML 邮件预览" : "切换查看纯文本邮件"}
                    </Button>
                  </div>
                </div>

                {showPlainText ? (
                  <div className="mt-4">
                    <div className="mb-2 text-[11px] font-medium text-slate-500">
                      纯文本降级邮件（text/plain）原文：
                    </div>
                    <pre
                      data-testid="esim-preview-email-text"
                      className="max-h-[680px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100"
                    >
                      {activeEmail.text}
                    </pre>
                  </div>
                ) : (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
                      <span>安全隔离沙箱渲染（iframe sandbox=&quot;&quot;，完全禁止脚本与同源访问）</span>
                      <span>真实 HTML 模板：buildOrderDeliveryEmailContent</span>
                    </div>
                    <iframe
                      title="eSIM 客户发货邮件 HTML 预览"
                      srcDoc={activeEmail.html}
                      sandbox=""
                      className="h-[780px] w-full rounded-xl border border-slate-200 bg-[#fbf7f1]"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : null
        ) : null}
      </div>
    </AdminPageShell>
  );
}
