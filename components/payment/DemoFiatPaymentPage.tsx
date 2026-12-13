"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ClipboardList,
  Clock3,
  Copy,
  Headphones,
  KeyRound,
  Loader2,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { FiatPaymentSafetyNoticeModal } from "@/components/payment/FiatPaymentSafetyNoticeModal";
import { Info, LocalPaymentQr } from "@/components/payment/PaymentQrWidgets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildOrderSuccessGuide } from "@/lib/orders/order-success-guide.mjs";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

type DemoChannel = "wechat" | "alipay";
type DemoStage = "paying" | "redirecting" | "delivered";

const DEMO_PRODUCT_NAME = "美区 Apple ID | 无密保可改密 | 独享 | 新号";

const CHANNEL_META: Record<
  DemoChannel,
  {
    label: string;
    short: string;
    iconBg: string;
    badgeClass: string;
    mobileHeadBg: string;
    feeHint: string;
    amount: string;
    qrDemoValue: string;
    orderNo: string;
    sessionNo: string;
  }
> = {
  wechat: {
    label: "微信支付",
    short: "微",
    iconBg: "bg-gradient-to-br from-[#07c160] to-[#059669]",
    badgeClass: "border-emerald-200/90 bg-emerald-50/85 text-emerald-800",
    mobileHeadBg: "from-emerald-50/90 via-white/75 to-white/60",
    feeHint: "含微信通道费率 4.5%",
    amount: "¥20.50",
    qrDemoValue: "https://www.jianlian.shop/payment?demo=wechat_standalone_preview",
    orderNo: "JL2026121318101899916",
    sessionNo: "PAY-WX-DEMO-99916",
  },
  alipay: {
    label: "支付宝",
    short: "支",
    iconBg: "bg-gradient-to-br from-[#1677ff] to-[#0284c7]",
    badgeClass: "border-sky-200/90 bg-sky-50/85 text-sky-800",
    mobileHeadBg: "from-sky-50/90 via-white/75 to-white/60",
    feeHint: "含支付宝通道费率 3.0%",
    amount: "¥20.19",
    qrDemoValue: "https://www.jianlian.shop/payment?demo=alipay_standalone_preview",
    orderNo: "JL2026121318101899918",
    sessionNo: "PAY-ALI-DEMO-99918",
  },
};

/**
 * 独立路由版站内微信 / 支付宝收银台本地预览页：
 * - 1:1 复刻正式 `/payment`（OrderPaymentPage）独立液态玻璃双拼收银台与已发货交付视图；
 * - 仅弹出唯一一层防投诉提示弹窗，收到支付成功回调后自动无缝切换至既有发货交付态（不触碰真实通道）。
 */
export function DemoFiatPaymentPage({
  initialChannel = "wechat",
}: {
  initialChannel?: DemoChannel;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [channel, setChannel] = useState<DemoChannel>(initialChannel);
  const [stage, setStage] = useState<DemoStage>("paying");
  const [noticeOpen, setNoticeOpen] = useState(true);
  const [remainingSeconds, setRemainingSeconds] = useState(14 * 60 + 52);

  useEffect(() => {
    setChannel(initialChannel);
    setStage("paying");
    setNoticeOpen(true);
  }, [initialChannel]);

  useEffect(() => {
    if (stage !== "paying") return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const meta = CHANNEL_META[channel];
  const mins = String(Math.floor(remainingSeconds / 60)).padStart(2, "0");
  const secs = String(remainingSeconds % 60).padStart(2, "0");

  const successGuide = buildOrderSuccessGuide({
    orderNo: meta.orderNo,
    productName: DEMO_PRODUCT_NAME,
    productSlug: "appleid-new-us",
    deliveryType: "automatic",
    isShippingOrder: false,
  });

  const handleSimulatePaidCallback = () => {
    setNoticeOpen(false);
    setStage("redirecting");
    window.setTimeout(() => {
      setStage("delivered");
      toast.success("已收到支付成功通知，自动切换至站内发货交付页");
    }, 850);
  };

  const handleSwitchChannel = (next: DemoChannel) => {
    setChannel(next);
    setStage("paying");
    setNoticeOpen(false);
  };

  return (
    <PublicLayout>
      <div
        data-testid="standalone-fiat-payment-page"
        className="mx-auto w-full max-w-[1100px] pb-16 pt-2 sm:pt-4"
      >
        {/* 顶部独立收银台面包屑与微信/支付宝切换条 */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/"
              onClick={(event) => {
                startStorefrontPageExit(
                  event,
                  pathname || "/payment/demo",
                  "/",
                  () => router.push("/"),
                  () => router.prefetch("/")
                );
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#241B15]/12 bg-white/85 px-3.5 text-xs font-semibold text-[#241B15] shadow-2xs transition hover:border-[#241B15]/28 hover:bg-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回首页</span>
            </Link>
            <div className="inline-flex rounded-full border border-[#E5D7C6] bg-white/90 p-0.5 shadow-2xs">
              <button
                type="button"
                data-testid="standalone-channel-wechat"
                onClick={() => handleSwitchChannel("wechat")}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all",
                  channel === "wechat"
                    ? "bg-[#07c160] text-white shadow-xs"
                    : "text-[#5C4B3E] hover:text-[#241B15]"
                )}
              >
                微信付款页
              </button>
              <button
                type="button"
                data-testid="standalone-channel-alipay"
                onClick={() => handleSwitchChannel("alipay")}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all",
                  channel === "alipay"
                    ? "bg-[#1677ff] text-white shadow-xs"
                    : "text-[#5C4B3E] hover:text-[#241B15]"
                )}
              >
                支付宝付款页
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {stage === "paying" ? (
              <>
                <button
                  type="button"
                  data-testid="standalone-trigger-safety-modal"
                  onClick={() => setNoticeOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/90 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>查看防投诉提示</span>
                </button>
                <button
                  type="button"
                  data-testid="standalone-simulate-paid"
                  onClick={handleSimulatePaidCallback}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#241B15] px-3.5 py-1.5 text-xs font-semibold text-[#FAF6EF] shadow-xs transition hover:bg-[#3A2D24]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#F2B58A]" />
                  <span>模拟支付成功 → 跳转发货页</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStage("paying");
                  setNoticeOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5D7C6] bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-[#241B15] hover:bg-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>返回付款页演示</span>
              </button>
            )}
          </div>
        </div>

        {/* 独立页内容：支付中 -> 自动跳转中 -> 1:1 复刻既有 OrderPaymentPage 发货交付视图 */}
        {stage === "redirecting" ? (
          <div className="flex min-h-[460px] flex-col items-center justify-center rounded-[28px] border border-white/85 bg-white/80 p-8 text-center shadow-[0_24px_60px_-24px_rgba(133,82,43,0.2)]">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
            <h1 className="mt-5 text-xl font-extrabold text-[#241B15]">
              已确认收款 · 正在自动切换发货交付页...
            </h1>
            <p className="mt-2 text-sm text-[#6E5C4E]">
              服务端已核验 {meta.label} 回调凭证（{meta.orderNo}），正在呈现您的自动交付内容。
            </p>
          </div>
        ) : stage === "delivered" ? (
          /* 1:1 对齐既有 OrderPaymentPage isPaidSuccessView 双拼液态玻璃发货交付页 */
          <div
            data-testid="standalone-demo-delivered-view"
            className="overflow-hidden rounded-[28px] border border-white/85 bg-white/65 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.22)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl lg:grid lg:grid-cols-[minmax(0,1.28fr)_minmax(320px,0.92fr)]"
          >
            {/* 左栏：交付状态 + 自动发卡内容 + 订单摘要 */}
            <div className="flex flex-col justify-between gap-5 bg-white/70 px-5 py-6 sm:px-7 lg:px-8 lg:py-7">
              <div className="space-y-5">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs">
                        <PackageCheck className="h-5 w-5" />
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <h1 className="text-lg font-extrabold leading-snug tracking-tight text-slate-900 sm:text-xl">
                          支付成功 · 已完成交付
                        </h1>
                        <span className="inline-flex items-center rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          {meta.label}
                        </span>
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 whitespace-nowrap border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-800">
                      已完成
                    </Badge>
                  </div>
                  <p className="text-xs leading-5 text-slate-600 sm:text-[13px]">
                    交付内容已在下方就绪，请点击一键复制并妥善保存（同步发送至您的下单联系邮箱）。
                  </p>
                </div>

                {/* 卡密交付盒 */}
                <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/60 via-white to-[#FFFBF5] p-4 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 sm:text-sm">
                      <KeyRound className="h-4 w-4 text-[#C24D18]" />
                      <span>专属交付内容（演示样例 · 正式订单同构呈现）</span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => toast.success("演示交付内容已复制")}
                      className="h-8 rounded-xl border-orange-200 bg-white text-xs font-semibold text-[#c2410c] hover:bg-orange-50"
                    >
                      <Copy className="mr-1.5 h-3.5 w-3.5" />
                      一键复制
                    </Button>
                  </div>
                  <div className="mt-3 rounded-xl border border-[#EDE2D4] bg-white/95 p-3.5 font-mono text-xs leading-6 text-slate-800 select-all">
                    <div>商品：{DEMO_PRODUCT_NAME}</div>
                    <div>账号：demo-us-account@example.invalid</div>
                    <div>密码：DemoPass#2026（本地流程演示，非真实账号）</div>
                    <div>提醒：仅从 App Store 登录下载，切勿登录系统 iCloud</div>
                  </div>
                </div>

                {/* 订单凭证摘要 */}
                <div className="space-y-2 rounded-2xl border border-white/90 bg-white/80 p-4 text-xs shadow-xs">
                  <Info label="订单编号" value={meta.orderNo} copyable onCopy={() => toast.success("演示单号已复制")} />
                  <Info label="支付单号" value={meta.sessionNo} />
                  <Info label="支付方式" value={meta.label} />
                  <Info label="实付金额" value={meta.amount} />
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100/80 pt-2">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-xs text-emerald-700">
                      已支付
                    </Badge>
                  </div>
                </div>
              </div>

              {/* 底部主操作按钮（与既有 OrderPaymentPage 一致） */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button variant="outline" className="flex-1 rounded-xl border-white/85 bg-white/80 hover:bg-white" asChild>
                  <Link href="/account/orders">
                    <ClipboardList className="mr-2 h-4 w-4" />
                    查看订单详情
                  </Link>
                </Button>
                <Button className="flex-1 rounded-xl bg-gradient-to-r from-[#D96325] to-[#C24D18] text-white shadow-sm hover:brightness-105" asChild>
                  <Link href="/products/all">
                    <ShoppingBag className="mr-2 h-4 w-4" />
                    继续逛逛
                  </Link>
                </Button>
              </div>
            </div>

            {/* 右栏：1:1 复刻暖米金液态玻璃 QUICK START GUIDE 专属上手指南 */}
            <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/88 via-[#fceddc]/78 to-[#f6e3cc]/72 px-5 py-6 sm:px-7 lg:border-l lg:border-white/80 lg:px-6 lg:py-7">
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-extrabold tracking-wider text-[#9a3412]">
                    QUICK START GUIDE
                  </div>
                  <h2 className="mt-1 text-base font-extrabold text-slate-900 sm:text-[17px]">
                    专属上手指南 & 快捷入口
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    按下面步骤操作，大部分使用与核验问题 1 分钟即可自助完成
                  </p>
                </div>

                <div className="space-y-3 rounded-2xl border border-white/90 bg-white/75 p-4 shadow-xs">
                  {successGuide.steps.map((step, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-xs leading-5 text-slate-700">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#D96325] to-[#C24D18] text-[11px] font-extrabold text-white">
                        {idx + 1}
                      </span>
                      <span className="min-w-0">{step.text}</span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <Link
                    href="/tutorials"
                    className="flex flex-col gap-1 rounded-2xl border border-white/85 bg-white/75 p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-orange-200 hover:bg-white"
                  >
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <BookOpen className="h-4 w-4 text-orange-600" />
                      <span>官方使用教程</span>
                    </div>
                    <div className="text-[11px] leading-4 text-slate-500">查看图文登录与改密指南</div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => openPublicSupport()}
                    className="flex flex-col gap-1 rounded-2xl border border-white/85 bg-white/75 p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-orange-200 hover:bg-white"
                  >
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Headphones className="h-4 w-4 text-orange-600" />
                      <span>在线客服协助</span>
                    </div>
                    <div className="text-[11px] leading-4 text-slate-500">首登异常随时联系专员</div>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-amber-200/75 bg-amber-50/75 p-3 text-[11.5px] leading-5 text-amber-900">
                正式支付路由 `/payment?order=...` 与发货页 `/order-success` 已完整集成此交付闭环，收到回调后自动呈现，无需手动刷新。
              </div>
            </div>
          </div>
        ) : (
          /* 1:1 独立页液态玻璃双拼收银工作台（与正式 /payment 路由同构） */
          <div className="overflow-hidden rounded-[28px] border border-white/85 bg-white/75 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.22)] ring-1 ring-inset ring-white/75 lg:grid lg:grid-cols-[minmax(0,1.28fr)_minmax(320px,0.92fr)]">
            {/* 移动端头带 */}
            <div className={cn("flex items-center justify-between gap-3 border-b border-orange-100/70 bg-gradient-to-r px-5 py-4 lg:hidden", meta.mobileHeadBg)}>
              <div className="flex items-center gap-2.5">
                <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white shadow-xs", meta.iconBg)}>
                  {meta.short}
                </div>
                <div>
                  <div className="text-[15px] font-bold text-slate-900">{meta.label}</div>
                  <div className="text-[11px] text-slate-500">独立站内收银台 · 自动核验跳转发货</div>
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/80 px-2.5 py-1 text-xs font-bold tabular-nums text-[#c2410c]">
                <span className="h-2 w-2 animate-pulse rounded-full bg-orange-500" />
                <span>{mins}:{secs}</span>
              </div>
            </div>

            {/* 左栏：独立页面扫码核心工作台 */}
            <div className="flex flex-col justify-between gap-6 bg-white/72 px-5 py-7 sm:px-8 lg:px-10 lg:py-9">
              {/* 顶部三步进度条（强制单行紧凑，不折孤字） */}
              <div className="hidden items-center justify-between gap-2 lg:flex">
                <div className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-slate-400">
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-700">
                      <Check className="h-3 w-3" />
                    </span>
                    创建订单
                  </span>
                  <span className="h-px w-5 bg-orange-200/80" />
                  <span className="inline-flex items-center gap-1.5 text-slate-900">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C85A26] text-[11px] font-bold text-white shadow-xs">
                      2
                    </span>
                    扫码付款
                  </span>
                  <span className="h-px w-5 bg-orange-200/80" />
                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200/80 text-[11px] font-bold text-slate-500">
                      3
                    </span>
                    自动发货
                  </span>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/70">
                  本地预览 · 非真实支付
                </span>
              </div>

              {/* 居中扫码区 */}
              <div className="flex flex-col items-center py-2 text-center">
                <div className={cn("mb-5 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold shadow-xs", meta.badgeClass)}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{meta.label} · 请扫码完成付款</span>
                </div>

                <LocalPaymentQr
                  value={meta.qrDemoValue}
                  channelCode={channel}
                  clientDevice="pc"
                />

                <p className="mt-5 max-w-md text-xs leading-5 text-slate-500">
                  当前为独立收银页面，收到支付成功回调后系统将自动切换至发货交付页呈现卡密，请勿重复扫码付款。
                </p>
              </div>

              {/* 底部快捷按钮 */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => toast.info("演示模式：正式页点击后立即向服务端查询最新支付状态")}
                  className="rounded-xl border-orange-200/80 bg-orange-50/75 text-xs font-semibold text-[#c2410c] hover:bg-orange-100/80"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  刷新支付状态
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openPublicSupport()}
                  className="rounded-xl border-slate-200/80 bg-white text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Headphones className="mr-1.5 h-3.5 w-3.5" />
                  支付遇到问题？
                </Button>
              </div>
            </div>

            {/* 右栏：暖米金液态玻璃凭证侧栏 + 防投诉常驻提示 */}
            <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/92 via-[#fceddc]/82 to-[#f6e3cc]/76 px-5 py-7 sm:px-7 lg:border-l lg:border-white/80 lg:py-9">
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-bold tracking-wider text-[#9a3412]">订单付款摘要</div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-3xl font-black tracking-tight tabular-nums text-slate-900">
                      {meta.amount}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">应付总额</span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#9a3412]/80">{meta.feeHint}</div>
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-white/90 bg-white/78 px-4 py-3.5 shadow-xs">
                  <div>
                    <div className="text-xs font-medium text-slate-500">支付剩余时间</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">超时将自动关闭订单</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xl font-black tabular-nums tracking-tight text-[#c2410c]">
                    <Clock3 className="h-4 w-4 text-orange-500" />
                    <span>{mins}:{secs}</span>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-2xl border border-white/90 bg-white/78 p-4 text-xs shadow-xs">
                  <div className="rounded-xl border border-orange-100/80 bg-[#fffaf5] p-3">
                    <div className="font-bold leading-snug text-slate-900">
                      {DEMO_PRODUCT_NAME}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">自动发货 · 质保首登</div>
                  </div>
                  <Info
                    label="订单编号"
                    value={meta.orderNo}
                    copyable
                    onCopy={() => toast.success("演示单号已复制")}
                  />
                  <Info label="支付单号" value={meta.sessionNo} />
                  <Info label="支付方式" value={meta.label} />
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100/80 pt-2">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className="border-amber-200 bg-amber-50 text-xs text-amber-800">
                      待扫码支付
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-xl border border-rose-200/85 bg-rose-50/85 px-3.5 py-3 text-[11.5px] leading-5 text-rose-800">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">
                      如有未发货或售后问题请直接联系本站客服，切勿点击账单「对订单有疑问」发起通道投诉。
                    </span>
                    <button
                      type="button"
                      onClick={() => setNoticeOpen(true)}
                      className="shrink-0 font-bold text-rose-700 underline underline-offset-2 hover:text-rose-900"
                    >
                      查看提示
                    </button>
                  </div>
                </div>
                <div className="text-[11.5px] leading-5 text-slate-600">
                  🔒 独立加密收银页面 · 付款成功后自动切换并展示交付内容。
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 唯一一层防投诉提示弹窗（不与其他业务弹窗叠加） */}
      <FiatPaymentSafetyNoticeModal
        open={stage === "paying" && noticeOpen}
        onAcknowledge={() => setNoticeOpen(false)}
        amountDisplay={meta.amount}
        referenceNo={meta.orderNo}
        channelLabel={`${meta.label}（站内独立收银页）`}
        countdownSeconds={3}
      />
    </PublicLayout>
  );
}
