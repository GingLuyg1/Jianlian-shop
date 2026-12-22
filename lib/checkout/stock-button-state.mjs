import {
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
  isOnlineFiatChannel,
} from "../payments/online-payment-policy.mjs";

export function resolveCheckoutPurchaseAvailability(input = {}) {
  const {
    productLoading = false,
    product = null,
    productRow = null,
    hasSku = false,
    skuCount = 0,
    selectedSku = null,
    isPreorderItem = false,
    effectiveStock = 0,
    skuError = "",
  } = input;

  const rowHasSkus = productRow?.has_skus === true;
  const resolvedSkuCount = Number.isFinite(Number(skuCount)) ? Number(skuCount) : hasSku ? 1 : 0;

  if (!product || !productRow) {
    return {
      state: productLoading ? "loading" : "unavailable",
      isPurchasable: false,
      buttonLabel: productLoading ? "正在加载..." : "暂不可购买",
      buttonDisabled: true,
    };
  }

  if (productLoading && rowHasSkus && resolvedSkuCount === 0) {
    return {
      state: "loading",
      isPurchasable: false,
      buttonLabel: "正在加载规格...",
      buttonDisabled: true,
    };
  }

  if (!productRow.status || (productRow.status !== "active" && productRow.status !== "sold_out")) {
    return {
      state: "inactive",
      isPurchasable: false,
      buttonLabel: "已下架",
      buttonDisabled: true,
    };
  }

  if (!productLoading && rowHasSkus && resolvedSkuCount === 0) {
    return {
      state: "sku_unavailable",
      isPurchasable: false,
      buttonLabel: skuError ? "规格加载失败" : "暂无可选规格",
      buttonDisabled: true,
    };
  }

  if (hasSku && !selectedSku) {
    return {
      state: productLoading ? "loading" : "sku_unavailable",
      isPurchasable: false,
      buttonLabel: productLoading ? "正在加载规格..." : "请选择规格",
      buttonDisabled: true,
    };
  }

  const skuInactive = Boolean(selectedSku?.status && selectedSku.status !== "active");
  const stockCount = Number(effectiveStock ?? 0);
  const soldOut =
    productRow.status === "sold_out" ||
    skuInactive ||
    (!isPreorderItem && (!Number.isFinite(stockCount) || stockCount <= 0));

  if (soldOut) {
    return {
      state: "out_of_stock",
      isPurchasable: false,
      buttonLabel: "暂无库存",
      buttonDisabled: true,
    };
  }

  if (productLoading) {
    return {
      state: "loading",
      isPurchasable: false,
      buttonLabel: "正在核对库存...",
      buttonDisabled: true,
    };
  }

  return {
    state: "purchasable",
    isPurchasable: true,
    buttonLabel: "提交订单",
    buttonDisabled: false,
  };
}

export function resolveCheckoutFeeSummary(input = {}) {
  const { paymentMethod = "", principal = 0 } = input;
  const numericPrincipal = Number(principal);
  if (!isOnlineFiatChannel(paymentMethod) || !Number.isFinite(numericPrincipal) || numericPrincipal <= 0) {
    return null;
  }

  const siteFeeRate = expectedSiteFeeRateForChannel(paymentMethod);
  const externalFeeRate = expectedExternalCashierFeeRateForChannel(paymentMethod);
  const estimate = estimateExternalBuyerFee(numericPrincipal.toFixed(2), siteFeeRate, externalFeeRate);
  if (!estimate || !(estimate.effectiveFeeRate > 0)) return null;

  const siteFeePercentLabel = `${Number((siteFeeRate * 100).toFixed(2))}%`;
  const externalFeePercentLabel = `${Number((externalFeeRate * 100).toFixed(2))}%`;
  const breakdownLabel =
    siteFeeRate > 0 && externalFeeRate > 0
      ? `站内费 ${siteFeePercentLabel} + 收银台费 ${externalFeePercentLabel}，综合约 ${estimate.effectiveFeePercentLabel}`
      : `约 ${estimate.effectiveFeePercentLabel}`;

  return {
    principal: estimate.principal,
    siteFeeRate,
    externalFeeRate,
    effectiveFeeRate: estimate.effectiveFeeRate,
    effectiveFeePercentLabel: estimate.effectiveFeePercentLabel,
    breakdownLabel,
    totalFeePercent: Number(estimate.effectiveFeePercentLabel.replace(/%$/, "")),
    totalFeeEstimate: estimate.totalFeeEstimate,
    cashierTotalEstimate: estimate.cashierTotalEstimate,
  };
}
