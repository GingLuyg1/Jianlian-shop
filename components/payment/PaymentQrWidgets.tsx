"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Copy, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { PaymentRemainingText, useExpiryFlag } from "@/components/payment/PaymentCountdown";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { getQrPayloadOpenAction } from "@/lib/payments/payment-artifact-presentation.mjs";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { isRechargePastDue } from "@/lib/payments/recharge-expiry.mjs";
import type { RechargeRecord } from "@/lib/payments/recharge-utils";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { copyWithFeedback } from "@/lib/ui/copy-feedback";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { cn } from "@/lib/utils";
import {
  formatDate,
  formatMoney,
  getStatusText,
  type PaymentSession,
  type PaymentStatus,
} from "@/components/payment/payment-helpers";

export function LocalAddressQr({ value, networkLabel = "USDT-BEP20" }: { value: string; networkLabel?: string }) {
  const safeValue = String(value ?? "").trim();
  if (!safeValue) return null;
  return (
    <div
      role="img"
      aria-label={`${networkLabel} 收款地址本地二维码`}
      className="mx-auto flex h-[180px] w-[180px] items-center justify-center rounded-lg bg-white p-2"
    >
      <QRCodeSVG value={safeValue} size={164} level="M" bgColor="#ffffff" fgColor="#111827" />
    </div>
  );
}

export function LiuhaoyiRechargePaymentPanel({
  recharge,
  onRechargeChanged,
}: {
  recharge: RechargeRecord;
  onRechargeChanged: () => Promise<RechargeRecord | null>;
}) {
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [sessionStatus, setSessionStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const createStarted = useRef(false);
  const channel = recharge.channelCode === "wechat_pay" ? "wechat" : recharge.channelCode;
  const completed = String(recharge.status) === "succeeded";
  const providerPaid = sessionStatus === "paid";
  const effectiveExpiresAt = session?.expiresAt ?? recharge.expiresAt;
  const expiredByClock = useExpiryFlag(effectiveExpiresAt);
  const expired = sessionStatus === "expired" || expiredByClock || isRechargePastDue(effectiveExpiresAt);

  useEffect(() => {
    if (completed || expired) {
      setLoading(false);
      return;
    }
    if (createStarted.current && session) {
      setLoading(false);
      return;
    }
    createStarted.current = true;
    let active = true;
    void (async () => {
      try {
        const response = await fetchWithTimeout("/api/payments/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ businessType: "recharge", businessNo: recharge.rechargeNo, channel }),
        });
        const payload = await response.json().catch(() => null) as (PaymentSession & { error?: string; code?: string }) | null;
        if (payload?.code === "SESSION_FAILED_REQUIRES_REVIEW") {
          if (active) setError("此前支付会话创建结果未确认，请勿重复创建或付款，请刷新充值记录或联系客服。");
          return; // No retry: createStarted is UX only; the RPC is the safety boundary.
        }
        if (!response.ok || !payload?.sessionNo) throw new Error(payload?.error ?? "付款会话创建失败");
        if (active) {
          setSession(payload);
          setSessionStatus(payload.status);
        }
      } catch (sessionError) {
        if (active) setError(getOrderErrorMessage(sessionError, "付款会话创建失败"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (!session) createStarted.current = false;
    };
  }, [channel, completed, expired, recharge.rechargeNo, session]);

  useEffect(() => {
    if (!session?.sessionNo || completed || expired) return;
    let stopped = false;
    let inFlight = false;
    let timer: number | null = null;
    const schedule = () => {
      if (stopped) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void poll(), document.hidden ? 15000 : 4000);
    };
    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const response = await fetchWithTimeout(`/api/payments/status/${encodeURIComponent(session.sessionNo)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => null) as PaymentStatus | null;
        if (stopped || !response.ok || !payload) return;
        setSessionStatus(payload.status);
        if (payload.status === "paid") {
          await onRechargeChanged();
          return;
        }
      } catch {
        // Network error on a single poll must not throw unhandled rejection.
      } finally {
        inFlight = false;
      }
      schedule();
    };
    schedule();
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [completed, expired, onRechargeChanged, session?.sessionNo]);

  if (completed) {
    return <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><div className="font-semibold">充值成功</div><div className="mt-1">人民币余额入账由统一支付完成流程处理。</div></div>;
  }
  if (expired) return <ExpiredRechargeNotice rechargeNo={recharge.rechargeNo} />;
  if (loading) return <div className="flex items-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />正在获取付款信息...</div>;
  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}。请返回充值记录确认状态后再重试，勿重复创建或付款。</div>;
  if (!session) return null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">请核对金额后完成付款。支付结果以服务端异步回调和统一支付状态为准，请勿重复付款。</div>
      {session.providerExternalFeeDisclosure ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">{session.providerExternalFeeDisclosure}</div> : null}
      {providerPaid ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">支付渠道已确认付款，正在完成余额入账，请勿重复付款。</div> : null}
      {session.qrCodeValue ? (
        <LocalPaymentQr
          value={session.qrCodeValue}
          channelCode={recharge.channelCode}
          clientDevice={session.clientDevice}
        />
      ) : null}
      <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
        <Info label="应付金额" value={`${session.payableAmount.toFixed(2)} CNY`} strong />
        <Info label="支付状态" value={getStatusText(sessionStatus || session.status)} />
        <Info label="支付截止时间" value={formatDate(session.expiresAt)} />
        <Info label="待支付剩余时间" value={<PaymentRemainingText expiresAt={effectiveExpiresAt} />} />
      </div>
      {session.paymentUrl ? <Button asChild className="w-full"><a href={session.paymentUrl} target="_blank" rel="noreferrer">打开付款页面<ExternalLink className="ml-2 h-4 w-4" /></a></Button> : null}
      {!providerPaid && session.submitForm ? <Button type="button" className="w-full" onClick={() => submitPaymentForm(session.submitForm)}>打开付款页面<ExternalLink className="ml-2 h-4 w-4" /></Button> : null}
      {session.deepLinkUrl ? <Button asChild className="w-full" variant="outline"><a href={session.deepLinkUrl}>{recharge.channelCode === "wechat" ? "打开微信支付" : (recharge.channelCode === "alipay" || recharge.channelCode === "alipay_invoice") ? "打开支付宝支付" : "在支付客户端中打开"}<ExternalLink className="ml-2 h-4 w-4" /></a></Button> : null}
      {!session.qrCodeValue && !session.paymentUrl && !session.deepLinkUrl && !session.submitForm ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">渠道未返回可展示的付款入口，请勿付款并联系客服。</div> : null}
    </div>
  );
}

export function LocalPaymentQr({
  value,
  channelCode,
  clientDevice,
}: {
  value: string;
  channelCode?: string | null;
  clientDevice?: "pc" | "mobile" | "wechat" | "alipay";
}) {
  const mobileContext = clientDevice !== undefined && clientDevice !== "pc";
  const openAction = getQrPayloadOpenAction({ value, channelCode, clientDevice });
  const isExternalMobileWechatQr =
    (channelCode === "wechat" || channelCode === "wechat_pay") &&
    mobileContext &&
    clientDevice !== "wechat" &&
    !openAction;
  const instruction = channelCode === "wechat" || channelCode === "wechat_pay"
    ? isExternalMobileWechatQr
      ? "请截图保存二维码，打开微信「扫一扫」从相册识别完成支付"
      : mobileContext
        ? "请使用微信打开支付"
        : "请使用微信扫一扫完成支付"
    : channelCode === "alipay" || channelCode === "alipay_invoice"
      ? mobileContext
        ? "请使用支付宝打开支付"
        : "请使用支付宝扫码完成支付"
      : "请使用对应的支付应用扫码";

  return (
    <div className="min-w-0 rounded-xl bg-slate-50 p-4 text-center">
      {openAction ? (
        <Button asChild className="mb-4 min-h-11 w-full">
          <a href={openAction.href}>{openAction.label}<ExternalLink className="ml-2 h-4 w-4" /></a>
        </Button>
      ) : null}
      <div className="mx-auto inline-flex max-w-full rounded-lg bg-white p-2" data-local-payment-qr="true">
        <QRCodeSVG
          value={value}
          size={240}
          level="L"
          marginSize={4}
          title="支付二维码"
          className="h-auto max-w-full"
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{instruction}</p>
      {isExternalMobileWechatQr && /^https:\/\//i.test(value) ? (
        <div className="mt-3 space-y-1.5">
          <Button
            type="button"
            variant="outline"
            className="min-h-10 w-full"
            onClick={() =>
              void copyWithFeedback(
                value,
                "已复制支付链接，请粘贴到微信聊天中点击打开完成支付"
              )
            }
          >
            <Copy className="mr-2 h-4 w-4" />
            复制支付链接（粘贴到微信打开）
          </Button>
          <p className="text-[11px] text-muted-foreground">
            微信支付链接需在微信客户端内打开，复制后发到「文件传输助手」点击即可直接拉起支付。
          </p>
        </div>
      ) : null}
      {openAction ? <p className="mt-1 text-xs text-muted-foreground">{openAction.fallbackText}</p> : null}
    </div>
  );
}

export function ExpiredRechargeNotice({ rechargeNo }: { rechargeNo: string }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
      <div className="font-semibold">已过期 · 订单已自动关闭</div>
      <p className="mt-1">充值订单已超时关闭，请勿继续转账。如您已完成付款但会话已过期，请携带充值单号联系在线客服或提交工单处理。</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded bg-white px-2 py-1 text-xs">{rechargeNo}</code>
        <Button type="button" size="sm" variant="outline" onClick={() => void copyWithFeedback(rechargeNo)}>复制单号</Button>
        <Button type="button" size="sm" onClick={openPublicSupport}>联系在线客服</Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/faq">提交工单</Link>
        </Button>
      </div>
    </div>
  );
}


export function Bep20PaymentNoticeCard({ isTrc20 = false }: { isTrc20?: boolean }) {
  return (
    <Card className="lg:col-span-2">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">链上支付须知</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
          <li>
            {isTrc20
              ? "仅支持 USDT 通过 TRON Network（TRC20）转账。"
              : "仅支持 USDT 通过 BNB Smart Chain（BEP20）转账。"}
          </li>
          <li>请保证收款地址实际到账金额与页面应付金额完全一致。</li>
          <li>交易所或钱包可能收取提现费、网络费，相关手续费需由付款方另行承担，不能从应付金额中扣除。</li>
          <li>订单创建时会锁定本单汇率、应付 USDT 和付款期限，请在有效期内完成转账。</li>
          <li>
            {isTrc20
              ? "TRC20 转账上链确认后系统将自动识别并秒级发卡，无需手动填写 TxHash。"
              : "超额到账部分将在核验后按订单规则转换为站内余额。"}
          </li>
          <li>订单过期后请勿继续转账；如已转账或遇到异常，请联系在线客服并提供订单号和 TxHash。</li>
          <li>
            {isTrc20
              ? "请勿通过 BEP20、ERC20、opBNB 或其他网络付款。"
              : "请勿通过 ERC20、TRC20、opBNB 或其他网络付款。"}
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

export function Info({
  label,
  value,
  strong,
  copyable,
  onCopy,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  copyable?: boolean;
  onCopy?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      {copyable ? (
        <button type="button" onClick={onCopy} className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-medium text-foreground">
          <span className="truncate">{value}</span>
          <Copy className="h-3.5 w-3.5 shrink-0" />
        </button>
      ) : (
        <span className={cn("min-w-0 truncate text-right", strong && "font-semibold text-primary")}>{value}</span>
      )}
    </div>
  );
}
