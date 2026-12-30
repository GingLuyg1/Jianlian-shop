"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Gamepad2,
  KeyRound,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";

import type { Product } from "@/lib/types";
import { resolvePublicDeliveryCopy } from "@/lib/products/delivery-and-stock";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

/**
 * Steam 低价区账号成品号专属富样式详情页组件：
 * - 自动识别土耳其区（TR）/ 阿根廷区（AR）/ 其他地区，展示专属地区徽章与参数表；
 * - 内置低价区防红信、防跨区锁区、首次登录与改密换绑规范。
 */
export default function SteamAccountProductDetails({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: (product as unknown as { delivery_type?: string | null }).delivery_type,
    deliveryMethod: product.deliveryMethod,
    metadata: product.metadata,
  });
  const isAutoDelivery = deliveryCopy.kind === "auto";
  const lower = `${product.name} ${product.slug ?? ""}`.toLowerCase();
  const isTurkey = /土耳其|turkey|-tr\b|\btr\b/.test(lower);
  const isArgentina = /阿根廷|argentina|-ar\b|\bar\b/.test(lower);
  const isAged30d = /30天\+|30天|注册30/.test(lower);

  const regionBadge = isTurkey
    ? "土耳其区（TR）"
    : isArgentina
      ? "阿根廷区（AR）"
      : "海外独立区";

  const regionCurrency = isTurkey ? "USD / 土耳其区商店" : isArgentina ? "USD / 阿根廷区商店" : "对应海外区商店";

  const highlights = [
    {
      icon: Zap,
      title: isAutoDelivery ? "24 小时自动发货" : "人工履约交付",
      text: isAutoDelivery
        ? "支付成功后系统秒级直出完整 Steam 账号与关联邮箱信息，支持订单详情页随时回看与复制。"
        : "支付成功后由专员人工处理并交付完整账号与关联邮箱信息。",
    },
    {
      icon: ShieldCheck,
      title: "独享账号 · 一单一号",
      text: "全站库存均为独立采购入库，绝不共享、绝不二次转售；首登核验无误后建议立即改密并接管邮箱。",
    },
    {
      icon: Mail,
      title: "原始邮箱可用",
      text: "附带注册邮箱访问方式，可用于接收 Steam 登录令牌、修改密码及绑定手机令牌（Steam Guard）。",
    },
    {
      icon: Gamepad2,
      title: isAged30d ? "注册 30 天+ 稳定号" : "即买即用游戏账号",
      text: "相比当天新注册白号更耐放、风控权重更稳，适合入库收藏、跨区体验或作为备用小号。",
    },
    {
      icon: KeyRound,
      title: "支持自主改密换绑",
      text: "确认可正常登录后，可将 Steam 密码、密保邮箱及手机令牌全部变更为本人专属信息。",
    },
    {
      icon: Sparkles,
      title: "透明发货 · 售后清晰",
      text: "首登如遇密码错误或无法登录，请保留完整截图并在 24 小时内联系在线客服核查处理。",
    },
  ];

  const firstLoginSteps = [
    "先登录关联邮箱确认可正常收件，再在 Steam 客户端或网页端输入账号密码登录（若触发邮箱令牌，去关联邮箱查收验证码）。",
    "核对商店地区（右上角「查看我的账户」→「国家/地区」）确认与所购地区一致，且账户状态无红信限制。",
    "确认使用无误后，依次修改关联邮箱密码 → 修改 Steam 密码 → 绑定自己的手机号或 Steam 手机令牌（Steam Guard）。",
    "切记先完成「测试邮箱收件」再改密，避免误改导致无法找回登录验证码。",
  ];

  const riskTips = [
    "严禁直接使用中国大陆银行卡、国区支付宝或微信直充海外低价区账号，极易触发黄信/红信（社区封禁）或强制转回国区。",
    "首次登录及前 3–7 天建议保持对应海外地区节点登录，避免短时间内多国 IP 频繁切换。",
    "如需购买游戏或解锁好友功能（消费满 $5 解除受限账户），请优先使用对应区域官方钱包充值卡/礼品卡。",
    "请勿利用账号进行外挂、欺诈、批量垃圾留言等违规行为；因违规操作或自行跨区消费导致的封禁/锁区不在售后范围内。",
  ];

  const specs = [
    { label: "账号地区", value: regionBadge },
    { label: "商店币种 / 定位", value: regionCurrency },
    { label: "账号龄期", value: isAged30d ? "注册 30 天+" : "以规格标题为准" },
    { label: "邮箱状态", value: "附带可用原始邮箱（支持收验证码）" },
    { label: "交付方式", value: isAutoDelivery ? "支付后系统秒级自动发卡" : "人工处理交付" },
    { label: "发货格式", value: "Steam账号----密码----邮箱账号----邮箱密码（以实发为准）" },
    { label: "售后窗口", value: "首登核验（收货 24 小时内未改密前异常可联系处理）" },
  ];

  return localizeReactNodeForEn(__jlIsEn, ((
    <div data-testid="steam-account-rich-details" className="mt-8 w-full space-y-5">
      <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/90 via-white to-amber-50/70 p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-100/80 px-2.5 py-0.5 text-xs font-semibold text-orange-800">
            {regionBadge}
          </span>
          {isAged30d ? (
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              注册 30 天+
            </span>
          ) : null}
          <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">
            原邮可用
          </span>
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
            {isAutoDelivery ? "自动秒发" : "人工交付"}
          </span>
        </div>

        <h2 className="mt-3 text-base font-bold text-slate-900">
          {product.name}
        </h2>
        <p className="mt-1.5 text-sm leading-6 text-slate-600">
          独享 Steam 低价区账号，下单支付后立即交付账号与可用原始邮箱，支持自主改密、换绑邮箱与开启 Steam 令牌。
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map(({ icon: Icon, title, text }) => (
            <div
              key={title}
              className="rounded-xl border border-orange-100/90 bg-white/90 p-3.5 shadow-sm"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Icon className="h-4 w-4 shrink-0 text-orange-600" />
                <span>{title}</span>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900">核心参数与发货说明</h3>
        <dl className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {specs.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5"
            >
              <dt className="text-xs text-slate-500">{item.label}</dt>
              <dd className="mt-1 text-xs font-medium text-slate-900">{item.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-5 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>低价区防红信与防锁区必读</span>
        </div>
        <ul className="mt-3 space-y-2 text-xs leading-6 text-amber-950/90">
          {riskTips.map((tip) => (
            <li key={tip} className="flex items-start gap-2">
              <ShieldAlert className="mt-1 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900">首次登录与改密换绑步骤</h3>
        <ol className="mt-3 space-y-2 text-xs leading-6 text-slate-700">
          {firstLoginSteps.map((step, index) => (
            <li key={step} className="flex items-start gap-2">
              <CheckCircle2 className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong className="mr-1 text-slate-900">步骤 {index + 1}：</strong>
                {step}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-600">
          <span>
            如首登遇到密码不符、邮箱异常或红信提示，请保留订单号与完整截图及时联系官方客服核验。
          </span>
          <button
            type="button"
            onClick={() => openPublicSupport()}
            className="inline-flex shrink-0 items-center rounded-lg border border-orange-200 bg-white px-3 py-1.5 font-semibold text-orange-700 transition-colors hover:bg-orange-50"
          >
            联系在线客服
          </button>
        </div>
      </div>
    </div>
  )));
}
