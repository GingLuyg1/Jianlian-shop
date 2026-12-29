export type BaseDeliveryType = "manual" | "automatic" | "shipping";

export type ExtendedDeliveryMode =
  | "manual"
  | "automatic"
  | "automatic_digital_inventory"
  | "shipping"
  | "preorder_address"
  | "preorder_email";

export const EXTENDED_DELIVERY_OPTIONS: ReadonlyArray<{
  value: ExtendedDeliveryMode;
  label: string;
  baseDeliveryType: BaseDeliveryType;
}> = [
  { value: "manual", label: "人工发货", baseDeliveryType: "manual" },
  { value: "automatic", label: "自动发货-供应商", baseDeliveryType: "automatic" },
  { value: "automatic_digital_inventory", label: "自动发货-数字库存", baseDeliveryType: "automatic" },
  { value: "shipping", label: "物流发货", baseDeliveryType: "shipping" },
  { value: "preorder_address", label: "预约发货-地址表单", baseDeliveryType: "shipping" },
  { value: "preorder_email", label: "预约发货-邮箱表单", baseDeliveryType: "manual" },
];

export const EXTENDED_DELIVERY_LABELS: Record<ExtendedDeliveryMode, string> = {
  manual: "人工发货",
  automatic: "自动发货-供应商",
  automatic_digital_inventory: "自动发货-数字库存",
  shipping: "物流发货",
  preorder_address: "预约发货-地址表单",
  preorder_email: "预约发货-邮箱表单",
};

export function extractDeliveryModeFromMetadata(metadata: unknown): ExtendedDeliveryMode | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const raw = (metadata as Record<string, unknown>).delivery_mode;
  if (
    raw === "manual" ||
    raw === "automatic" ||
    raw === "automatic_digital_inventory" ||
    raw === "shipping" ||
    raw === "preorder_address" ||
    raw === "preorder_email"
  ) {
    return raw;
  }
  return null;
}

export function resolveExtendedDeliveryMode(
  deliveryType?: string | null,
  metadata?: unknown
): ExtendedDeliveryMode {
  const fromMeta = extractDeliveryModeFromMetadata(metadata);
  if (fromMeta) return fromMeta;
  if (deliveryType === "automatic") return "automatic";
  if (deliveryType === "shipping") return "shipping";
  if (deliveryType === "automatic_digital_inventory") return "automatic_digital_inventory";
  if (deliveryType === "preorder_address") return "preorder_address";
  if (deliveryType === "preorder_email") return "preorder_email";
  return "manual";
}

export function toBaseDeliveryType(mode: ExtendedDeliveryMode | string | null | undefined): BaseDeliveryType {
  if (mode === "automatic" || mode === "automatic_digital_inventory") return "automatic";
  if (mode === "shipping" || mode === "preorder_address") return "shipping";
  return "manual";
}

export function withDeliveryModeMetadata(
  metadata: Record<string, unknown> | null | undefined,
  mode: ExtendedDeliveryMode | ""
): Record<string, unknown> {
  const next: Record<string, unknown> =
    metadata && typeof metadata === "object" && !Array.isArray(metadata) ? { ...metadata } : {};
  if (
    mode === "automatic_digital_inventory" ||
    mode === "preorder_address" ||
    mode === "preorder_email"
  ) {
    next.delivery_mode = mode;
  } else {
    delete next.delivery_mode;
  }
  return next;
}

export function isPreorderDeliveryMode(mode?: string | null, metadata?: unknown): boolean {
  const resolved = mode ? resolveExtendedDeliveryMode(mode, metadata) : extractDeliveryModeFromMetadata(metadata);
  return resolved === "preorder_address" || resolved === "preorder_email";
}

export function getExtendedDeliveryLabel(deliveryType?: string | null, metadata?: unknown): string {
  const mode = resolveExtendedDeliveryMode(deliveryType, metadata);
  return EXTENDED_DELIVERY_LABELS[mode] ?? "人工发货";
}

export function isTravelEsimMetadata(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const rec = metadata as Record<string, unknown>;
  const mode = String(rec.delivery_mode ?? "").trim().toLowerCase();
  if (
    mode === "manual" ||
    mode === "shipping" ||
    mode === "preorder_address" ||
    mode === "preorder_email"
  ) {
    return false;
  }
  const raw = rec.bitrefill_delivery_kind;
  if (typeof raw === "string" && raw.trim().toLowerCase() === "esim_new") return true;
  const zone = typeof rec.esim_zone === "string" ? rec.esim_zone.trim().toLowerCase() : "";
  if (zone === "cn_roaming" || zone === "travel_auto") return true;
  if (typeof rec.esim_data_label === "string" && rec.esim_data_label.trim()) {
    return true;
  }
  return false;
}

export function getPublicDeliveryLabel(deliveryType?: string | null, metadata?: unknown): string {
  const mode = resolveExtendedDeliveryMode(deliveryType, metadata);
  const rec =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)
      : null;
  const zone = typeof rec?.esim_zone === "string" ? rec.esim_zone.trim().toLowerCase() : "";
  if (mode === "manual" && (zone === "cn_roaming" || zone === "travel_auto")) {
    return "人工发码 eSIM 二维码";
  }
  if (mode !== "manual" && mode !== "shipping" && isTravelEsimMetadata(metadata)) {
    return "自动秒发 eSIM 二维码";
  }
  const full = getExtendedDeliveryLabel(deliveryType, metadata);
  const dashIndex = full.indexOf("-");
  return dashIndex >= 0 ? full.slice(0, dashIndex) : full;
}

export type PublicDeliveryKind = "shipping" | "manual" | "auto";

export interface PublicDeliveryCopy {
  kind: PublicDeliveryKind;
  isPreorder: boolean;
  badgeZh: string;
  badgeEn: string;
  metaSuffixZh: string;
  metaDeliveryLabelEn: string;
  enTitleSuffix: string;
  ssrSummarySentenceZh: string;
  ssrSummarySentenceEn: string;
  purchaseCardNoteZh: string;
  purchaseCardNoteEn: string;
  fallbackDescriptionEn: string;
  addonStandardLineZh: string;
}

export function normalizePublicDeliveryKind(input?: {
  deliveryType?: string | null;
  deliveryMethod?: string | null;
  metadata?: unknown;
}): { kind: PublicDeliveryKind; isPreorder: boolean } {
  const metaMode = extractDeliveryModeFromMetadata(input?.metadata);
  const rawType = String(input?.deliveryType ?? "").trim().toLowerCase();
  const rawMethod = String(input?.deliveryMethod ?? "").trim().toLowerCase();
  const isPreorder =
    metaMode === "preorder_address" ||
    metaMode === "preorder_email" ||
    rawType === "preorder_address" ||
    rawType === "preorder_email";

  if (
    metaMode === "shipping" ||
    metaMode === "preorder_address" ||
    rawType === "shipping" ||
    rawType === "preorder_address" ||
    rawType === "physical"
  ) {
    return { kind: "shipping", isPreorder };
  }

  if (
    metaMode === "manual" ||
    metaMode === "preorder_email" ||
    rawType === "manual" ||
    rawType === "preorder_email" ||
    rawType === "hybrid"
  ) {
    return { kind: "manual", isPreorder };
  }

  if (
    metaMode === "automatic" ||
    metaMode === "automatic_digital_inventory" ||
    rawType === "auto" ||
    rawType === "automatic" ||
    rawType === "automatic_digital_inventory"
  ) {
    return { kind: "auto", isPreorder: false };
  }

  if (rawMethod === "physical" || rawMethod === "shipping") {
    return { kind: "shipping", isPreorder };
  }
  if (rawMethod === "hybrid" || rawMethod === "manual") {
    return { kind: "manual", isPreorder };
  }
  if (rawMethod === "digital" || rawMethod === "auto" || rawMethod === "automatic") {
    return { kind: "auto", isPreorder: false };
  }

  return { kind: "manual", isPreorder };
}

export function resolvePublicDeliveryCopy(input?: {
  deliveryType?: string | null;
  deliveryMethod?: string | null;
  metadata?: unknown;
}): PublicDeliveryCopy {
  const { kind, isPreorder } = normalizePublicDeliveryKind(input);

  if (kind === "shipping") {
    return {
      kind,
      isPreorder,
      badgeZh: isPreorder ? "预约物流发货" : "下单48小时内物流发货",
      badgeEn: isPreorder ? "Pre-Order Physical Shipping" : "Ships within 48h",
      metaSuffixZh: isPreorder
        ? "实体物流预约寄送 · 支持支付宝/微信/USDT"
        : "实体物流 48 小时内安排寄出 · 支持支付宝/微信/USDT",
      metaDeliveryLabelEn: isPreorder
        ? "Pre-order physical shipping"
        : "Physical shipping within 48 hours",
      enTitleSuffix: " — USDT & Tracked Shipping",
      ssrSummarySentenceZh: isPreorder
        ? "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），实体物流按预约排期安排寄出并提供自助查单。"
        : "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），实体物流下单后 48 小时内安排寄出并提供自助查单。",
      ssrSummarySentenceEn: isPreorder
        ? "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Pre-order physical shipping with self-service order tracking on Jianlian Shop."
        : "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Physical item ships within 48 hours on Jianlian Shop.",
      purchaseCardNoteZh: isPreorder
        ? "支持支付宝 / 微信 / USDT（BEP20 / TRC20），实体物流按预约排期安排寄出"
        : "实体物流下单后 48 小时内安排寄出，支持支付宝 / 微信 / USDT（BEP20 / TRC20）",
      purchaseCardNoteEn: isPreorder
        ? "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay. Pre-order physical item ships by schedule."
        : "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay. Physical item ships within 48 hours.",
      fallbackDescriptionEn:
        "Physical shipping within 48 hours on Jianlian Shop. Contact live support before ordering if you have any questions.",
      addonStandardLineZh: "标准实体物流交付（下单后 48 小时内安排寄出），按商品基础价结算",
    };
  }

  if (kind === "auto") {
    if (isTravelEsimMetadata(input?.metadata)) {
      return {
        kind,
        isPreorder: false,
        badgeZh: "自动秒发 eSIM 二维码",
        badgeEn: "Instant eSIM QR / LPA",
        metaSuffixZh: "自动秒发 eSIM 二维码 / LPA 激活码 · 支持 iOS/Android 扫码安装，无需邮寄实体卡",
        metaDeliveryLabelEn: "Instant eSIM QR code & LPA activation delivery",
        enTitleSuffix: " — Instant eSIM QR Delivery",
        ssrSummarySentenceZh:
          "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），支付确认后自动秒发 eSIM 二维码 / LPA 激活码（支持 iOS/Android 扫码安装，无需邮寄实体卡）。",
        ssrSummarySentenceEn:
          "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Instant automated eSIM QR code and LPA activation delivery after payment — no physical SIM shipping required.",
        purchaseCardNoteZh: "自动秒发 eSIM 二维码 / LPA 激活码（支持 iOS/Android 扫码安装，无需邮寄实体卡）",
        purchaseCardNoteEn:
          "Instant eSIM QR code & LPA activation code (iOS/Android scan-to-install, no physical SIM shipping).",
        fallbackDescriptionEn:
          "Instant automated eSIM QR code & LPA activation delivery on Jianlian Shop. Scan to install on eSIM-compatible iOS or Android devices — no physical SIM shipping required.",
        addonStandardLineZh: "标准自动秒发 eSIM 二维码 / LPA 激活码，无需邮寄实体卡",
      };
    }
    return {
      kind,
      isPreorder: false,
      badgeZh: "自动发货",
      badgeEn: "Instant Auto-Delivery",
      metaSuffixZh: "支持支付宝/微信/USDT 支付确认后自动发货",
      metaDeliveryLabelEn: "Instant auto-delivery after payment",
      enTitleSuffix: " — USDT & Instant Delivery",
      ssrSummarySentenceZh:
        "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），支付确认后自动发货与自助查单。",
      ssrSummarySentenceEn:
        "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Instant automated fulfillment after payment confirmation on Jianlian Shop.",
      purchaseCardNoteZh: "支持支付宝 / 微信 / USDT（BEP20 / TRC20），支付确认后自动发货",
      purchaseCardNoteEn:
        "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay with instant automated fulfillment.",
      fallbackDescriptionEn:
        "Instant automated digital delivery on Jianlian Shop. Contact live support before ordering if you have any questions.",
      addonStandardLineZh: "标准自动发货 / 卡密交付，按商品基础价结算",
    };
  }

  const metaRec =
    input?.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata)
      ? (input.metadata as Record<string, unknown>)
      : null;
  const metaZone = typeof metaRec?.esim_zone === "string" ? metaRec.esim_zone.trim().toLowerCase() : "";
  if (kind === "manual" && !isPreorder && (metaZone === "cn_roaming" || metaZone === "travel_auto")) {
    return {
      kind: "manual",
      isPreorder: false,
      badgeZh: "人工极速发码",
      badgeEn: "Manual eSIM QR",
      metaSuffixZh: "人工极速发码 eSIM 二维码 / LPA 激活码 · 支持 iOS/Android 扫码安装，无需邮寄实体卡",
      metaDeliveryLabelEn: "Manual eSIM QR code & LPA activation delivery",
      enTitleSuffix: " — Manual eSIM QR Delivery",
      ssrSummarySentenceZh:
        "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），支付后由客服人工极速发放 eSIM 二维码 / LPA 激活码（支持 iOS/Android 扫码安装，无需邮寄实体卡）。",
      ssrSummarySentenceEn:
        "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Manual eSIM QR code & LPA activation delivery by support after payment — no physical SIM shipping required.",
      purchaseCardNoteZh: "支付后由客服人工极速发放 eSIM 二维码 / LPA 激活码（支持 iOS/Android 扫码安装，无需邮寄实体卡）",
      purchaseCardNoteEn:
        "Manual eSIM QR code & LPA activation delivery by support after payment (no physical SIM shipping).",
      fallbackDescriptionEn:
        "Manual eSIM QR code & LPA activation delivery on Jianlian Shop. Scan to install on eSIM-compatible iOS or Android devices — no physical SIM shipping required.",
      addonStandardLineZh: "标准人工发码 eSIM 二维码 / LPA 激活码，无需邮寄实体卡",
    };
  }

  return {
    kind: "manual",
    isPreorder,
    badgeZh: isPreorder ? "预约发货" : "人工发货",
    badgeEn: isPreorder ? "Pre-Order Fulfillment" : "Manual Fulfillment",
    metaSuffixZh: isPreorder
      ? "预约人工履约 · 下单后按指引交付 · 支持支付宝/微信/USDT"
      : "人工履约 · 下单后按指引交付 · 支持支付宝/微信/USDT",
    metaDeliveryLabelEn: isPreorder
      ? "Pre-order manual fulfillment"
      : "Manual fulfillment following order instructions",
    enTitleSuffix: " — USDT & Manual Fulfillment",
    ssrSummarySentenceZh: isPreorder
      ? "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），预约人工履约并按订单指引交付，支持自助查单。"
      : "支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20），人工履约下单后按指引交付并支持自助查单。",
    ssrSummarySentenceEn: isPreorder
      ? "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Pre-order manual fulfillment following order instructions on Jianlian Shop."
      : "Payment methods: USDT (BEP20 / TRC20), Alipay, WeChat Pay. Manual fulfillment following order instructions on Jianlian Shop.",
    purchaseCardNoteZh: isPreorder
      ? "支持支付宝 / 微信 / USDT（BEP20 / TRC20），预约人工履约下单后按指引交付"
      : "支持支付宝 / 微信 / USDT（BEP20 / TRC20），人工履约下单后按指引交付",
    purchaseCardNoteEn: isPreorder
      ? "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay with pre-order manual fulfillment."
      : "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay with manual fulfillment following order instructions.",
    fallbackDescriptionEn:
      "Manual fulfillment on Jianlian Shop following order instructions. Contact live support before ordering if you have any questions.",
    addonStandardLineZh: "标准人工履约交付（下单后按指引处理），按商品基础价结算",
  };
}

export type PublicStockStatusCode = "preorder" | "abundant" | "tight" | "out";

export interface PublicStockDisplay {
  code: PublicStockStatusCode;
  label: "预约发货" | "库存充裕" | "库存紧张" | "暂无库存";
  available: boolean;
  textClassName: string;
  badgeClassName: string;
}

export function getPublicStockDisplay(
  stock: number | null | undefined,
  options?: { deliveryType?: string | null; deliveryMode?: string | null; metadata?: unknown }
): PublicStockDisplay {
  const mode = options?.deliveryMode || extractDeliveryModeFromMetadata(options?.metadata);
  if (isPreorderDeliveryMode(mode ?? options?.deliveryType, options?.metadata)) {
    return {
      code: "preorder",
      label: "预约发货",
      available: true,
      textClassName: "text-blue-600",
      badgeClassName: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }

  const numericStock = Math.max(0, Math.floor(Number(stock ?? 0)));
  if (numericStock >= 10) {
    return {
      code: "abundant",
      label: "库存充裕",
      available: true,
      textClassName: "text-emerald-600",
      badgeClassName: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (numericStock > 0) {
    return {
      code: "tight",
      label: "库存紧张",
      available: true,
      textClassName: "text-amber-600",
      badgeClassName: "border-amber-200 bg-amber-50 text-amber-700",
    };
  }
  return {
    code: "out",
    label: "暂无库存",
    available: false,
    textClassName: "text-slate-400",
    badgeClassName: "border-slate-200 bg-slate-100 text-slate-500",
  };
}

export function isItemOutOfStockForSort(item: {
  stock?: number | null;
  deliveryType?: string | null;
  deliveryMode?: string | null;
  metadata?: unknown;
}): boolean {
  const display = getPublicStockDisplay(item.stock, {
    deliveryType: item.deliveryType,
    deliveryMode: item.deliveryMode,
    metadata: item.metadata,
  });
  return !display.available;
}

export function sortProductsWithOutOfStockLast<
  T extends {
    stock?: number | null;
    deliveryType?: string | null;
    deliveryMode?: string | null;
    metadata?: unknown;
  },
>(items: readonly T[]): T[] {
  const inStock: T[] = [];
  const outOfStock: T[] = [];
  for (const item of items) {
    if (isItemOutOfStockForSort(item)) {
      outOfStock.push(item);
    } else {
      inStock.push(item);
    }
  }
  return [...inStock, ...outOfStock];
}
