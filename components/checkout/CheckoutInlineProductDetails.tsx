"use client";

import Link from "next/link";
import { useLocalizedStorefrontHref } from "@/hooks/use-localized-href";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  Headphones,
  HelpCircle,
  KeyRound,
  Plus,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import ChatGptRechargeMethodComparison from "@/components/products/ChatGptRechargeMethodComparison";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { GEMINI_RECHARGE_PRODUCT_IDS } from "@/components/checkout/checkout-helpers";
import { resolveClaudeManualVariant, type ClaudeManualVariant } from "@/lib/products/claude-manual-catalog.mjs";
import { resolvePublicDeliveryCopy } from "@/lib/products/delivery-and-stock";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

/**
 * 详情横幅主标题精炼器：顶部商品卡片已经完整展示了带 `|` 规格串的 SKU 全名，
 * 下方横幅仅提取纯净核心名称，避免重复刷屏和长标题折行出孤字。
 */
function formatDetailBannerHeading(rawName: string | null | undefined, fallback: string): string {
  const clean = String(rawName ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  const segments = clean.split(/\s*[|｜]\s*/).map((s) => s.trim()).filter(Boolean);
  if (segments.length >= 2) {
    const first = segments[0];
    if (first.length >= 6) return first;
    return `${first} · ${segments[1]}`;
  }
  return clean;
}

function parseAppleIdProfile(product: Product) {
  const combined = `${product.name ?? ""} ${product.description ?? ""} ${String(product.metadata?.short_description ?? "")}`;
  const isNoSecurity = /无密保|不带密保|不含密保/.test(combined);
  const isOldAccount = /老号|老账号|满年|高权重/.test(combined);
  const isNewAccount = !isOldAccount && /新号|养号/.test(combined);
  const baseName = formatDetailBannerHeading(product.name, "Apple ID 独享成品账号")
    .replace(/([A-Za-z])([\u4e00-\u9fa5])/g, "$1 $2")
    .replace(/([\u4e00-\u9fa5])(Apple\s*ID)/gi, "$1 Apple ID")
    .replace(/\s+/g, " ")
    .trim();

  const tierLabel = isOldAccount ? "高权重老号" : isNewAccount ? "稳定养号成品" : "独享成品号";
  const bannerTitle = baseName.includes("成品") ? baseName : `${baseName} · ${tierLabel}`;

  return {
    isNoSecurity,
    isOldAccount,
    isNewAccount,
    bannerTitle,
  };
}

export function GeminiIosOfficialDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const { locale } = useStorefrontLocale();
  const isEn = locale === "en";
  const lowerName = product.name.toLowerCase();
  const slug = String(product.metadata?.slug ?? product.slug ?? "").toLowerCase();

  const tierKey: "plus" | "pro" | "ultra_x5" | "ultra_x20" =
    lowerName.includes("x20") || slug.includes("ultra-x20")
      ? "ultra_x20"
      : lowerName.includes("x5") || slug.includes("ultra-x5")
        ? "ultra_x5"
        : lowerName.includes("plus") || slug.includes("gemini-plus")
          ? "plus"
          : "pro";

  const tiers = [
    {
      key: "plus" as const,
      slug: "gemini-plus-ios-official",
      name: "Gemini Plus",
      badge: isEn ? "Everyday Starter" : "轻享日常",
      quotaTag: isEn ? "Entry Official Tier" : "入门正价档",
      summary: isEn
        ? "Great for daily Q&A, writing polish, study assistance, and core multimodal workflows at an entry official price."
        : "适合高频日常问答、写作润色、学习辅助与基础多模态体验，高性价比入门正价订阅。",
      audience: isEn
        ? "Daily personal productivity & light-to-moderate users"
        : "个人日常办公与轻中度使用者",
    },
    {
      key: "pro" as const,
      slug: "gemini-pro-ios-official",
      name: "Gemini Pro",
      badge: isEn ? "Mainstream Pro" : "主力进阶",
      quotaTag: isEn ? "Most Popular" : "主力热选档",
      summary: isEn
        ? "Official mainstream Pro tier for long-context analysis, deep research, coding assistance, and everyday productivity."
        : "官方主力 Pro 订阅档位，适合长上下文阅读、深度研究、代码辅助与办公效率提升。",
      audience: isEn
        ? "Frequent office work, creators & developers"
        : "高频办公、内容创作与开发者",
    },
    {
      key: "ultra_x5" as const,
      slug: "gemini-ultra-x5-ios-official",
      name: "Gemini Ultra X5",
      badge: isEn ? "Flagship High-Quota" : "旗舰高配",
      quotaTag: isEn ? "5x Expanded Limits" : "高配大额度",
      summary: isEn
        ? "Expanded Ultra X5 tier providing substantially higher flagship model and multimodal quotas for sustained heavy workloads."
        : "高配 Ultra X5 档位，提供更高额度的旗舰模型与多模态能力，应对高强度任务更从容。",
      audience: isEn
        ? "Heavy AI power users & professional creators"
        : "重度 AI 生产力用户与专业创作者",
    },
    {
      key: "ultra_x20" as const,
      slug: "gemini-ultra-x20-ios-official",
      name: "Gemini Ultra X20",
      badge: isEn ? "Max Quota Flagship" : "顶配天花板",
      quotaTag: isEn ? "20x Top Tier" : "顶配超大额度",
      summary: isEn
        ? "Top-tier Ultra X20 plan built for all-day high-frequency coding, intensive scientific research, and multimodal reasoning."
        : "顶配 Ultra X20 超大额度档位，满足全天候高并发、重度科研与极高强度多模态推理需求。",
      audience: isEn
        ? "Core R&D teams, studios & intensive power users"
        : "核心研发、工作室与重度高频用户",
    },
  ];

  const activeTier = tiers.find((item) => item.key === tierKey) ?? tiers[1];
  const tutorialHref = isEn ? "/en/tutorials/fix-gmail-gemini-region" : "/tutorials?topic=gemini";

  const highlights = isEn
    ? [
        {
          icon: ShieldCheck,
          title: "Official iOS Billing Channel",
          text: "Activated through full-price Apple iOS official billing — no stolen cards or exploit regions for maximum stability.",
        },
        {
          icon: Target,
          title: "30-Day Full Warranty",
          text: "Covered by a 30-day warranty after activation. Non-user-fault subscription drops are refunded prorated or restored.",
        },
        {
          icon: Clock3,
          title: "Manual Fulfillment Within 48h",
          text: "Specialists fulfill orders in queue within 48 hours and update your order status once activation is live.",
        },
        {
          icon: KeyRound,
          title: "No Relay Portal · 1-on-1 Support",
          text: "No third-party self-redeem site. Support verifies your account details 1-on-1 after checkout to prevent errors.",
        },
        {
          icon: Sparkles,
          title: `Dedicated ${activeTier.name} Plan`,
          text: "Activated directly on your personal Google / Gemini account — never shared, with completely private chat history.",
        },
        {
          icon: Smartphone,
          title: "Works Across All Devices",
          text: "Once active on iOS official billing, sign in with the same Google account on Web, iOS, and Android seamlessly.",
        },
      ]
    : [
        {
          icon: ShieldCheck,
          title: "iOS 正价官方渠道",
          text: "走正规 Apple iOS 正价订阅渠道充值，非黑卡、非漏洞低价区，账号更稳、风控更低。",
        },
        {
          icon: Target,
          title: "30 天质保保障",
          text: "充值成功后提供 30 天质保，质保期内若出现非个人违规导致的掉订阅，按剩余天数退赔或补足。",
        },
        {
          icon: Clock3,
          title: "48 小时内人工发货",
          text: "人工专员按订单顺序排期处理，48 小时内完成充值发货并在订单页更新结果。",
        },
        {
          icon: KeyRound,
          title: "无兑换站 · 人工直办",
          text: "本商品无第三方自助兑换站，下单后由客服一对一核对并协助完成，避免自助操作填错资料。",
        },
        {
          icon: Sparkles,
          title: `${activeTier.name} 独立开通`,
          text: "直接开通至您个人 Google / Gemini 账号，非共享拼车号，对话记录与隐私完全独立。",
        },
        {
          icon: Smartphone,
          title: "全端同步通用",
          text: "iOS 正价渠道生效后，网页端、iOS、Android 登录同一 Google 账号即可同步享受对应权益。",
        },
      ];

  const rules: Array<{ label: string; text: string; highlight?: boolean }> = isEn
    ? [
        {
          label: "Selected Plan",
          text: `${activeTier.name} (Official iOS Billing Top-Up) — ${activeTier.summary}`,
        },
        {
          label: "Account Prerequisites (Critical)",
          text: "Your Google account must NEVER have redeemed a $0 / free-trial promo before, and must currently have NO active subscription (no overwrite / stacking onto existing plans or family groups).",
          highlight: true,
        },
        {
          label: "Delivery Method",
          text: "Manual 1-on-1 fulfillment (no third-party redeem portal). Processed in queue within 48 hours after payment.",
        },
        {
          label: "Warranty Policy",
          text: "Full 30-day warranty. Prorated refund or restoration for any billing-side subscription drop not caused by user violations.",
        },
        {
          label: "Device Compatibility",
          text: "Activated directly on your personal Google / Gemini account and synced across Web, iOS, and Android.",
        },
        {
          label: "Turnaround Notice",
          text: "This is a manual service (not instant auto-code). If you have urgent timing needs, please contact Live Support first to confirm the current queue.",
        },
      ]
    : [
        {
          label: "当前套餐",
          text: `${activeTier.name}（iOS 正价渠道订阅卡密充值）—— ${activeTier.summary}`,
        },
        {
          label: "账号前提（必看）",
          text: "要求目标 Google 账号从未充过 0 元购（首月免费/学生 0 元试用），且当前无任何生效订阅（不支持覆盖已有订阅或叠加续费，若在家庭组中请先退出）。",
          highlight: true,
        },
        {
          label: "发货方式",
          text: "人工发货（无第三方兑换站），下单后 48 小时内由人工专员按单顺序完成处理。",
        },
        {
          label: "质保政策",
          text: "30 天完整质保。质保期内如发生非个人违规导致的掉订阅，支持按剩余天数退赔或补齐。",
        },
        {
          label: "适用范围",
          text: "支持个人合规 Google / Gemini 账号独立开通；开通后网页端、iOS、Android 通用。",
        },
        {
          label: "拍前提醒",
          text: "本商品无自助兑换站、非秒到自动发卡；如有紧急使用需求，请先联系在线客服确认当前排单时长。",
        },
      ];

  const steps = isEn
    ? [
        {
          num: "1",
          title: "Verify Eligibility & Checkout",
          text: `Confirm your account has no prior $0 promo and no active plan, select ${activeTier.name}, complete checkout, and save your order number.`,
        },
        {
          num: "2",
          title: "Contact Live Support with Order ID",
          text: "Because there is no third-party portal, click Live Support after payment, send your order number, and confirm account details with our specialist.",
        },
        {
          num: "3",
          title: "Manual Fulfillment Within 48h",
          text: "Our specialist processes official iOS billing in order queue within 48 hours and updates your order status once activated.",
        },
        {
          num: "4",
          title: "Sign In & Verify Plan",
          text: `After receiving completion notice, sign back in to Gemini Web or App to confirm your ${activeTier.name} tier and validity.`,
        },
      ]
    : [
        {
          num: "1",
          title: "自查账号资格并下单",
          text: `确认账号未充过 0 元购且无生效订阅，核对所选套餐为 ${activeTier.name} 后完成支付并保存订单号。`,
        },
        {
          num: "2",
          title: "联系客服对接发货",
          text: "本商品没有第三方自助兑换站，支付后请点击页面「在线客服」出示订单号，按客服指引核对充值所需信息。",
        },
        {
          num: "3",
          title: "48 小时内人工完成充值",
          text: "人工专员通过 iOS 正价渠道按单排期完成订阅充值，处理完毕后及时通知并更新订单状态。",
        },
        {
          num: "4",
          title: "登录核验会员权益",
          text: `收到发货完成通知后，重新登录 Gemini 网页端或 App 核验 ${activeTier.name} 订阅状态与有效期。`,
        },
      ];

  const faqs = isEn
    ? [
        {
          q: "Can I order if my account previously used a $0 trial or already has an active plan?",
          a: "No. This channel requires an account that has never claimed a $0 / free-trial promo and currently has no active Gemini or Google One subscription. Existing subscriptions cannot be overwritten or stacked — please wait until expiry or use an eligible personal account.",
        },
        {
          q: "Why didn't I get an instant code or redeem website link after payment?",
          a: "This product is fulfilled manually 1-on-1 by our specialists via official iOS billing (no third-party relay portal). Simply open Live Support with your order number right after payment and we will complete it within 48 hours.",
        },
        {
          q: "What does the 30-day warranty cover?",
          a: "It covers any channel/billing-side subscription drop within 30 days of activation, with prorated refund or restoration. Account suspensions caused by sharing, abusive/high-risk proxies, or Google ToS violations are not covered.",
        },
        {
          q: "Once activated via iOS billing, can I use it on desktop web and Android?",
          a: "Yes. Subscription entitlements follow your Google account — once active, Web, iOS, and Android apps all sync automatically.",
        },
        {
          q: "Does this guarantee access to Antigravity or other Google tools?",
          a: "Access to Antigravity or other derived tools depends on your own Google account's region and risk status. This service guarantees activation of your selected Gemini subscription tier.",
        },
      ]
    : [
        {
          q: "账号以前充过 0 元购，或者当前还有有效会员，能买这个覆盖充值吗？",
          a: "不可以。本渠道要求账号从未充过 0 元购，且当前处于无有效订阅状态，不支持覆盖或叠加已有订阅。如原订阅未到期请先等彻底到期，或更换符合条件的个人 Google 账号下单。",
        },
        {
          q: "下单后没有自动弹出卡密或兑换站链接，是正常的吗？",
          a: "正常。本商品为 iOS 正价渠道人工 1 对 1 发货，不经过第三方自助兑换站。付款后直接点击页面「在线客服」发送订单号即可安排排单，承诺 48 小时内完成充值。",
        },
        {
          q: "30 天质保具体保什么？掉订阅怎么处理？",
          a: "激活后 30 天内如出现渠道侧原因导致的掉订阅，支持按剩余天数退赔或补齐。若因多人共享、频繁切换高风险节点或违规使用导致的 Google 账号封禁/受限，不在质保范围内。",
        },
        {
          q: "iOS 正价渠道开通后，电脑网页端和安卓手机能用吗？",
          a: "完全可以。会员权益绑定在您个人 Google 账号下，充值生效后登录 Gemini 网页端、iOS、Android 均可全端同步享受对应档位权益。",
        },
        {
          q: "开通后一定能用反重力（Antigravity）吗？",
          a: "能否使用 Antigravity 等衍生工具取决于您自身 Google 账号的风控与地区状态，本商品仅保证所选 Gemini 对应档位订阅正常生效。",
        },
      ];

  const notices = isEn
    ? [
        "Account eligibility: must NEVER have used a $0 promo and must currently have NO active subscription (no overwrite / no family-group stacking).",
        "Fulfilled manually via official iOS billing within 48 hours — there is no third-party self-redeem portal.",
        "30-day warranty covers billing-side drops only. Account restrictions or bans from sharing, high-risk IP hopping, or policy violations are excluded.",
        "Access to Antigravity or other Google ecosystem tools depends on your own Google account's region & risk standing; this item guarantees your Gemini tier.",
        "Once fulfillment begins or activation completes, digital subscriptions are non-refundable unless caused by product/channel failure. Contact Live Support immediately if you see any delay or anomaly.",
      ]
    : [
        "账号门槛：要求目标账号从未充过 0 元购，且当前无生效订阅（不可覆盖充值、不可在家庭组内叠加）。",
        "本商品为 iOS 正价渠道人工发货服务，承诺 48 小时内完成处理，无第三方自助兑换站。",
        "30 天质保覆盖渠道侧异常掉订阅；若因账号共享、频繁切换高风险节点、违规使用等个人原因导致 Google 账号受限或封禁，不在质保范围内。",
        "能否使用 Antigravity 等其他衍生工具取决于您自身 Google 账号的风控与地区状态，本商品仅保证所选 Gemini 对应档位订阅生效。",
        "虚拟订阅服务一旦开始充值或开通成功，非商品/渠道原因不支持无理由退换；如遇到账延迟或状态异常，请第一时间联系在线客服排查。",
      ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div data-testid="gemini-ios-official-details" className="mt-8 w-full space-y-5">
      {/* 拍前必读 · 账号资格自检（无0元购 · 不可覆盖） */}
      <section className="rounded-2xl border-2 border-amber-300/90 bg-gradient-to-br from-amber-50/85 via-orange-50/40 to-white p-5 shadow-xs">
        <div className="flex items-center gap-2 text-base font-extrabold text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
          {isEn
            ? "Must-Read · Account Eligibility Check Before Ordering"
            : "拍前必读 · 账号资格自检（未充过 0 元购 · 不可覆盖充值）"}
        </div>
        <p className="mt-1.5 text-xs font-semibold leading-5 text-rose-600 sm:text-sm">
          {isEn
            ? "Please verify your Google account meets the rules below before ordering — ineligible accounts cannot be overwritten:"
            : "下单前请务必先确认账号状态，不满足条件无法充值或覆盖："}
        </p>

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-200/90 bg-white/95 p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 sm:text-sm">
              <span className="font-black text-emerald-600">✔</span>
              <span>{isEn ? "Eligible Google Accounts" : "符合下单条件"}</span>
            </div>
            <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-600">
              <li>
                {isEn
                  ? "• Personal Google / Gemini account that has NEVER claimed a $0 / free-trial promo"
                  : "• 个人 Google / Gemini 账号，从未充过 0 元购（未领过首月 0 元 / 免费试用）"}
              </li>
              <li>
                {isEn
                  ? "• Currently has NO active subscription (free plan or fully expired) and not in a family group"
                  : "• 当前没有任何生效订阅（免费版或已彻底到期），且未加入家庭组"}
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-rose-200/90 bg-white/95 p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 sm:text-sm">
              <span className="font-black text-rose-600">✘</span>
              <span>{isEn ? "Not Supported (Do Not Order)" : "不可下单 / 不可覆盖充值"}</span>
            </div>
            <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-600">
              <li>
                {isEn
                  ? "• Accounts that previously used a $0 promo / trial recharge"
                  : "• 曾经充过 0 元购的账号无法使用本渠道充值"}
              </li>
              <li>
                {isEn
                  ? "• Accounts with an active Plus / Pro / Ultra subscription (cannot overwrite or stack)"
                  : "• 已有 Plus / Pro / Ultra 等有效订阅的账号不可覆盖充值或叠加续费"}
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 顶部主头图 */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-sm">
        <div className="bg-gradient-to-br from-slate-900 via-indigo-900 to-blue-800 px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-semibold">
              {isEn ? "Official iOS Billing" : "iOS 正价官方渠道"}
            </span>
            <span className="inline-flex rounded-full border border-emerald-300/45 bg-emerald-400/20 px-3 py-1 text-xs font-semibold text-emerald-50">
              {isEn ? "30-Day Warranty" : "30 天质保"}
            </span>
            <span className="inline-flex rounded-full border border-amber-300/45 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
              {isEn ? "Manual Delivery Within 48h" : "48 小时内人工发货"}
            </span>
            <span className="inline-flex rounded-full border border-sky-300/40 bg-sky-400/15 px-3 py-1 text-xs font-semibold text-sky-100">
              {isEn ? "No Relay Portal · 1-on-1 Support" : "无兑换站 · 客服协助"}
            </span>
          </div>
          <h2 className="mt-3.5 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {isEn
              ? `${activeTier.name} Official iOS Subscription Top-Up`
              : formatDetailBannerHeading(product.name, `${activeTier.name} 官方正价代充`)}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-100/90">
            {isEn ? (
              <>
                Activate <strong>{activeTier.name}</strong> directly on your personal Google account via official full-price Apple iOS billing.
                No third-party relay portal — fulfilled 1-on-1 by our specialist within <strong>48 hours</strong>, backed by a <strong>30-day warranty</strong>.
              </>
            ) : (
              <>
                通过正规 Apple iOS 正价渠道为您的个人 Google 账号开通 <strong>{activeTier.name}</strong> 订阅。
                全程不经过第三方自助兑换站，下单后由人工专员在 <strong>48 小时内</strong> 一对一完成充值发货，并享有 <strong>30 天完整质保</strong>。
              </>
            )}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-indigo-50"
            >
              <Headphones className="h-3.5 w-3.5 text-indigo-600" />
              {isEn ? "Contact Support After Checkout" : "下单后联系在线客服对接发货"}
              <ArrowRight className="h-3.5 w-3.5 text-indigo-600" />
            </button>
            <Link
              href={tutorialHref}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {isEn ? "Gemini Region & Access Guide" : "查看 Gemini 使用教程"}
            </Link>
          </div>
        </div>
      </section>

      {/* 核心优势 */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="bg-indigo-700 px-5 py-4 text-center text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-100">
            Official iOS Billing Highlights
          </div>
          <div className="mt-1 text-lg font-bold">
            {isEn
              ? "Official Billing Stability · 30-Day Full Warranty"
              : "正价渠道更稳定 · 30 天质保更安心"}
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-indigo-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 四档套餐对比 + 快捷切换 */}
      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
            <Sparkles className="h-5 w-5 text-indigo-700" />
            {isEn
              ? `Official iOS Plan Tiers (Selected: ${activeTier.name})`
              : `iOS 正价渠道全系档位对比（当前已选：${activeTier.name}）`}
          </h3>
          <span className="text-xs text-slate-500">
            {isEn ? "Click any other tier to switch" : "点击其他档位可直接切换查看"}
          </span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {tiers.map((tier) => {
            const isCurrent = tier.key === tierKey;
            const tierHref = `${isEn ? "/en" : ""}/products/${tier.slug}`;
            const cardBody = (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-950">{tier.name}</span>
                    <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200/80">
                      {tier.quotaTag}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                      isCurrent
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-200/80 text-slate-700"
                    )}
                  >
                    {isCurrent
                      ? isEn
                        ? `Selected · ${tier.badge}`
                        : `当前所选 · ${tier.badge}`
                      : tier.badge}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-600">{tier.summary}</p>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500">
                  <span>
                    {isEn ? "Best For: " : "推荐人群："}
                    {tier.audience}
                  </span>
                  {!isCurrent ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-indigo-600 group-hover:translate-x-0.5 transition-transform">
                      {isEn ? "View" : "查看"}
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  ) : null}
                </div>
              </>
            );

            if (isCurrent) {
              return (
                <div
                  key={tier.key}
                  className="rounded-xl border border-indigo-500 bg-indigo-50/70 p-4 ring-1 ring-indigo-300"
                >
                  {cardBody}
                </div>
              );
            }

            return (
              <Link
                key={tier.key}
                href={tierHref}
                className="group block rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 transition-all hover:border-indigo-300 hover:bg-indigo-50/35 hover:shadow-xs"
              >
                {cardBody}
              </Link>
            );
          })}
        </div>
      </section>

      {/* 商品说明与交付规则 */}
      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-indigo-700" />
          {isEn ? "Product Details & Delivery Rules" : "商品说明与交付规则"}
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map((item) => (
            <div
              key={item.label}
              className={cn(
                "rounded-xl border px-4 py-3 text-sm leading-6",
                item.highlight
                  ? "border-amber-300/90 bg-amber-50/75"
                  : "border-indigo-100 bg-indigo-50/30"
              )}
            >
              <span className={cn("font-semibold", item.highlight ? "text-amber-900" : "text-slate-950")}>
                {item.label}
                {isEn ? ": " : "："}
              </span>
              <span className={item.highlight ? "font-medium text-amber-950" : "text-slate-600"}>
                {item.text}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 人工发货流程 */}
      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-indigo-700" />
          {isEn
            ? "Order & Manual Fulfillment Process (No Relay Portal)"
            : "下单与人工发货流程（无兑换站）"}
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {steps.map((step) => (
            <div
              key={step.num}
              className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-700 text-xs font-bold text-white shadow-2xs">
                {step.num}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-950">{step.title}</div>
                <p className="mt-1 text-xs leading-5 text-slate-600 sm:text-sm sm:leading-6">
                  {step.text}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 常见问题 FAQ */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <HelpCircle className="h-5 w-5 text-indigo-600" />
          {isEn ? "Frequently Asked Questions (FAQ)" : "常见问题 FAQ"}
        </h3>
        <div className="mt-4 space-y-3">
          {faqs.map((item) => (
            <div
              key={item.q}
              className="rounded-xl border border-slate-100 bg-slate-50/75 p-4"
            >
              <div className="text-xs font-bold text-slate-900 sm:text-sm">Q: {item.q}</div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm sm:leading-6">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 售后与注意事项 */}
      <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-amber-800">
          <ShieldAlert className="h-5 w-5 text-amber-600" />
          {isEn ? "Warranty & Buyer Notice" : "售后质保与拍前须知"}
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {notices.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <GeminiGoogleTutorialFooter />
    </div>
  )));
}

export function GeminiPro3mWesubDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: (product as unknown as { delivery_type?: string | null }).delivery_type,
    deliveryMethod: product.deliveryMethod,
    metadata: product.metadata,
  });
  const isAutoDelivery = deliveryCopy.kind === "auto";
  const steps = [
    [
      "第一步：支付获取 CDK 并打开兑换站",
      <>
        {isAutoDelivery ? "下单支付后系统自动发放兑换 CDK，打开自助" : "下单支付后按订单指引获取人工交付的兑换 CDK，打开自助"}{" "}
        <a
          href="https://go.wesub.cc/"
          target="_blank"
          rel="noreferrer"
          className="font-bold text-indigo-700 underline underline-offset-4 hover:text-indigo-600"
        >
          兑换站
        </a>
        ，在右上角卡密处输入 CDK 并点击验证。
      </>,
    ],
    [
      "第二步：先看「新手必读」配置账号",
      "点击兑换站右上角「新手必读」，按图文说明完成账号设置后再提交，避免因配置遗漏导致失败。",
    ],
    [
      "第三步：填入账号信息并提交任务",
      "按「新手必读」教程设置好后，将您自己要订阅的 Gemini（Google）账号输入到「任务」中并点击提交任务。",
    ],
    [
      "第四步：历史任务监控等待完成",
      "提交后请耐心等待 3～8 分钟，系统全自动完成绑卡与订阅，订阅成功后会自动更新历史任务状态。",
    ],
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      {/* 顶部醒目红字风控与免责警示 */}
      <section className="rounded-2xl border-2 border-red-300 bg-red-50/85 p-5 shadow-xs">
        <div className="flex items-center gap-2 text-base font-bold text-red-700">
          <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
          拍前必读 · 谷歌风控与无质保重要提醒
        </div>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-red-700">
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>注意：现在谷歌风控严格，订阅随时可能掉落，能用多久随缘，不质保订阅，介意的请不要下单！</strong>
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>本服务仅帮您的谷歌账号开通 Google AI Pro 会员权限</strong>，能不能使用反重力（Antigravity）取决于您自己的谷歌账户本身。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>订阅成功的别去关闭支付资料，有概率掉订阅！</strong>
              开通成功后请保持现有 Google 支付资料正常开启，切勿自行删除或关闭付款资料。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>卡图形人机验证直接发售后，过不了其他异常问题请先参考教程：</strong>
              遇到卡图形人机验证请直接联系在线客服/提交工单走售后；
              <br />
              其他账号环境或地区异常可先查看{" "}
              <Link
                href={lh("/tutorials?topic=gemini")}
                className="font-bold text-red-800 underline underline-offset-4 hover:text-red-600"
              >
                站内 Gemini 使用与排查教程
              </Link>
              。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>订阅成功即服务完成：</strong>
              本平台仅提供认证与订阅服务，对后续谷歌官方活动变动与调整不做任何保证与担保。购买成功后请尽快使用！
            </span>
          </li>
        </ul>
      </section>

      {/* 主头图 + 订阅站直达 */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-700 px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold">
              {isAutoDelivery ? "自动发 CDK · 自助操作订阅" : "人工发 CDK · 按指引自助订阅"}
            </span>
            <span className="inline-flex rounded-full border border-emerald-300/45 bg-emerald-400/20 px-3 py-1 text-xs font-semibold text-emerald-50">
              个人账号独立订阅 · 非家庭组 · 含绑卡
            </span>
            <span className="inline-flex rounded-full border border-amber-300/45 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
              3～8 分钟完成订阅
            </span>
          </div>
          <h2 className="mt-3.5 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {formatDetailBannerHeading(product.name, "3个月 Gemini AI Pro 会员代订阅")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-sky-50/95">
            {isAutoDelivery
              ? "下单后自动发放 CDK，给自己名下的 Gemini 账号单独订阅 3 个月 Google AI Pro 会员（包含订阅绑卡，非家庭组），全程网站自助提交。"
              : "下单后按订单指引由专员人工交付 CDK，给自己名下的 Gemini 账号单独订阅 3 个月 Google AI Pro 会员（包含订阅绑卡，非家庭组），收到后即可在网站提交。"}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <a
              href="https://go.wesub.cc/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-sky-50"
            >
              前往兑换站
              <ExternalLink className="h-3.5 w-3.5 text-indigo-600" />
            </a>
            <Link
              href={lh("/tutorials?topic=gemini")}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              查看 Gemini 教程
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              遇到售后联系客服
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 操作流程 */}
      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-indigo-700" />
          操作流程（3～8 分钟自动订阅完成）
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-indigo-100 bg-indigo-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">{title}</div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 售后政策 */}
      <section className="rounded-2xl border border-orange-200/80 bg-orange-50/55 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <Clock3 className="h-5 w-5 text-orange-600" />
          售后政策与异常说明
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
            <span>
              <strong>订阅成功即服务完成：</strong>
              仅提供认证与订阅服务，后续因谷歌风控或官方活动政策变动导致的掉订阅不做担保，请购买后尽快使用。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
            <span>
              <strong>重要保号提醒：</strong>
              订阅成功的别去关闭支付资料，有概率掉订阅。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
            <span>
              <strong>卡图形人机验证处理方式：</strong>
              卡图形人机验证直接发售后（可联系在线客服或提交工单，<strong>24 小时内处理退款至本站余额</strong>）；
              <br />
              过不了其他异常问题请先参考{" "}
              <Link
                href={lh("/tutorials?topic=gemini")}
                className="font-semibold text-orange-700 underline underline-offset-4 hover:text-orange-600"
              >
                站内教程
              </Link>
              。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
            <span>
              <strong>温馨提示：</strong>
              发起售后都会认真处理，售后人员也需要休息，请耐心等待，24 小时内都会处理好。
            </span>
          </li>
        </ul>
      </section>
    </div>
  )));
}

export function AntigravityVerifyPassDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const { locale } = useStorefrontLocale();
  const isEn = locale === "en";

  const highlights = isEn
    ? [
        {
          icon: Headphones,
          title: "Manual 1-on-1 Verification",
          text: "Processed manually by our support team after payment. Contact support with your order number and verification screenshot.",
        },
        {
          icon: ShieldCheck,
          title: "Dual-Option Accounts Only",
          text: "Strictly for Antigravity / Google accounts showing BOTH QR code AND phone selfie (face) verification options.",
        },
        {
          icon: KeyRound,
          title: "Account + Password + 2FA/Backup",
          text: "Provide your Google email, password, and 2FA secret or backup codes to support so we can complete verification cleanly.",
        },
      ]
    : [
        {
          icon: Headphones,
          title: "人工 1 对 1 专人处理",
          text: "本商品已切换为人工发货服务。下单支付后联系在线客服提交订单号与验证页截图，由专人为您完成代过。",
        },
        {
          icon: ShieldCheck,
          title: "严审扫码 + 扫脸双选项",
          text: "仅支持验证页同时弹出「扫描二维码」与「使用您的手机自拍（扫脸）」两项的账号，避免盲拍踩坑。",
        },
        {
          icon: KeyRound,
          title: "仅需账密 + 2FA / 备用码",
          text: "核对截图符合双选项条件后，按客服指引提供 Google 账号、密码以及 2FA 密钥或备用码即可开始处理。",
        },
      ];

  const steps: Array<[string, React.ReactNode]> = isEn
    ? [
        [
          "Step 1: Verify Dual-Option Eligibility BEFORE Ordering (Mandatory)",
          "Log in to your Google / Antigravity account first and check the verification screen. BOTH \"Scan a QR code\" AND \"Take a selfie with your phone\" MUST appear together (see the example screenshot above). If only QR code appears without selfie/face verification, or if Google Cloud is suspended, do NOT order — blind orders are strictly non-refundable.",
        ],
        [
          "Step 2: Complete Payment & Contact Support (Manual Delivery)",
          <>
            After paying, click{" "}
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="font-bold text-indigo-700 underline underline-offset-4 hover:text-indigo-600"
            >
              Contact Online Support
            </button>{" "}
            and send your order number together with a screenshot of your dual-option verification screen.
          </>,
        ],
        [
          "Step 3: Submit Account Details as Guided",
          "Once support confirms your screenshot meets the dual-option requirement, provide your Google email, password, and 2FA key or backup codes for manual verification.",
        ],
        [
          "Step 4: Re-login After Completion (If Showing Free)",
          <>
            After support notifies you that verification is complete, re-login to Antigravity. If your account displays Free, visit{" "}
            <a
              href="https://myaccount.google.com/age-verification"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-indigo-700 underline underline-offset-4 hover:text-indigo-600"
            >
              Google Age Verification
            </a>{" "}
            to complete age verification.
          </>,
        ],
      ]
    : [
        [
          "第一步：拍前务必自查是否出现「扫码 + 扫脸」双选项（极重要）",
          "下单前请先登录您的 Google / Antigravity 账号，确认验证页面右侧同时出现「扫描二维码」和「使用您的手机自拍」两个选项（见上方标准示例图）。只有扫码没有扫脸的不要下单；若提示「云服务封禁」说明无法激活反重力，请直接换号切勿拍单。",
        ],
        [
          "第二步：下单支付并联系在线客服（人工发货）",
          <>
            本商品为人工发货服务，付款后请直接{" "}
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="font-bold text-indigo-700 underline underline-offset-4 hover:text-indigo-600"
            >
              联系在线客服
            </button>{" "}
            ，发送您的订单编号以及「同时含扫码与扫脸双选项」的验证页面截图。
          </>,
        ],
        [
          "第三步：按客服指引提供账密与 2FA / 备用码",
          "客服核对截图确认符合双选项条件后，按指引提供 Google 账号、密码以及 2FA 密钥或备用码，由专人为您完成人工代过。",
        ],
        [
          "第四步：代过完成后重新登录（如显示 Free 处理）",
          <>
            客服通知过验完成后重新登录反重力（Antigravity）即可正常进入；如果页面显示 Free，可直接前往{" "}
            <a
              href="https://myaccount.google.com/age-verification"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-indigo-700 underline underline-offset-4 hover:text-indigo-600"
            >
              Google 年龄验证
            </a>{" "}
            完成验证。
          </>,
        ],
      ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div data-testid="antigravity-verify-pass-details" className="mt-8 w-full space-y-5">
      {/* 顶部最高优先级红色警戒卡 + 双选项对比示例图 */}
      <section className="rounded-2xl border-2 border-red-300 bg-red-50/90 p-5 shadow-xs">
        <div className="flex items-center gap-2 text-base font-extrabold text-red-700">
          <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
          {isEn
            ? "MUST READ BEFORE ORDERING · Dual-Option (QR + Selfie) Required — Non-Refundable!"
            : "拍前必读 · 仅支持「扫码 + 扫脸」双选项账号（盲拍不符合不退！）"}
        </div>

        <div className="mt-3 rounded-xl border border-red-300/90 bg-white/95 p-3.5 text-sm leading-6 text-red-700 shadow-2xs">
          <p className="font-extrabold">
            {isEn
              ? "NOTICE: Your Google / Antigravity verification screen MUST display BOTH \"Scan a QR code\" AND \"Take a selfie with your phone\" (face verification) options at the same time!"
              : "注意！账号反重力验证需要满足「扫描二维码」和「使用您的手机自拍（扫脸）」两个选项同时出现才可以！"}
          </p>
          <p className="mt-1 font-extrabold text-red-800">
            {isEn
              ? "Do NOT order if only QR code appears without the selfie/face option. Blind orders that do not meet this dual-option requirement are strictly NON-REFUNDABLE!"
              : "只有扫码没有扫脸的不要下单，没看清盲拍、实际不符合双选项情况的 不退！！"}
          </p>
        </div>

        {/* 标准双选项验证示例图 */}
        <figure className="mt-4 overflow-hidden rounded-xl border border-red-200/90 bg-white shadow-xs">
          <a
            href="/assets/products/antigravity-dual-verify-example.jpg"
            target="_blank"
            rel="noreferrer"
            className="block bg-white p-2 sm:p-3"
          >
            <img
              src="/assets/products/antigravity-dual-verify-example.jpg"
              alt={
                isEn
                  ? "Eligible Google verification screen showing both Scan a QR code and Take a selfie with your phone options"
                  : "反重力验证双选项正确示例：同时出现扫描二维码与使用您的手机自拍"
              }
              className="mx-auto max-h-[340px] w-full rounded-lg object-contain"
              loading="lazy"
            />
          </a>
          <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-red-100 bg-emerald-50/80 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {isEn
                ? "Eligible Example: Both \"Scan a QR code\" AND \"Take a selfie with your phone\" appear together — safe to order."
                : "正确示例：右侧同时出现「扫描二维码」与「使用您的手机自拍」两项，才符合下单条件（点击可查看大图）"}
            </span>
          </figcaption>
        </figure>

        <ul className="mt-4 space-y-2 text-sm leading-6 text-red-700">
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>
                {isEn
                  ? "Verification bypass ONLY — does NOT include membership or model quota."
                  : "只过反重力手机扫码验证，不是帮你开通会员或权限！"}
              </strong>{" "}
              {isEn
                ? "This service only restores login access for accounts stuck on verification; available models depend on your account itself."
                : "本服务仅帮助卡在验证页的账号恢复可登录状态，登录后可用模型完全取决于账号本身。"}
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>
                {isEn ? "163 / QQ emails are NOT supported." : "163 / QQ 邮箱不支持！"}
              </strong>{" "}
              {isEn
                ? "Only standard overseas Gmail accounts that can log in to Google normally are supported."
                : "仅支持可正常登录 Google 的海外 Gmail 账号。"}
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>
                {isEn
                  ? "Accounts showing \"Cloud Service Suspended\" cannot be verified — do NOT order."
                  : "页面提示「云服务封禁」的账号无法激活反重力，请直接换号，切勿拍单！"}
              </strong>{" "}
              {isEn
                ? "All orders are non-refundable and non-exchangeable once placed if the account fails eligibility."
                : "下单后如因未看清条件/盲拍导致不符合双选项要求，一律不退不换。"}
            </span>
          </li>
        </ul>
      </section>

      {/* 主头图 + 人工服务快捷入口 */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="bg-gradient-to-br from-slate-900 via-indigo-900 to-blue-900 px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold">
              {isEn ? "Manual 1-on-1 Delivery" : "人工发货 · 专人处理"}
            </span>
            <span className="inline-flex rounded-full border border-rose-300/50 bg-rose-500/25 px-3 py-1 text-xs font-semibold text-rose-50">
              {isEn ? "QR + Selfie Dual-Option Only" : "仅限扫码 + 扫脸双选项"}
            </span>
            <span className="inline-flex rounded-full border border-amber-300/45 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
              {isEn ? "Antigravity Verification Only" : "只过反重力手机扫码验证"}
            </span>
          </div>
          <h2 className="mt-3.5 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {isEn
              ? "Antigravity Verification Bypass (Manual Service)"
              : formatDetailBannerHeading(product.name, "反重力 Antigravity 人工代过验证")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-sky-50/95">
            {isEn
              ? "Manual verification assistance for Google accounts stuck on Antigravity verification where BOTH QR code and selfie (face) options appear. Contact support after payment with your order number and verification screenshot."
              : "专为 Antigravity 登录阶段触发「扫码 + 扫脸双选项」验证的 Google 账号提供人工代过服务。下单付款后联系在线客服核对验证页截图并安排专人处理。"}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-sky-50"
            >
              <Headphones className="h-3.5 w-3.5 text-indigo-600" />
              {isEn ? "Contact Online Support" : "联系在线客服处理"}
            </button>
            <Link
              href={lh("/tools?tool=2fa")}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              {isEn ? "2FA Code Tool" : "站内 2FA 验证码工具"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-indigo-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">{item.title}</div>
                <p className="mt-1 text-xs leading-5 text-slate-500">{item.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 人工代过流程 */}
      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-indigo-700" />
          {isEn ? "Pre-Order Checklist & Manual Verification Steps" : "拍前核对与人工代过步骤"}
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text], idx) => (
            <div
              key={String(title)}
              className={cn(
                "rounded-xl border px-4 py-3",
                idx === 0 ? "border-red-200 bg-red-50/70" : "border-indigo-100 bg-indigo-50/30"
              )}
            >
              <div className={cn("text-sm font-semibold", idx === 0 ? "text-red-700" : "text-slate-950")}>
                {title}
              </div>
              <p className={cn("mt-1 text-sm leading-6", idx === 0 ? "font-medium text-red-600" : "text-slate-600")}>
                {text}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )));
}

export function GeminiGmailFixGuideDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const methods = [
    {
      badge: "方案一 · 最简单",
      title: "YouTube 客户端扫码过验法",
      desc: "利用手机端 YouTube 跳转触发官方确认页，适合首次卡二维码的场景，4 步快速解锁。",
    },
    {
      badge: "方案二 · 最常用",
      title: "Google Cloud Shell 终端唤出短信验证",
      desc: "通过谷歌云控制台终端命令唤出手机号短信验证入口，附控制台直达与图文参考链接。",
    },
    {
      badge: "方案三 · 成功率最高",
      title: "手机 Gmail App 挂载正常号接码法",
      desc: "借助无风控正常号在 Gmail App 内挂载受限账号，稳定弹出注册手机号短信验证页。",
    },
    {
      badge: "方案四 · 电脑端专用",
      title: "Chrome 扩展强制切回 6 位短信验证码",
      desc: "将强制扫码验证降级为熟悉的 6 位短信码（实测支持 +86），含避坑顺序与两套开源项目直链。",
    },
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      {/* 顶部醒目红字免责声明 */}
      <section className="rounded-2xl border-2 border-red-300 bg-red-50/85 p-5 shadow-xs">
        <div className="flex items-center gap-2 text-base font-bold text-red-700">
          <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
          拍前必读 · 重要免责声明（请务必逐字确认）
        </div>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-red-700">
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>本商品为纯文字教程，不提供人工协助或一对一答疑！</strong>
              可解决大部分 Gmail 谷歌邮箱无法使用 Gemini / 卡手机扫码验证的问题，为本人亲测多种方法后整理的最有效方案汇总。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>因人而异，不承诺 100% 有效：</strong>
              操作过程、账号风控历史、节点纯净度与网络环境等变量较多，无法保证对每一位买家都有效。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            <span>
              <strong>一经售出，不接受任何形式的退款，介意勿拍！</strong>
              请先查看下方 4 套方案方向与自查项，确认自己尚未尝试过再决定是否购买。
            </span>
          </li>
        </ul>
      </section>

      {/* 主头图介绍 */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="bg-gradient-to-br from-indigo-600 via-blue-600 to-sky-700 px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold">
              文字图文方案汇总 · 支付后秒发
            </span>
            <span className="inline-flex rounded-full border border-amber-300/45 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
              4 套亲测过验方案 · 附开源工具直链
            </span>
          </div>
          <h2 className="mt-3.5 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {formatDetailBannerHeading(product.name, "解决 Gmail 谷歌邮箱无法使用 Gemini")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-sky-50/95">
            专治谷歌号登录卡手机二维码验证（扫码无反应）、收不到短信验证码、无法正常进入 Gemini 等高频风控卡死问题。下单自动发送完整文字教程，支持一键复制。
          </p>
        </div>

        {/* 4 套方案预告（拍前对照是否已试过） */}
        <div className="p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            拍前对照：本教程包含以下 4 套实测方案（请确认未全部尝试过再下单）
          </div>
          <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
            {methods.map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-indigo-100 bg-indigo-50/35 p-4"
              >
                <span className="inline-flex rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                  {item.badge}
                </span>
                <div className="mt-2 text-sm font-bold text-slate-950">{item.title}</div>
                <p className="mt-1 text-xs leading-5 text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 改区参考与地区/设备环境自查 */}
      <section className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-amber-50/50 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <BookOpen className="h-5 w-5 text-orange-600" />
          拍前自查：改区方法参考教程 & 账号地区/设备环境自查
        </h3>
        <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
          <Link
            href={lh("/tutorials")}
            className="group flex flex-col justify-between rounded-xl border border-orange-200/70 bg-white/90 p-4 transition-all hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-sm"
          >
            <div>
              <div className="text-sm font-bold text-slate-900 group-hover:text-orange-700">
                改区方法参考教程
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                先确认您的 Google 账号归属地区是否在 Gemini 支持区域内（如美/日/新/英等），可前往站内教程中心查看改区与使用说明。
              </p>
            </div>
            <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-orange-600">
              查看站内教程
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>

          <Link
            href={lh("/tools?tool=ip-check")}
            className="group flex flex-col justify-between rounded-xl border border-orange-200/70 bg-white/90 p-4 transition-all hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-sm"
          >
            <div>
              <div className="text-sm font-bold text-slate-900 group-hover:text-orange-700">
                自查账号地区和设备环境
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                使用站内「跨境网络 & IP 风控自检」一键检测出口 IP 归属国、机房特征、浏览器时区与语言是否冲突，排除基础网络环境问题。
              </p>
            </div>
            <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-orange-600">
              立即免费自检
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        </div>
      </section>

      {/* 发货说明 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          发货与阅读说明
        </h3>
        <div className="mt-3 space-y-2 text-sm leading-6 text-slate-600">
          <p>1. 下单支付 ¥1.00 后系统自动秒发完整文字版教程（同步展示在订单详情页并发送至您的收货邮箱）。</p>
          <p>2. 订单详情页发货内容框支持右下角拖拽拉高与一键复制，方便边看边操作。</p>
          <p className="font-medium text-red-600">
            3. 再次提醒：本商品仅做方案汇总，不提供人工远程或答疑服务；操作中若有细节不理解，可直接把对应步骤发给 AI 辅助解决。
          </p>
        </div>
      </section>
    </div>
  )));
}

export function AppleIdCustomDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const highlights = [
    {
      icon: Sparkles,
      title: "一对一按需定制",
      text: "支持指定目标国家/地区（美/日/港/台/英/新等）与基础注册资料，纯手工独立注册，不复用任何历史账号。",
    },
    {
      icon: Clock3,
      title: "人工发货 · 24 小时内",
      text: "下单后请联系在线客服告知定制地区与需求，将在 24 小时内完成注册并交付完整账号资料。",
    },
    {
      icon: ShieldCheck,
      title: "质保首次登录",
      text: "质保首次登录可用；如遇登录异常或验证提示，请保留截图并联系在线客服协助处理。",
    },
    {
      icon: KeyRound,
      title: "建议 7 天后再改密",
      text: "交付完整密保答案与出生日期，支持自主改密改密保；为避免触发苹果风控，建议稳定使用 7 天后再修改。",
    },
    {
      icon: Smartphone,
      title: "仅限 App Store 登录",
      text: "仅限在桌面「App Store」商店内登录下载应用，严禁登录系统“设置 / iCloud / 查找我的 iPhone”。",
    },
    {
      icon: BookOpen,
      title: "配套图文教程",
      text: "站内附完整登录改密指南、验证失败排障与礼品卡风控解锁教程，新手也能轻松上手。",
    },
  ];

  const rules = [
    ["定制内容", `${product.name}，按您指定的国家/地区及基础要求人工注册的全新独享 Apple ID，附完整密保答案与出生日期。`],
    ["发货方式与时效", "人工发货，下单后 24 小时内交付。付款成功后请点击页面「在线客服」发送订单号及您的定制要求（如目标地区、偏好邮箱前缀等）。"],
    ["交付资料格式", "账号（邮箱） ---- 密码 ---- 3 组密保问题与答案 ---- 出生日期（全部资料仅交付您本人，100% 独享）。"],
    ["质保政策", "质保首次登录可用。收到账号后请第一时间在 App Store 测试首次登录；如遇首次登录异常、锁定或验证报错，请联系在线客服协助核实处理。"],
    [
      "改密与养号建议",
      <>
        支持登录{" "}
        <a
          href="https://appleid.apple.com/"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-sky-700 underline underline-offset-4 hover:text-sky-600"
        >
          Apple ID 官网
        </a>{" "}
        自主修改密码、密保及绑定信息。由于新环境立即修改敏感资料易触发苹果风控，强烈建议正常使用满 7 天后再修改密码与密保问题。
      </>,
    ],
    ["重要使用限制", "严禁在系统“设置 / iCloud / 查找我的 iPhone”中登录，以免触发设备锁或个人隐私同步风险；请勿用于违规用途或多人共享。"],
  ];

  const steps = [
    ["第一步：下单并联系客服提交定制要求", "完成支付后，点击右侧或左下角「在线客服」，发送您的订单号及定制需求（目标国家/地区、期望邮箱前缀等）。"],
    ["第二步：24 小时内人工注册并交付", "客服将在 24 小时内通过纯净海外环境为您手工注册全新独享 Apple ID，并通过订单交付或客服通道发送完整账号、密码、密保与生日。"],
    ["第三步：仅在 App Store 内完成首次登录", "打开手机桌面「App Store」→ 点击右上角头像 → 下拉退出原账号 → 输入新账号密码登录（遇到「Apple ID 安全」弹窗请选择「其他选项 → 不升级」）。"],
    [
      "第四步：稳定使用 7 天后再自主改密",
      <>
        正常下载使用海外 App 满 7 天后，再前往{" "}
        <a
          href="https://appleid.apple.com/"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-sky-700 underline underline-offset-4 hover:text-sky-600"
        >
          Apple ID 官网
        </a>{" "}
        修改密码、密保或开启双重认证，安全性更高、不易风控。
      </>,
    ],
  ];

  const notices = [
    "人工发货时效：定制服务为人工一对一注册，下单后 24 小时内交付；提交订单后请及时联系在线客服确认定制地区与细节。",
    "质保范围：质保首次登录。收到账号后请尽快在 App Store 核验，如遇异常请保留截图第一时间联系在线客服协助处理。",
    "切勿登录系统设置与 iCloud：严禁在手机“设置 / iCloud / 查找我的 iPhone”中登录，由此引发的锁机或隐私同步风险需自行承担。",
    "改密建议：为降低风控停用概率，账号密码、密保问题等强烈建议先稳定使用 7 天后再修改。",
  ];

  const tutorialLinks = [
    {
      href: "/tutorials?topic=apple-id&guide=usage",
      title: "Apple ID 使用与 7 天后改密指南",
      desc: "App Store 正确登录步骤、卡密格式解读及密保/改密完整图文教程",
    },
    {
      href: "/tutorials?topic=apple-id&guide=verify-failed",
      title: "Apple ID异常处理",
      desc: "遇到「验证失败」「发生未知错误」或双重认证弹窗时的快速排障方案",
    },
    {
      href: "/tutorials?topic=apple-id&guide=giftcard-purchase-failed",
      title: "礼品卡充值后订阅失败解决攻略",
      desc: "解决「你的购买无法完成 / Your Purchase Could Not Be Completed」风控限制",
    },
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="relative bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900 px-6 py-8 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold">
              专属定制 · 纯净手工注册
            </span>
            <span className="inline-flex rounded-full border border-amber-300/45 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
              人工发货 · 24 小时内交付
            </span>
            <span className="inline-flex rounded-full border border-emerald-300/40 bg-emerald-400/20 px-3 py-1 text-xs font-semibold text-emerald-50">
              质保首次登录 · 建议 7 天后改密
            </span>
          </div>
          <h2 className="mt-4 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {formatDetailBannerHeading(product.name, "Apple ID 专属人工定制服务")}
          </h2>
          <p className="mt-2 text-base font-semibold text-sky-100">
            按需指定地区 · 100% 独立全新注册 · 全套密保与生日资料
          </p>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-sky-50/90">
            为有专属地区、自定义前缀或高纯净度需求的用户打造。下单后由专人 24 小时内人工注册交付，质保首次登录，遇异常可随时联系在线客服协助处理。
          </p>
          <div className="mt-5">
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-sky-50"
            >
              下单后点此联系客服提交定制要求
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-indigo-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-amber-50/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
            <BookOpen className="h-5 w-5 text-orange-600" />
            Apple ID 配套图文教程（新手必看）
          </h3>
          <Link
            href={lh("/tutorials?topic=apple-id&guide=usage")}
            className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 hover:underline"
          >
            前往教程中心
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
          {tutorialLinks.map((tut) => (
            <Link
              key={tut.href}
              href={tut.href}
              className="group flex flex-col justify-between rounded-xl border border-orange-200/70 bg-white/90 p-3.5 transition-all hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-sm"
            >
              <div>
                <div className="text-sm font-bold text-slate-900 group-hover:text-orange-700">
                  {tut.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">{tut.desc}</p>
              </div>
              <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-orange-600">
                立即查看
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-indigo-700" />
          定制说明、交付时效与质保规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => {
            const isWarningRule = /限制|严禁|禁止|风险|警告|切勿/.test(`${label}${text}`);
            return (
              <div
                key={String(label)}
                className={cn(
                  "rounded-xl border px-4 py-3 text-sm leading-6",
                  isWarningRule
                    ? "border-red-200 bg-red-50/75"
                    : "border-indigo-100 bg-indigo-50/30"
                )}
              >
                <span className={cn("font-semibold", isWarningRule ? "text-red-700" : "text-slate-950")}>
                  {label}：
                </span>
                <span className={cn(isWarningRule ? "font-medium text-red-600" : "text-slate-600")}>
                  {text}
                </span>
              </div>
            );
          })}
          <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm font-medium leading-6 text-red-600">
            重要提醒：本商品为人工定制发货（24 小时内交付），质保首次登录；密码、密保问题等建议稳定使用 7 天后再修改。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-indigo-700" />
          定制与使用流程
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-indigo-100 bg-indigo-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">{title}</div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-red-200 bg-red-50/65 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-red-700">
          <ShieldAlert className="h-5 w-5 text-red-600" />
          售后与风控注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6">
          {notices.map((item) => {
            const isDanger = /切勿|严禁|禁止|锁机|风险/.test(item);
            return (
              <li key={item} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                <span className={isDanger ? "font-medium text-red-600" : "text-red-900/85"}>{item}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  )));
}

export function AppleIdDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const profile = parseAppleIdProfile(product);
  const { isNoSecurity, bannerTitle } = profile;
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: (product as unknown as { delivery_type?: string | null }).delivery_type,
    deliveryMethod: product.deliveryMethod,
    metadata: product.metadata,
  });
  const isAutoDelivery = deliveryCopy.kind === "auto";
  const isShadowrocket = /shadowrocket|小火箭/i.test(
    `${product.slug ?? ""} ${product.name ?? ""}`
  );

  const highlights = isShadowrocket
    ? [
        {
          icon: CheckCircle2,
          title: "已购正版小火箭",
          text: "美区账号已正版购入 Shadowrocket，登录 App Store「已购项目」即可免费下载，无需二次付款。",
        },
        {
          icon: ShieldCheck,
          title: "半年独享含密保",
          text: "一人一号独立交付，半年美区稳定号且未开 iCloud，附完整密保问题答案，归您长期独享。",
        },
        {
          icon: Smartphone,
          title: "仅限 App Store 登录",
          text: "强烈建议仅在 App Store 商店内登录下载，严禁登录系统“设置 / iCloud / 查找”，避免锁机。",
        },
        {
          icon: ShieldAlert,
          title: "仅售软件不含节点",
          text: "本商品仅提供已购正版 Shadowrocket 软件的成品 Apple ID，不包含任何代理节点或订阅服务。",
        },
        {
          icon: KeyRound,
          title: "建议 7 天后再改密",
          text: "附完整密保支持改密；为降低刚换设备触发苹果风控的概率，建议稳定使用 7 天后再修改密码与密保。",
        },
        {
          icon: Clock3,
          title: isAutoDelivery ? "自动秒发 · 质保首登" : "人工履约 · 质保首登",
          text: isAutoDelivery
            ? "支付后 24 小时全自动发货，质保首次登录可用；遇登录异常或验证提示可随时联系在线客服。"
            : "支付后按订单指引由专员人工处理交付，质保首次登录可用；遇登录异常或验证提示可随时联系在线客服。",
        },
      ]
    : [
        {
          icon: ShieldCheck,
          title: "独享成品账号",
          text: "一人一号独立交付，可长期稳定用于对应地区 App Store 应用与游戏下载。",
        },
        {
          icon: Clock3,
          title: "质保首次登录",
          text: "质保首次登录可用；如遇登录异常、验证提示等问题，可随时联系在线客服协助处理。",
        },
        {
          icon: KeyRound,
          title: "建议 7 天后再改密",
          text: isNoSecurity
            ? "无密保成品号支持自主改密与绑定个人安全信息；为降低风控锁定概率，建议稳定使用 7 天后再修改密码或开启双重认证。"
            : "带完整密保与生日信息支持改密；为降低风控锁定概率，建议稳定使用 7 天后再修改密码与密保。",
        },
        {
          icon: Smartphone,
          title: "仅限 App Store 登录",
          text: "强烈建议仅在 App Store 商店内登录下载，请勿登录系统“设置 / iCloud / 查找”。",
        },
        {
          icon: CheckCircle2,
          title: isAutoDelivery
            ? isNoSecurity
              ? "账号密码秒级发货"
              : "全套信息秒级发货"
            : isNoSecurity
              ? "账号密码人工交付"
              : "全套信息人工交付",
          text: isAutoDelivery
            ? isNoSecurity
              ? "支付后自动发放独享账号与密码（无密保可改密），支持全天候自助查询，到手即用。"
              : "支付后自动发放账号、密码、3 组密保答案与出生日期，支持全天候自助查询。"
            : isNoSecurity
              ? "支付后按订单指引人工交付独享账号与密码（无密保可改密），交付后可在订单页查看。"
              : "支付后按订单指引人工交付账号、密码、3 组密保答案与出生日期，交付后可在订单页查看。",
        },
        {
          icon: BookOpen,
          title: "配套图文教程",
          text: "站内提供完整登录改密指南、验证失败排查与礼品卡订阅风控解锁教程，新手零门槛上手。",
        },
      ];

  const rules = isShadowrocket
    ? [
        [
          "商品内容",
          `${product.name}，美区独享半年成品号，已正版购买 Shadowrocket（小火箭），未开 iCloud，附完整密保问题答案与生日信息。`,
        ],
        [
          "适用场景",
          "用于 iPhone / iPad 在美区 App Store「已购项目」直接免费下载与更新正版 Shadowrocket（小火箭），同时可正常下载其他美区免费海外 App。",
        ],
        [
          "下载防坑提示",
          "登录 App Store 后请点击右上角头像 → 进入「App / 已购项目」找到 Shadowrocket 点击云朵图标免费下载；若直接在搜索页看到 $2.99 价格切勿点付款，回到已购项目列表即可直接免费安装。",
        ],
        [
          "发货格式",
          "账号（邮箱） ---- 密码 ---- 密保问题与答案（3 组） ---- 出生日期（具体以订单卡密回执为准）。",
        ],
        [
          "质保政策",
          "质保首次登录可用且确保账号内已购正版 Shadowrocket。收到账号后请第一时间在 App Store 验证登录；如遇首次登录异常、停用或提示验证失败，请联系在线客服协助核实处理。",
        ],
        [
          "改密与安全建议",
          <>
            账号支持通过{" "}
            <a
              href="https://appleid.apple.com/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#0071E3] underline underline-offset-4 hover:text-[#005BBF]"
            >
              Apple ID 官网
            </a>{" "}
            修改密码、密保与绑定手机号。为避免刚切换新设备/新 IP 立即修改敏感资料触发苹果风控，强烈建议先正常登录使用 7 天后再修改密码与密保问题。
          </>,
        ],
        [
          "重要使用限制",
          "严禁在系统“设置 / iCloud / 查找我的 iPhone”中登录，以免触发设备锁或个人隐私同步风险；本商品仅售已购软件成品号，不包含任何节点或订阅服务，请勿多人共享或用于违规用途。",
        ],
      ]
    : [
        [
          "商品内容",
          isNoSecurity
            ? `${product.name}，独享成品账号（无密保可改密，到手即可在 App Store 登录下载）。`
            : `${product.name}，独享成品账号，附完整密保问题答案与生日信息。`,
        ],
        ["适用场景", "用于 App Store 下载对应国家/地区上架的海外 App、AI 应用（如 ChatGPT / Claude / TikTok）或游戏。"],
        [
          "发货格式",
          isNoSecurity
            ? "账号（邮箱） ---- 密码（无密保可改密，具体以订单卡密回执为准）。"
            : "账号（邮箱） ---- 密码 ---- 密保问题与答案（3 组） ---- 出生日期（具体以订单卡密回执为准）。",
        ],
        ["质保政策", "质保首次登录可用。收到账号后请先在 App Store 验证登录；如遇首次登录异常、停用或提示验证失败，请联系在线客服协助核实处理。"],
        [
          "改密与安全建议",
          <>
            账号支持通过{" "}
            <a
              href="https://appleid.apple.com/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#0071E3] underline underline-offset-4 hover:text-[#005BBF]"
            >
              Apple ID 官网
            </a>{" "}
            {isNoSecurity
              ? "自主修改密码、补充安全设置或绑定个人手机号。为避免刚拿到新环境立即修改敏感信息触发苹果风控，强烈建议先正常登录使用 7 天后再进行改密或开启双重认证。"
              : "修改密码、密保与绑定手机号。为避免刚拿到新环境立即修改敏感信息触发苹果风控，强烈建议先正常登录使用 7 天后再修改密码、密保等问题。"}
          </>,
        ],
        ["重要使用限制", "严禁在系统“设置 / iCloud / 查找我的 iPhone”中登录，以免触发设备锁或个人隐私同步风险；请勿用于违规用途或多人共享。"],
      ];

  const steps = isShadowrocket
    ? [
        [
          "第一步：下单获取完整卡密",
          isAutoDelivery
            ? "完成付款后系统自动发货，在订单详情页或收件邮箱中查看美区 Apple ID 账号、密码、3 组密保与生日信息。"
            : "完成付款后按订单指引等待专员人工交付，交付完成后在订单详情页或收件邮箱中查看美区 Apple ID 账号、密码、3 组密保与生日信息。",
        ],
        [
          "第二步：仅在 App Store 退出并登录",
          "打开手机桌面「App Store」→ 点击右上角头像 → 下拉到最底部点「退出登录」→ 输入新收到的美区账号与密码（切勿在系统设置 / iCloud 登录）。",
        ],
        [
          "第三步：跳过双重认证升级弹窗",
          "如弹出「Apple ID 安全」提示，请点击「其他选项」→「不升级」，避免强行绑定他人或异常手机号。",
        ],
        [
          "第四步：前往「已购项目」免费下载 Shadowrocket",
          "登录成功后点击右上角头像 → 进入「App / 已购项目」→ 找到「Shadowrocket」点击右侧云朵图标即可免费下载安装（下载完成后可直接退出并换回您自己的 Apple ID，已装小火箭正常使用）。",
        ],
        [
          "第五步：稳定使用 7 天后再改密码与密保",
          <>
            如需长期自持更新，建议稳定使用满 7 天后再访问{" "}
            <a
              href="https://appleid.apple.com/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#0071E3] underline underline-offset-4 hover:text-[#005BBF]"
            >
              Apple ID 官网
            </a>
            ，使用交付的密保问题与生日验证身份后，修改为您自己的密码与密保问题。
          </>,
        ],
      ]
    : [
        [
          "第一步：下单获取交付卡密",
          isNoSecurity
            ? "选择目标国家/地区 Apple ID 完成下单，在订单详情或收件邮箱中查看独享账号与密码信息。"
            : "选择目标国家/地区 Apple ID 完成下单，在订单详情或收件邮箱中查看账号、密码、密保与生日信息。",
        ],
        ["第二步：仅在 App Store 登录", "打开手机桌面「App Store」→ 点击右上角头像 → 下拉退出原账号 → 输入新账号与密码登录（切勿在系统设置/iCloud 登录）。"],
        ["第三步：跳过双重认证弹窗", "如弹出「Apple ID 安全」提示，请点击「其他选项」→「不升级」，避免强行绑定他人或异常手机号。"],
        ["第四步：正常下载应用并养号 7 天", "登录成功后即可直接搜索下载海外 App；建议保持当前设备稳定使用 7 天，让苹果信任当前设备环境。"],
        [
          isNoSecurity ? "第五步：7 天后自主改密与绑定" : "第五步：7 天后自主修改密码与密保",
          <>
            稳定使用满 7 天后，可访问{" "}
            <a
              href="https://appleid.apple.com/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#0071E3] underline underline-offset-4 hover:text-[#005BBF]"
            >
              Apple ID 官网
            </a>
            {isNoSecurity
              ? "，自主修改为您自己的密码、补充安全资料或开启双重认证。"
              : "，使用交付的密保问题与生日验证身份后，修改为您自己的密码、密保问题或开启双重认证。"}
          </>,
        ],
      ];

  const notices = isShadowrocket
    ? [
        "切勿登录系统设置与 iCloud：仅在 App Store 商店内登录下载应用；在系统设置登录 iCloud 导致的锁机或数据同步风险需自行承担。",
        "下载方式提醒：请从 App Store 右上角头像 →「App / 已购项目」中点云朵图标免费下载 Shadowrocket，切勿在搜索页看到价格时误点付费。",
        "不含代理节点：本商品仅出售已购正版 Shadowrocket 软件的独享美区 Apple ID，不包含任何网络节点或机场订阅。",
        "关于修改密码/密保：账号完全独享，但刚切换新设备/新 IP 立刻修改密码或密保极易触发苹果风控停用，建议稳定使用 7 天后再修改。",
        "质保范围：质保首次登录可用。首次登录如遇密码错误、账号锁定或异常验证，请保留截图并第一时间联系在线客服处理。",
      ]
    : [
        "质保范围：质保首次登录。首次登录如遇密码错误、账号锁定或异常验证，请保留截图并第一时间联系在线客服协助处理。",
        isNoSecurity
          ? "关于修改密码：本规格为无密保可改密成品号，账号完全独享；刚切换新设备/新 IP 立刻修改密码极易触发苹果自动风控，建议先正常使用 7 天后再改密。"
          : "关于修改密码/密保：账号完全独享，但刚切换新设备/新 IP 立刻修改密码或密保极易触发苹果自动风控，建议先正常使用 7 天后再修改。",
        "切勿登录系统设置与 iCloud：仅在 App Store 内登录下载应用；登录 iCloud 导致的锁机或数据同步风险需自行承担。",
        "登录弹窗处理：遇到“升级账号安全性”提示时请选择「其他选项 → 不升级」；若遇到“登录验证失败 / 发生未知错误”，请查看下方配套排障教程。",
        "更新老 App 提示：手机里原先用其他 ID 下载的 App 无法直接用新 ID 更新，卸载后使用当前 ID 重新下载即可。",
      ];

  const faqs = isShadowrocket
    ? [
        [
          "登录后在 App Store 搜索 Shadowrocket 还是显示 $2.99 怎么办？",
          "属于 App Store 缓存延迟的正常现象。请不要直接点价格购买，点击 App Store 右上角头像 → 进入「App / 已购项目」列表即可看到已购的 Shadowrocket，直接点云朵图标即可免费下载。",
        ],
        [
          "下载完小火箭后可以退出换回我自己的国区 Apple ID 吗？",
          "可以！只要是通过 App Store 登录并下载完成，就可以安全退出并切回您自己的 Apple ID，已安装的 Shadowrocket 可以长期正常使用；以后需要更新版本时，再临时登录本账号更新即可。",
        ],
        [
          "这个商品包含节点/梯子吗？",
          "不包含。本商品仅提供已经正版购买 Shadowrocket（小火箭）的美区独享 Apple ID 成品账号，不含任何代理节点或订阅服务。",
        ],
        [
          "拿到手可以立刻改密码和密保吗？能登录系统设置/iCloud 吗？",
          "账号归您独享支持改密，但苹果对新设备立即改密非常敏感，建议先正常使用 7 天后再前往 Apple ID 官网修改密码与密保；另外切记严禁登录系统「设置 / iCloud」，仅限 App Store 使用。",
        ],
      ]
    : [
        ["质保多久？遇到登录异常怎么办？", "本商品质保首次登录。拿到账号后请尽快在 App Store 测试首次登录，若出现无法登录、停用或异常报错，直接联系在线客服协助排查或处理。"],
        [
          isNoSecurity ? "无密保账号可以修改密码吗？" : "拿到手可以立刻改密码和密保吗？",
          isNoSecurity
            ? "可以！无密保规格归您独享且支持自主改密与绑定个人安全资料；但苹果对新设备立即变更密码非常敏感，强烈建议稳定使用 7 天后再前往 Apple ID 官网修改密码。"
            : "账号归您独享且支持改密/改密保，但苹果对新设备立即变更安全资料非常敏感，容易触发风控停用。强烈建议稳定使用 7 天后再前往 Apple ID 官网修改密码、密保问题。",
        ],
        ["可以登录系统设置里的 iCloud 吗？", "不可以！请务必只在 App Store 商店中登录，千万不要在手机“设置 → iCloud”中登录，防止引发激活锁或通讯录/相册混串。"],
        ["充值礼品卡后订阅提示“你的购买无法完成”怎么办？", "这属于苹果对新号/无绑卡礼品卡余额订阅的常见风控提示，余额不会丢失。可点击下方《礼品卡充值后订阅失败解决攻略》按步骤联系苹果客服一键解除限制。"],
      ];

  const tutorialLinks = [
    {
      href: "/tutorials?topic=apple-id&guide=usage",
      title: "Apple ID 使用与 7 天后改密指南",
      desc: "App Store 正确登录步骤、卡密格式解读及改密/安全设置完整图文教程",
    },
    {
      href: "/tutorials?topic=apple-id&guide=verify-failed",
      title: "Apple ID异常处理",
      desc: "遇到「验证失败」「发生未知错误」或双重认证弹窗时的快速排障方案",
    },
    {
      href: "/tutorials?topic=apple-id&guide=giftcard-purchase-failed",
      title: "礼品卡充值后订阅失败解决攻略",
      desc: "解决「你的购买无法完成 / Your Purchase Could Not Be Completed」风控限制",
    },
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      <section className="overflow-hidden rounded-2xl border border-sky-200 bg-white">
        <div className="relative bg-gradient-to-br from-sky-500 via-blue-600 to-blue-900 px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold">
              {isShadowrocket ? "美区 App Store · 已购正版小火箭" : "海外 App Store · 独享成品号"}
            </span>
            <span className="inline-flex rounded-full border border-emerald-300/40 bg-emerald-400/20 px-3 py-1 text-xs font-semibold text-emerald-50">
              {isShadowrocket ? "半年独享未开 iCloud · 质保首登" : "质保首次登录 · 客服协助"}
            </span>
            <span className="inline-flex rounded-full border border-amber-300/40 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
              {isNoSecurity ? "无密保可改密 · 建议 7 天后改密" : "建议 7 天后改密/密保"}
            </span>
          </div>
          <h2 className="mt-4 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {bannerTitle}
          </h2>
          <p className="mt-2 text-base font-semibold text-sky-100">
            {isShadowrocket
              ? `已正版购买 Shadowrocket（小火箭） · 含密保 · 仅限 App Store 下载 · ${isAutoDelivery ? "自动秒发" : "人工履约交付"}`
              : isNoSecurity
                ? `无密保支持自行改密 · 仅限 App Store 下载使用 · ${isAutoDelivery ? "自动秒发" : "人工履约交付"}`
                : `带完整密保与生日 · 仅限 App Store 下载使用 · ${isAutoDelivery ? "自动秒发" : "人工履约交付"}`}
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-sky-50/90">
            {isShadowrocket
              ? "专为下载正版 Shadowrocket（小火箭）打造的美区独享半年成品号。登录 App Store 后前往「已购项目」点击云朵即可免费下载，无需二次付费；质保首次登录，为保障账号长期稳定，建议正常使用 7 天后再修改密码与密保。"
              : isNoSecurity
                ? "专为海外 App Store 应用与游戏下载打造。本规格为无密保独享号，质保首次登录，遇异常可联系在线客服协助处理；为保障账号长期稳定，建议先正常使用 7 天后再修改密码或绑定个人资料。"
              : "专为海外 App Store 应用与游戏下载打造。质保首次登录，遇异常可联系在线客服协助处理；为保障账号长期稳定，建议先正常使用 7 天后再修改密码与密保问题。"}
          </p>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-[#0071E3]/15 bg-[#F2F8FF] p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-[#0071E3]" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 关联站内 Apple ID 配套教程 */}
      <section className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-amber-50/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
            <BookOpen className="h-5 w-5 text-orange-600" />
            Apple ID 配套图文教程（新手必看）
          </h3>
          <Link
            href={lh("/tutorials?topic=apple-id&guide=usage")}
            className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 hover:underline"
          >
            前往教程中心
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
          {tutorialLinks.map((tut) => (
            <Link
              key={tut.href}
              href={tut.href}
              className="group flex flex-col justify-between rounded-xl border border-orange-200/70 bg-white/90 p-3.5 transition-all hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-sm"
            >
              <div>
                <div className="text-sm font-bold text-slate-900 group-hover:text-orange-700">
                  {tut.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">{tut.desc}</p>
              </div>
              <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-orange-600">
                立即查看
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-[#0071E3]/20 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-[#0071E3]" />
          商品说明、质保与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => {
            const isWarningRule = /限制|严禁|禁止|风险|警告|切勿/.test(`${label}${text}`);
            return (
              <div
                key={String(label)}
                className={cn(
                  "rounded-xl border px-4 py-3 text-sm leading-6",
                  isWarningRule
                    ? "border-red-200 bg-red-50/75"
                    : "border-[#0071E3]/15 bg-[#F5F9FF]"
                )}
              >
                <span className={cn("font-semibold", isWarningRule ? "text-red-700" : "text-slate-950")}>
                  {label}：
                </span>
                <span className={cn(isWarningRule ? "font-medium text-red-600" : "text-slate-600")}>
                  {text}
                </span>
              </div>
            );
          })}
          <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm font-medium leading-6 text-red-600">
            重要提醒：质保首次登录；密码、密保问题等建议稳定使用 7 天后再修改。如遇异常，请第一时间联系在线客服协助处理。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#0071E3]/20 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-[#0071E3]" />
          {isShadowrocket ? "小火箭 Shadowrocket 正确下载与使用步骤" : "使用步骤"}
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-[#0071E3]/15 bg-[#F5F9FF] px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-red-200 bg-red-50/65 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-red-700">
          <ShieldAlert className="h-5 w-5 text-red-600" />
          售后与风控注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6">
          {notices.map((item) => {
            const isDanger = /切勿|严禁|禁止|锁机|风险/.test(item);
            return (
              <li key={item} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                <span className={isDanger ? "font-medium text-red-600" : "text-red-900/85"}>{item}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-2xl border border-[#0071E3]/20 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <HelpCircle className="h-5 w-5 text-[#0071E3]" />
          常见问题（FAQ）
        </h3>
        <div className="mt-4 space-y-3">
          {faqs.map(([question, answer]) => (
            <details
              key={question}
              className="rounded-xl border border-[#0071E3]/15 bg-[#F5F9FF] px-4 py-3"
            >
              <summary className="cursor-pointer text-sm font-semibold text-slate-950">
                {question}
              </summary>
              <p className="mt-2 text-sm leading-6 text-slate-600">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <div className="flex flex-col gap-3 rounded-2xl border border-[#0071E3]/20 bg-gradient-to-r from-[#F2F8FF] via-[#E8F3FF]/80 to-[#F2F8FF] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-bold text-slate-950">首次登录遇到异常或有地区选择疑问？</div>
          <p className="mt-1 text-xs text-slate-600">
            质保首次登录，遇到任何验证或异常提示请保留截图并联系在线客服协助处理。
          </p>
        </div>
        <button
          type="button"
          onClick={openPublicSupport}
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#005BBF] sm:text-sm"
        >
          联系在线客服
        </button>
      </div>
    </div>
  )));
}

export function GptPremadeAccountDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: (product as unknown as { delivery_type?: string | null }).delivery_type,
    deliveryMethod: product.deliveryMethod,
    metadata: product.metadata,
  });
  const isAutoDelivery = deliveryCopy.kind === "auto";
  const accountHighlights = [
    {
      icon: Sparkles,
      title: "Plus 尊享权益",
      desc: "包含 GPT-4o / GPT-4 / o1 全模型使用权，DALL-E 3 绘图、高级数据分析及联网搜索能力。",
    },
    {
      icon: ShieldCheck,
      title: "官方纯正成品号",
      desc: "质保 1 天（稳定批次部分已存活 20 天+），纯正一手海外家宽独享注册，发货即用。",
    },
    {
      icon: Zap,
      title: "独立独享交付",
      desc: "交付独享账号、密码以及配套邮箱，一人一号，可自行绑定手机号与修改密码。",
    },
    {
      icon: Clock3,
      title: isAutoDelivery ? "自动秒级发货" : "人工履约交付",
      desc: isAutoDelivery
        ? "支付确认后系统自动分配卡密账号并展示在订单页面，无需等待人工处理。"
        : "支付确认后由专员按订单指引人工处理并交付账号凭证，交付结果将同步展示在订单页面。",
    },
  ];

  const specs = [
    ["商品名称", product.name],
    ["账号规格", "ChatGPT Plus 官方订阅独享成品号（含配套邮箱及初始登录凭证）"],
    ["质保服务", "首发激活质保 24 小时（部分批次已稳定存活 20 天以上；正常使用不滥用 API 可长久续费）"],
    ["交付格式", "账号/邮箱 ---- 密码 ---- 2FA 动态密钥 ---- 辅助邮箱密码"],
    ["网络环境要求", "必须使用正规、纯净的海外节点（如美区、新加坡、日本等住宅或正规代理），切忌香港/大陆/频繁变动节点"],
    ["推荐配置", "配合指纹浏览器独立环境或无痕浏览器窗口使用，杜绝多账号共用同一浏览器缓存导致风控关联"],
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-6">
      {/* 1. 第一栏：产品介绍和特点 */}
      <section className="relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-teal-500/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100/80 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            官方独享 · 独立成品
          </span>
          <span className="text-xs font-semibold text-emerald-700">
            {deliveryCopy.badgeZh} · 质保 24 小时
          </span>
        </div>
        <h2 className="mt-3 text-balance text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          {formatDetailBannerHeading(product.name, "ChatGPT Plus 独享成品账号")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          已开通 ChatGPT Plus 会员服务，独享账号直接上手使用。纯手工家宽环境注册，无共享风险，支持修改密码与长期保号。
        </p>

        {/* 亮点卡片网格 */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {accountHighlights.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div key={idx} className="flex items-start gap-3 rounded-xl border border-white/80 bg-white/70 p-3.5 shadow-sm backdrop-blur-sm">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                  <div className="mt-0.5 text-xs leading-5 text-slate-500">{item.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. 第二栏：商品详细规格与交付标准 */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-bold text-slate-900">商品详细规格与交付标准</h3>
        <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 text-xs sm:text-sm">
          {specs.map(([label, value], i) => (
            <div key={i} className="flex flex-col gap-1 p-3.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="w-28 shrink-0 font-semibold text-slate-500">{label}</span>
              <span className="font-medium text-slate-800">{value}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 3. 第三栏：发货格式说明 */}
      <section className="rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50 via-teal-50/40 to-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2 text-emerald-800">
          <KeyRound className="h-5 w-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900">独享交付标准与发货格式说明</h3>
        </div>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">
          {isAutoDelivery
            ? "支付确认后系统自动发放卡密。标准发货内容包含 4 段关键信息（以四个横杠 ---- 分隔）："
            : "支付确认后由专员按订单指引人工交付凭证。标准发货内容包含 4 段关键信息（以四个横杠 ---- 分隔）："}
        </p>

        <div className="mt-3 overflow-x-auto rounded-xl border border-emerald-200 bg-white/95 p-3.5 font-mono text-xs text-slate-800 shadow-inner">
          <div className="text-slate-400">{"//"} 独享成品号标准交付格式</div>
          <div className="mt-1 font-semibold text-emerald-700">
            user_example@gmail.com ---- Passwd1234 ---- 3H5HRIM7SZHRFSJ22YMHO ---- EmailPasswd
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 sm:grid-cols-4">
            <div>① 账号/登录邮箱</div>
            <div>② 登录初始密码</div>
            <div>③ 2FA 动态安全密钥</div>
            <div>④ 辅助邮箱初始密码</div>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-3 text-xs text-emerald-800">
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            一人一号独立独享
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            支持修改密码与改绑 2FA
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            绝无二次销售或共享合租
          </span>
          <a
            href={lh("/tools?tool=2fa")}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 font-semibold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
          >
            打开本站 2FA 解码工具 →
          </a>
        </div>
      </section>

      {/* 4. 第四栏：质保服务 */}
      <section className="rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50 via-blue-50/40 to-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-sky-600" />
          <h3 className="text-base font-bold text-slate-900">24 小时首发包换服务承诺</h3>
        </div>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">
          本站所售成品号均为正规纯净一手注册，为您提供放心的售后质保保障：
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-sky-100 bg-white/90 p-3.5 shadow-2xs">
            <div className="text-xs font-bold text-sky-900">密码/账号异常包换</div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              收号 24 小时内首次登录若提示密码错误或邮箱不存在，联系客服即刻换新。
            </div>
          </div>
          <div className="rounded-xl border border-sky-100 bg-white/90 p-3.5 shadow-2xs">
            <div className="text-xs font-bold text-sky-900">2FA 验证码异常包换</div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              若提供的 2FA 密钥计算验证码无法通过系统校验，质保期内无条件更换新凭证。
            </div>
          </div>
          <div className="rounded-xl border border-sky-100 bg-white/90 p-3.5 shadow-2xs">
            <div className="text-xs font-bold text-sky-900">首次登录风控包换</div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              在合规海外网络环境下，若首登发现账号在交付前已被官方注销，补发全新账号。
            </div>
          </div>
        </div>
      </section>

      {/* 5. 第五栏：教程直达引导横幅 (简单清爽，查阅教程) */}
      <ChatGptGuideHeroBanner actionText="查阅教程" />

      {/* 6. 第六栏：注意事项 */}
      <section className="rounded-2xl border border-red-200/85 bg-red-50/55 p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-red-600" />
          <h3 className="text-base font-bold text-red-700">注意事项</h3>
        </div>
        <p className="mt-1 text-xs font-medium text-red-600 sm:text-sm">
          OpenAI 封号 99% 源于「黑名单节点 IP 污染」与「多账号同一浏览器指纹混用」，请严格遵守以下防封规范：
        </p>

        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-red-100 bg-white/95 p-3.5 text-xs sm:text-sm">
            <strong className="text-red-700">1. 节点纯净度是生命线：</strong>
            <span className="font-medium text-red-600">
              绝不使用公共免费节点或高风险共享数据中心节点。推荐美、日、新等合规优质住宅或正规独享节点，切忌短时间内在不同国家地区频繁跳跃漂移！
            </span>
          </div>
          <div className="rounded-xl border border-red-100 bg-white/95 p-3.5 text-xs sm:text-sm">
            <strong className="text-red-700">2. 指纹浏览器独立环境隔离：</strong>
            <span className="font-medium text-red-600">
              严禁在同一普通浏览器窗口下同时登录多个账号！推荐使用防关联指纹浏览器（如 AdsPower、Hubstudio）或 Chrome 独立 Profile 专属配置独立使用。
            </span>
          </div>
          <div className="rounded-xl border border-red-100 bg-white/95 p-3.5 text-xs sm:text-sm">
            <strong className="text-red-700">3. 新号前 24 小时平稳过渡：</strong>
            <span className="text-red-700/90">
              首次登录后建议先进行常规轻量提问（正常对话 2-3 轮），切忌刚拿到就立即挂载高并发批量自动化脚本或尝试极端敏感提问。
            </span>
          </div>
          <div className="rounded-xl border border-red-100 bg-white/95 p-3.5 text-xs sm:text-sm">
            <strong className="text-red-700">4. 遇抽检接码使用实体 SIM 卡：</strong>
            <span className="font-medium text-red-600">
              若遇到 OpenAI 官方抽检短信验证，切勿使用公共免费临时虚拟接码平台。可搭配本站真实海外实体 SIM 卡（如英国 giffgaff、新西兰 One NZ）0 月租高信誉接码。
            </span>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 pt-1">
              <a
                href="https://chatgpt.com/zh-Hans-CN/download/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-slate-800"
              >
                <Download className="h-3 w-3" />
                <span>官方客户端下载</span>
              </a>
              <Link
                href={lh("/products/sim-cards")}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-amber-600"
              >
                <Smartphone className="h-3 w-3" />
                <span>选购国际通讯卡接码</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 7. 第七栏：成品号常见疑问与售后速查 (FAQ) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-bold text-slate-900">成品号常见疑问与售后速查 (FAQ)</h3>
        <div className="mt-4 space-y-3 text-xs leading-6 text-slate-600 sm:text-sm">
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
            <div className="font-bold text-slate-900">Q: 账号是永久的吗？能改成我自己的邮箱吗？</div>
            <div className="mt-1 text-slate-600">
              交付的是独立独享账号与配套邮箱。OpenAI 官方目前不支持直接更改主登录邮箱，但您可以完全修改登录密码、绑定个人独享 2FA 密钥以及绑定您自己的手机号，实现 100% 独享安全控制权。
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
            <div className="font-bold text-slate-900">Q: 为什么有时打开页面提示 &quot;Access denied&quot; (403)？</div>
            <div className="mt-1 text-slate-600">
              这是 OpenAI 安全防护系统对您当前网络出口 IP 的临时拦截，与账号本身无关。请切换至纯净稳定的海外网络环境，或开启浏览器无痕窗口重新刷新即可正常访问。
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
            <div className="font-bold text-slate-900">Q: Plus 质保到期后，下个月还能继续充值续费吗？</div>
            <div className="mt-1 text-slate-600">
              完全可以！到期后可在本站选购「ChatGPT 会员充值」卡密或使用正规海外卡直接续费，所有历史会话、自定义 GPTs 及配置均完整保留。
            </div>
          </div>
        </div>
      </section>
    </div>
  )));
}

function ChatGptGuideHeroBanner({
  title = "需要 ChatGPT 详细图文操作与保号指引？",
  subtitle = "含首登验码、修改密码、2FA 密钥换绑、剔除陌生设备及全套防封养号核心指南",
  actionText = "查阅教程",
}: {
  title?: string;
  subtitle?: string;
  actionText?: string;
}) {
  const lh = useLocalizedStorefrontHref();
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-900 p-5 text-white shadow-md sm:p-6 border border-slate-800">
      <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-primary/20 blur-3xl pointer-events-none" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 border border-primary/30 text-primary">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-base font-bold text-white sm:text-lg">{title}</h4>
            <p className="mt-1 text-xs text-slate-300 sm:text-sm">{subtitle}</p>
          </div>
        </div>
        <Link
          href={lh("/tutorials?topic=chatgpt-guide")}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-primary/90 sm:text-sm"
        >
          <span>{actionText}</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

export function GptRechargeDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const steps = [
    {
      num: "1",
      title: "提取专属 CDK 卡密",
      desc: "下单完成后，在订单详情页面或您填写的接收邮箱中复制专属充值兑换卡密。",
    },
    {
      num: "2",
      title: "打开订单详情查看兑换指引",
      desc: "支付成功后前往「我的订单」获取卡密与对应自助兑换指引；如需协助请直接联系站内在线客服。",
    },
    {
      num: "3",
      title: "获取 Session 提交充值",
      desc: (
        <>
          网页端登录你的免费版 ChatGPT 账号后，打开{" "}
          <a
            href="https://chatgpt.com/api/auth/session"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-primary underline underline-offset-2 hover:opacity-85"
          >
            获取 Session
          </a>
          ，复制页面返回的全部 JSON（也可只复制 accessToken），粘贴到兑换站并确认提交。
        </>
      ),
    },
    {
      num: "4",
      title: "处理开通会员",
      desc: "系统全自动充值处理，一般 1-3 分钟内即刻生效，登录 Chat GPT 刷新即可点亮会员权益。",
    },
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      {/* 头部品牌横幅：服务亮点与商品说明与交付规则 */}
      <section className="relative overflow-hidden rounded-2xl border border-orange-200/90 bg-gradient-to-br from-orange-500/10 via-amber-500/5 to-orange-500/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-100/80 px-3 py-1 text-xs font-semibold text-orange-800">
            <Zap className="h-3.5 w-3.5 text-orange-600" />
            服务亮点 · 官方直充自动开通
          </span>
          <span className="text-xs font-semibold text-orange-700">商品说明与交付规则 · 极速兑换</span>
        </div>
        <h2 className="mt-3 text-balance text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          {formatDetailBannerHeading(product.name, "ChatGPT Plus 官方直充服务")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {product.description || "全自动卡密充值，支持个人免费号升级续费。正规官方渠道结算，畅享 GPT-4o / o1 全模型高速算力与高级数据分析。"}
        </p>
      </section>

      {/* 充值方式对比 */}
      <ChatGptRechargeMethodComparison />

      {/* 兑换流程 4 步（使用方法） */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">🧾 4 步极简自助充值兑换流程（使用方法）</h3>
            <p className="text-xs text-slate-500">直连自动兑换站，卡密验证后 1-3 分钟全自动开通</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {steps.map((st) => (
            <div key={st.num} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white shadow-2xs">
                {st.num}
              </span>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold text-slate-900 sm:text-sm">{st.title}</h4>
                <div className="mt-1 text-xs leading-5 text-slate-600">{st.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 下单前自检清单（适用场景） */}
      <section className="rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/60 via-orange-50/30 to-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-amber-600" />
          <h3 className="text-base font-bold text-slate-900">✅ 使用范围与适用场景（下单前请自检）</h3>
        </div>
        <p className="mt-1 text-xs text-rose-600 font-semibold sm:text-sm">
          不满足条件请不要提交，本商品不可覆盖已有订阅：
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-200/80 bg-white/95 p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 sm:text-sm">
              <span className="text-emerald-600 font-black">✔</span>
              <span>仅限免费版账号</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              当前必须是没有任何订阅的免费版 ChatGPT 账号，或卡付充值到期的账号（免费账号均可正常开通；iOS 全区充值可覆盖，卡付不可覆盖）。
            </p>
          </div>

          <div className="rounded-xl border border-rose-200/80 bg-white/95 p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 sm:text-sm">
              <span className="text-rose-600 font-black">✘</span>
              <span>不可覆盖已有订阅</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              账号当前已有 Go、Plus、Pro 或其他有效订阅，不能用本商品覆盖或升级。提交了也不会按覆盖处理。
            </p>
          </div>
        </div>
      </section>

      {/* 教程直达横幅 */}
      <ChatGptGuideHeroBanner
        title="需要账户保号与使用环境配置指导？"
        subtitle="查阅 ChatGPT 账号安全防封、海外节点选择、多设备登录与保号指南"
        actionText="查阅教程"
      />

      {/* 常见问题 FAQ */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-orange-500" />
          <h3 className="text-base font-bold text-slate-900">❓ 常见问题 FAQ</h3>
        </div>
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q1：怎么完成充值？</h4>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
              支付成功后前往「我的订单」查看卡密与最新兑换指引，按步骤验证 CDK 并提交 Session（获取方式：网页登录 ChatGPT 后访问{" "}
              <a
                href="https://chatgpt.com/api/auth/session"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-primary underline underline-offset-2 hover:opacity-85"
              >
                ChatGPT Session 获取页
              </a>
              ，复制返回的全部 JSON 或 accessToken）。如遇疑问请联系站内在线客服协助。
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q2：有账单可以查吗？</h4>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
              有。正规卡充，带官方账单。可在 GPT 官网下载：左下角头像 → 设置 → 账单 → 查看。
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q3：质保多久？掉订阅怎么处理？</h4>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
              充值成功后质保30日订阅。质保期内掉订阅，按剩余天数退赔。
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q4：充值未到账怎么办？</h4>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs leading-5 text-slate-600 sm:text-sm">
              <li>网页版刷新网页，查看右下角头像下方有没有出现相应权益</li>
              <li>在 Jianlian.shop 我的订单里查询充值订单卡密，到兑换站查询充值账号是否有误</li>
              <li>自查左下角头像 → 设置 → 账单 → 查看。有没有相对应的充值记录</li>
              <li>自查后没有请联系人工客服，协助查询</li>
            </ol>
          </div>
        </div>
      </section>

      {/* 售后与注意事项 */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-bold text-slate-900">售后与注意事项（售后保障与温馨提示）</h3>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-6 text-slate-600 sm:text-sm">
          <li>卡密为一次性官方兑换凭证，发货后请尽快前往兑换站完成充值。</li>
          <li>充值前请仔细核对兑换站输入的账号邮箱，避免误充至其他账号。</li>
          <li>如遇兑换站提示卡密异常或账号充值超时，请保留订单详情随时联系在线客服优先排查处理。</li>
        </ul>
      </section>
    </div>
  )));
}

export function GrokRechargeDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const highlights = [
    {
      icon: Zap,
      title: "自动充值，稳定到账",
      text: "下单后进入 Grok 充值地址自助兑换，系统自动完成 Grok Super 充值。",
    },
    {
      icon: Sparkles,
      title: "Grok Super 充值",
      text: "印度区 iOS Grok Super 充值 30 刀，支持安卓、iOS 和网页端使用。",
    },
    {
      icon: Smartphone,
      title: "安卓 / iOS 通用",
      text: "同一账号可在安卓、iOS、网页端登录查看 Super 状态。",
    },
    {
      icon: CheckCircle2,
      title: "卡密永久有效",
      text: "未使用卡密永久有效，不会过期；兑换成功后按 Grok Super 规则生效。",
    },
    {
      icon: RefreshCcw,
      title: "支持提前续费",
      text: "无需等会员到期，可提前续费，会覆盖剩余时间并继续累计。",
    },
    {
      icon: Target,
      title: "30 天保障",
      text: "质保 30 天不掉订阅，掉订阅按天退差价。",
    },
  ];

  const rules = [
    ["商品内容", `${product.name}，印度区 iOS 充值，安卓 / iOS 通用。`],
    [
      "充值地址",
      <RechargeLink key="grok-recharge-link" href="https://aikkcc.com/" />,
    ],
    ["发货模式", "购买后获得充值卡密，未使用卡密永久有效，不会过期。"],
    ["到账说明", "充值完成后通常会自动到账；如长时间未到账，请先核对账号信息，再联系在线客服处理。"],
  ];

  const steps = [
    ["第一步：下单购买", `选择 ${product.name} 商品并完成下单。`],
    [
      "第二步：打开充值页面",
      <>
        访问充值地址{" "}
        <RechargeLink href="https://aikkcc.com/" /> 进入 Grok 兑换页面。
      </>,
    ],
    ["第三步：自助兑换", "在兑换页面填写卡密和 Grok 账号充值信息，确认无误后提交。"],
    ["第四步：等待到账", "提交后系统自动完成充值，到 Grok 官网或 App 查看 Super 状态。"],
  ];

  const troubleshooting = [
    "如未到账，请先核对 Grok 账号信息是否填写正确。",
    "必要时退出账号后重新登录，再查看 Grok Super 状态。",
    "常见封号原因包括：批量注册的 3.5 账号、账号共享、频繁更换 IP、敏感问题、翻译敏感话术等，封号通常不是充值本身导致。",
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      <section className="rounded-2xl border border-sky-200 bg-sky-50/70 p-5">
        <div className="inline-flex rounded-full border border-sky-200 bg-white px-3 py-1 text-xs font-semibold text-sky-700">
          Grok Super | CDK 自动充值
        </div>
        <h2 className="mt-3 text-balance text-2xl font-bold text-slate-950">
          {formatDetailBannerHeading(product.name, "Grok Super 自动充值")}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600">
          面向已有账号的 Grok Super 自动充值服务。下单后在 Grok 充值页面自助兑换即可自动到账，支持安卓、iOS 和网页端使用。
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-sky-200 bg-white">
        <div className="bg-sky-700 px-5 py-4 text-center text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-sky-100">
            Service Highlights
          </div>
          <div className="mt-1 text-lg font-bold">自动充值，稳定到账</div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-sky-100 bg-sky-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-sky-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-sky-700" />
          商品说明与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3 text-sm leading-6"
            >
              <span className="font-semibold text-slate-950">{label}：</span>
              <span className="text-slate-600">{text}</span>
            </div>
          ))}
          <div className="rounded-xl bg-sky-50 px-4 py-3 text-sm font-medium leading-6 text-sky-800">
            温馨提示：充值成功后请及时登录账号查看 Grok Super 状态。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-sky-700" />
          使用方法
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          售后与注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {troubleshooting.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )));
}

function renderTextWithLinks(text: string) {
  const parts = text.split(/(https?:\/\/[^\s，。、）)]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-0.5 font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
      >
        {/wesub\.cc|86ai\.one|aikkcc\.com|dajuai\.us|ezapi\.site/i.test(part)
          ? "前往兑换站"
          : /age-verification/i.test(part)
            ? "Google 年龄验证"
            : /flowus\.cn/i.test(part)
              ? "查看图文教程"
              : "点击打开链接"}
        <ExternalLink className="h-3 w-3 shrink-0" />
      </a>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function GeminiCustomDetailSections({ detailText }: { detailText: string }) {
  const blocks = detailText
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <div className="space-y-4">
      {blocks.map((block, index) => {
        const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
        const firstLine = lines[0] ?? "";
        const headingMatch = firstLine.match(/^【(.+?)】$/);
        const heading = headingMatch ? headingMatch[1] : null;
        const bodyLines = heading ? lines.slice(1) : lines;
        const isHighlightBox = heading && /兑换|使用地址|教程/.test(heading);
        const isWarningBox = heading && /必读|须知|售后|注意/.test(heading);

        return (
          <section
            key={index}
            className={cn(
              "rounded-2xl border p-5",
              isHighlightBox
                ? "border-orange-200 bg-orange-50/60"
                : isWarningBox
                  ? "border-rose-200/80 bg-rose-50/40"
                  : "border-slate-200/90 bg-white"
            )}
          >
            {heading ? (
              <h3
                className={cn(
                  "mb-3 flex items-center gap-2 text-base font-bold",
                  isHighlightBox
                    ? "text-orange-900"
                    : isWarningBox
                      ? "text-rose-700"
                      : "text-slate-900"
                )}
              >
                {isHighlightBox ? (
                  <Zap className="h-4 w-4 text-primary" />
                ) : isWarningBox ? (
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
                )}
                {heading}
              </h3>
            ) : null}
            <div className="space-y-2 text-sm leading-7 text-slate-700">
              {bodyLines.map((line, lineIdx) => (
                <p key={lineIdx}>{renderTextWithLinks(line)}</p>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function GeminiGoogleTutorialFooter() {
  const { locale } = useStorefrontLocale();
  const isEn = locale === "en";
  return (
    <section className="mt-6 rounded-2xl border border-blue-200/90 bg-gradient-to-r from-blue-50/90 via-indigo-50/55 to-blue-50/90 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
            <BookOpen className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isEn
                ? "Need Google region switching, billing, or SMS verification help?"
                : "需要 Google 账号改区、绑卡或扫码降级短信教程？"}
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {isEn
                ? "Open our Google & Gemini Tutorial Center for step-by-step illustrated guides."
                : "点击前往站内 Google 使用教程中心查看完整图文指引。"}
            </p>
          </div>
        </div>
        <Link
          href={isEn ? "/en/tutorials/fix-gmail-gemini-region" : "/tutorials?topic=google-region"}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
        >
          <span>{isEn ? "View Google Guide" : "查看 Google 教程"}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </section>
  );
}

export function GeminiRechargeDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const isLegacyPixelTemplate = GEMINI_RECHARGE_PRODUCT_IDS.includes(product.id);
  const customDetail = (product.detail || "").trim();

  if (!isLegacyPixelTemplate && customDetail) {
    return (
      <div className="mt-8 w-full space-y-5">
        <GeminiCustomDetailSections detailText={customDetail} />
        <GeminiGoogleTutorialFooter />
      </div>
    );
  }

  const isYearAccount = product.id.includes("1y");
  const planLabel = isYearAccount
    ? "Google One Pro 一年高权重成品号"
    : "Google One Pro Pixel 开通";

  const highlights = [
    {
      icon: Zap,
      title: "自助激活",
      text: "下单后按商品交付信息进入激活网站，自助完成 Google One Pro 激活。",
    },
    {
      icon: Sparkles,
      title: planLabel,
      text: isYearAccount
        ? "适合需要一年期账号权益的用户，按成品号信息交付使用。"
        : "适合 Google One Pro / Gemini 相关权益使用，按 Pixel 开通规则处理。",
    },
    {
      icon: Smartphone,
      title: "多端使用",
      text: "激活后按 Google 账号规则在网页端、安卓和 iOS 端查看对应权益。",
    },
    {
      icon: CheckCircle2,
      title: "按库存发货",
      text: "库存以页面显示为准，库存为 0 或不确定时请先联系在线客服确认。",
    },
    {
      icon: RefreshCcw,
      title: "下单前核对",
      text: "购买前请确认商品类型、账号要求和使用地区，避免买错规格。",
    },
    {
      icon: Target,
      title: "售后核验",
      text: "收到交付信息后请第一时间检查，售后期按商品说明处理。",
    },
  ];

  const rules = [
    ["商品内容", `${product.name}，适用于 Gemini / Google One Pro 相关权益。`],
    [
      "激活网站",
      <RechargeLink key="gemini-recharge-link" href="https://aikkcc.com/" />,
    ],
    [
      "发货模式",
      isYearAccount
        ? "购买后按成品号信息交付，请收到后第一时间核验账号状态。"
        : "购买后按商品说明交付激活信息，请进入激活网站自助处理。",
    ],
    [
      "使用说明",
      "激活前请仔细核对 Google 账号、地区和商品规格；提交错误信息可能影响到账或使用。",
    ],
    [
      "售后说明",
      "数字权益/账号类商品属于一次性商品，非商品问题售出后不支持无理由退换。",
    ],
  ];

  const steps = [
    ["第一步：下单购买", `选择 ${product.name} 商品并完成下单。`],
    [
      "第二步：打开激活网站",
      <>
        访问激活网站{" "}
        <RechargeLink href="https://aikkcc.com/" /> 进入自助激活页面。
      </>,
    ],
    [
      "第三步：填写信息",
      "按页面提示填写交付信息、账号信息或卡密信息，提交前确认无误。",
    ],
    [
      "第四步：核验权益",
      "激活完成后登录对应 Google / Gemini 页面查看 Google One Pro 或 Gemini 权益状态。",
    ],
  ];

  const troubleshooting = [
    "如未生效，请先核对账号、地区和提交信息是否正确。",
    "必要时退出账号后重新登录，再查看 Google One Pro / Gemini 权益状态。",
    "账号异常、频繁更换 IP、地区不匹配、共享账号或违规使用导致的限制，通常不属于商品本身问题。",
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5">
        <div className="inline-flex rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-indigo-700">
          Gemini | Google One Pro 自助激活
        </div>
        <h2 className="mt-3 text-balance text-2xl font-bold text-slate-950">
          {formatDetailBannerHeading(product.name, "Gemini / Google One Pro 自助激活")}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600">
          面向 Gemini / Google One Pro 相关权益的自助激活商品。下单后根据交付信息进入激活网站处理，
          请在提交前仔细核对账号、地区和商品规格。
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="bg-indigo-700 px-5 py-4 text-center text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-100">
            Service Highlights
          </div>
          <div className="mt-1 text-lg font-bold">自助激活，按说明交付</div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-indigo-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-indigo-700" />
          商品说明与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-indigo-100 bg-indigo-50/30 px-4 py-3 text-sm leading-6"
            >
              <span className="font-semibold text-slate-950">{label}：</span>
              <span className="text-slate-600">{text}</span>
            </div>
          ))}
          <div className="rounded-xl bg-indigo-50 px-4 py-3 text-sm font-medium leading-6 text-indigo-800">
            温馨提示：激活完成后请及时登录账号查看 Gemini / Google One Pro 权益状态。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-indigo-700" />
          使用方法
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-indigo-100 bg-indigo-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          售后与注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {troubleshooting.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <GeminiGoogleTutorialFooter />
    </div>
  )));
}

export function ClaudeManualServiceDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const variant = resolveClaudeManualVariant(product);
  const isVerificationChannel =
    variant === "kyc_us" ||
    variant === "portal_us" ||
    variant === "cvp_us" ||
    variant === "kyc_kr" ||
    variant === "portal_kr";
  const showLargePaymentHint = variant === "cvp_us" || variant === "portal_us";

  const configMap: Record<
    ClaudeManualVariant,
    {
      badges: string[];
      subtitle: string;
      preOrderWarn: string;
      paymentHint?: { title: string; text: string };
      highlights: Array<{ icon: typeof ShieldCheck; title: string; text: string }>;
      steps: Array<[string, string]>;
      notices: string[];
    }
  > = {
    kyc_us: {
      badges: ["人工发货", "美国真人人脸", "预计 10–30 分钟", "秒封不收费"],
      subtitle:
        "人工一对一协助完成 Claude KYC 身份核验（美国渠道，真人人脸）。付费充值过或遇到 iOS 充值不到账的用户强烈建议选择美国渠道，可明显降低封号风险。",
      preOrderWarn:
        "本商品为全人工发货服务（非自动发码）。下单备注建议留 Telegram 用户名或微信方便对接；支付完成后请携带订单号联系在线客服或 TG 客服安排办理。验证当场秒封不收费。",
      highlights: [
        { icon: ShieldCheck, title: "美国真人人脸通道", text: "充过值或 iOS 充值不到账的账号首选美国渠道，稳定性更高、封号风险更低。" },
        { icon: Clock3, title: "预计 10–30 分钟", text: "支付完成后凭订单号对接在线客服或 TG 客服，按序一对一快速推进。" },
        { icon: Zap, title: "秒封不收费保障", text: "验证当场出现秒封情况不收费，流程透明省心。" },
      ],
      steps: [
        ["第一步：确认验证类型与账号状态", "请先确认当前需要办理的是普通 KYC（而非门户验证），且切勿提前自行选择国家。"],
        ["第二步：下单支付并留联系方式", "建议在订单备注中留下您的 Telegram 用户名或微信（请勿填写密码或证件信息）。"],
        ["第三步：凭订单号联系在线客服 / TG 客服", "支付完成后复制订单编号，联系在线客服或 TG 客服一对一安排美国真人人脸 KYC 办理。"],
        ["第四步：核验通过后保持环境稳定", "通过后请固定干净稳定的海外节点独享使用，避免频繁切区或共享账号。"],
      ],
      notices: [
        "本商品为人工发货服务，预计办理耗时 10–30 分钟；下单后请主动联系在线客服或 TG 客服处理。",
        "质保说明：美国渠道验证当场秒封不收费；后续因个人代理环境、共享或违规操作引发的风控不在质保范围。",
        "隐私安全红线：切勿在订单备注或工单中发送证件照片、账号密码、验证码或个人验证链接。",
      ],
    },
    portal_us: {
      badges: ["人工发货", "美国真人人脸", "预计 10–30 分钟", "秒封不收费"],
      subtitle:
        "人工一对一协助完成 Claude 门户验证（美国渠道，真人人脸）。针对门户核验项目复杂场景，可配合网易 UU 远程全程可视化操作，充过值 / iOS 充值不到账账号首选。",
      preOrderWarn:
        "本商品为全人工发货服务。请先确认账号确实触发的是「门户验证」；下单后请提前准备好网易 UU 远程，并携带订单号联系在线客服或 TG 客服预约办理。验证当场秒封不收费。",
      paymentHint: {
        title: "支付限额温馨提示（¥440 档位）",
        text: "游客单笔支付宝/微信限额为 ¥300。购买本商品请先注册登录账户后再选择支付宝/微信支付，或直接选择 USDT / 账户余额付款。",
      },
      highlights: [
        { icon: ShieldCheck, title: "美国真人人脸 · 门户专办", text: "针对充过值或 iOS 充值不到账的门户验证账号，采用高稳美国真人人脸渠道办理。" },
        { icon: Clock3, title: "预计 10–30 分钟", text: "可配合网易 UU 远程在您电脑前全程实时观看操作，验证完即断开连接。" },
        { icon: Zap, title: "秒封不收费保障", text: "验证当场出现秒封不收费，售后规则清晰透明。" },
      ],
      steps: [
        ["第一步：确认属于门户验证并准备工具", "从 Claude 官网核对确实为门户验证（Portal），并提前下载安装好「网易 UU 远程」。"],
        ["第二步：下单支付并留联系方式", "建议在订单备注填写 Telegram 用户名或微信方便排期（请勿填写密码或证件信息）。"],
        ["第三步：凭订单号联系在线客服 / TG 客服", "发送订单编号预约办理时段，按客服指引开启远程协助完成美国真人人脸核验。"],
        ["第四步：当场验收结果并断开远程", "在 Claude 官网确认验证通过后立即结束远程，保持纯净网络环境使用。"],
      ],
      notices: [
        "本商品为人工发货服务，预计办理耗时 10–30 分钟；下单后请主动联系在线客服或 TG 客服处理。",
        "质保说明：美国渠道验证当场秒封不收费；后续个人网络环境波动、共享或违规导致的封号不保。",
        "隐私安全红线：切勿在订单备注或工单中发送证件照片、账号密码、验证码或个人验证链接。",
      ],
    },
    cvp_us: {
      badges: ["人工发货", "美国真人人脸", "CVP 专项核验", "预计 10–30 分钟"],
      subtitle:
        "人工一对一协助完成 Claude CVP 专项核验（美国渠道，真人人脸）。收到官方 CVP 通知后，请先核对通知中的资质要求、适用地区与截止日期，再联系客服确认排期后下单。",
      preOrderWarn:
        "本商品为高客单人工专项服务，拍前请务必先核对官方 CVP 通知中的资质要求、适用地区与截止日期。下单后请立即携带订单号联系在线客服或 TG 客服一对一排单处理；验证当场秒封不收费。",
      paymentHint: {
        title: "大额支付指引（¥1300 档位 · 防撞风控限额）",
        text: "为保障交易安全，全站支付宝/微信通道对游客及新注册/普通账号设有单笔限额。本商品 ¥1300 建议优先使用「USDT」或「账户余额」直接付款；如需使用支付宝/微信，请注册登录后联系在线客服开通大额白名单。",
      },
      highlights: [
        { icon: ShieldCheck, title: "CVP 美国真人人脸专项", text: "面向高难度 CVP 核验通知，专属人工一对一沟通核对材料与地区条件。" },
        { icon: Clock3, title: "预计 10–30 分钟", text: "条件确认就绪后按排期快速推进，全程进度透明可查。" },
        { icon: Zap, title: "秒封不收费保障", text: "验证当场出现秒封情况不收费，减少大额下单顾虑。" },
      ],
      steps: [
        ["第一步：核对官方 CVP 通知要求", "先自行核对收到的官方通知资质要求、适用地区与截止时间，切勿将原始通知上传至商城。"],
        ["第二步：选择大额支付方式下单", "优先选择 USDT 或账户余额支付；如用支付宝/微信请先注册并联系客服开通白名单。"],
        ["第三步：凭订单号联系在线客服 / TG 客服", "订单备注可留 Telegram 用户名或微信，支付后发送订单编号对接一对一办理。"],
        ["第四步：官网核验结果与稳态使用", "在 Claude 官网确认核验状态通过后，请固定纯净海外网络独享使用。"],
      ],
      notices: [
        "本商品为人工发货服务，预计办理耗时 10–30 分钟；下单后请务必联系在线客服或 TG 客服对接。",
        "质保说明：美国渠道验证当场秒封不收费；后续因账号历史违规或个人代理环境引发的封禁不在质保范围。",
        "隐私安全红线：切勿在订单备注或工单中发送身份证件、资质文件、原始通知、账号密码或验证码。",
      ],
    },
    kyc_kr: {
      badges: ["人工发货", "韩国高性价比渠道", "预计 1–3 分钟", "5 分钟内秒封可退"],
      subtitle:
        "人工一对一协助完成 Claude 普通 KYC 身份核验（韩国渠道）。流程快捷、性价比高，适合尚未在验证页面提前选择国家且非门户验证的账号。",
      preOrderWarn:
        "重要前提：下单前请确认您的账号「尚未在 KYC 界面提前选择国家」，且验证类型为「普通 KYC（非门户验证）」。已选过国家的账号无法通过。支付后请携带订单号联系在线客服或 TG 客服办理。",
      highlights: [
        { icon: Zap, title: "预计 1–3 分钟极速处理", text: "韩国渠道响应快、流程精简，适合急需完成普通 KYC 的账号。" },
        { icon: Target, title: "严守未选国家前提", text: "办理前切勿自行点击选国家；确认为普通 KYC 而非门户验证后再下单。" },
        { icon: ShieldCheck, title: "5 分钟内秒封可退", text: "通过后 5 分钟内发生秒封可申请退款，后续封号无任何质保。" },
      ],
      steps: [
        ["第一步：核对账号未选国家且非门户", "进入 Claude 官方验证提示确认是普通 KYC（非门户），且绝对不要提前自行选择国家。"],
        ["第二步：下单支付并留联系方式", "建议在订单备注中留下您的 Telegram 用户名或微信（勿填密码或证件信息）。"],
        ["第三步：凭订单号联系在线客服 / TG 客服", "支付后复制订单编号联系客服，按指引完成韩国渠道 KYC 验证（约 1–3 分钟）。"],
        ["第四步：核验结果并注意质保时间窗", "验证通过后请立即查看账号状态，5 分钟内秒封请第一时间带单号联系客服处理。"],
      ],
      notices: [
        "本商品为人工发货服务，下单后请主动联系在线客服或 TG 客服安排办理。",
        "若您此前已经在 KYC 页面自行选择了国家，或实际为门户验证，将无法通过韩国 KYC 渠道办理。",
        "质保说明：仅保障「5 分钟内秒封可退」，超过 5 分钟后的后续封号无任何质保。",
        "隐私安全红线：切勿在订单备注或工单中发送证件照片、账号密码、验证码或个人验证链接。",
      ],
    },
    portal_kr: {
      badges: ["人工发货", "韩国门户渠道", "预计约 10 分钟", "过完秒封可退"],
      subtitle:
        "人工一对一协助完成 Claude 门户验证（韩国渠道）。需要配合「网易 UU 远程」全程可视化操作，预计约 10 分钟完成。",
      preOrderWarn:
        "重要前提：下单前请确认当前账号确实为「门户验证（非普通 KYC）」，并在电脑端提前下载安装「网易 UU 远程」。支付后请携带订单号联系在线客服或 TG 客服预约对接。",
      highlights: [
        { icon: Clock3, title: "预计约 10 分钟办理", text: "确认属于门户验证后按序排单，通常约 10 分钟即可完成人工核验。" },
        { icon: ShieldCheck, title: "网易 UU 远程全程可视", text: "在您本机屏幕实时操作，看得见每一步，核验完成立即断开远程。" },
        { icon: Zap, title: "过完秒封可退保障", text: "完成验证当场发生秒封可退，后续使用期间封号无任何质保。" },
      ],
      steps: [
        ["第一步：确认属于门户验证并装好工具", "从 Claude 官网核对确为门户验证，并在电脑端提前下载安装与登录「网易 UU 远程」。"],
        ["第二步：下单支付并留联系方式", "建议在订单备注填写 Telegram 用户名或微信方便快速对接（勿填密码或证件信息）。"],
        ["第三步：凭订单号联系在线客服 / TG 客服", "发送订单编号预约时段，按指引配合完成韩国渠道门户验证。"],
        ["第四步：当场验收并断开远程连接", "确认通过后立即结束远程；若过完当场秒封请立即联系客服处理。"],
      ],
      notices: [
        "本商品为人工发货服务，下单后请主动联系在线客服或 TG 客服预约办理。",
        "请确保提前安装好网易 UU 远程与稳定海外网络环境，避免影响对接效率。",
        "质保说明：仅保障「过完秒封可退」，后续日常使用导致的封号无任何质保。",
        "隐私安全红线：切勿在订单备注或工单中发送证件照片、账号密码、验证码或个人验证链接。",
      ],
    },
    kyc: {
      badges: ["人工专属代过", "一对一客服对接", "下单前请先联系客服"],
      subtitle:
        "人工专属协助完成 Claude KYC 身份验证。下单前请先联系在线客服确认账号状态与当日名额；支付成功后凭订单号联系客服安排办理。",
      preOrderWarn:
        "下单前请务必先联系在线客服确认账号状态与排期；下单支付后请立即携带订单号联系在线客服，由客服一对一安排人工办理。",
      highlights: [
        { icon: ShieldCheck, title: "人工一对一办理", text: "全程专属客服跟进对接，确认账号可用与条件达标后再安排验证。" },
        { icon: Zap, title: "流程透明省心", text: "按客服指引一步步配合完成，省去自行摸索反复触发风控的麻烦。" },
        { icon: Clock3, title: "凭订单号极速排单", text: "支付完成后在订单成功页一键联系客服发送订单号，按序优先处理。" },
      ],
      steps: [
        ["第一步：下单前先联系客服确认", "点击页面「联系在线客服」，向客服说明您的账号情况，确认当前支持办理及排期后再下单。"],
        ["第二步：完成支付并复制订单号", "提交订单并完成支付后，在支付成功页复制您的订单编号。"],
        ["第三步：发送订单号对接客服", "将订单编号发给在线客服，客服会一对一指导您配合完成 Claude KYC 验证。"],
        ["第四步：核验结果并保持环境稳定", "验证通过后请保持纯净稳定的海外节点使用，切勿频繁切换地区或共享账号。"],
      ],
      notices: [
        "本商品为人工发货服务，支付成功后请务必主动联系在线客服安排处理。",
        "请确保后续登录与使用环境稳定干净，避免因个人代理节点污染或违规触发 Claude 二次风控。",
        "服务启动前若因条件不符无法办理可联系客服协商；验证通过即视为服务完成。",
      ],
    },
    portal_uu: {
      badges: ["UU 远程一对一完成", "全程可视化操作", "下单前请先联系客服"],
      subtitle:
        "由专业人员通过 UU 远程控制一对一协助您完成 Claude 门户验证。您可在自己电脑前全程实时观看，安全透明；下单前请先联系客服预约远程时段。",
      preOrderWarn:
        "下单前请先联系在线客服确认支持情况与远程时段；下单后请提前安装 UU 远程，并携带订单号联系在线客服开始对接。",
      highlights: [
        { icon: ShieldCheck, title: "UU 远程安全可控", text: "全程在您本机屏幕实时操作，看得见每一步，验证完立即断开远程。" },
        { icon: Zap, title: "专解门户验证难题", text: "针对 Claude 门户验证复杂环节提供专业人工实操协助，少走弯路。" },
        { icon: Clock3, title: "灵活预约排期", text: "支付成功后携带订单号联系在线客服，协商双方方便的远程时间。" },
      ],
      steps: [
        ["第一步：拍前联系客服确认排期", "点击「联系在线客服」确认您的账号及设备环境符合条件，并了解当日远程排期。"],
        ["第二步：下单支付并准备 UU 远程", "完成付款后在电脑端提前下载安装并登录好「UU 远程」。"],
        ["第三步：发订单号预约远程协助", "将订单编号发给在线客服，按约定时间提供 UU 远程连接码开始协助。"],
        ["第四步：当场验收完成并断开连接", "现场确认 Claude 门户验证通过后即结束远程连接，服务完成。"],
      ],
      notices: [
        "本商品为人工远程交付服务，下单支付后请主动联系在线客服预约远程时间。",
        "请提前准备好可正常访问 Claude 的纯净网络环境与 UU 远程客户端，提高对接效率。",
        "验证当场确认通过即视为交付完成，后续账号日常使用请注意网络环境与合规规范。",
      ],
    },
    pro_no_kyc: {
      badges: ["人工发货", "Claude Pro 成品号", "免 KYC · 首登质保"],
      subtitle:
        "已开通 Claude Pro 会员的免 KYC 成品号，到手即可体验。提供首登质保，支付完成后请携带订单号联系在线客服领取账号与登录指引。",
      preOrderWarn:
        "本商品为人工发货，下单支付成功后请立即携带订单号联系在线客服领取成品号；提供「首登质保」，请在干净纯净的海外网络下完成首次登录。",
      highlights: [
        { icon: Zap, title: "免 KYC 到手即用", text: "已开通 Claude Pro 订阅权限，省去繁琐绑卡与海外支付流程。" },
        { icon: ShieldCheck, title: "首登质保保障", text: "人工发号前二次核验状态，保障您首次成功登录且 Pro 权益正常。" },
        { icon: KeyRound, title: "客服一对一发号", text: "支付后联系在线客服领取账号与防风控登录建议，新手也能稳妥上手。" },
      ],
      steps: [
        ["第一步：确认海外纯净网络环境", "使用 Claude 建议使用干净稳定的住宅/独享海外节点，避免多人共享机场触发风控。"],
        ["第二步：下单支付获取订单编号", "完成支付后在支付成功页复制订单编号。"],
        ["第三步：联系在线客服领取成品号", "点击「联系在线客服」发送订单编号，客服人工核验后一对一发送账号给您。"],
        ["第四步：完成首登验收", "请在干净环境下完成首次登录并核对 Pro 会员状态，确认正常后妥善保管账号。"],
      ],
      notices: [
        "本商品提供「首登质保」：首次登录失败或会员权益与描述不符，请第一时间联系客服售后处理。",
        "Claude 官方对 IP、浏览器指纹及并发风控极其严格，首登完成后请固定干净节点独享使用，切勿频繁切区或共享。",
        "首登验收完成后，因后续个人网络环境或使用行为导致的风控/封禁不在质保范围内，介意请勿下单。",
      ],
    },
    pro_kyc_24h: {
      badges: ["人工发货", "已过 KYC 高稳成品号", "首登质保 · 下单预约 24H 内发货"],
      subtitle:
        "已完成 KYC 身份认证并开通 Claude Pro 的高稳成品号，下单后按序预约核验并于 24 小时内人工交付，提供首登质保。",
      preOrderWarn:
        "本商品为「下单预约 · 24H 内人工发货」，支付成功后请立即携带订单号联系在线客服登记预约，客服将在 24 小时内一对一交付成品号。",
      highlights: [
        { icon: ShieldCheck, title: "已过 KYC 更稳健", text: "账号已完成 KYC 验证且具备完整 Pro 权益，整体权重高于普通免 KYC 号。" },
        { icon: Clock3, title: "下单预约 24H 内发货", text: "拍下后按预约队列现配现验，24 小时内由人工客服一对一稳妥交付。" },
        { icon: KeyRound, title: "首登质保 · 放心验收", text: "保障首次成功登录且已过 KYC、Pro 订阅状态正常，交付透明可查。" },
      ],
      steps: [
        ["第一步：下单支付锁定预约名额", "提交订单并完成支付，系统生成专属订单编号。"],
        ["第二步：凭订单号联系客服登记预约", "在支付成功页点击「联系在线客服」发送订单编号，客服为您登记 24H 交付队列。"],
        ["第三步：24 小时内人工一对一交付", "账号核验就绪后，客服将第一时间联系您发送成品号与登录注意事项。"],
        ["第四步：纯净环境首登验收", "请在稳定干净的海外节点下完成首次登录并核对 Pro 与账号状态。"],
      ],
      notices: [
        "下单预约商品承诺 24 小时内人工交付，支付后请及时联系在线客服登记以便第一时间通知发货。",
        "本商品提供「首登质保」（保证首次成功登录且已过 KYC、Pro 会员状态正常）。",
        "首登验收完成后请务必固定纯净节点独享使用，避免频繁换 IP 或违规调用；后续个人环境引起的风控封号不保。",
      ],
    },
  };

  const activeConfig = configMap[variant];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="mt-8 w-full space-y-5">
      {/* 顶部人工发货必读提醒（客服按钮统一收敛至下方主头图，避免重复） */}
      <section className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-5 shadow-xs">
        <div className="flex items-center gap-2 text-base font-bold text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
          人工发货 · 拍前必读提醒
        </div>
        <p className="mt-2.5 text-sm leading-6 text-amber-950/90">{activeConfig.preOrderWarn}</p>
      </section>

      {/* 大额支付与风控限额指引（¥440 / ¥1300 档位醒目展示） */}
      {showLargePaymentHint && activeConfig.paymentHint ? (
        <section className="rounded-2xl border border-sky-200 bg-sky-50/80 p-5">
          <div className="flex items-center gap-2 text-base font-bold text-sky-900">
            <KeyRound className="h-5 w-5 shrink-0 text-sky-600" />
            {activeConfig.paymentHint.title}
          </div>
          <p className="mt-2 text-sm leading-6 text-sky-950/90">{activeConfig.paymentHint.text}</p>
        </section>
      ) : null}

      {/* 主头图卡片 */}
      <section className="overflow-hidden rounded-2xl border border-orange-200 bg-white">
        <div className="bg-gradient-to-br from-[#2b1d15] via-[#7c3b1d] to-[#c96432] px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            {activeConfig.badges.map((badge) => (
              <span
                key={badge}
                className="inline-flex rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-semibold text-orange-50"
              >
                {badge}
              </span>
            ))}
          </div>
          <h2 className="mt-3.5 text-balance text-2xl font-black tracking-tight sm:text-3xl">
            {formatDetailBannerHeading(product.name, "Claude 人工专属服务")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-orange-50/90">{activeConfig.subtitle}</p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => openPublicSupport()}
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-orange-50"
            >
              联系在线客服 / TG 客服对接订单
              <ArrowRight className="h-3.5 w-3.5 text-orange-600" />
            </button>
          </div>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-3">
          {activeConfig.highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-orange-100 bg-orange-50/40 p-4 text-center"
              >
                <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-white text-orange-600 shadow-xs">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="text-sm font-bold text-slate-900">{item.title}</div>
                <p className="mt-1 text-xs leading-5 text-slate-600">{item.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 选区与类型判断指南（5 款验证渠道统一展示） */}
      {isVerificationChannel ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
            <HelpCircle className="h-5 w-5 text-orange-600" />
            选区与验证类型判断指南
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-orange-100 bg-orange-50/40 p-4">
              <div className="text-sm font-bold text-slate-900">美国渠道 vs 韩国渠道怎么选？</div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                付费充值过、或遇到 iOS 充值不到账的账号，建议优先选<strong>美国渠道（真人人脸）</strong>，可大幅降低封号率且秒封不收费；未充过值、追求快与性价比且未选过国家的普通账号可选<strong>韩国渠道</strong>。
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="text-sm font-bold text-slate-900">KYC / 门户 / CVP 怎么区分？</div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                <strong>KYC</strong>：订阅触发的常规身份核验（切勿提前自行选国家）；<strong>门户验证</strong>：进入特定门户页面完成的核验（常需网易 UU 远程）；<strong>CVP</strong>：收到官方专项资质核验通知，须先核对通知要求后再拍。
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* 办理 / 交付流程 */}
      <section className="rounded-2xl border border-orange-200/80 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-orange-600" />
          人工办理与交付流程
        </h3>
        <div className="mt-4 space-y-3">
          {activeConfig.steps.map(([title, text]) => (
            <div
              key={title}
              className="rounded-xl border border-orange-100 bg-orange-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">{title}</div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 质保与注意事项 */}
      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          质保范围与拍前须知
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {activeConfig.notices.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )));
}

function RechargeLink({ href, label = "自助兑换站" }: { href: string; label?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary/80"
    >
      <span>{label}</span>
      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
    </a>
  );
}
