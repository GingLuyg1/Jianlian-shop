"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Zap,
} from "lucide-react";

import type { Product } from "@/lib/types";
import { resolvePublicDeliveryCopy } from "@/lib/products/delivery-and-stock";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

/**
 * 谷歌 Gmail 邮箱成品号通用富样式详情页组件：
 * - 自动根据商品标题识别「新号」「注册7天+」「2FA / 辅助邮箱」「老号」属性展示专属胶囊与参数表；
 * - 内置醒目登录防验证提示与网易邮箱大师官方下载超链接（https://dashi.163.com）。
 */
export default function GmailAccountProductDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: (product as unknown as { delivery_type?: string | null }).delivery_type,
    deliveryMethod: product.deliveryMethod,
    metadata: product.metadata,
  });
  const isAutoDelivery = deliveryCopy.kind === "auto";
  const lower = `${product.name} ${product.slug ?? ""}`.toLowerCase();
  const has2fa = /2fa|双重验证|密钥/.test(lower);
  const hasRecoveryMail = /辅助邮箱|辅邮/.test(lower);
  const isAged7d = /7天\+|7天|注册7/.test(lower);
  const isOldAccount = /老号|半年|一年|10年|201\d|202[0-5]/.test(lower);
  const isNoSms = /无短信|免短信/.test(lower);

  const tierBadge = isOldAccount
    ? "稳定老号"
    : isAged7d
      ? "注册 7 天+"
      : "新鲜一手号";

  const formatHint = has2fa && hasRecoveryMail
    ? "账号----密码----辅助邮箱----2FA密钥"
    : has2fa
      ? "账号----密码----2FA密钥"
      : "账号----密码（部分附带辅助邮箱或 2FA，以实际发卡格式为准）";

  const highlights = [
    {
      icon: Zap,
      title: isAutoDelivery ? "24 小时自动发货" : "人工履约交付",
      text: isAutoDelivery
        ? "支付成功后系统秒级直出完整账号密码，支持站内订单详情随时回看与一键复制。"
        : "支付成功后由专员按订单指引人工处理并交付完整账号密码，支持站内订单详情随时回看与一键复制。",
    },
    {
      icon: ShieldCheck,
      title: "独享账号 · 绝不复用",
      text: "一单一号独享交付，不共享、不二次转售；建议首登稳定后及时修改密码与辅助信息。",
    },
    {
      icon: Mail,
      title: "原生 Google 生态通用",
      text: "可用于收发 Gmail 邮件、注册海外 AI / 社媒 / 开发者平台与日常跨境办公。",
    },
    {
      icon: Smartphone,
      title: "邮箱大师免验证直登",
      text: "新号网页首登若触发手机验证，直接使用邮箱大师客户端登录收发邮件可有效免验证。",
    },
    {
      icon: KeyRound,
      title: has2fa ? "自带 2FA 双重验证" : "格式清晰 · 上手即用",
      text: has2fa
        ? "支持通过本站「工具箱 → 2FA 验证码工具」（/tools?tool=2fa）或验证器 App 本地解析 6 位动态验证码，登录更稳更抗风控。"
        : isAutoDelivery
          ? "标准分隔符格式自动交付，支持 PC 浏览器、移动端及第三方邮件客户端登录。"
          : "标准分隔符格式交付，支持 PC 浏览器、移动端及第三方邮件客户端登录。",
    },
    {
      icon: Sparkles,
      title: "售后核验清晰透明",
      text: "首登如遇账密错误或发货前已异常，请保留截图并携带订单号第一时间联系在线客服。",
    },
  ];

  const specs: Array<[string, string]> = [
    ["账号类型", `${tierBadge} · Google Gmail 原生邮箱账号`],
    ["注册环境", lower.includes("美区") ? "美国地区 IP 注册" : "海外随机干净 IP 注册"],
    ["安全配置", [hasRecoveryMail ? "含辅助邮箱" : null, has2fa ? "已开 2FA 密钥" : null, isNoSms ? "无短信绑定" : null].filter(Boolean).join(" · ") || "标准账密配置（可自行补绑辅助邮箱 / 2FA）"],
    ["发卡格式", formatHint],
    [
      "发货方式",
      isAutoDelivery
        ? "付款后系统自动发货，订单页与收货邮箱同步可查"
        : "付款后由专员按订单指引人工交付，订单页与收货邮箱同步可查",
    ],
  ];

  const steps: Array<[string, string]> = [
    [
      "第一步：准备干净网络环境",
      "建议使用稳定的海外住宅或常用节点，避免同一 IP 短时间内批量频繁切换登录多个 Google 账号。",
    ],
    [
      "第二步：登录 Gmail（推荐免验证方式）",
      "使用发货账密登录；如为新号在网页版首次登录触发手机验证，推荐直接下载网易邮箱大师 App / PC 客户端添加 Gmail 账号免验证收信。",
    ],
    [
      "第三步：处理 2FA 验证码（如含 2FA）",
      "若卡密内附带 2FA 密钥且登录时提示输入谷歌身份验证码，可将密钥复制到本站「工具箱 → 2FA 验证码工具」（/tools?tool=2fa）本地解析 6 位动态码登录。",
    ],
    [
      "第四步：稳定使用后修改安全资料",
      "建议正常登录使用 2–3 天后再逐步修改登录密码与辅助邮箱，切勿刚首登就立刻高频改动全部安全项以免触发谷歌风控。",
    ],
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div data-testid="gmail-account-rich-details" className="mt-8 w-full space-y-5">
      {/* 顶部主头图 */}
      <section className="overflow-hidden rounded-2xl border border-blue-200/80 bg-white shadow-sm">
        <div className="bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900 px-6 py-7 text-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-semibold">
              Google Gmail 原生账号
            </span>
            <span className="inline-flex rounded-full border border-emerald-300/45 bg-emerald-400/20 px-3 py-1 text-xs font-semibold text-emerald-50">
              {tierBadge}
            </span>
            {has2fa ? (
              <span className="inline-flex rounded-full border border-sky-300/45 bg-sky-400/20 px-3 py-1 text-xs font-semibold text-sky-50">
                带 2FA 密钥
              </span>
            ) : null}
            {hasRecoveryMail ? (
              <span className="inline-flex rounded-full border border-amber-300/45 bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-50">
                含辅助邮箱
              </span>
            ) : null}
            <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-slate-100">
              {isAutoDelivery ? "24h 自动发货" : "人工履约交付"}
            </span>
          </div>
          <h2 className="mt-3.5 text-xl font-black tracking-tight sm:text-2xl">
            {product.name}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-100/90">
            {isAutoDelivery
              ? "精选独享 Google Gmail 原生邮箱账号，支付后系统自动秒发账密。适用于海外站点注册、邮件收发、AI 工具与日常跨境业务场景。"
              : "精选独享 Google Gmail 原生邮箱账号，支付后按订单指引人工交付账密。适用于海外站点注册、邮件收发、AI 工具与日常跨境业务场景。"}
          </p>
        </div>
      </section>

      {/* 醒目登录免验证提示卡片（含 dashi.163.com 超链接） */}
      <section className="rounded-2xl border border-amber-200/90 bg-gradient-to-r from-amber-50/95 via-orange-50/80 to-amber-50/70 p-4 shadow-2xs sm:p-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-200/80">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="text-sm font-extrabold text-amber-950">
              新号登录免验证实用提示
            </div>
            <p className="text-sm leading-6 text-amber-900">
              新号登录gmail可能需要手机验证，使用邮箱大师可免验证（下载{" "}
              <a
                href="https://dashi.163.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-primary underline decoration-primary/60 underline-offset-4 transition hover:text-orange-700"
              >
                <span>dashi.163.com</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              ）
            </p>
            <p className="text-xs leading-5 text-amber-800/90">
              任何谷歌账号在更换环境或长期使用过程中均有可能遇到 Google 官方触发的手机验证，此类风控与登录环境相关，建议搭配干净节点或优先使用邮箱客户端收信。
            </p>
          </div>
        </div>
      </section>

      {/* 核心亮点 6 宫格 */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5">
          <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
            Account Highlights
          </div>
          <div className="mt-0.5 text-base font-extrabold text-slate-900">
            核心特点与交付保障
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-slate-100 bg-slate-50/60 p-4 transition hover:border-blue-200/80 hover:bg-blue-50/30"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100/80 text-blue-700">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="mt-2.5 text-sm font-bold text-slate-900">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 规格参数表 */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5">
          <div className="text-base font-extrabold text-slate-900">
            规格说明与发货格式
          </div>
        </div>
        <div className="divide-y divide-slate-100 px-5">
          {specs.map(([label, value]) => (
            <div
              key={label}
              className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:gap-4"
            >
              <span className="w-24 shrink-0 text-xs font-bold text-slate-500 sm:pt-0.5">
                {label}
              </span>
              <span className="min-w-0 flex-1 text-xs leading-5 font-medium text-slate-800 sm:text-[13px]">
                {value}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 上手登录步骤 */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5">
          <div className="text-base font-extrabold text-slate-900">
            登录与养号操作步骤
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          {steps.map(([title, desc], idx) => (
            <div
              key={title}
              className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-3.5"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-extrabold text-white">
                {idx + 1}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 sm:text-[13px]">
                  {title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 购买与售后须知 */}
      <section className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-extrabold text-rose-900">
            <ShieldAlert className="h-4.5 w-4.5 text-rose-600" />
            <span>购买与售后说明</span>
          </div>
          <button
            type="button"
            onClick={() => openPublicSupport()}
            className="text-xs font-semibold text-primary hover:underline"
          >
            遇到问题？联系在线客服 →
          </button>
        </div>
        <ul className="mt-2.5 space-y-1.5 text-xs leading-5 text-rose-900/90">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
            <span>数字账号属于一次性虚拟商品，售出并正常登录后不支持无理由退换。</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
            <span>首登若出现密码错误、发货前已停用等问题，请在下单 24 小时内截图并携带订单号联系客服核实处理。</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
            <span>请勿使用高风险免费代理或群发垃圾邮件，因个人使用环境或违规操作导致的风控停用不在售后范围内。</span>
          </li>
        </ul>
      </section>
    </div>
  )));
}
