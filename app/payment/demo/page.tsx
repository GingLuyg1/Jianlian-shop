import { Suspense } from "react";
import { notFound } from "next/navigation";

import { DemoFiatPaymentPage } from "@/components/payment/DemoFiatPaymentPage";

export const metadata = {
  title: "站内独立收银台预览 | Jianlian Shop",
  robots: { index: false, follow: false },
};

/**
 * 仅限本地开发环境审阅的独立微信 / 支付宝付款页（生产环境自动 404，不暴露演示页）。
 */
export default async function DemoPaymentRoutePage({
  searchParams,
}: {
  searchParams?: Promise<{ channel?: string }>;
}) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const resolvedParams = searchParams ? await searchParams : undefined;
  const initialChannel = resolvedParams?.channel === "alipay" ? "alipay" : "wechat";

  return (
    <Suspense
      fallback={
        <div role="status" className="px-5 py-12 text-center text-sm text-muted-foreground">
          独立付款页加载中...
        </div>
      }
    >
      <DemoFiatPaymentPage initialChannel={initialChannel} />
    </Suspense>
  );
}
