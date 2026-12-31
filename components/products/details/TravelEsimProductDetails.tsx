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

export type TravelEsimRegionThemeKey = "apac_emerald" | "eu_na_cobalt" | "global_amber";

export type TravelEsimRegionTheme = {
  key: TravelEsimRegionThemeKey;
  badgeText: string;
  highlightTitle: string;
  highlightDesc: string;
  sceneTip: string;
  carrierHint: string;
};

const APAC_ESIM_RE =
  /(?:^|[-_\s])(jp|kr|th|sg|my|id|vn|ph|in|hk|mo|tw|au|nz)(?:$|[-_\s])|日本|韩国|泰国|新加坡|马来西亚|马来|印尼|印度尼西亚|越南|菲律宾|印度|香港|澳门|台湾|澳洲|澳大利亚|新西兰/i;
const EU_NA_ESIM_RE =
  /(?:^|[-_\s])(us|ca|gb|uk|fr|de|it|es|pt|nl|ch|at|se|pl|cz|gr|ee|mx)(?:$|[-_\s])|美国|美区|加拿大|英国|法国|德国|意大利|西班牙|葡萄牙|荷兰|瑞士|奥地利|瑞典|波兰|捷克|希腊|爱沙尼亚|墨西哥|欧洲|欧盟|申根/i;

export function resolveTravelEsimRegionTheme(
  product: Pick<TravelEsimDetailProduct, "id" | "slug" | "name">
): TravelEsimRegionTheme {
  const combined = `${product.slug ?? ""} ${product.id ?? ""} ${product.name ?? ""}`;
  if (APAC_ESIM_RE.test(combined)) {
    return {
      key: "apac_emerald",
      badgeText: "亚太漫游 · eSIM",
      highlightTitle: "亚太本地 5G / 4G 优选",
      highlightDesc: "落地自动优选当地主流大网，直连地图导航、打车与即时通讯，告别机场排队买卡。",
      sceneTip: "适合日韩港台新马泰澳新短期旅行、探亲与出差办公。",
      carrierHint: "当地一线运营商直连 · 自动选网",
    };
  }
  if (EU_NA_ESIM_RE.test(combined)) {
    return {
      key: "eu_na_cobalt",
      badgeText: "欧美航旅 · eSIM",
      highlightTitle: "跨城航旅高速不断连",
      highlightDesc: "纯高速旅行数据流量套餐，支持热点共享，双卡保留国内主号正常接收银行验证码。",
      sceneTip: "适合欧美多城自由行、留学生落地过渡与商务差旅。",
      carrierHint: "欧美主流运营商高速漫游网络",
    };
  }
  return {
    key: "global_amber",
    badgeText: "环球远航 · eSIM",
    highlightTitle: "中东拉美与多国高覆盖",
    highlightDesc: "出发前国内 Wi-Fi 提前扫码绑定，抵达目的地开启该线路漫游即可秒连上网。",
    sceneTip: "适合中东、拉美、非欧跨境商旅与长途转机。",
    carrierHint: "目的地主流合作运营商网络",
  };
}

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
  const theme = resolveTravelEsimRegionTheme(product);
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

  const installSteps = [
    {
      step: "01",
      title: isManualDelivery ? "人工极速发码获取二维码" : "自动秒发获取二维码",
      desc: isManualDelivery
        ? "付款后由客服核验并发放高清 eSIM 二维码、SM-DP+ 地址与激活码。"
        : "付款后几秒内订单页直接展示本地生成的 eSIM 二维码与 LPA 激活串。",
    },
    {
      step: "02",
      title: "出发前连 Wi-Fi 扫码",
      desc: "iOS 蜂窝网络 / Android SIM 管理器选择「添加 eSIM」，提前完成绑定。",
    },
    {
      step: "03",
      title: "或手动粘贴 LPA",
      desc: "单台手机不便扫码时，直接复制粘贴 SM-DP+ 地址与激活码即可安装。",
    },
    {
      step: "04",
      title: "落地开启数据漫游",
      desc: "抵达目的地后启用该线路并打开「数据漫游」，约 1–2 分钟自动联网。",
    },
  ];

  const faqItems = [
    {
      q: "这是实体卡吗？需要填写国内收货地址吗？",
      a: isManualDelivery
        ? "不是实体卡，无需快递寄送或填写收货地址。下单付款后由客服人工核验并极速发放电子 eSIM 二维码与 LPA 激活串。"
        : "不是实体卡，无需快递寄送或填写收货地址。下单付款后系统 7×24h 自动秒发电子 eSIM 二维码与 LPA 激活串。",
    },
    {
      q: "出发前在国内提前扫码安装，会提前扣天数吗？",
      a: "不会。建议出发前在国内 Wi-Fi 下提前扫码添加并保持关闭「数据漫游」；多数旅行流量 eSIM 在抵达对应国家/地区首次接入当地基站后才开始计天数（切勿删除已安装配置）。",
    },
    {
      q: "双卡手机怎么设置，才能用 eSIM 上网又保留国内主号收短信？",
      a: "将「蜂窝数据」切换为旅行 eSIM 并开启该线路的「数据漫游」；国内主号保持启用但关闭其「数据漫游」，即可继续免费接收银行与平台短信验证码而不产生高额漫游流量费。",
    },
    {
      q: "是否包含本地语音通话或收发短信号码？",
      a: "标准旅行流量 eSIM 为纯数据流量套餐（支持 WhatsApp、Telegram、微信、FaceTime 等网络通话与消息），不含传统运营商手机号码与短信服务。",
    },
  ];

  const eidCheckText = (
    <ul className="space-y-2 text-xs leading-relaxed text-[#5C4932]">
      <li>
        <span className="font-semibold text-[#2E2419]">5 秒自检：</span>
        拨号键盘输入 <code className="rounded border border-[#E5D7C3] bg-white px-1.5 py-0.5 font-mono font-bold text-[#1C1917]">*#06#</code>，屏幕显示 <strong>32 位 EID</strong> 即硬件支持 eSIM。
      </li>
      <li>
        <span className="font-semibold text-[#2E2419]">主流机型：</span>
        海外版 iPhone XS/XR 及更新机型、Pixel 4+、三星 S20/Fold/Flip 海外版、蜂窝版 iPad。
      </li>
      <li>
        <span className="font-semibold text-[#2E2419]">重要提醒：</span>
        大部分中国大陆国行双实体卡 iPhone 及有锁合约机不支持 eSIM，激活码签发后无法退换，请先核对再下单。
      </li>
    </ul>
  );

  // =========================================================================
  // 主题 1：亚太极速漫游 — 白瓷清茶极简风（横向 4 步时间轴）
  // =========================================================================
  if (theme.key === "apac_emerald") {
    return localizeReactNodeForEn(__jlIsEn, ((
      <div
        className="space-y-6 text-sm text-[#2A332E]"
        data-testid="travel-esim-product-details"
        data-esim-theme={theme.key}
      >
        <section className="overflow-hidden rounded-[26px] border border-[#D4E2DA] bg-[#F7FAF8] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE7E0] pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B8D4C5] bg-white px-3 py-1 text-[11px] font-semibold tracking-wide text-[#0F5132]">
                <QrCode className="h-3.5 w-3.5" />
                {theme.badgeText}
              </span>
              <span className="text-[11px] font-medium text-[#526B5D]">
                {isManualDelivery ? "人工极速发码 · 免邮寄" : "7×24h 自动秒发 · 免邮寄"}
              </span>
            </div>
            <span className="font-mono text-[10px] tracking-[0.18em] text-[#6B8275]">APAC ROAMING</span>
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:items-end">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-[#14261C] sm:text-2xl">
                {product.name}
              </h2>
              <p className="mt-2.5 text-[13px] leading-6 text-[#4D6156]">
                {isManualDelivery
                  ? "支付完成后由客服按单核验并人工极速发放 eSIM 二维码 / LPA 激活码，无需邮寄实体卡，出发前连 Wi-Fi 即可提前装好。"
                  : "自动秒发 eSIM 二维码 / SM-DP+ 激活信息，无需邮寄实体卡，站内订单页即时生成高清离线二维码并同步发送安全查单邮件。"}
              </p>
            </div>
            <div className="text-xs text-[#4D6156] lg:text-right">
              <div className="font-semibold text-[#0F5132]">{theme.carrierHint}</div>
              <div className="mt-1">{theme.sceneTip}</div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 border-t border-[#DCE7E0] pt-5 sm:grid-cols-3">
            {[
              { icon: Zap, title: isManualDelivery ? "人工核验极速出码" : "订单页秒出离线码", desc: "支持一键下载 PNG 与复制 LPA 激活串，隐私安全。" },
              { icon: Wifi, title: theme.highlightTitle, desc: theme.highlightDesc },
              { icon: ShieldCheck, title: "国内主号照常收码", desc: "双卡并行设置，国内卡关数据漫游即可免费收验证码。" },
            ].map((item) => (
              <div key={item.title} className="border-t-2 border-[#0F5132]/70 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#14261C]">
                  <item.icon className="h-3.5 w-3.5 text-[#0F5132]" />
                  {item.title}
                </div>
                <p className="mt-1.5 text-xs leading-5 text-[#53685C]">{item.desc}</p>
              </div>
            ))}
          </div>

          {planLabels.length > 0 ? (
            <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-[#DCE7E0] pt-4">
              <span className="mr-1 text-[11px] font-medium text-[#5A7064]">可选套餐：</span>
              {planLabels.map((label) => (
                <span key={label} className="rounded-full border border-[#CFE0D6] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#1E3B2B]">
                  {label}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        {/* Horizontal 4-step editorial timeline */}
        <section className="rounded-[24px] border border-[#E5E7EB] bg-white p-6">
          <div className="mb-5 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#14261C]">
              <Smartphone className="h-4 w-4 text-[#0F5132]" />
              4 步极速安装流程（iOS / Android 通用）
            </h3>
            <span className="font-mono text-[10px] tracking-[0.16em] text-slate-400">QUICK SETUP</span>
          </div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-4">
            {installSteps.map((s) => (
              <div key={s.step} className="relative border-t border-[#D4E2DA] pt-3.5">
                <div className="font-mono text-lg font-light tracking-tight text-[#0F5132]">{s.step}</div>
                <div className="mt-1 text-xs font-bold text-[#1C2821]">{s.title}</div>
                <p className="mt-1 text-xs leading-5 text-slate-500">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Compact EID check */}
        <section className="rounded-[22px] border border-[#EAE0D0] bg-[#FDF9F3] p-5">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-[#4B3820]">
            <AlertTriangle className="h-4 w-4 text-[#B45309]" />
            下单前 5 秒必查：设备支持 eSIM 且无运营商网络锁
          </div>
          {eidCheckText}
        </section>

        {/* Clean editorial FAQ */}
        <section className="rounded-[24px] border border-[#E5E7EB] bg-white p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-[#14261C]">
            <HelpCircle className="h-4 w-4 text-[#0F5132]" />
            旅行流量 eSIM 常见问题
          </h3>
          <div className="divide-y divide-slate-100">
            {faqItems.map((item) => (
              <div key={item.q} className="py-3.5 first:pt-0 last:pb-0">
                <h4 className="text-xs font-bold text-slate-900">{item.q}</h4>
                <p className="mt-1 text-xs leading-6 text-slate-600">{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    )));
  }

  // =========================================================================
  // 主题 2：欧美航旅商务 — 雾蓝白瓷双栏风（5:7 检机与安装并排）
  // =========================================================================
  if (theme.key === "eu_na_cobalt") {
    return localizeReactNodeForEn(__jlIsEn, ((
      <div
        className="space-y-6 text-sm text-[#1E293B]"
        data-testid="travel-esim-product-details"
        data-esim-theme={theme.key}
      >
        <section className="overflow-hidden rounded-[26px] border border-[#D4DEEC] bg-[#F7F9FC] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-[#1E3A5F]">
              <Globe className="h-3.5 w-3.5 text-[#B08D57]" />
              {theme.badgeText}
            </span>
            <span className="rounded-full border border-[#CBD5E1] bg-white px-3 py-0.5 text-[11px] font-medium text-[#334155]">
              {isManualDelivery ? "人工极速发码 · 免邮寄" : "7×24h 自动秒发 · 免邮寄"}
            </span>
          </div>

          <h2 className="mt-4 text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
            {product.name}
          </h2>
          <p className="mt-2 max-w-2xl text-[13px] leading-6 text-[#475569]">
            {theme.highlightDesc} {theme.sceneTip}
          </p>

          <div className="mt-6 grid grid-cols-1 divide-y divide-[#DCE4EF] border-y border-[#DCE4EF] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="py-3 sm:pr-5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B]">交付方式</div>
              <div className="mt-1 text-sm font-bold text-[#1E3A5F]">{isManualDelivery ? "人工极速发码" : "自动秒发二维码"}</div>
            </div>
            <div className="py-3 sm:px-5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B]">网络规格</div>
              <div className="mt-1 text-sm font-bold text-[#1E3A5F]">{theme.carrierHint}</div>
            </div>
            <div className="py-3 sm:pl-5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B]">热点与双卡</div>
              <div className="mt-1 text-sm font-bold text-[#1E3A5F]">支持热点 · 保国内主号</div>
            </div>
          </div>

          {planLabels.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-[#64748B]">套餐档位：</span>
              {planLabels.map((label) => (
                <span key={label} className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#1E3A5F]">
                  {label}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        {/* Asymmetric 5:7 split */}
        <section className="grid gap-5 lg:grid-cols-12">
          <div className="rounded-[24px] border border-[#EAE0D0] bg-[#FDFBF7] p-5 lg:col-span-5">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold text-[#1E3A5F]">
              <AlertTriangle className="h-4 w-4 text-[#B08D57]" />
              行前必核 · 5 秒检测 EID
            </div>
            {eidCheckText}
            <div className="mt-4 border-t border-[#EAE0D0] pt-3.5 text-xs leading-5 text-[#475569]">
              <span className="font-semibold text-[#1E3A5F]">双卡小贴士：</span>
              国内主号关闭「数据漫游」保留来信功能，将旅行 eSIM 设为唯一「蜂窝数据」线路。
            </div>
          </div>

          <div className="rounded-[24px] border border-[#DCE4EF] bg-white p-5 lg:col-span-7">
            <div className="mb-4 flex items-center gap-2 text-xs font-bold text-[#1E3A5F]">
              <Smartphone className="h-4 w-4 text-[#1E3A5F]" />
              扫码 / 手动 LPA 安装步骤
            </div>
            <div className="divide-y divide-slate-100">
              {installSteps.map((s) => (
                <div key={s.step} className="flex items-start gap-3.5 py-3 first:pt-0 last:pb-0">
                  <span className="mt-0.5 font-mono text-xs font-bold text-[#B08D57]">{s.step}</span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">{s.title}</div>
                    <p className="mt-0.5 text-xs leading-5 text-slate-500">{s.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-[24px] border border-[#E5E7EB] bg-white p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-[#1E3A5F]">
            <HelpCircle className="h-4 w-4 text-[#B08D57]" />
            欧美航旅 eSIM 常见问题
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {faqItems.map((item) => (
              <div key={item.q} className="border-l-2 border-[#D4DEEC] pl-3.5">
                <h4 className="text-xs font-bold text-slate-900">{item.q}</h4>
                <p className="mt-1 text-xs leading-5 text-slate-600">{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    )));
  }

  // =========================================================================
  // 主题 3：环球远航商务 — 暖沙香槟金双阶段对比风
  // =========================================================================
  return localizeReactNodeForEn(__jlIsEn, ((
    <div
      className="space-y-6 text-sm text-[#292524]"
      data-testid="travel-esim-product-details"
      data-esim-theme={theme.key}
    >
      <section className="overflow-hidden rounded-[26px] border border-[#E6DAC8] bg-[#FDFBF7] p-6 sm:p-8">
        <div className="h-0.5 w-16 bg-[#B45309]/70" />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-[#92400E]">
            <QrCode className="h-3.5 w-3.5" />
            {theme.badgeText}
          </span>
          <span className="text-[11px] font-medium text-[#78716C]">
            {isManualDelivery ? "人工极速发码 · 无需邮寄" : "7×24h 自动秒发 · 无需邮寄"}
          </span>
        </div>
        <h2 className="mt-2.5 text-xl font-bold tracking-tight text-[#1C1917] sm:text-2xl">
          {product.name}
        </h2>
        <p className="mt-2 max-w-2xl text-[13px] leading-6 text-[#57534E]">
          {theme.highlightDesc} {theme.carrierHint}。
        </p>

        {planLabels.length > 0 ? (
          <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-[#ECE2D3] pt-4">
            <span className="mr-1 text-[11px] font-medium text-[#78716C]">可选规格：</span>
            {planLabels.map((label) => (
              <span key={label} className="rounded-full border border-[#E3D5BF] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#44403C]">
                {label}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* Two-phase visual comparison: Before Departure vs On Arrival */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-[24px] border border-[#E6DAC8] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#F2ECE1] pb-2.5">
            <span className="text-xs font-bold text-[#1C1917]">阶段一 · 出发前（国内 Wi-Fi）</span>
            <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#92400E]">不扣天数</span>
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-[#57534E]">
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" /><span>拨号 <code className="rounded bg-[#F5F0E6] px-1 font-mono font-bold text-[#1C1917]">*#06#</code> 确认有 32 位 EID，无运营商网络锁。</span></li>
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" /><span>在稳定 Wi-Fi 下扫码或粘贴 LPA 添加 eSIM，暂时关闭数据漫游。</span></li>
          </ul>
        </div>
        <div className="rounded-[24px] border border-[#E6DAC8] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#F2ECE1] pb-2.5">
            <span className="text-xs font-bold text-[#1C1917]">阶段二 · 落地后（目的地联网）</span>
            <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#065F46]">自动激活</span>
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-[#57534E]">
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" /><span>将「蜂窝数据」切换为旅行 eSIM 并开启该线路的「数据漫游」。</span></li>
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" /><span>国内主号保持待机但关数据漫游，免费接收银行/平台验证码。</span></li>
          </ul>
        </div>
      </section>

      <section className="rounded-[24px] border border-[#EAE0D0] bg-[#FAF6F0] p-5">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-[#44403C]">
          <AlertTriangle className="h-4 w-4 text-[#B45309]" />
          设备兼容性快速核对
        </div>
        {eidCheckText}
      </section>

      <section className="rounded-[24px] border border-[#E5E7EB] bg-white p-6">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-[#1C1917]">
          <HelpCircle className="h-4 w-4 text-[#B45309]" />
          常见问题解答
        </h3>
        <div className="divide-y divide-[#F1ECE4]">
          {faqItems.map((item) => (
            <div key={item.q} className="py-3.5 first:pt-0 last:pb-0">
              <h4 className="text-xs font-bold text-[#1C1917]">{item.q}</h4>
              <p className="mt-1 text-xs leading-6 text-[#57534E]">{item.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )));
}

export default TravelEsimProductDetails;
