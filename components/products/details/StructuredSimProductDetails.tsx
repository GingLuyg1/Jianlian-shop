"use client";

import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Globe,
  HelpCircle,
  Mail,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Ticket,
  Truck,
} from "lucide-react";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { parseStructuredSimDetail } from "@/lib/products/structured-sim-detail-parser";
import type { SkuOption } from "@/components/checkout/checkout-helpers";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";

interface StructuredSimProductDetailsProps {
  product: Product;
  skuOptions?: SkuOption[];
}

export default function StructuredSimProductDetails({
  product,
  skuOptions,
}: StructuredSimProductDetailsProps) {
  const parsed = parseStructuredSimDetail(product.detail || product.description || "");
  if (!parsed) return null;

  const isEsim =
    product.deliveryMethod !== "physical" ||
    String(product.metadata?.subcategory ?? "") === "Esim卡" ||
    /eSIM|云号码|云短信/i.test(parsed.badge);
  const isCloud = /云号码|云短信|云接码/i.test(`${product.name} ${parsed.badge}`);
  const activeSkus = (skuOptions ?? []).filter((s) => s.status === "active");

  return (
    <div data-testid="structured-sim-product-details" className="mt-8 w-full space-y-6 select-none">
      {/* 1. 票据质感 Hero 主卡 + 4 格核心参数仪表盘 */}
      <section className="relative overflow-hidden rounded-3xl border border-amber-200/80 bg-[#fdfbf7] p-5 text-slate-900 shadow-sm sm:p-7">
        <div className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 h-52 w-52 rounded-full bg-orange-400/10 blur-3xl" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-amber-300/80 pb-3.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-100/70 px-3 py-1 text-xs font-bold text-amber-900">
              <Ticket className="h-3.5 w-3.5 text-amber-700" />
              <span>{parsed.badge}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                  isEsim
                    ? "border border-sky-200 bg-sky-50 text-sky-700"
                    : "border border-orange-200 bg-orange-50 text-orange-800"
                )}
              >
                {isEsim ? <Mail className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
                <span>{isCloud ? "云端人工交付 · 免邮" : isEsim ? "eSIM 人工发码 · 免邮" : "实体 SIM 卡 · 顺丰到付"}</span>
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
              {product.name}
            </h2>
            {parsed.summary ? (
              <p className="max-w-3xl text-sm font-medium leading-relaxed text-slate-600">
                {parsed.summary}
              </p>
            ) : null}
          </div>

          {parsed.metrics.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {parsed.metrics.map((metric, idx) => (
                <div
                  key={`${metric.label}-${idx}`}
                  className="rounded-2xl border border-amber-200/90 bg-white/95 p-3.5 shadow-xs"
                >
                  <div className="text-[11px] font-semibold text-slate-400">{metric.label}</div>
                  <div
                    className={cn(
                      "mt-1 text-base font-black leading-snug sm:text-lg",
                      metric.tone === "emerald" && "text-emerald-600",
                      metric.tone === "amber" && "text-amber-700",
                      metric.tone === "rose" && "text-rose-600",
                      metric.tone === "slate" && "text-slate-900"
                    )}
                  >
                    {metric.value}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-500">{metric.sub}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* 2. 核心亮点特权卡 */}
      {parsed.highlights.length > 0 ? (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-black text-slate-900">
                <Sparkles className="h-4.5 w-4.5 text-orange-500" />
                <span>核心卖点与卡种特性</span>
              </h3>
              <p className="text-xs text-slate-500">基于运营商真实资费与网络特性提炼，购前一目了然。</p>
            </div>
            <span className="hidden rounded-full bg-amber-100 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-800 sm:inline-block">
              VERIFIED SPECS
            </span>
          </div>

          <div
            className={cn(
              "grid gap-3.5",
              parsed.highlights.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"
            )}
          >
            {parsed.highlights.slice(0, 3).map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className="relative overflow-hidden rounded-2xl border-2 border-dashed border-amber-300/80 bg-white p-4 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-800">特性 · 0{idx + 1}</span>
                  <span className="rounded bg-amber-100/80 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    核心权益
                  </span>
                </div>
                <h4 className="mt-2.5 text-base font-black text-slate-900">{item.title}</h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* 3. 多规格售价表（如有）+ 资费与漫游明细 */}
      {parsed.tariffs.length > 0 || activeSkus.length > 1 ? (
        <section className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
              <CreditCard className="h-4.5 w-4.5 text-orange-600" />
              <span>套餐内容、漫游资费与使用说明</span>
            </h3>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
              <Globe className="h-3 w-3 text-slate-500" />
              <span>实时政策以运营商官方为准</span>
            </span>
          </div>

          {activeSkus.length > 1 ? (
            <div className="mb-4 rounded-2xl border border-orange-200/70 bg-orange-50/50 p-3.5">
              <div className="mb-2 text-xs font-bold text-orange-900">本站可选套餐规格（请在右侧点选对应规格下单）</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeSkus.map((sku) => (
                  <div
                    key={sku.id}
                    className="flex items-center justify-between rounded-xl border border-orange-200/60 bg-white px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800">{sku.label}</span>
                    <span className="font-bold text-orange-700">¥{sku.rmb.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {parsed.tariffs.length > 0 ? (
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-slate-50/40">
              {parsed.tariffs.map((row, idx) => (
                <div
                  key={`${row.label}-${idx}`}
                  className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-3"
                >
                  <div className="font-bold text-slate-700">{row.label}</div>
                  <div className="leading-relaxed text-slate-600">{row.value}</div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 4. 适用场景 + 购前避坑须知（双栏防扯皮核心区） */}
      {parsed.useCases.length > 0 || parsed.cautions.length > 0 ? (
        <section className="grid gap-4 md:grid-cols-2">
          {parsed.useCases.length > 0 ? (
            <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/40 p-5">
              <h3 className="flex items-center gap-2 text-sm font-black text-emerald-900">
                <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />
                <span>适用场景推荐</span>
              </h3>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-emerald-950/85">
                {parsed.useCases.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {parsed.cautions.length > 0 ? (
            <div className="rounded-3xl border border-rose-200/80 bg-rose-50/50 p-5">
              <h3 className="flex items-center gap-2 text-sm font-black text-rose-900">
                <AlertTriangle className="h-4.5 w-4.5 text-rose-600" />
                <span>购前必读与避坑提示</span>
              </h3>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-rose-950/90">
                {parsed.cautions.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 5. 发货、物流与售后声明 + 一键客服 */}
      <section className="rounded-3xl border border-slate-200/90 bg-slate-50/80 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <ShieldCheck className="h-4.5 w-4.5 text-orange-600" />
              <span>发货方式与售后保障说明</span>
            </h3>
            <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
              {parsed.shipping.length > 0 ? (
                parsed.shipping.map((line, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />
                    <span>{line}</span>
                  </li>
                ))
              ) : isEsim ? (
                <>
                  <li>• 全部人工发货（免邮寄无运费），通常当天至 24–48 小时内发送至您预留的联系邮箱。</li>
                  <li>• 下单前请确认手机支持 eSIM 且无运营商网络锁；二维码一经发出非本身故障不支持无理由退换。</li>
                </>
              ) : (
                <>
                  <li>• 全部人工发货，默认顺丰快递邮费到付（不包邮），下单后 24–48 小时内发出、一般 2–3 天送达。</li>
                  <li>• 收到后请先检查卡板与 ICCID 完整性；无故拒收到付件退回产生的双程顺丰运费需由买家承担。</li>
                </>
              )}
            </ul>
          </div>

          <button
            type="button"
            onClick={() => openPublicSupport()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-orange-300 bg-white px-4 py-2.5 text-xs font-bold text-orange-700 shadow-xs transition hover:bg-orange-50 active:scale-95"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <MessageSquare className="h-3.5 w-3.5" />
            <span>购前咨询在线客服</span>
          </button>
        </div>
      </section>
    </div>
  );
}
