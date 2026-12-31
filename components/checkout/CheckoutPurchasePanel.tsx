"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MarqueePlaceholderInput } from "@/components/ui/MarqueePlaceholderInput";
import MuseInviteCodeInput from "@/components/checkout/MuseInviteCodeInput";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import { isClaudeManualVerificationProduct } from "@/lib/products/claude-manual-catalog.mjs";
import { isMuseInviteBoostProduct } from "@/lib/products/detail-matchers";
import { expectedSiteFeeRateForChannel, isOnlineFiatChannel } from "@/lib/payments/online-payment-policy.mjs";
import { openPublicSupport } from "@/lib/support/open-public-support";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { CheckoutState } from "@/hooks/checkout/useCheckoutState";
import { PaymentMethodSelect } from "@/components/checkout/CheckoutPaymentMethodSelect";
import { CheckoutAddonsCard } from "@/components/checkout/CheckoutAddonsCard";
import { SkuSelector } from "@/components/checkout/CheckoutProductWidgets";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

export function CheckoutPurchasePanel({
  checkout,
  product,
  headerSlot,
  noticeSlot,
  footerSlot,
  testId = "checkout-purchase-panel",
}: {
  checkout: CheckoutState;
  product: Product;
  headerSlot?: ReactNode;
  noticeSlot?: ReactNode;
  footerSlot?: ReactNode;
  testId?: string;
}) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const [guestTurnstileInteractive, setGuestTurnstileInteractive] = useState(false);
  const [guestTurnstileError, setGuestTurnstileError] = useState(false);
  const showGuestTurnstileCard = guestTurnstileInteractive || guestTurnstileError;
  const {
    isModal,
    isMobile,
    router,
    settings,
    email,
    setEmail,
    museInviteCode,
    setMuseInviteCode,
    museInviteCodeTouched,
    setMuseInviteCodeTouched,
    customerName,
    setCustomerName,
    customerPhone,
    setCustomerPhone,
    shippingAddress,
    setShippingAddress,
    setShippingRegion,
    customerNote,
    setCustomerNote,
    quantity,
    setQuantity,
    quantityDraft,
    setQuantityDraft,
    paymentMethod,
    paymentChannels,
    paymentDropdownOpen,
    setPaymentDropdownOpen,
    paymentDropdownRef,
    confirmed,
    setConfirmed,
    fieldErrors,
    clearFieldError,
    couponCode,
    setCouponCode,
    appliedCoupon,
    setAppliedCoupon,
    couponLoading,
    couponError,
    setCouponError,
    setTermsOpen,
    setSelectedSkuId,
    productLoading,
    submitLoading,
    balanceStatus,
    availableBalance,
    isGuestUser,
    balanceError,
    balanceRequiresLogin,
    pendingBalanceOrder,
    guestTurnstileSiteKey,
    guestTurnstileToken,
    setGuestTurnstileToken,
    setGuestTurnstileResetSignal,
    guestTurnstileResetSignal,
    needsGuestTurnstile,
    loadAccountBalance,
    skuOptions,
    selectedSku,
    hasSku,
    isMuseBoostOrder,
    isBitrefillOrder,
    maxOrderQuantity,
    applyQuantityChange,
    isShippingProduct,
    isPurchasable,
    selectedPaymentChannel,
    selectedPaymentUnavailable,
    orderAmount,
    addonAmount,
    effectiveOrderAmount,
    availableAddons,
    selectedAddonIds,
    selectedAddons,
    addonsDisabledByQuantity,
    toggleAddon,
    balanceSummary,
    handleApplyCoupon,
    balanceSubmissionBlockReason,
    orderConfigurationLocked,
    checkoutFeeSummary,
    submitButtonLabel,
    submitButtonDisabled,
    amountLabel,
    submitAmountLabel,
    currentCheckoutUrl,
    rechargeReturnTo,
    handleSelectPaymentMethod,
    handleSubmit,
    paymentLimitProfile,
    paymentOverLimit,
    effectiveFiatSingleLimitCny,
    setRiskDialogState,
    setAmountLimitDialogOpen,
  } = checkout;

  return localizeReactNodeForEn(__jlIsEn, (
    <Card
      id="checkout-purchase-card"
      data-testid={testId}
      className={cn(
        "scroll-mt-32 h-auto min-h-0 overflow-hidden !rounded-[26px]",
        isModal ? "lg:flex-1" : "lg:h-full",
        isMobile && "!rounded-none !border-0 !bg-transparent !shadow-none"
      )}
    >
      <CardContent className={cn("flex h-full min-h-0 flex-col bg-white p-4", isMobile && "!bg-transparent !p-1")}>
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-1 -mx-1 py-0.5 lg:overflow-y-auto sidebar-scroll">
          {headerSlot ? <div className="shrink-0">{headerSlot}</div> : null}
          {noticeSlot ? <div className="shrink-0">{noticeSlot}</div> : null}
          {hasSku && skuOptions.length > 1 ? (
            <div
              data-testid="checkout-sku-scroll"
              data-sku-expanded={!paymentDropdownOpen ? "true" : "false"}
              className={cn(
                "min-h-[84px] overflow-y-auto px-1 py-1 -mx-1 pr-1.5 sidebar-scroll transition-[max-height] duration-300 ease-apple",
                paymentDropdownOpen
                  ? "shrink-0 lg:max-h-[112px]"
                  : "flex-[0_1_auto] lg:max-h-[340px]"
              )}
            >
              <SkuSelector
                options={skuOptions}
                selectedSkuId={selectedSku.id}
                onSelectSku={setSelectedSkuId}
                disabled={orderConfigurationLocked}
              />
            </div>
          ) : null}

          <div className="flex shrink-0 flex-col gap-3 px-1 -mx-1 py-0.5">
            <div className="shrink-0">
              <label htmlFor="checkout-email-input" className="mb-1 block text-xs font-medium">
                <span className="text-red-500">*</span>联系邮箱
                {isShippingProduct && (
                  <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                    （用于接收订单及物流发货单号）
                  </span>
                )}
              </label>
              <MarqueePlaceholderInput
                id="checkout-email-input"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldErrors.email) clearFieldError("email");
                }}
                placeholder={
                  isShippingProduct
                    ? "请输入接收物流通知的邮箱"
                    : "请输入接收卡密的邮箱"
                }
                aria-invalid={Boolean(fieldErrors.email)}
                className={cn(
                  "h-9 rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm",
                  fieldErrors.email && "border-red-400 bg-red-50/40 ring-1 ring-red-300 focus-visible:ring-red-400"
                )}
                overlayClassName="text-xs md:text-sm"
                disabled={orderConfigurationLocked}
              />
              {fieldErrors.email ? (
                <p data-testid="checkout-error-email" className="mt-1 text-[11px] font-medium text-red-600">
                  {fieldErrors.email}
                </p>
              ) : null}
            </div>

            {isMuseInviteBoostProduct(product) ? (
              <div>
                <MuseInviteCodeInput
                  value={museInviteCode}
                  onChange={(nextCode) => {
                    setMuseInviteCode(nextCode);
                    if (fieldErrors.museInviteCode) clearFieldError("museInviteCode");
                  }}
                  disabled={orderConfigurationLocked}
                  error={museInviteCodeTouched || Boolean(fieldErrors.museInviteCode)}
                  onBlurComplete={() => setMuseInviteCodeTouched(true)}
                />
                {fieldErrors.museInviteCode ? (
                  <p data-testid="checkout-error-muse-code" className="mt-1 text-[11px] font-medium text-red-600">
                    {fieldErrors.museInviteCode}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="shrink-0">
              <label htmlFor="checkout-coupon" className="mb-1 block text-xs font-medium">优惠券</label>
              <div className="flex items-center gap-1.5">
                <MarqueePlaceholderInput
                  id="checkout-coupon"
                  value={couponCode}
                  onChange={(event) => {
                    setCouponCode(event.target.value);
                    if (appliedCoupon) setAppliedCoupon(null);
                    if (couponError) setCouponError("");
                  }}
                  maxLength={40}
                  autoComplete="off"
                  placeholder="请输入优惠券码"
                  disabled={orderConfigurationLocked || couponLoading}
                  wrapperClassName="flex-1"
                  className="h-9 rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm"
                  overlayClassName="text-xs md:text-sm"
                />
                {appliedCoupon ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0 rounded-xl px-2.5 text-xs"
                    disabled={orderConfigurationLocked}
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponCode("");
                      setCouponError("");
                    }}
                  >
                    取消
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0 rounded-xl px-3 text-xs"
                    disabled={orderConfigurationLocked || couponLoading || !couponCode.trim()}
                    onClick={() => void handleApplyCoupon()}
                  >
                    {couponLoading ? "核验中" : "使用"}
                  </Button>
                )}
              </div>
              {appliedCoupon ? (
                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                  {addonAmount > 0
                    ? `已使用 ${appliedCoupon.name}，商品立减 ¥${appliedCoupon.appliedDiscount.toFixed(2)}（商品 ¥${appliedCoupon.finalAmount.toFixed(2)} + 增值服务 ¥${addonAmount.toFixed(2)} = 实付 ¥${effectiveOrderAmount.toFixed(2)}）`
                    : `已使用 ${appliedCoupon.name}，立减 ¥${appliedCoupon.appliedDiscount.toFixed(2)}（原价 ¥${orderAmount.toFixed(2)} → 实付 ¥${appliedCoupon.finalAmount.toFixed(2)}）`}
                </p>
              ) : couponError ? (
                <p className="mt-1 text-[11px] text-red-600">{couponError}</p>
              ) : null}
            </div>

            <div className="shrink-0">
              <label className="mb-1 block text-xs font-medium">
                提交信息或备注
              </label>
              <MarqueePlaceholderInput
                value={customerNote}
                onChange={(event) => setCustomerNote(event.target.value)}
                placeholder={
                  isClaudeManualVerificationProduct(product)
                    ? "建议留 Telegram 用户名或微信方便客服对接（勿填密码或证件信息）"
                    : settings.default_order_note_hint
                }
                className="h-9 rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm"
                overlayClassName="text-xs md:text-sm"
              />
            </div>

            {isShippingProduct ? (
              <div className="grid shrink-0 grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="checkout-customer-name" className="mb-1 block text-xs font-medium">
                    <span className="text-red-500">*</span>收件人姓名
                  </label>
                  <Input
                    id="checkout-customer-name"
                    value={customerName}
                    onChange={(event) => {
                      setCustomerName(event.target.value);
                      if (fieldErrors.customerName) clearFieldError("customerName");
                    }}
                    placeholder="收件人姓名"
                    aria-invalid={Boolean(fieldErrors.customerName)}
                    className={cn(
                      "h-9 w-full rounded-xl border-slate-200/90 bg-slate-50 px-2.5 text-base md:text-sm",
                      fieldErrors.customerName && "border-red-400 bg-red-50/40 ring-1 ring-red-300"
                    )}
                  />
                  {fieldErrors.customerName ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.customerName}</p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="checkout-customer-phone" className="mb-1 block text-xs font-medium">
                    <span className="text-red-500">*</span>联系电话
                  </label>
                  <Input
                    id="checkout-customer-phone"
                    value={customerPhone}
                    onChange={(event) => {
                      setCustomerPhone(event.target.value);
                      if (fieldErrors.customerPhone) clearFieldError("customerPhone");
                    }}
                    placeholder="联系电话"
                    inputMode="tel"
                    autoComplete="tel"
                    aria-invalid={Boolean(fieldErrors.customerPhone)}
                    className={cn(
                      "h-9 w-full rounded-xl border-slate-200/90 bg-slate-50 px-2.5 text-base md:text-sm",
                      fieldErrors.customerPhone && "border-red-400 bg-red-50/40 ring-1 ring-red-300"
                    )}
                  />
                  {fieldErrors.customerPhone ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.customerPhone}</p>
                  ) : null}
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="checkout-shipping-address" className="mb-1 block text-xs font-medium">
                    <span className="text-red-500">*</span>详细地址
                  </label>
                  <Input
                    id="checkout-shipping-address"
                    value={shippingAddress}
                    onChange={(event) => {
                      const nextAddress = event.target.value;
                      setShippingAddress(nextAddress);
                      setShippingRegion(nextAddress);
                      if (fieldErrors.shippingAddress) clearFieldError("shippingAddress");
                    }}
                    placeholder="请输入省市区街道门牌等详细收货地址"
                    aria-invalid={Boolean(fieldErrors.shippingAddress)}
                    className={cn(
                      "h-9 w-full rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm",
                      fieldErrors.shippingAddress && "border-red-400 bg-red-50/40 ring-1 ring-red-300"
                    )}
                  />
                  {fieldErrors.shippingAddress ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.shippingAddress}</p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-auto flex shrink-0 flex-col gap-2.5 pt-3">
          <div className="shrink-0 border-t border-border pt-3">
            <div className="mb-1 text-xs font-medium text-muted-foreground">
              支付方式
            </div>
            <PaymentMethodSelect
              open={paymentDropdownOpen}
              selected={paymentMethod}
              rootRef={paymentDropdownRef}
              onOpenChange={setPaymentDropdownOpen}
              onSelect={handleSelectPaymentMethod}
              channels={paymentChannels}
              rechargeHref={rechargeReturnTo}
              isGuestUser={isGuestUser}
              availableBalance={availableBalance}
              balanceInsufficient={!isGuestUser && balanceSummary.kind === "ready" && !balanceSummary.sufficient}
              disabled={productLoading || submitLoading}
            />
            {selectedPaymentUnavailable ? (
              <p className="mt-1.5 text-xs text-amber-700">
                该支付方式暂未开放，不会生成二维码、钱包地址或假支付结果。
              </p>
            ) : null}
            {!selectedPaymentUnavailable && paymentOverLimit ? (
              <div
                data-testid="checkout-payment-over-limit-warning"
                data-no-currency-convert="true"
                className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50/85 px-2 py-1 text-[11px] leading-4 font-medium text-rose-700"
              >
                <span className="min-w-0 flex-1 break-words">
                  超 ¥{effectiveFiatSingleLimitCny} 限额：{isGuestUser ? "登录 / " : ""}换余额·USDT 或拆单
                </span>
                {paymentLimitProfile &&
                (paymentLimitProfile.newAccountRestricted || paymentLimitProfile.blockFiatOrder) ? (
                  <button
                    type="button"
                    className="shrink-0 whitespace-nowrap rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[11px] leading-none font-medium text-rose-700 transition-colors hover:bg-rose-50"
                    onClick={() => {
                      setRiskDialogState({
                        kind: paymentLimitProfile.blockFiatOrder ? "fiat_blocked" : "new_account_risk",
                        title: paymentLimitProfile.blockFiatOrder
                          ? "当前账号暂不支持法币在线支付"
                          : `新账号风控保护（单笔上限 ¥${effectiveFiatSingleLimitCny}）`,
                        message: paymentLimitProfile.blockFiatOrder
                          ? "当前账号已开启法币支付保护，请联系客服处理或切换余额 / USDT 支付。"
                          : `新注册账号在 24 小时保护期内单笔微信 / 支付宝限额为 ¥${effectiveFiatSingleLimitCny}（不含手续费），联系客服核验后可提前解除。`,
                        limitCny: effectiveFiatSingleLimitCny,
                        tierLabel: paymentLimitProfile.tierLabel,
                        nextTierHint: paymentLimitProfile.nextTierHint,
                        isNewAccountRisk: paymentLimitProfile.newAccountRestricted,
                      });
                      setAmountLimitDialogOpen(true);
                    }}
                  >
                    客服
                  </button>
                ) : null}
              </div>
            ) : null}
            {!selectedPaymentUnavailable &&
            !paymentOverLimit &&
            isOnlineFiatChannel(paymentMethod) &&
            paymentLimitProfile &&
            (paymentLimitProfile.newAccountRestricted || paymentLimitProfile.blockFiatOrder) ? (
              <div
                data-testid="checkout-payment-limit-banner"
                data-no-currency-convert="true"
                className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-slate-200/80 bg-slate-50/90 px-2 py-1 text-[11px] leading-4 text-slate-600"
              >
                <span className="min-w-0 flex-1 break-words font-medium text-slate-600">
                  {paymentLimitProfile.blockFiatOrder
                    ? "暂不支持法币在线支付"
                    : isGuestUser
                      ? `单笔限 ¥${effectiveFiatSingleLimitCny} · 登录可提额`
                      : paymentLimitProfile.tierCode === "new_account"
                        ? `新号单笔限 ¥${effectiveFiatSingleLimitCny}`
                        : `单笔限 ¥${effectiveFiatSingleLimitCny}`}
                </span>
                <button
                  type="button"
                  className="shrink-0 whitespace-nowrap rounded-full border border-orange-200/90 bg-white px-2 py-0.5 text-[11px] leading-none font-medium text-primary transition-colors hover:bg-orange-50"
                  onClick={() => {
                    setRiskDialogState({
                      kind: paymentLimitProfile.blockFiatOrder ? "fiat_blocked" : "new_account_risk",
                      title: paymentLimitProfile.blockFiatOrder
                        ? "当前账号暂不支持法币在线支付"
                        : `新账号风控保护（单笔上限 ¥${effectiveFiatSingleLimitCny}）`,
                      message: paymentLimitProfile.blockFiatOrder
                        ? "当前账号已开启法币支付保护，请联系客服处理或切换余额 / USDT 支付。"
                        : `新注册账号在 24 小时保护期内单笔微信 / 支付宝限额为 ¥${effectiveFiatSingleLimitCny}（不含手续费），联系客服核验后可提前解除。`,
                      limitCny: effectiveFiatSingleLimitCny,
                      tierLabel: paymentLimitProfile.tierLabel,
                      nextTierHint: paymentLimitProfile.nextTierHint,
                      isNewAccountRisk: paymentLimitProfile.newAccountRestricted,
                    });
                    setAmountLimitDialogOpen(true);
                  }}
                >
                  {paymentLimitProfile.blockFiatOrder || isGuestUser ? "客服" : "解除"}
                </button>
              </div>
            ) : null}
            {selectedPaymentChannel?.providerExternalFeeDisclosure ? (
              <div className="sr-only" aria-hidden="true">
                {selectedPaymentChannel.providerExternalFeeDisclosure}
              </div>
            ) : null}
            {paymentMethod === "balance" && balanceStatus === "error" ? (
              <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-red-700">
                <span>{balanceError}</span>
                <button type="button" className="shrink-0 font-medium underline" onClick={() => balanceRequiresLogin ? router.push(`/login?redirect=${encodeURIComponent(currentCheckoutUrl)}`) : void loadAccountBalance()}>
                  {balanceRequiresLogin ? "去登录" : "重新加载"}
                </button>
              </div>
            ) : null}
          </div>

          <CheckoutAddonsCard
            services={availableAddons}
            selectedIds={selectedAddonIds}
            addonAmount={addonAmount}
            disabledByQuantity={addonsDisabledByQuantity}
            locked={orderConfigurationLocked}
            deliveryType={checkout.rawEffectiveDeliveryType}
            deliveryMethod={product.deliveryMethod}
            deliveryMetadata={product.metadata}
            onToggle={toggleAddon}
          />

          <div id="checkout-submit-feedback" aria-live="polite" className="relative z-10 isolate shrink-0">
            {pendingBalanceOrder ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-4 text-amber-800">
                原订单 {pendingBalanceOrder.orderNo} 已保留；余额充足后将继续处理该订单，不会创建第二个订单。
              </div>
            ) : null}
            {needsGuestTurnstile ? (
              <div
                data-testid="checkout-guest-turnstile-wrapper"
                className={
                  showGuestTurnstileCard
                    ? "mt-1.5 rounded-xl border border-orange-100/90 bg-orange-50/40 px-2 py-2"
                    : "w-full min-w-0"
                }
              >
                {showGuestTurnstileCard ? (
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                    <span>安全验证（Cloudflare）</span>
                    {guestTurnstileToken ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                        ✓ 已通过
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-600">请完成安全确认</span>
                    )}
                  </div>
                ) : null}
                <div className={guestTurnstileToken && !showGuestTurnstileCard ? "hidden" : "w-full min-w-0"}>
                  <TurnstileWidget
                    siteKey={guestTurnstileSiteKey}
                    appearance="interaction-only"
                    action="guest_checkout"
                    resetSignal={guestTurnstileResetSignal}
                    onBeforeInteractive={() => setGuestTurnstileInteractive(true)}
                    onAfterInteractive={() => setGuestTurnstileInteractive(false)}
                    onError={() => setGuestTurnstileError(true)}
                    onVerify={(token) => {
                      setGuestTurnstileInteractive(false);
                      setGuestTurnstileError(false);
                      setGuestTurnstileToken(token);
                    }}
                    onExpire={() => setGuestTurnstileToken("")}
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="shrink-0 border-t border-border pt-2.5">
            <div data-testid="checkout-submit-controls" className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <div className="flex h-10 items-center rounded-full border border-border bg-white">
                <button
                  type="button"
                  className="flex h-10 w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                  onClick={() => applyQuantityChange(quantity - 1)}
                  disabled={orderConfigurationLocked || quantity <= 1}
                  aria-label="减少购买数量"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="购买数量"
                  title={isBitrefillOrder ? "单笔限购 10 张" : isMuseBoostOrder ? "单笔上限 30 件" : "点击数字可手动输入数量"}
                  data-testid="checkout-quantity-input"
                  value={quantityDraft}
                  disabled={orderConfigurationLocked}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/[^0-9]/g, "").slice(0, 3);
                    if (digits) {
                      const parsed = Number(digits);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        if (isBitrefillOrder && parsed > maxOrderQuantity) {
                          applyQuantityChange(parsed, true);
                          return;
                        }
                        setQuantityDraft(digits);
                        setQuantity(Math.min(maxOrderQuantity, Math.floor(parsed)));
                        return;
                      }
                    }
                    setQuantityDraft(digits);
                  }}
                  onBlur={() => {
                    const parsed = Number(quantityDraft);
                    applyQuantityChange(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1, true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      const parsed = Number(quantityDraft);
                      applyQuantityChange(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1, true);
                      event.currentTarget.blur();
                    }
                  }}
                  className="h-8 w-[46px] min-w-0 border-0 bg-transparent text-center text-sm font-semibold tabular-nums text-foreground outline-none focus:rounded-md focus:bg-orange-50/70"
                />
                <button
                  type="button"
                  className="flex h-10 w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                  onClick={() => applyQuantityChange(quantity + 1, true)}
                  disabled={orderConfigurationLocked || (!isBitrefillOrder && quantity >= maxOrderQuantity)}
                  aria-label="增加购买数量"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <Button
                type="button"
                className="h-10 min-w-0 rounded-full px-3 text-sm font-semibold"
                onClick={handleSubmit}
                disabled={submitButtonDisabled}
                aria-describedby="checkout-submit-feedback"
              >
                <span className="min-w-0 truncate">{submitButtonLabel}</span>
                <span className="mx-2 h-4 w-px shrink-0 bg-white/50" />
                <span
                  data-no-currency-convert={isOnlineFiatChannel(paymentMethod) ? "true" : undefined}
                  className="shrink-0 text-base font-semibold tabular-nums"
                  title={
                    checkoutFeeSummary
                      ? `商品本金 ${amountLabel}，含 ${checkoutFeeSummary.effectiveFeePercentLabel} 手续费预计实付 ${submitAmountLabel}`
                      : undefined
                  }
                >
                  {submitAmountLabel}
                </span>
              </Button>
            </div>
            {!pendingBalanceOrder && !isPurchasable && !productLoading ? (
              <div
                data-testid="checkout-soldout-support-cta"
                className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-orange-200/80 bg-orange-50/65 px-2.5 py-1.5 text-[11.5px] text-slate-700"
              >
                <span className="min-w-0 truncate">暂时售罄？可催补货或咨询同类现货</span>
                <button
                  type="button"
                  onClick={() => openPublicSupport()}
                  className="shrink-0 whitespace-nowrap font-semibold text-primary underline underline-offset-2 hover:text-orange-700"
                >
                  联系客服
                </button>
              </div>
            ) : null}
            {isOnlineFiatChannel(paymentMethod) ? (
              <p
                data-testid="checkout-cny-settlement-note"
                className="mt-1.5 text-center text-[10.5px] leading-4 text-muted-foreground"
              >
                人民币结算（汇率显示仅供参考）
              </p>
            ) : null}
          </div>

          <div
            className={cn(
              "flex min-w-0 shrink-0 items-start gap-2 border-t border-border pt-2.5 text-[11px] leading-4 transition-colors",
              fieldErrors.agreement && "rounded-xl border border-red-300 bg-red-50/50 p-2"
            )}
          >
            <input
              id="checkout-agreement-confirmation"
              type="checkbox"
              checked={confirmed}
              onChange={(event) => {
                setConfirmed(event.target.checked);
                if (event.target.checked && fieldErrors.agreement) {
                  clearFieldError("agreement");
                }
              }}
              aria-invalid={Boolean(fieldErrors.agreement)}
              aria-label="确认已阅读并同意当前订单协议"
              className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            />
            <div className="min-w-0">
              <span className="block">
                我已阅读并同意
                <Link href="/terms" target="_blank" rel="noopener noreferrer" className="mx-0.5 text-primary hover:underline">
                  用户协议
                </Link>
                、
                <Link href="/refund" target="_blank" rel="noopener noreferrer" className="mx-0.5 text-primary hover:underline">
                  退款政策
                </Link>
                、
              </span>
              <span>交付规则与购买须知，确认订单无误。</span>{" "}
              <button
                type="button"
                className="inline whitespace-nowrap font-medium text-primary underline-offset-4 transition-colors hover:text-primary/80 hover:underline"
                onClick={() => setTermsOpen(true)}
              >
                查看协议
              </button>
              {fieldErrors.agreement ? (
                <p data-testid="checkout-error-agreement" className="mt-1 text-[11px] font-medium text-red-600">
                  {fieldErrors.agreement}
                </p>
              ) : null}
              {selectedAddons.length > 0 ? (
                <span className="mt-0.5 block text-[10px] text-amber-700">
                  含增值服务（+¥{addonAmount.toFixed(2)}）：增值服务费不包含在退款范围内，退款仅退还商品本身售价至账户余额。
                </span>
              ) : null}
            </div>
          </div>
          {footerSlot ? <div className="shrink-0">{footerSlot}</div> : null}
        </div>
      </CardContent>
    </Card>
  ));
}
