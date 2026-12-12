"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { RechargePaymentPage } from "@/components/payment/RechargePaymentPage";
import { OrderPaymentPage } from "@/components/payment/OrderPaymentPage";

export default function PaymentPage() {
  return (
    <Suspense fallback={<div role="status" className="px-5 py-8 text-center text-sm text-muted-foreground">支付页面加载中...</div>}>
      <PaymentPageContent />
    </Suspense>
  );
}

function PaymentPageContent() {
  const searchParams = useSearchParams();
  const rechargeNo = searchParams.get("recharge")?.trim() ?? "";
  const orderNo = searchParams.get("order") || searchParams.get("order_no") || "";
  const returnToParam = searchParams.get("returnTo")?.trim() ?? "";
  const paymentMode = rechargeNo ? "recharge" : "order";

  return paymentMode === "recharge"
    ? <RechargePaymentPage rechargeNo={rechargeNo} returnToParam={returnToParam} />
    : <OrderPaymentPage key={orderNo} orderNo={orderNo} />;
}
