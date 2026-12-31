"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  CreditCard,
  Flame,
  Globe,
  HelpCircle,
  Mail,
  MessageSquare,
  QrCode,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Ticket,
  Truck,
  Wifi,
  Zap,
} from "lucide-react";
import { openPublicSupport } from "@/lib/support/open-public-support";
import {
  parseStructuredSimDetail,
  type ParsedStructuredSimDetail,
} from "@/lib/products/structured-sim-detail-parser";
import {
  buildStructuredSimFaqs,
  resolvePhysicalShippingBadge,
  resolvePhysicalShippingMode,
  type SimDetailLayoutVariant,
  type SimShippingMode,
  type StructuredSimFaqItem,
} from "@/lib/products/structured-sim-faq";
import type { SkuOption } from "@/components/checkout/checkout-helpers";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

export type { SimDetailLayoutVariant };

interface StructuredSimProductDetailsProps {
  product: Product;
  skuOptions?: SkuOption[];
}

export function resolveSimDetailLayoutVariant(
  product: Pick<Product, "name" | "deliveryMethod" | "metadata">,
  parsed: Pick<ParsedStructuredSimDetail, "badge" | "summary">
): SimDetailLayoutVariant {
  const combined = `${product.name ?? ""} ${parsed.badge ?? ""} ${parsed.summary ?? ""}`;
  const isEsim =
    product.deliveryMethod !== "physical" ||
    String(product.metadata?.subcategory ?? "") === "Esim卡" ||
    /\be-?sim\b/i.test(parsed.badge);

  if (/物联网|全球多国|云号码|云短信|云接码/i.test(combined)) {
    return "global_iot_carbon";
  }
  if (isEsim) {
    return "esim_aurora";
  }
  if (/香港|澳门|大湾区|中港澳|全港通|数码通|smartone|csl|3hk|valuegb|luckysim|大众电讯|roamfree|澳门电信/i.test(combined)) {
    return "gba_emerald";
  }
  if (/美国|北美|加拿大|ultra\s*mobile|美国橙卡|t-mobile|h2o|\busa\b/i.test(combined)) {
    return "north_america_crimson";
  }
  if (/英国|法国|德国|西班牙|意大利|欧盟|欧洲|tesco|o2网络|llamaya|ortel|orange|1mobile|optima|ctexcel|vodafone|lyca/i.test(combined)) {
    return "euro_royal";
  }
  if (/流量卡|数据卡|上网卡|数据年卡|已回国|大湾区|GB|半年卡|日卡|月卡/i.test(combined)) {
    return "data_ocean";
  }
  if (/注册卡|接码|成品/i.test(combined)) {
    return "registration_ledger";
  }
  return "prepaid_obsidian";
}

function SkuGridBlock({
  activeSkus,
  accent,
}: {
  activeSkus: SkuOption[];
  accent: "rose" | "sky" | "amber" | "violet" | "orange" | "emerald" | "indigo";
}) {
  if (activeSkus.length <= 1) return null;
  const wrapStyles = {
    rose: "border-rose-200/70 bg-rose-50/40",
    sky: "border-sky-200/80 bg-sky-50/50",
    amber: "border-amber-200/80 bg-amber-50/50",
    violet: "border-violet-200/80 bg-violet-50/50",
    orange: "border-orange-200/80 bg-orange-50/50",
    emerald: "border-emerald-200/80 bg-emerald-50/50",
    indigo: "border-indigo-200/80 bg-indigo-50/50",
  }[accent];
  const priceStyles = {
    rose: "text-rose-700",
    sky: "text-sky-700",
    amber: "text-amber-800",
    violet: "text-violet-700",
    orange: "text-orange-700",
    emerald: "text-emerald-700",
    indigo: "text-indigo-700",
  }[accent];

  return (
    <div className={cn("rounded-2xl border p-4", wrapStyles)}>
      <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-slate-800">
        <span>可选套餐档位（请在右侧面板点选对应规格下单）</span>
        <span className="font-mono text-[11px] text-slate-500">{activeSkus.length} 档可选</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {activeSkus.map((sku) => (
          <div
            key={sku.id}
            className="flex items-center justify-between rounded-xl border border-white/90 bg-white px-3.5 py-2.5 text-xs shadow-xs"
          >
            <span className="font-semibold text-slate-800">{sku.label}</span>
            <span className={cn("font-black", priceStyles)}>¥{sku.rmb.toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StructuredSimFaqSection({ faqs }: { faqs: StructuredSimFaqItem[] }) {
  if (faqs.length === 0) return null;
  return (
    <section
      data-testid="structured-sim-faq"
      className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4 flex items-center gap-2">
        <HelpCircle className="h-5 w-5 text-slate-700" />
        <h3 className="text-base font-black text-slate-900 sm:text-lg">常见问题解答</h3>
      </div>
      <div className="divide-y divide-slate-100">
        {faqs.map((item, idx) => (
          <div key={`${item.q}-${idx}`} className="py-3.5 first:pt-0 last:pb-0">
            <h4 className="text-sm font-semibold text-slate-900">{item.q}</h4>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.a}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ShippingAndSupportFooter({
  shipping,
  shippingMode,
  isEsim,
  isCloud,
}: {
  shipping: string[];
  shippingMode: SimShippingMode;
  isEsim: boolean;
  isCloud: boolean;
}) {
  return (
    <section className="rounded-3xl border border-slate-200/90 bg-slate-50/85 p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2.5">
          <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
            <ShieldCheck className="h-4 w-4 text-orange-600" />
            <span>发货方式与售后保障说明</span>
          </h3>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
            {shipping.length > 0 ? (
              shipping.map((line, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />
                  <span>{line}</span>
                </li>
              ))
            ) : isCloud ? (
              <>
                <li>• 全部人工发货（免邮寄无运费），通常当天至 24–48 小时内交付云端收码方式。</li>
                <li>• 无需实体卡槽或支持 eSIM 的手机；虚拟号码一经开通非服务故障不支持无理由退换。</li>
              </>
            ) : isEsim ? (
              <>
                <li>• 全部人工发货（免邮寄无运费），通常当天至 24–48 小时内发送至您预留的联系邮箱。</li>
                <li>• 下单前请确认设备支持 eSIM 且无网络锁（部分国行机型不支持）；二维码一经发出非故障不支持退换。</li>
              </>
            ) : shippingMode === "free" ? (
              <>
                <li>• 实体卡人工发货，包邮寄出，下单后通常 24–48 小时内发出。</li>
                <li>• 收到请先核对卡板与 ICCID 完整性；如遇错发、漏发或破损请联系在线客服处理。</li>
              </>
            ) : shippingMode === "cod" ? (
              <>
                <li>• 全部人工发货，快递到付（不包邮，运费由快递公司按地区实际收取），下单后通常 24–48 小时内发出。</li>
                <li>• 收到请先核对卡板与 ICCID 完整性；无故拒收到付件退回产生的双程快递运费由买家承担。</li>
              </>
            ) : (
              <>
                <li>• 实体卡人工发货，下单后通常 24–48 小时内发出，具体物流与费用以本页说明为准。</li>
                <li>• 收到请先核对卡板与 ICCID 完整性，并按随卡或客服指引完成激活与后续保号操作。</li>
              </>
            )}
          </ul>
        </div>

        <button
          type="button"
          onClick={() => openPublicSupport()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-orange-300 bg-white px-4 py-2.5 text-xs font-bold text-orange-700 shadow-sm transition hover:bg-orange-50 active:scale-95"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <MessageSquare className="h-3.5 w-3.5" />
          <span>购前咨询在线客服</span>
        </button>
      </div>
    </section>
  );
}

export default function StructuredSimProductDetails({
  product,
  skuOptions,
}: StructuredSimProductDetailsProps) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const parsed = parseStructuredSimDetail(product.detail || product.description || "");
  if (!parsed) return null;

  const variant = resolveSimDetailLayoutVariant(product, parsed);
  const isEsim =
    product.deliveryMethod !== "physical" ||
    String(product.metadata?.subcategory ?? "") === "Esim卡" ||
    /\be-?sim\b|云号码|云短信/i.test(parsed.badge);
  const isCloud = /云号码|云短信|云接码/i.test(`${product.name} ${parsed.badge}`);
  const activeSkus = (skuOptions ?? []).filter((s) => s.status === "active");
  const shippingMode = resolvePhysicalShippingMode(product.name, parsed.shipping);
  const faqs = buildStructuredSimFaqs({
    productName: product.name,
    variant,
    isEsim,
    isCloud,
    parsed,
  });

  // =========================================================================
  // 版型 6：翡翠大湾区商务版（港澳一卡多行 / 中港澳台储值卡）
  // =========================================================================
  if (variant === "gba_emerald") {
    return localizeReactNodeForEn(__jlIsEn, ((
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-emerald-300/60 bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-900 p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-400/20 blur-3xl" />
          <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-3 lg:max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-100">
                  <Globe className="h-3.5 w-3.5" />
                  <span>{parsed.badge}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-teal-100">
                  <Truck className="h-3.5 w-3.5" />
                  <span>{resolvePhysicalShippingBadge(product.name, parsed.shipping, "人工发货")}</span>
                </span>
              </div>
              <h2 className="text-balance text-2xl font-black tracking-tight sm:text-3xl">
                {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
              </h2>
              {parsed.summary ? (
                <p className="text-xs leading-relaxed text-emerald-50/85 sm:text-sm">{parsed.summary}</p>
              ) : null}
            </div>
            {parsed.metrics.length > 0 ? (
              <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:w-80">
                {parsed.metrics.map((m, idx) => (
                  <div key={`${m.label}-${idx}`} className="rounded-2xl border border-emerald-300/20 bg-white/10 p-3 backdrop-blur">
                    <div className="text-[10px] font-semibold text-emerald-200">{m.label}</div>
                    <div className="mt-1 text-sm font-black text-white">{m.value}</div>
                    <div className="mt-0.5 text-[10px] text-emerald-100/75">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/50 p-5">
            <h3 className="flex items-center gap-2 text-sm font-black text-emerald-950">
              <ShieldCheck className="h-4.5 w-4.5 text-emerald-600" />
              <span>实名登记与跨境漫游重点</span>
            </h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-emerald-950/90">
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /><span>香港通讯办规定实名制：支持按随卡指引使用合规证件线上登记激活。</span></li>
              <li className="flex items-start gap-2"><Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /><span>大湾区 / 内地漫游直连，开启数据漫游即可顺畅访问海外常用服务。</span></li>
              <li className="flex items-start gap-2"><MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /><span>长期收验证码建议关闭数据漫游，并按周期完成续期保号。</span></li>
            </ul>
          </div>
          {parsed.highlights.length > 0 ? (
            <div className="rounded-3xl border border-slate-200/90 bg-white p-5">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                <Sparkles className="h-4.5 w-4.5 text-teal-600" />
                <span>核心优势一览</span>
              </h3>
              <div className="mt-3 space-y-2.5">
                {parsed.highlights.slice(0, 3).map((item, idx) => (
                  <div key={`${item.title}-${idx}`} className="rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs">
                    <div className="font-bold text-slate-900">{item.title}</div>
                    <div className="mt-0.5 leading-relaxed text-slate-600">{item.desc}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        <SkuGridBlock activeSkus={activeSkus} accent="emerald" />

        {parsed.tariffs.length > 0 ? (
          <section className="overflow-hidden rounded-3xl border border-emerald-200/80 bg-white p-5 shadow-xs sm:p-6">
            <h3 className="mb-3 flex items-center gap-2 text-base font-black text-slate-900">
              <CreditCard className="h-4.5 w-4.5 text-emerald-600" />
              <span>资费与大湾区漫游参数明细</span>
            </h3>
            <div className="divide-y divide-emerald-100/80 rounded-2xl border border-emerald-100 bg-emerald-50/20">
              {parsed.tariffs.map((row, idx) => (
                <div key={`${row.label}-${idx}`} className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3">
                  <div className="font-bold text-emerald-950">{row.label}</div>
                  <div className="leading-relaxed text-slate-700">{row.value}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {parsed.cautions.length > 0 ? (
          <section className="rounded-3xl border border-amber-200/80 bg-amber-50/60 p-5">
            <h3 className="flex items-center gap-2 text-sm font-black text-amber-950">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>购前必读与注意项</span>
            </h3>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-amber-900">
              {parsed.cautions.map((c, idx) => (
                <li key={idx} className="flex items-start gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /><span>{c}</span></li>
              ))}
            </ul>
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />
        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={false} isCloud={false} />
      </div>
    )));
  }

  // =========================================================================
  // 版型 7：皇家靛金欧洲通行版（英国 / 欧盟原生预付卡与注册卡）
  // =========================================================================
  if (variant === "euro_royal") {
    return localizeReactNodeForEn(__jlIsEn, ((
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-indigo-400/35 bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-20 -bottom-20 h-60 w-60 rounded-full bg-amber-400/15 blur-3xl" />
          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300/40 bg-indigo-500/20 px-3 py-1 text-xs font-bold text-indigo-100">
                <Radio className="h-3.5 w-3.5 text-amber-300" />
                <span>{parsed.badge}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/30 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100">
                <Truck className="h-3.5 w-3.5" />
                <span>{resolvePhysicalShippingBadge(product.name, parsed.shipping, "实体卡")}</span>
              </span>
            </div>
            <h2 className="text-balance text-2xl font-black tracking-tight sm:text-3xl">
              {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
            </h2>
            {parsed.summary ? (
              <p className="max-w-2xl text-xs leading-relaxed text-indigo-100/85 sm:text-sm">{parsed.summary}</p>
            ) : null}
            {parsed.metrics.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5 pt-2 sm:grid-cols-4">
                {parsed.metrics.map((m, idx) => (
                  <div key={`${m.label}-${idx}`} className="rounded-2xl border border-indigo-300/20 bg-white/[0.06] p-3">
                    <div className="text-[10px] font-semibold text-indigo-200">{m.label}</div>
                    <div className="mt-1 text-sm font-black text-white">{m.value}</div>
                    <div className="mt-0.5 text-[10px] text-indigo-100/70">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-black text-indigo-950">
              <Globe className="h-4.5 w-4.5 text-indigo-600" />
              <span>欧洲 / 英国原生漫游与保号看板</span>
            </h3>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-700">欧盟 FUP &amp; 长期收码提示</span>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {(parsed.highlights.length > 0 ? parsed.highlights.slice(0, 3) : [
              { title: "原生欧洲运营商号段", desc: "支持接收海外主流社媒、电商与金融平台短信验证。" },
              { title: "国内待机保号省心", desc: "仅收短信建议关闭数据漫游，按周期小额充值续期即可。" },
              { title: "申根/英国多地适用", desc: "出门旅行前可按需叠加官方流量包，灵活控制成本。" },
            ]).map((item, idx) => (
              <div key={`${item.title}-${idx}`} className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
                <div className="text-sm font-black text-indigo-950">{item.title}</div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <SkuGridBlock activeSkus={activeSkus} accent="indigo" />

        {parsed.tariffs.length > 0 ? (
          <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 text-slate-100 shadow-md">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <span className="flex items-center gap-2 text-sm font-bold text-white">
                <Terminal className="h-4 w-4 text-amber-300" />
                欧洲资费、公平使用与保号规则
              </span>
              <span className="font-mono text-[11px] text-indigo-300">EU / UK TARIFF</span>
            </div>
            <div className="divide-y divide-white/10">
              {parsed.tariffs.map((row, idx) => (
                <div key={`${row.label}-${idx}`} className="grid grid-cols-1 gap-1 px-5 py-3 text-xs sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3">
                  <div className="font-bold text-amber-200">{row.label}</div>
                  <div className="leading-relaxed text-slate-200">{row.value}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {parsed.cautions.length > 0 ? (
          <section className="rounded-3xl border border-rose-200/80 bg-rose-50/50 p-5">
            <h3 className="flex items-center gap-2 text-sm font-black text-rose-900">
              <ShieldAlert className="h-4.5 w-4.5 text-rose-600" />
              <span>使用与合规避坑提示</span>
            </h3>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-rose-950/90">
              {parsed.cautions.map((c, idx) => (
                <li key={idx} className="flex items-start gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" /><span>{c}</span></li>
              ))}
            </ul>
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />
        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={false} isCloud={false} />
      </div>
    )));
  }

  // =========================================================================
  // 版型 8：北美红盾旗舰版（美国 / 加拿大原生卡与 Wi-Fi Calling 步骤指引）
  // =========================================================================
  if (variant === "north_america_crimson") {
    return localizeReactNodeForEn(__jlIsEn, ((
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-rose-400/35 bg-gradient-to-br from-[#230b12] via-slate-950 to-[#111827] p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -left-16 -top-16 h-60 w-60 rounded-full bg-rose-500/20 blur-3xl" />
          <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-3 lg:max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-100">
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>{parsed.badge}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-slate-100">
                  <Truck className="h-3.5 w-3.5 text-rose-300" />
                  <span>{resolvePhysicalShippingBadge(product.name, parsed.shipping, "实体卡")}</span>
                </span>
              </div>
              <h2 className="text-balance text-2xl font-black tracking-tight sm:text-3xl">
                {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
              </h2>
              {parsed.summary ? (
                <p className="text-xs leading-relaxed text-slate-200/90 sm:text-sm">{parsed.summary}</p>
              ) : null}
            </div>
            {parsed.metrics.length > 0 ? (
              <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:w-80">
                {parsed.metrics.map((m, idx) => (
                  <div key={`${m.label}-${idx}`} className="rounded-2xl border border-rose-300/20 bg-white/[0.06] p-3">
                    <div className="text-[10px] font-semibold text-rose-200">{m.label}</div>
                    <div className="mt-1 text-sm font-black text-white">{m.value}</div>
                    <div className="mt-0.5 text-[10px] text-slate-300">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-3xl border border-rose-200/80 bg-white p-5 shadow-xs sm:p-6">
          <h3 className="flex items-center gap-2 text-base font-black text-slate-900">
            <Wifi className="h-4.5 w-4.5 text-rose-600" />
            <span>国内使用 Wi-Fi Calling 接收验证码 3 步速通</span>
          </h3>
          <div className="mt-3.5 grid gap-3 md:grid-cols-3">
            {[
              { step: "01", title: "激活并填写 E911 地址", desc: "按卡板/套餐说明完成激活（包激活版到手跳过此步），在官方账户设置合规紧急地址。" },
              { step: "02", title: "打开手机 Wi-Fi Calling", desc: "iPhone / Android 蜂窝网络设置中开启「无线局域网通话」，并保持稳定网络环境。" },
              { step: "03", title: "关闭数据漫游安心收码", desc: "仅收短信和验证码时关闭数据漫游，避免产生额外国际漫游扣费。" },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-rose-100 bg-rose-50/40 p-4">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-rose-600 font-mono text-xs font-bold text-white">{item.step}</span>
                  <span className="text-xs font-black text-slate-900">{item.title}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <SkuGridBlock activeSkus={activeSkus} accent="rose" />

        {parsed.tariffs.length > 0 ? (
          <section className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
            <h3 className="mb-3 flex items-center gap-2 text-base font-black text-slate-900">
              <CreditCard className="h-4.5 w-4.5 text-rose-600" />
              <span>月租、漫游与续期资费明细</span>
            </h3>
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/70 bg-slate-50/40">
              {parsed.tariffs.map((row, idx) => (
                <div key={`${row.label}-${idx}`} className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3">
                  <div className="font-bold text-slate-900">{row.label}</div>
                  <div className="leading-relaxed text-slate-700">{row.value}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {parsed.cautions.length > 0 ? (
          <section className="rounded-3xl border border-amber-200/80 bg-amber-50/60 p-5">
            <h3 className="flex items-center gap-2 text-sm font-black text-amber-950">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>下单与使用避坑提醒</span>
            </h3>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-amber-900">
              {parsed.cautions.map((c, idx) => (
                <li key={idx} className="flex items-start gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /><span>{c}</span></li>
              ))}
            </ul>
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />
        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={false} isCloud={false} />
      </div>
    )));
  }

  // =========================================================================
  // 版型 1：黑曜红极客旗舰版（原生海外长期预付卡 — 对标 Rakuten 旗舰视觉）
  // =========================================================================
  if (variant === "prepaid_obsidian") {
    return (
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-rose-500/30 bg-gradient-to-br from-slate-950 via-[#1a0d12] to-slate-900 p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-rose-600/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-20 h-60 w-60 rounded-full bg-amber-500/10 blur-3xl" />

          <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-3 lg:max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-200">
                  <Globe className="h-3.5 w-3.5" />
                  <span>{parsed.badge}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-slate-200">
                  <Truck className="h-3.5 w-3.5 text-rose-300" />
                  <span>{resolvePhysicalShippingBadge(product.name, parsed.shipping, "人工发货")}</span>
                </span>
              </div>

              <h2 className="text-balance text-2xl font-black tracking-tight text-white sm:text-3xl">
                {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
              </h2>
              {parsed.summary ? (
                <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                  {parsed.summary}
                </p>
              ) : null}
            </div>

            {parsed.metrics.length > 0 ? (
              <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:w-80">
                {parsed.metrics.map((m, idx) => (
                  <div
                    key={`${m.label}-${idx}`}
                    className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 backdrop-blur-md"
                  >
                    <div className="text-[10px] font-semibold text-slate-400">{m.label}</div>
                    <div className="mt-1 text-sm font-black text-white">{m.value}</div>
                    <div className="mt-0.5 text-[10px] leading-snug text-slate-400">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        {/* 2×2 核心特性与场景看板（对标 Rakuten 白底双栏看板） */}
        {parsed.highlights.length > 0 || parsed.useCases.length > 0 ? (
          <section className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-black text-slate-950 sm:text-lg">
                  <Zap className="h-4.5 w-4.5 text-rose-600" />
                  <span>核心优势与高频适用场景</span>
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">海外正规运营商原生号段，告别虚拟接码池秒封风险</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
                <Radio className="h-3.5 w-3.5 text-rose-600" />
                原生运营商卡
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {parsed.highlights.slice(0, 3).map((item, idx) => (
                <div
                  key={`${item.title}-${idx}`}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-black text-slate-900">{item.title}</h4>
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      亮点 0{idx + 1}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.desc}</p>
                </div>
              ))}
            </div>

            {parsed.useCases.length > 0 ? (
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {parsed.useCases.map((uc, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 rounded-xl border border-emerald-200/60 bg-emerald-50/40 px-3.5 py-2.5 text-xs text-emerald-950"
                  >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span className="leading-relaxed">{uc}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        <SkuGridBlock activeSkus={activeSkus} accent="rose" />

        {/* 深色极客终端质感：资费、漫游与保号参数速查 */}
        {parsed.tariffs.length > 0 ? (
          <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 text-slate-100 shadow-lg">
            <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-5 py-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Terminal className="h-4 w-4 text-rose-400" />
                <span>资费标准、中国漫游与保号参数速查</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">TARIFF &amp; KEEP-ALIVE</span>
            </div>
            <div className="divide-y divide-white/10">
              {parsed.tariffs.map((row, idx) => (
                <div
                  key={`${row.label}-${idx}`}
                  className="grid grid-cols-1 gap-1 px-5 py-3 text-xs sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-4"
                >
                  <div className="font-bold text-rose-300">{row.label}</div>
                  <div className="leading-relaxed text-slate-200">{row.value}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* 防扯皮红框警示 */}
        {parsed.cautions.length > 0 ? (
          <section className="rounded-3xl border border-rose-200 bg-rose-50/60 p-5">
            <h3 className="flex items-center gap-2 text-sm font-black text-rose-900">
              <ShieldAlert className="h-4.5 w-4.5 text-rose-600" />
              <span>购前必读与避坑提示</span>
            </h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-rose-950/90">
              {parsed.cautions.map((c, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />

        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={false} isCloud={false} />
      </div>
    );
  }

  // =========================================================================
  // 版型 2：深海青蓝高速流量版（数据卡 / 港澳大湾区年卡 / 已回国流量卡）
  // =========================================================================
  if (variant === "data_ocean") {
    return (
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-sky-400/30 bg-gradient-to-br from-[#0c2d48] via-[#0f3b5c] to-[#0b4f6c] p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-cyan-400/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-emerald-400/15 blur-3xl" />

          <div className="relative z-10 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300/40 bg-cyan-400/15 px-3 py-1 text-xs font-bold text-cyan-100">
                <Wifi className="h-3.5 w-3.5" />
                <span>{parsed.badge}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-sky-100">
                <Truck className="h-3.5 w-3.5 text-cyan-300" />
                <span>{resolvePhysicalShippingBadge(product.name, parsed.shipping, "实体流量卡")}</span>
              </span>
            </div>

            <div className="space-y-2">
              <h2 className="text-balance text-2xl font-black tracking-tight text-white sm:text-3xl">
                {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
              </h2>
              {parsed.summary ? (
                <p className="max-w-3xl text-xs leading-relaxed text-sky-100/90 sm:text-sm">
                  {parsed.summary}
                </p>
              ) : null}
            </div>

            {parsed.metrics.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {parsed.metrics.map((m, idx) => (
                  <div
                    key={`${m.label}-${idx}`}
                    className="rounded-2xl border border-cyan-200/20 bg-white/10 p-3.5 backdrop-blur-md"
                  >
                    <div className="text-[11px] font-medium text-cyan-200/80">{m.label}</div>
                    <div className="mt-1 text-base font-black text-white sm:text-lg">{m.value}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-sky-100/80">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <SkuGridBlock activeSkus={activeSkus} accent="sky" />

        {parsed.highlights.length > 0 ? (
          <section className="grid gap-3.5 md:grid-cols-3">
            {parsed.highlights.slice(0, 3).map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className="rounded-2xl border border-sky-200/80 bg-gradient-to-b from-sky-50/60 to-white p-4 shadow-xs"
              >
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                  <Sparkles className="h-3 w-3" />
                  <span>流量优势 0{idx + 1}</span>
                </div>
                <h4 className="mt-2.5 text-sm font-black text-slate-900">{item.title}</h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </section>
        ) : null}

        {parsed.tariffs.length > 0 ? (
          <section className="overflow-hidden rounded-3xl border border-sky-200/80 bg-white p-5 shadow-xs sm:p-6">
            <h3 className="mb-3.5 flex items-center gap-2 text-base font-black text-slate-900">
              <CreditCard className="h-4.5 w-4.5 text-sky-600" />
              <span>套餐流量、漫游资费与激活细则</span>
            </h3>
            <div className="divide-y divide-sky-100 rounded-2xl border border-sky-100 bg-sky-50/30">
              {parsed.tariffs.map((row, idx) => (
                <div
                  key={`${row.label}-${idx}`}
                  className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-3"
                >
                  <div className="font-bold text-sky-900">{row.label}</div>
                  <div className="leading-relaxed text-slate-700">{row.value}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {parsed.useCases.length > 0 || parsed.cautions.length > 0 ? (
          <section className="grid gap-4 md:grid-cols-2">
            {parsed.useCases.length > 0 ? (
              <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/40 p-5">
                <h3 className="flex items-center gap-2 text-sm font-black text-emerald-900">
                  <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />
                  <span>推荐上网与使用场景</span>
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-emerald-950/85">
                  {parsed.useCases.map((u, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                      <span>{u}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {parsed.cautions.length > 0 ? (
              <div className="rounded-3xl border border-rose-200/80 bg-rose-50/50 p-5">
                <h3 className="flex items-center gap-2 text-sm font-black text-rose-900">
                  <AlertTriangle className="h-4.5 w-4.5 text-rose-600" />
                  <span>有效期、实名与避坑须知</span>
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-rose-950/90">
                  {parsed.cautions.map((c, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />

        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={false} isCloud={false} />
      </div>
    );
  }

  // =========================================================================
  // 版型 3：极光紫蓝数字 eSIM 极速发码版（全部 eSIM 电子卡）
  // =========================================================================
  if (variant === "esim_aurora") {
    return (
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-violet-400/30 bg-gradient-to-br from-[#1e1b4b] via-[#312e81] to-[#1e3a8a] p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-fuchsia-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-sky-400/20 blur-3xl" />

          <div className="relative z-10 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/40 bg-violet-400/20 px-3 py-1 text-xs font-bold text-violet-100">
                <QrCode className="h-3.5 w-3.5" />
                <span>{parsed.badge}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/40 bg-emerald-400/20 px-2.5 py-1 text-[11px] font-bold text-emerald-100">
                <Mail className="h-3.5 w-3.5" />
                <span>eSIM 免邮寄 · 邮箱发码</span>
              </span>
            </div>

            <div className="space-y-2">
              <h2 className="text-balance text-2xl font-black tracking-tight text-white sm:text-3xl">
                {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
              </h2>
              {parsed.summary ? (
                <p className="max-w-3xl text-xs leading-relaxed text-indigo-100/90 sm:text-sm">
                  {parsed.summary}
                </p>
              ) : null}
            </div>

            {parsed.metrics.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {parsed.metrics.map((m, idx) => (
                  <div
                    key={`${m.label}-${idx}`}
                    className="rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-md"
                  >
                    <div className="text-[11px] font-medium text-indigo-200">{m.label}</div>
                    <div className="mt-1 text-base font-black text-white sm:text-lg">{m.value}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-indigo-100/80">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        {/* eSIM 专属 3 步交付激活流程 */}
        <section className="grid gap-3 md:grid-cols-3">
          {[
            { step: "STEP 01", title: "核对设备支持 eSIM", desc: "确认手机支持 eSIM 且无运营商网络锁（部分国行 iPhone/安卓不支持）。" },
            { step: "STEP 02", title: "人工核验发送二维码", desc: "支付成功后按顺序人工处理，通常当天至 24–48 小时内发送至您填写的邮箱。" },
            { step: "STEP 03", title: "扫码添加即刻启用", desc: "联网状态下打开手机蜂窝网络扫码导入 eSIM，按说明开启漫游或 Wi-Fi Calling。" },
          ].map((s) => (
            <div
              key={s.step}
              className="rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-50/70 to-white p-4 shadow-xs"
            >
              <span className="inline-block rounded-md bg-violet-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                {s.step}
              </span>
              <h4 className="mt-2 text-sm font-black text-slate-900">{s.title}</h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{s.desc}</p>
            </div>
          ))}
        </section>

        <SkuGridBlock activeSkus={activeSkus} accent="violet" />

        {parsed.highlights.length > 0 ? (
          <section className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
            <h3 className="mb-3.5 flex items-center gap-2 text-base font-black text-slate-900">
              <Smartphone className="h-4.5 w-4.5 text-violet-600" />
              <span>核心特性与资费明细</span>
            </h3>
            <div className="grid gap-3 md:grid-cols-3">
              {parsed.highlights.slice(0, 3).map((h, idx) => (
                <div key={idx} className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-3.5">
                  <div className="text-xs font-black text-violet-900">{h.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{h.desc}</p>
                </div>
              ))}
            </div>
            {parsed.tariffs.length > 0 ? (
              <div className="mt-4 divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-slate-50/40">
                {parsed.tariffs.map((row, idx) => (
                  <div
                    key={`${row.label}-${idx}`}
                    className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-3"
                  >
                    <div className="font-bold text-slate-800">{row.label}</div>
                    <div className="leading-relaxed text-slate-600">{row.value}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        {parsed.useCases.length > 0 || parsed.cautions.length > 0 ? (
          <section className="grid gap-4 md:grid-cols-2">
            {parsed.useCases.length > 0 ? (
              <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/40 p-5">
                <h3 className="flex items-center gap-2 text-sm font-black text-emerald-900">
                  <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />
                  <span>适用场景</span>
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-emerald-950/85">
                  {parsed.useCases.map((u, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                      <span>{u}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {parsed.cautions.length > 0 ? (
              <div className="rounded-3xl border border-rose-200/80 bg-rose-50/50 p-5">
                <h3 className="flex items-center gap-2 text-sm font-black text-rose-900">
                  <AlertTriangle className="h-4.5 w-4.5 text-rose-600" />
                  <span>eSIM 购前避坑提示</span>
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-rose-950/90">
                  {parsed.cautions.map((c, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />

        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim isCloud={false} />
      </div>
    );
  }

  // =========================================================================
  // 版型 4：碳黑橙光全球物联网 / 多国云号码专版
  // =========================================================================
  if (variant === "global_iot_carbon") {
    return (
      <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
        <section className="relative overflow-hidden rounded-3xl border border-orange-500/30 bg-gradient-to-br from-zinc-950 via-neutral-900 to-stone-900 p-6 text-white shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-orange-500/20 blur-3xl" />
          <div className="relative z-10 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-400/40 bg-orange-500/20 px-3 py-1 text-xs font-bold text-orange-200">
                {isCloud ? <Cloud className="h-3.5 w-3.5" /> : <Cpu className="h-3.5 w-3.5" />}
                <span>{parsed.badge}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-[11px] font-bold text-rose-200">
                <Flame className="h-3.5 w-3.5" />
                <span>{isCloud ? "云端接码 · 免插卡免 eSIM" : "纯流量上网 · 无手机号不可收码"}</span>
              </span>
            </div>

            <div className="space-y-2">
              <h2 className="text-balance text-2xl font-black tracking-tight text-white sm:text-3xl">
                {product.name.split(/\s*[|｜]\s*/)[0]?.trim() || product.name}
              </h2>
              {parsed.summary ? (
                <p className="max-w-3xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {parsed.summary}
                </p>
              ) : null}
            </div>

            {parsed.metrics.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {parsed.metrics.map((m, idx) => (
                  <div
                    key={`${m.label}-${idx}`}
                    className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5"
                  >
                    <div className="text-[11px] font-medium text-zinc-400">{m.label}</div>
                    <div className="mt-1 text-base font-black text-orange-300">{m.value}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-zinc-400">{m.sub}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <SkuGridBlock activeSkus={activeSkus} accent="orange" />

        {parsed.highlights.length > 0 ? (
          <section className="grid gap-3.5 md:grid-cols-3">
            {parsed.highlights.slice(0, 3).map((item, idx) => (
              <div key={idx} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                <span className="font-mono text-[10px] font-bold text-orange-600">MODULE 0{idx + 1}</span>
                <h4 className="mt-1.5 text-sm font-black text-zinc-900">{item.title}</h4>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600">{item.desc}</p>
              </div>
            ))}
          </section>
        ) : null}

        {parsed.tariffs.length > 0 ? (
          <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs sm:p-6">
            <h3 className="mb-3 flex items-center gap-2 text-base font-black text-zinc-900">
              <Globe className="h-4.5 w-4.5 text-orange-600" />
              <span>覆盖范围与使用规则明细</span>
            </h3>
            <div className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200/80 bg-zinc-50/50">
              {parsed.tariffs.map((row, idx) => (
                <div
                  key={`${row.label}-${idx}`}
                  className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-3"
                >
                  <div className="font-bold text-zinc-800">{row.label}</div>
                  <div className="leading-relaxed text-zinc-600">{row.value}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {parsed.useCases.length > 0 || parsed.cautions.length > 0 ? (
          <section className="grid gap-4 md:grid-cols-2">
            {parsed.useCases.length > 0 ? (
              <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/40 p-5">
                <h3 className="flex items-center gap-2 text-sm font-black text-emerald-900">
                  <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />
                  <span>适用边界</span>
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-emerald-950/85">
                  {parsed.useCases.map((u, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                      <span>{u}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {parsed.cautions.length > 0 ? (
              <div className="rounded-3xl border border-rose-200/80 bg-rose-50/50 p-5">
                <h3 className="flex items-center gap-2 text-sm font-black text-rose-900">
                  <AlertTriangle className="h-4.5 w-4.5 text-rose-600" />
                  <span>购前避坑提醒</span>
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-rose-950/90">
                  {parsed.cautions.map((c, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}

        <StructuredSimFaqSection faqs={faqs} />

        <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={isEsim} isCloud={isCloud} />
      </div>
    );
  }

  // =========================================================================
  // 版型 5：暖金票据券版（注册卡 / 成品接码卡 — 对标 Haha 经典票据质感）
  // =========================================================================
  return localizeReactNodeForEn(__jlIsEn, ((
    <div data-testid="structured-sim-product-details" data-layout-variant={variant} draggable={false} onDragStart={(e) => e.preventDefault()} className="mt-8 w-full space-y-6 select-text">
      <section className="relative overflow-hidden rounded-3xl border border-amber-200/80 bg-[#fdfbf7] p-5 text-slate-900 shadow-sm sm:p-7">
        <div className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 h-52 w-52 rounded-full bg-orange-400/10 blur-3xl" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-amber-300/80 pb-3.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-100/70 px-3 py-1 text-xs font-bold text-amber-900">
              <Ticket className="h-3.5 w-3.5 text-amber-700" />
              <span>{parsed.badge}</span>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs text-slate-500">
              <span className="hidden tracking-widest sm:inline">||| | |||| | |||</span>
              <span className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-sans text-[11px] font-bold text-orange-800">
                {resolvePhysicalShippingBadge(product.name, parsed.shipping, "实体卡")}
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

      {parsed.highlights.length > 0 ? (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-lg font-black text-slate-900">
              <Sparkles className="h-4.5 w-4.5 text-orange-500" />
              <span>三大核心权益券</span>
            </h3>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-800">
              CARD VOUCHERS
            </span>
          </div>
          <div className="grid gap-3.5 md:grid-cols-3">
            {parsed.highlights.slice(0, 3).map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className="relative overflow-hidden rounded-2xl border-2 border-dashed border-amber-300 bg-white p-4 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-800">权益 · 0{idx + 1}</span>
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    实测特性
                  </span>
                </div>
                <h4 className="mt-2.5 text-base font-black text-slate-900">{item.title}</h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <SkuGridBlock activeSkus={activeSkus} accent="amber" />

      {parsed.tariffs.length > 0 ? (
        <section className="overflow-hidden rounded-3xl border border-amber-200/80 bg-white p-5 shadow-xs sm:p-6">
          <h3 className="mb-3.5 flex items-center gap-2 text-base font-black text-slate-900">
            <CreditCard className="h-4.5 w-4.5 text-amber-700" />
            <span>资费、有效期与激活规则</span>
          </h3>
          <div className="divide-y divide-amber-100/80 rounded-2xl border border-amber-100 bg-amber-50/25">
            {parsed.tariffs.map((row, idx) => (
              <div
                key={`${row.label}-${idx}`}
                className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-3"
              >
                <div className="font-bold text-amber-950">{row.label}</div>
                <div className="leading-relaxed text-slate-700">{row.value}</div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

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

      <StructuredSimFaqSection faqs={faqs} />

      <ShippingAndSupportFooter shipping={parsed.shipping} shippingMode={shippingMode} isEsim={false} isCloud={false} />
    </div>
  )));
}
