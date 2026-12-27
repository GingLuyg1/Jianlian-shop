// Pure B2B manual/shipping order form contract & validator.
// Shared between ACG-Faka (/shared/*), REST v1 (/api/v1/*), and Node unit tests.

export const MANUAL_FORM_MAX_ORDER_QUANTITY = 10;

const BLOCKED_MANUAL_NAME_RE = /(?:定制|联系客服|KYC|真人人脸|代订阅|代过)/i;
const PHONE_RECHARGE_RE =
  /(?:充话费|话费代充|话费直充|手机话费充值|airtime|mobile[-_\s]?topup|sim[-_\s]?recharge)/i;
const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{6,19}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function normalizeDelivery(raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (
    ["automatic", "auto", "auto_delivery", "card", "account", "supplier_delivery", "digital"].includes(value)
  ) {
    return "automatic";
  }
  if (["shipping", "logistics", "physical"].includes(value)) {
    return "shipping";
  }
  return "manual";
}

function asPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value;
}

function cleanText(value, maxLen = 240) {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "";
  return String(value).replace(CONTROL_CHAR_RE, "").trim().slice(0, maxLen);
}

function isValidPhone(raw) {
  const trimmed = cleanText(raw, 32);
  if (!PHONE_PATTERN.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function buildShippingSpec() {
  const fields = [
    {
      name: "recipient",
      label: "收件人姓名",
      type: "text",
      required: true,
      placeholder: "请输入真实收件人姓名",
    },
    {
      name: "phone",
      label: "联系电话",
      type: "text",
      required: true,
      placeholder: "请输入收件人手机号",
    },
    {
      name: "address",
      label: "省市区详细收货地址",
      type: "textarea",
      required: true,
      placeholder: "请填写完整省市区及街道门牌号",
    },
    {
      name: "postal_code",
      label: "邮编 / 收货备注（选填）",
      type: "text",
      required: false,
      placeholder: "选填，如邮编或派送说明",
    },
  ];
  return {
    formType: "shipping_address",
    maxQuantity: MANUAL_FORM_MAX_ORDER_QUANTITY,
    fields,
    acgWidgets: fields.map((f) => ({
      cn: f.label,
      name: f.name,
      type: f.type,
      placeholder: f.placeholder,
      regex: "",
      error: "",
    })),
  };
}

function buildPhoneRechargeSpec() {
  const fields = [
    {
      name: "recharge_phone",
      label: "充值目标手机号（含区号）",
      type: "text",
      required: true,
      placeholder: "如 +447123456789 或 +1...",
    },
    {
      name: "carrier_note",
      label: "运营商 / 套餐备注（选填）",
      type: "text",
      required: false,
      placeholder: "选填，如运营商或套餐说明",
    },
  ];
  return {
    formType: "phone_recharge",
    maxQuantity: MANUAL_FORM_MAX_ORDER_QUANTITY,
    fields,
    acgWidgets: fields.map((f) => ({
      cn: f.label,
      name: f.name,
      type: f.type,
      placeholder: f.placeholder,
      regex: "",
      error: "",
    })),
  };
}

function buildEsimManualSpec() {
  const fields = [
    {
      name: "delivery_email",
      label: "接收 eSIM 邮箱 / 联系方式",
      type: "text",
      required: true,
      placeholder: "用于接收 eSIM 二维码或激活指引",
    },
    {
      name: "note",
      label: "激活备注（选填）",
      type: "text",
      required: false,
      placeholder: "选填，如可选州或期望激活时间",
    },
  ];
  return {
    formType: "esim_manual",
    maxQuantity: MANUAL_FORM_MAX_ORDER_QUANTITY,
    fields,
    acgWidgets: fields.map((f) => ({
      cn: f.label,
      name: f.name,
      type: f.type,
      placeholder: f.placeholder,
      regex: "",
      error: "",
    })),
  };
}

/**
 * Determines whether a non-automatic product/SKU is eligible for controlled B2B
 * form-based ordering (`shipping_address` | `phone_recharge` | `esim_manual`).
 * High-custom / KYC / contact-support manual items strictly return `null`.
 */
export function resolveManualOrderFormSpec(productRow, skuRow = null) {
  if (!productRow || typeof productRow !== "object") return null;

  const prodMeta = asPlainObject(productRow.metadata);
  const skuMeta = asPlainObject(skuRow?.metadata);
  const meta = { ...prodMeta, ...skuMeta };

  const effDelivery = normalizeDelivery(skuRow?.delivery_type ?? productRow.delivery_type);
  if (effDelivery === "automatic") return null;

  if (
    meta.hidden_from_standard_catalog === true ||
    meta.custom_product === true ||
    meta.manual_support_required === true
  ) {
    return null;
  }

  const explicitFormType = String(meta.api_form_type ?? "").trim().toLowerCase();
  const name = String(productRow.name ?? "").trim();
  const slug = String(productRow.slug ?? "").trim();
  const subcategory = String(meta.subcategory ?? "").trim();

  if (!explicitFormType && BLOCKED_MANUAL_NAME_RE.test(name)) {
    return null;
  }

  if (explicitFormType === "shipping_address" || effDelivery === "shipping") {
    return buildShippingSpec();
  }

  if (explicitFormType === "phone_recharge" || PHONE_RECHARGE_RE.test(`${name} ${slug}`)) {
    return buildPhoneRechargeSpec();
  }

  if (
    explicitFormType === "esim_manual" ||
    subcategory.toLowerCase() === "esim卡" ||
    subcategory.toLowerCase() === "esim" ||
    /-esim$/i.test(slug)
  ) {
    return buildEsimManualSpec();
  }

  return null;
}

export function serializeB2bOrderForm(spec) {
  if (!spec) return null;
  return {
    form_type: spec.formType,
    max_quantity: spec.maxQuantity,
    fields: spec.fields.map((f) => ({
      name: f.name,
      label: f.label,
      type: f.type,
      required: f.required,
      placeholder: f.placeholder,
    })),
  };
}

function mergeObjectLike(target, value) {
  if (!value) return;
  let obj = value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return;
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        obj = JSON.parse(trimmed);
      } catch {
        return;
      }
    } else {
      return;
    }
  }

  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const key = cleanText(item.name ?? item.key, 64);
        const val = cleanText(item.value ?? item.val, 300);
        if (key && val) target[key] = val;
      }
    }
    return;
  }

  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (!k || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (v === null || v === undefined) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        const cleaned = cleanText(v, 300);
        if (cleaned) target[k] = cleaned;
      }
    }
  }
}

function pickField(bag, aliases) {
  for (const key of aliases) {
    const val = bag[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return "";
}

/**
 * Extracts and strictly validates buyer form data across ACG-Faka flat params,
 * `widget` JSON/object/array, REST `shipping_address`, and REST `form`.
 */
export function extractAndValidateManualOrderForm(spec, rawInput = null, fallbackContact = "") {
  if (!spec || typeof spec !== "object") {
    return { ok: false, error: "该商品不支持表单下单" };
  }

  const bag = {};
  if (rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)) {
    // 1. Nested structured containers first (lowest precedence so explicit overrides win)
    mergeObjectLike(bag, rawInput.widget);
    mergeObjectLike(bag, rawInput.form);
    mergeObjectLike(bag, rawInput.shipping_address);
    // 2. Top-level scalar fields
    for (const [k, v] of Object.entries(rawInput)) {
      if (k === "widget" || k === "form" || k === "shipping_address") continue;
      if (!k || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        const cleaned = cleanText(v, 300);
        if (cleaned) bag[k] = cleaned;
      }
    }
  }

  const safeFallbackContact = cleanText(fallbackContact, 120);

  if (spec.formType === "shipping_address") {
    const recipient = cleanText(
      pickField(bag, ["recipient", "recipient_name", "receiver", "consignee", "name"]),
      40
    );
    const phone = cleanText(
      pickField(bag, ["phone", "mobile", "tel", "receiver_phone", "recipient_phone"]),
      32
    );
    let address = cleanText(
      pickField(bag, ["address", "full_address", "shipping_address_line", "detail_address", "region_address"]),
      240
    );
    if (!address) {
      const parts = [
        pickField(bag, ["province"]),
        pickField(bag, ["city"]),
        pickField(bag, ["district", "area", "region"]),
        pickField(bag, ["detail", "street", "address_line"]),
      ].filter(Boolean);
      if (parts.length > 0) {
        address = cleanText(parts.join(" "), 240);
      }
    }
    const postalCode = cleanText(
      pickField(bag, ["postal_code", "postcode", "zip", "shipping_note", "remark", "note"]),
      100
    );

    if (!recipient || recipient.length < 2) {
      return { ok: false, error: "实体手机卡下单缺少有效收件人姓名（recipient，至少 2 个字符）" };
    }
    if (!phone || !isValidPhone(phone)) {
      return { ok: false, error: "实体手机卡下单缺少有效收件人联系电话（phone，7~15 位数字）" };
    }
    if (!address || address.length < 6) {
      return { ok: false, error: "实体手机卡下单缺少完整收货地址（address，至少 6 个字符）" };
    }

    const shippingAddress = {
      recipient,
      phone,
      address,
      ...(postalCode ? { postal_code: postalCode } : {}),
    };

    return {
      ok: true,
      formType: "shipping_address",
      normalizedForm: {
        form_type: "shipping_address",
        ...shippingAddress,
      },
      shippingAddress,
      customerName: recipient,
      customerPhone: phone,
      noteSummary: `收件人:${recipient} | 电话:${phone} | 地址:${address}${postalCode ? ` | 备注:${postalCode}` : ""}`.slice(0, 280),
    };
  }

  if (spec.formType === "phone_recharge") {
    const rechargePhone = cleanText(
      pickField(bag, ["recharge_phone", "target_phone", "topup_phone", "phone", "mobile"]),
      32
    );
    const carrierNote = cleanText(
      pickField(bag, ["carrier_note", "operator", "carrier", "note", "remark"]),
      120
    );

    if (!rechargePhone || !isValidPhone(rechargePhone)) {
      return { ok: false, error: "话费代充下单缺少有效目标手机号（recharge_phone，7~15 位数字）" };
    }

    return {
      ok: true,
      formType: "phone_recharge",
      normalizedForm: {
        form_type: "phone_recharge",
        recharge_phone: rechargePhone,
        ...(carrierNote ? { carrier_note: carrierNote } : {}),
      },
      shippingAddress: null,
      customerName: null,
      customerPhone: rechargePhone,
      noteSummary: `充值号码:${rechargePhone}${carrierNote ? ` | 备注:${carrierNote}` : ""}`.slice(0, 200),
    };
  }

  if (spec.formType === "esim_manual") {
    const deliveryEmail = cleanText(
      pickField(bag, ["delivery_email", "email", "contact"]) || safeFallbackContact,
      120
    );
    const note = cleanText(pickField(bag, ["note", "remark", "activation_note"]), 120);

    if (!deliveryEmail || (!EMAIL_PATTERN.test(deliveryEmail) && deliveryEmail.length < 4)) {
      return { ok: false, error: "eSIM 人工发货下单缺少有效接收邮箱或联系方式（delivery_email）" };
    }

    return {
      ok: true,
      formType: "esim_manual",
      normalizedForm: {
        form_type: "esim_manual",
        delivery_email: deliveryEmail,
        ...(note ? { note } : {}),
      },
      shippingAddress: null,
      customerName: null,
      customerPhone: null,
      noteSummary: `eSIM接收:${deliveryEmail}${note ? ` | 备注:${note}` : ""}`.slice(0, 200),
    };
  }

  return { ok: false, error: "不支持的表单类型" };
}
