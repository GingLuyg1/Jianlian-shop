"use client";

import { Suspense, useEffect, useMemo } from "react";
import { Check, Share2, X } from "lucide-react";
import PublicLayout from "@/components/layout/PublicLayout";
import { Card, CardContent } from "@/components/ui/card";
import { safeProductReturnTo } from "@/lib/products/checkout-navigation";
import {
  inferCheckoutLayoutHint,
  rememberCheckoutLayoutHint,
  type CheckoutLayoutHint,
} from "@/lib/catalog/public-product-preview";
import { cn } from "@/lib/utils";
import { useCheckoutModal } from "@/components/checkout/CheckoutModalContext";
import modalStyles from "@/components/checkout/LiquidGlassCheckoutModal.module.css";
import { getProductListHref } from "@/components/checkout/checkout-helpers";
import {
  CheckoutLoadingShell,
  ProductDetailCard,
} from "@/components/checkout/CheckoutProductDetailCard";
import { CheckoutPurchasePanel } from "@/components/checkout/CheckoutPurchasePanel";
import { CheckoutMobileDrawer } from "@/components/checkout/CheckoutMobileDrawer";
import { CheckoutDialogs } from "@/components/checkout/CheckoutDialogs";
import { useCheckoutState } from "@/hooks/checkout/useCheckoutState";

function ModalAwareCheckoutLoadingShell() {
  const modalCtx = useCheckoutModal();
  return (
    <CheckoutLoadingShell
      isModal={Boolean(modalCtx?.isModal)}
      productId={modalCtx?.productId}
      onClose={modalCtx?.onClose}
    />
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<ModalAwareCheckoutLoadingShell />}>
      <CheckoutPageContent />
    </Suspense>
  );
}

function CheckoutPageContent() {
  const checkout = useCheckoutState();
  const {
    modalCtx,
    isModal,
    isMobile,
    previewWidth,
    mobileOrderDrawerOpen,
    setMobileOrderDrawerOpen,
    searchParams,
    productRow,
    productLoading,
    detailReady,
    storedReturnTo,
    submitLoading,
    error,
    product,
    skuOptions,
    selectedSku,
    hasSku,
    displayProduct,
    priceLabel,
    amountLabel,
    quantity,
    termsOpen,
    setTermsOpen,
    legalDocuments,
    legalError,
    legalLoading,
    balanceDialogOpen,
    setBalanceDialogOpen,
    balanceSummary,
    effectiveOrderAmount,
    pendingBalanceOrder,
    rechargeReturnTo,
    amountLimitDialogOpen,
    setAmountLimitDialogOpen,
    bitrefillBulkDialogOpen,
    setBitrefillBulkDialogOpen,
    handleSelectPaymentMethod,
    paymentLimitProfile,
    riskDialogState,
    paymentChannels,
    isGuestUser,
  } = checkout;

  const activeProductKey =
    modalCtx?.productId ?? searchParams.get("product") ?? searchParams.get("p") ?? productRow?.id ?? null;

  const liveLayoutHint = useMemo<CheckoutLayoutHint | undefined>(() => {
    if (!productRow && !product) return undefined;
    const baseHint = inferCheckoutLayoutHint(activeProductKey, productRow);
    const categorySlug = String(product?.metadata?.categorySlug ?? "").trim().toLowerCase();
    const categoryId = String(product?.metadata?.categoryId ?? productRow?.category_id ?? "").trim();
    const categoryLabel = product?.categoryLabel ?? "";
    const slug = product?.slug ?? productRow?.slug ?? "";
    const name = product?.name ?? productRow?.name ?? "";
    const deliveryRaw = String(productRow?.delivery_type ?? "").trim().toLowerCase();
    const isShipping =
      product?.productType === "physical" ||
      deliveryRaw === "shipping" ||
      deliveryRaw === "physical" ||
      deliveryRaw === "logistics" ||
      baseHint.isShipping;
    const hideProductSales =
      product?.category === "gift-cards" ||
      categoryId === "94319387-0291-4e58-b9fd-e25fbdfbfaf1" ||
      categorySlug === "balance" ||
      /礼品卡|充值卡|话费充值|sim\s*卡服务|gift-?card|recharge-?card|itunes/i.test(
        `${categoryLabel} ${categorySlug} ${name} ${slug}`
      ) ||
      baseHint.hideProductSales;
    const resolvedHasSkus =
      skuOptions.length > 0
        ? hasSku
        : Boolean(productRow?.has_skus ?? product?.metadata?.hasSkus ?? baseHint.hasSkus);
    return {
      hasSkus: resolvedHasSkus,
      skuCount: skuOptions.length > 0 ? skuOptions.length : resolvedHasSkus ? baseHint.skuCount : 0,
      isShipping,
      hideProductSales,
    };
  }, [activeProductKey, hasSku, product, productRow, skuOptions.length]);

  useEffect(() => {
    if (productLoading || !detailReady || !product || !productRow || !liveLayoutHint) return;
    rememberCheckoutLayoutHint(
      [productRow.id, productRow.slug, product.id, product.slug, modalCtx?.productId, searchParams.get("product")],
      {
        ...liveLayoutHint,
        hasSkus: hasSku,
        skuCount: skuOptions.length,
      }
    );
  }, [detailReady, hasSku, liveLayoutHint, modalCtx?.productId, product, productLoading, productRow, searchParams, skuOptions.length]);

  if (productLoading || !detailReady) {
    return (
      <CheckoutLoadingShell
        isModal={isModal}
        productId={activeProductKey}
        productName={productRow?.name}
        layoutHint={liveLayoutHint}
        onClose={modalCtx?.onClose}
      />
    );
  }

  if (!product || !productRow) {
    const notFoundCard = (
      <Card>
        <CardContent className="py-20 text-center">
          <h2 className="text-lg font-semibold">商品未找到</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {error || "请返回商品页重新选择。"}
          </p>
        </CardContent>
      </Card>
    );
    if (isModal) return notFoundCard;
    return (
      <PublicLayout mobileNavigationUntilLg contentClassName="max-w-none px-4 py-5 sm:px-5 lg:mt-0 lg:px-6">
        {notFoundCard}
      </PublicLayout>
    );
  }

  const modalActionRow = isModal && (modalCtx?.onShare || modalCtx?.onClose) ? (
    <div data-testid="checkout-modal-right-actions" className="flex w-full shrink-0 items-center justify-between gap-2">
      {modalCtx?.onShare ? (
        <button
          type="button"
          onClick={modalCtx.onShare}
          data-testid="checkout-share-button"
          className={modalStyles.shareActionBtn}
          aria-label="分享商品链接"
        >
          {modalCtx.shareCopied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-emerald-700">已复制链接</span>
            </>
          ) : (
            <>
              <Share2 className="h-3.5 w-3.5" />
              <span>分享商品</span>
            </>
          )}
        </button>
      ) : (
        <span />
      )}
      {modalCtx?.onClose ? (
        <button
          type="button"
          onClick={modalCtx.onClose}
          className={modalStyles.closeCircle}
          aria-label="关闭弹窗"
          title="关闭并返回列表"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  ) : null;

  const purchaseCardNode = <CheckoutPurchasePanel checkout={checkout} product={product} />;

  const checkoutBody = (
    <>
      {isModal ? <div className="mb-2.5 flex w-full lg:hidden">{modalActionRow}</div> : null}
      <div
        key={product.id}
        data-testid="checkout-layout"
        className={cn(
          "grid min-h-0 grid-cols-1 gap-3.5 lg:gap-4 lg:grid-cols-[minmax(0,1fr)_var(--checkout-purchase-width)]",
          isModal ? "lg:h-full [--checkout-purchase-width:clamp(320px,calc(28%-20px),372px)]" : "lg:h-[calc(100dvh-84px)]",
          isMobile && "!grid-cols-1 !h-auto !pb-20",
          modalStyles.contentEnter
        )}
      >
        <ProductDetailCard
          product={displayProduct ?? product}
          skuOptions={skuOptions}
          loading={productLoading}
          priceLabel={priceLabel}
          isModal={isModal}
          closeHref={
            safeProductReturnTo(isModal ? modalCtx?.returnTo : searchParams.get("returnTo")) ??
            storedReturnTo ??
            getProductListHref(product)
          }
        />

        {!isMobile ? (
          <div className={cn("flex min-h-0 flex-col", isModal ? "gap-2.5 lg:h-full" : "lg:h-full")}>
            {isModal ? <div className="hidden w-full lg:flex">{modalActionRow}</div> : null}
            {purchaseCardNode}
          </div>
        ) : null}
      </div>

      <CheckoutMobileDrawer
        isMobile={isMobile}
        previewWidth={previewWidth}
        mobileOrderDrawerOpen={mobileOrderDrawerOpen}
        setMobileOrderDrawerOpen={setMobileOrderDrawerOpen}
        submitLoading={submitLoading}
        productLoading={productLoading}
        displayProduct={displayProduct ?? product}
        amountLabel={amountLabel}
        quantity={quantity}
        hasSku={hasSku}
        selectedSku={selectedSku}
        skuOptions={skuOptions}
        purchaseCardNode={purchaseCardNode}
      />

      <CheckoutDialogs
        termsOpen={termsOpen}
        setTermsOpen={setTermsOpen}
        legalDocuments={legalDocuments}
        legalError={legalError}
        legalLoading={legalLoading}
        balanceDialogOpen={balanceDialogOpen}
        setBalanceDialogOpen={setBalanceDialogOpen}
        balanceSummary={balanceSummary}
        effectiveOrderAmount={effectiveOrderAmount}
        pendingBalanceOrder={pendingBalanceOrder}
        rechargeReturnTo={rechargeReturnTo}
        amountLimitDialogOpen={amountLimitDialogOpen}
        setAmountLimitDialogOpen={setAmountLimitDialogOpen}
        setPaymentMethod={handleSelectPaymentMethod}
        riskDialogState={riskDialogState}
        paymentLimitProfile={paymentLimitProfile}
        paymentChannels={paymentChannels}
        isGuestUser={isGuestUser}
        bitrefillBulkDialogOpen={bitrefillBulkDialogOpen}
        setBitrefillBulkDialogOpen={setBitrefillBulkDialogOpen}
      />
    </>
  );

  if (isModal) {
    return checkoutBody;
  }

  return (
    <PublicLayout
      mobileNavigationUntilLg
      viewportLocked={!isMobile}
      contentClassName={cn(
        "mx-auto max-w-[1520px] py-3 lg:mt-0 lg:overflow-hidden [--checkout-purchase-width:clamp(307px,calc(24vw-33px),339px)]",
        isMobile && "!h-auto !overflow-visible"
      )}
    >
      {checkoutBody}
    </PublicLayout>
  );
}
