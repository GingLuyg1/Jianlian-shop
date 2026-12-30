"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  HelpCircle,
  QrCode,
  ShieldCheck,
  Smartphone,
  Wifi,
  Zap,
} from "lucide-react";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

type TravelEsimDetailProduct = {
  id: string;
  slug?: string | null;
  name: string;
  short_description?: string | null;
  description?: string | null;
  delivery_type?: string | null;
  metadata?: Record<string, unknown> | null;
};

type TravelEsimDetailSku = {
  id: string;
  sku_title?: string | null;
  sku_code?: string | null;
  price?: number | null;
};

export function TravelEsimProductDetails({
  product,
  skus,
  skuOptions,
}: {
  product: TravelEsimDetailProduct;
  skus?: TravelEsimDetailSku[];
  skuOptions?: Array<{ id?: string; label?: string }>;
}) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const planLabels = (
    skus && skus.length > 0
      ? skus.map((s) => String(s.sku_title ?? "").trim())
      : (skuOptions ?? []).map((s) => String(s.label ?? "").trim())
  )
    .filter(Boolean)
    .slice(0, 8);
  const deliveryMode =
    typeof product.metadata?.delivery_mode === "string"
      ? product.metadata.delivery_mode.trim().toLowerCase()
      : "";
  const isManualDelivery =
    deliveryMode === "manual" ||
    String(product.delivery_type ?? "").trim().toLowerCase() === "manual";

  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="space-y-5 text-sm text-slate-700" data-testid="travel-esim-product-details">
      {/* 1. Core Delivery & Digital Highlight Banner */}
      <section className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-slate-900 via-sky-950 to-slate-900 p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 px-3 py-1 text-xs font-semibold text-sky-200 ring-1 ring-inset ring-sky-400/30">
            <QrCode className="h-3.5 w-3.5" />
            原装 GSMA 旅行流量 eSIM
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-400/30">
            {isManualDelivery ? <QrCode className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
            {isManualDelivery ? "人工极速发码 · 无需邮寄" : "7×24h 支付后秒发二维码"}
          </span>
        </div>

        <h2 className="mt-3 text-lg font-bold tracking-tight text-white sm:text-xl">
          {product.name}
        </h2>
        <p className="mt-1.5 text-xs leading-6 text-slate-200 sm:text-sm">
          {isManualDelivery
            ? "支付完成后由客服按单核验并人工极速发放 eSIM 二维码 / LPA 激活码（支持 iOS / Android 扫码安装，无需邮寄实体卡），同步显示在站内订单页并发送安全查单邮件。"
            : "自动秒发 eSIM 二维码 / LPA 激活码（支持 iOS / Android 扫码安装，无需邮寄实体卡）。支付完成后直接在站内订单页生成高清离线二维码与 SM-DP+ 激活信息，并同步发送安全查单邮件。"}
        </p>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl bg-white/10 p-3 ring-1 ring-inset ring-white/10">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-200">
              {isManualDelivery ? <QrCode className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
              {isManualDelivery ? "人工极速发码 · 无需邮寄" : "自动秒发 · 无需邮寄"}
            </div>
            <p className="mt-1 text-[11.5px] leading-5 text-slate-200">
              免等待快递物流、免换卡插针，出发前或落地连 Wi-Fi 即可扫码安装。
            </p>
          </div>
          <div className="rounded-xl bg-white/10 p-3 ring-1 ring-inset ring-white/10">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <Wifi className="h-3.5 w-3.5" />
              高速本地数据网络
            </div>
            <p className="mt-1 text-[11.5px] leading-5 text-slate-200">
              纯高速旅行数据流量套餐，支持热点共享，抵达目的地开启漫游自动联网。
            </p>
          </div>
          <div className="rounded-xl bg-white/10 p-3 ring-1 ring-inset ring-white/10">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              隐私安全离线出码
            </div>
            <p className="mt-1 text-[11.5px] leading-5 text-slate-200">
              二维码在您的浏览器本地实时渲染，支持一键下载 PNG 与手动复制 LPA。
            </p>
          </div>
        </div>

        {planLabels.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3">
            <span className="text-[11px] font-medium text-slate-300">可选套餐：</span>
            {planLabels.map((label) => (
              <span
                key={label}
                className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white"
              >
                {label}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* 2. Device Compatibility Self-Check */}
      <section className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          下单前 5 秒必查：确认您的手机支持 eSIM 且无运营商网络锁
        </div>
        <ul className="mt-2.5 space-y-1.5 text-xs leading-6 text-amber-900">
          <li>
            <strong>• 快速检测方式：</strong>打开手机拨号键盘输入 <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold text-slate-900">*#06#</code>，如果屏幕显示 <strong>32 位 EID 编号</strong>，即代表设备硬件支持 eSIM。
          </li>
          <li>
            <strong>• 常见支持机型：</strong>非中国大陆国行版 iPhone XS / XR 及更新机型、iPad 蜂窝版、Google Pixel 4 及以上、三星 Galaxy S20 / Fold / Flip 海外版等。
          </li>
          <li>
            <strong>• 重要提醒：</strong>大部分中国大陆行货双实体卡槽 iPhone（以及有运营商网络锁的合约机）不支持 eSIM，数字激活码一经签发无法退换，请务必先核对设备再下单。
          </li>
        </ul>
      </section>

      {/* 3. Installation Steps */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Smartphone className="h-4 w-4 text-orange-500" />
          eSIM 极速安装步骤（iOS / Android 通用）
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            {
              step: "01",
              title: isManualDelivery ? "人工极速发码获取二维码" : "自动秒发获取二维码",
              desc: isManualDelivery
                ? "支付完成后由客服按单核验并人工发放，订单页将直接展示本地生成的 eSIM 高清二维码、SM-DP+ 服务器地址、激活码与 ICCID。"
                : "支付完成后几秒内，订单页将直接展示本地生成的 eSIM 高清二维码、SM-DP+ 服务器地址、激活码与 ICCID。",
            },
            {
              step: "02",
              title: "Wi-Fi 环境下扫码添加",
              desc: "iPhone：设置 → 蜂窝网络 → 添加 eSIM → 使用二维码（iOS 17.4+ 可直接长按下载的二维码图片安装）；Android：设置 → SIM 卡管理器 → 添加 eSIM。",
            },
            {
              step: "03",
              title: "或选择手动输入激活",
              desc: "单台手机不方便扫码时，可在添加 eSIM 页面选择「手动输入详细信息」，直接一键复制粘贴订单页的 SM-DP+ 地址与激活码。",
            },
            {
              step: "04",
              title: "抵达目的地开启数据漫游",
              desc: "落地后在蜂窝设置中启用该 eSIM 为移动数据线路并打开该线路的「数据漫游」，通常 1～2 分钟即可自动连接高速网络。",
            },
          ].map((item) => (
            <div key={item.step} className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-orange-100 font-mono text-xs font-bold text-orange-700">
                  {item.step}
                </span>
                <span className="text-xs font-bold text-slate-900">{item.title}</span>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. FAQs */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <HelpCircle className="h-4 w-4 text-sky-600" />
          旅行流量 eSIM 常见问题
        </div>
        <div className="mt-3 space-y-3 text-xs leading-6 text-slate-600">
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              这是实体卡吗？需要填写国内收货地址吗？
            </div>
            <p className="mt-0.5 pl-5">
              {isManualDelivery
                ? "不是实体卡，无需任何快递寄送，也无需填写收货地址。下单付款后由客服人工核验并极速发放电子 eSIM 二维码与 LPA 激活串。"
                : "不是实体卡，无需任何快递寄送，也无需填写收货地址。下单付款后系统 7×24h 自动秒发电子 eSIM 二维码与 LPA 激活串。"}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Globe className="h-3.5 w-3.5 text-sky-500" />
              套餐有效期从什么时候开始计算？
            </div>
            <p className="mt-0.5 pl-5">
              订单页会显示最晚安装有效期；多数旅行流量 eSIM 在您抵达对应国家/地区首次接入当地基站网络后开始计算套餐天数（请勿删除已安装的 eSIM 配置，删除后无法重新扫码安装）。
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              是否包含本地语音通话或收发短信号码？
            </div>
            <p className="mt-0.5 pl-5">
              标准旅行流量 eSIM 为纯数据流量套餐（支持 WhatsApp、Telegram、微信、FaceTime 等网络通话与消息），不含传统运营商手机号码与短信服务。
            </p>
          </div>
        </div>
      </section>
    </div>
  )));
}

export default TravelEsimProductDetails;
