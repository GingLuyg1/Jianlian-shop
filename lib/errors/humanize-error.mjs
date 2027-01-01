const ERROR_TRANSLATION_RULES = [
  // Payment & callback & reconciliation
  { pattern: /ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY/i, zh: "支付金额、手续费或渠道限额与下单快照校验不一致，请核对渠道配置或联系客服" },
  { pattern: /PAYMENT_SESSION_EXPIRED|SESSION_EXPIRED/i, zh: "支付会话已过期，请重新发起支付" },
  { pattern: /PAYMENT_SESSION_NOT_FOUND/i, zh: "未找到对应的支付会话记录" },
  { pattern: /PAYMENT_CHANNEL_DISABLED|CHANNEL_DISABLED/i, zh: "当前支付渠道已暂停使用，请选择其他支付方式" },
  { pattern: /PAYMENT_AMOUNT_MISMATCH|AMOUNT_MISMATCH/i, zh: "支付金额与订单应付金额不一致，已拦截处理" },
  { pattern: /INVALID_SIGNATURE|SIGNATURE_MISMATCH/i, zh: "支付回调签名校验失败" },
  { pattern: /DUPLICATE_CALLBACK|ALREADY_PAID/i, zh: "该订单已完成支付，无需重复操作" },

  // Order, inventory, addons, refund
  { pattern: /Selected SKU does not exist or is unavailable/i, zh: "当前所选规格已售罄或暂不可售，请刷新页面查看最新库存或更换其他项目" },
  { pattern: /Selected product does not exist or is unavailable/i, zh: "当前商品已下架或暂不可售，请刷新页面后重试" },
  { pattern: /SKU is required/i, zh: "请先选择有效的商品规格后再下单" },
  { pattern: /Insufficient stock/i, zh: "当前商品库存不足，请减少购买数量或更换其他项目" },
  { pattern: /Order creation failed/i, zh: "下单失败，请刷新页面后重试" },
  { pattern: /ORDER_NOT_FOUND/i, zh: "未找到对应的订单记录" },
  { pattern: /INSUFFICIENT_STOCK|OUT_OF_STOCK|SOLD_OUT|no free phones/i, zh: "当前商品或上游库存不足，请稍后重试或更换其他规格" },
  { pattern: /INSUFFICIENT_BALANCE/i, zh: "账户余额不足，请先充值或更换其他支付方式" },
  { pattern: /ADDON_QUANTITY_MUST_BE_ONE|VALUE_ADDED_SINGLE_QUANTITY/i, zh: "增值服务仅支持单件订单（数量为 1）" },
  { pattern: /REFUND_AMOUNT_EXCEEDS_REFUNDABLE|REFUND_AMOUNT_EXCEEDS_PRODUCT_CAP/i, zh: "退款金额超出商品当前可退上限（增值服务费不参与退款）" },
  { pattern: /REFUND_ORDER_ALREADY_REFUNDED/i, zh: "该订单已全额退款，不可重复退款" },
  { pattern: /REFUND_ORDER_NOT_PAID/i, zh: "仅已支付订单可发起退款" },
  { pattern: /AUTO_DELIVERY_FAILED|DELIVERY_FAILED/i, zh: "自动发货执行失败，请在后台重试发货或手动补发" },
  { pattern: /TEMP_PHONE_SCHEMA_UNAVAILABLE/i, zh: "临时号码服务表尚未初始化，请联系管理员处理" },
  { pattern: /SMS_ALREADY_RECEIVED/i, zh: "该号码已收到短信验证码，无法取消退款" },

  // Supplier / upstream
  { pattern: /DAJU_PRODUCT_NOT_AUTOMATIC/i, zh: "该上游商品不支持自动发货" },
  { pattern: /DAJU_REQUIRED_INPUTS_UNMAPPED/i, zh: "供应商必填字段尚未完成映射" },
  { pattern: /SUPPLIER_COST_EXCEEDS_CAP|COST_CIRCUIT_BREAKER/i, zh: "上游采购成本触发熔断保护，已暂停自动下单" },
  { pattern: /UPSTREAM_BALANCE_LOW|not enough user balance/i, zh: "上游供应商账户余额不足，请联系管理员充值" },

  // Auth, permission & rate limit
  { pattern: /refresh_token_not_found|Invalid Refresh Token|JWT expired|AuthSessionMissingError/i, zh: "登录状态已过期，请重新登录" },
  { pattern: /Invalid login credentials/i, zh: "邮箱或密码不正确，请核对后重试" },
  { pattern: /RATE_LIMITED|Too Many Requests|\b429\b/i, zh: "操作过于频繁，请稍候再试" },
  { pattern: /PERMISSION_DENIED|FORBIDDEN|\b42501\b|\b403\b/i, zh: "当前账号没有执行此操作的权限" },
  { pattern: /UNAUTHORIZED|\b401\b/i, zh: "尚未登录或登录态已失效，请先登录" },

  // Database & schema
  { pattern: /record "v_sku" is not assigned yet|\b55000\b/i, zh: "数据库下单记录校验异常，请联系技术核查存储过程" },
  { pattern: /Could not find the table|schema cache|PGRST205|\b42P01\b/i, zh: "数据表尚未就绪或接口缓存未刷新，请稍后重试" },
  { pattern: /column .* does not exist|\b42703\b/i, zh: "数据库字段结构不匹配，请联系技术核查迁移状态" },
  { pattern: /duplicate key value violates unique constraint|\b23505\b/i, zh: "存在重复记录，请勿重复提交" },
  { pattern: /lock_timeout|statement timeout|\b57014\b/i, zh: "数据库处理繁忙超时，请稍后重试" },
  { pattern: /PGRST\d{3}/i, zh: "数据接口请求异常，请稍后重试" },

  // Network & chunk loading
  { pattern: /ChunkLoadError|Loading chunk .* failed|CSS_CHUNK_LOAD_FAILED|dynamically imported module/i, zh: "站点刚发布新版本，请刷新页面加载最新资源" },
  { pattern: /Failed to fetch|fetch failed|NetworkError|ECONNRESET|ECONNREFUSED|ENOTFOUND/i, zh: "网络连接异常或服务暂时不可达，请稍后重试" },
  { pattern: /AbortError|aborted due to timeout|ETIMEDOUT|TimeoutError|\b504\b/i, zh: "请求响应超时，请稍后重试" },
  { pattern: /\b502\b|\b503\b|Bad Gateway|Service Unavailable/i, zh: "服务暂时繁忙，请稍后重试" },
  { pattern: /\b500\b|Internal Server Error/i, zh: "服务端处理异常，请稍后重试或联系技术查看日志" },
  { pattern: /Unexpected token|is not valid JSON/i, zh: "接口返回数据格式异常，请刷新后重试" },
];

const HAS_CHINESE_PATTERN = /[\u4e00-\u9fff]/;

export function humanizeErrorMessage(error, fallback = "操作失败，请稍后重试") {
  const raw =
    typeof error === "string"
      ? error
      : error && typeof error === "object" && typeof error.message === "string"
        ? error.message
        : "";
  const cleaned = raw.replace(/^Error:\s*/i, "").trim();
  if (!cleaned) return fallback;

  for (const rule of ERROR_TRANSLATION_RULES) {
    if (rule.pattern.test(cleaned)) {
      return rule.zh;
    }
  }

  // If the message already contains clear Chinese and does not look like raw stack/code noise, keep it.
  if (HAS_CHINESE_PATTERN.test(cleaned) && !/at\s+\S+\s+\(|PGRST|postgres|syntax error/i.test(cleaned)) {
    return cleaned.slice(0, 200);
  }

  // Pure English / raw code / stack trace fallback
  return fallback;
}
