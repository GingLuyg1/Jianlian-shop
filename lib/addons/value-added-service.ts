/**
 * 商品级增值服务（Value-Added Services）共享类型与纯函数计价/校验工具
 *
 * 严格遵循资金整数分计算，杜绝 IEEE-754 浮点漂移：
 * - 单件生效硬规则：quantity === 1
 * - 优惠券仅抵扣商品售价 subtotal，不抵扣不可退的 addon_amount
 * - 订单应付总额：total = max(0.01, subtotal - discount) + addon_amount
 * - 退款可退上限 & 推广返佣基数均严格排除 addon_amount
 */

export const VALUE_ADDED_SERVICE_MAX_PER_ORDER = 10;
export const VALUE_ADDED_SERVICE_CODE_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PublicProductValueAddedService = {
  id: string;
  code: string;
  name: string;
  shortDescription: string;
  rightsSummary: string[];
  price: number;
  defaultPrice: number;
  overridePrice: number | null;
  warrantyDays: number;
  replacementLimit: number;
  sortOrder: number;
};

export type AdminValueAddedServiceTemplate = {
  id: string;
  code: string;
  name: string;
  short_description: string;
  rights_summary: string[];
  default_price: number;
  warranty_days: number;
  replacement_limit: number;
  is_active: boolean;
  sort_order: number;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type OrderAddonRecord = {
  id: string;
  order_id: string;
  service_id: string | null;
  service_code: string;
  service_name: string;
  short_description: string;
  rights_summary: string[];
  unit_price: number;
  warranty_days: number;
  warranty_expires_at: string | null;
  service_status: "pending_payment" | "active" | "fulfilled" | "expired" | "cancelled" | string;
  replacement_limit: number;
  replacement_used: number;
  fulfillment_meta: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export function toCents(amount: number | string | null | undefined): number {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

export function fromCents(cents: number): number {
  if (!Number.isFinite(cents) || cents <= 0) return 0;
  return Number((Math.round(cents) / 100).toFixed(2));
}

export function normalizeRightsSummary(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) => String(entry ?? "").trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  return [];
}

export function parseSubmittedAddonIds(raw: unknown): {
  ok: true;
  ids: string[];
} | {
  ok: false;
  code: string;
  error: string;
} {
  if (raw === undefined || raw === null) {
    return { ok: true, ids: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, code: "ADDON_IDS_INVALID", error: "增值服务参数格式无效" };
  }
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !UUID_RE.test(item.trim())) {
      return { ok: false, code: "ADDON_IDS_INVALID", error: "增值服务标识格式无效" };
    }
    const clean = item.trim().toLowerCase();
    if (!seen.has(clean)) {
      seen.add(clean);
      ids.push(clean);
    }
  }
  if (ids.length > VALUE_ADDED_SERVICE_MAX_PER_ORDER) {
    return {
      ok: false,
      code: "ADDON_SELECTION_LIMIT_EXCEEDED",
      error: `单笔订单最多选择 ${VALUE_ADDED_SERVICE_MAX_PER_ORDER} 项增值服务`,
    };
  }
  return { ok: true, ids };
}

export function validateAddonsForQuantity(quantity: number, addonIds: ReadonlyArray<string>): {
  ok: true;
} | {
  ok: false;
  code: "ADDON_SINGLE_QUANTITY_ONLY";
  error: string;
} {
  if (addonIds.length > 0 && quantity !== 1) {
    return {
      ok: false,
      code: "ADDON_SINGLE_QUANTITY_ONLY",
      error: "增值服务仅支持单件订单（数量为 1）；多件采购请取消增值服务后下单",
    };
  }
  return { ok: true };
}

export function computeOrderAmountsWithAddons(input: {
  unitPrice: number | string;
  quantity: number;
  discountAmount?: number | string;
  addonUnitPrices?: ReadonlyArray<number | string>;
}): {
  subtotal: number;
  discountAmount: number;
  productPayable: number;
  addonAmount: number;
  totalAmount: number;
  refundableCap: number;
  commissionBasisCap: number;
} {
  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitCents = toCents(input.unitPrice);
  const subtotalCents = unitCents * qty;
  const rawDiscountCents = toCents(input.discountAmount ?? 0);
  // Coupon applies ONLY to product subtotal (minimum ¥0.01 product payable when subtotal > 0)
  const appliedDiscountCents =
    subtotalCents > 1 ? Math.min(rawDiscountCents, subtotalCents - 1) : 0;
  const productPayableCents = Math.max(0, subtotalCents - appliedDiscountCents);
  const addonCents =
    qty === 1
      ? (input.addonUnitPrices ?? []).reduce<number>((sum, p) => sum + toCents(p), 0)
      : 0;
  const totalCents = productPayableCents + addonCents;

  return {
    subtotal: fromCents(subtotalCents),
    discountAmount: fromCents(appliedDiscountCents),
    productPayable: fromCents(productPayableCents),
    addonAmount: fromCents(addonCents),
    totalAmount: fromCents(totalCents),
    refundableCap: fromCents(productPayableCents),
    commissionBasisCap: fromCents(productPayableCents),
  };
}

export function computeOrderRefundableProductCap(
  order: {
    total_amount?: number | string | null;
    addon_amount?: number | string | null;
    refunded_amount?: number | string | null;
  },
  options?: {
    hasAnyDelivered?: boolean;
  }
): {
  productCap: number;
  remainingRefundable: number;
  excludedAddonAmount: number;
} {
  const totalCents = toCents(order.total_amount);
  const addonCents = toCents(order.addon_amount);
  const refundedCents = toCents(order.refunded_amount);
  // Undelivered orders (0 deliveries) allow refunding the entire paid amount including addon_amount
  // so customers never lose warranty/addon fees when an order cannot be fulfilled at all.
  const excludeAddon = options?.hasAnyDelivered !== false;
  const effectiveExcludedCents = excludeAddon ? addonCents : 0;
  const productCapCents = Math.max(0, totalCents - effectiveExcludedCents);
  const remainingCents = Math.max(0, productCapCents - refundedCents);
  return {
    productCap: fromCents(productCapCents),
    remainingRefundable: fromCents(remainingCents),
    excludedAddonAmount: fromCents(effectiveExcludedCents),
  };
}

export function mapValueAddedServiceError(message: string): { code: string; error: string; status: number } | null {
  if (message.includes("ADDON_SINGLE_QUANTITY_ONLY")) {
    return {
      code: "ADDON_SINGLE_QUANTITY_ONLY",
      error: "增值服务仅支持单件订单（数量为 1）；多件采购请取消增值服务后下单",
      status: 400,
    };
  }
  if (message.includes("ADDON_SERVICE_UNAVAILABLE")) {
    return {
      code: "ADDON_SERVICE_UNAVAILABLE",
      error: "所选增值服务已停用或未绑定当前商品，请刷新页面后重试",
      status: 400,
    };
  }
  if (message.includes("ADDON_SELECTION_LIMIT_EXCEEDED")) {
    return {
      code: "ADDON_SELECTION_LIMIT_EXCEEDED",
      error: `单笔订单最多选择 ${VALUE_ADDED_SERVICE_MAX_PER_ORDER} 项增值服务`,
      status: 400,
    };
  }
  return null;
}

export function isValueAddedServiceSchemaMissing(error: { code?: string | null; message?: string | null } | null): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return /value_added_services|product_value_added_services|order_addons|addon_amount|42P01|42703|PGRST205|schema cache/i.test(text);
}
