export function formatOrderPaymentMethodLabel(paymentMethod: string | null | undefined): string {
  const key = String(paymentMethod ?? "").trim().toLowerCase();
  const map: Record<string, string> = {
    balance: "站内余额支付",
    alipay: "支付宝",
    alipay_invoice: "支付宝",
    wechat: "微信支付",
    wechat_pay: "微信支付",
    usdt_bep20: "USDT (BEP20)",
    usdt_trc20: "USDT (TRC20)",
  };
  return map[key] || (paymentMethod ? String(paymentMethod) : "在线支付");
}
