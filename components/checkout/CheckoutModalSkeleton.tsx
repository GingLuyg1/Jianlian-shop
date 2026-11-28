"use client";

import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import modalStyles from "./LiquidGlassCheckoutModal.module.css";

export interface CheckoutModalSkeletonProps {
  isModal?: boolean;
  productName?: string | null;
  onClose?: () => void;
  testId?: string;
}

export default function CheckoutModalSkeleton({
  isModal = true,
  productName,
  onClose,
  testId = "checkout-progressive-loading",
}: CheckoutModalSkeletonProps) {
  const actionRow = isModal ? (
    <div
      data-testid="checkout-skeleton-right-actions"
      className="flex w-full shrink-0 items-center justify-between gap-2"
    >
      <div className="catalog-placeholder h-8 w-[96px] rounded-full border border-white/90" />
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className={modalStyles.closeCircle}
          aria-label="关闭弹窗"
          title="关闭并返回列表"
        >
          <X className="h-4 w-4" />
        </button>
      ) : (
        <div className="catalog-placeholder h-8 w-8 rounded-full border border-white/90" />
      )}
    </div>
  ) : null;

  return (
    <div
      data-testid={testId}
      role="status"
      aria-label={productName ? `正在加载「${productName}」` : "正在加载商品详情"}
      className={cn(
        "flex min-h-0 w-full flex-col",
        isModal ? "h-full" : "lg:h-[calc(100dvh-84px)]",
        modalStyles.loadingBoxEnter
      )}
    >
      {isModal ? <div className="mb-2.5 flex w-full shrink-0 lg:hidden">{actionRow}</div> : null}

      <div
        className={cn(
          "grid min-h-0 flex-1 w-full grid-cols-1 gap-3.5 lg:gap-4 lg:grid-cols-[minmax(0,1fr)_var(--checkout-purchase-width)]",
          isModal
            ? "lg:h-full [--checkout-purchase-width:clamp(320px,calc(28%-20px),372px)]"
            : "lg:h-full [--checkout-purchase-width:clamp(307px,calc(24vw-33px),339px)]"
        )}
      >
        {/* 左侧商品详情真实内容框（加载完成后由真实内容原地覆盖） */}
        <div
          className={cn(
            "relative h-full min-h-0 overflow-hidden",
            isModal ? "rounded-[18px]" : "rounded-2xl border border-border bg-white"
          )}
        >
          <div
            className={cn(
              "flex h-full min-h-0 flex-col overflow-hidden lg:overflow-y-auto lg:[scrollbar-gutter:stable_both-edges] sidebar-scroll",
              isModal ? "p-2 sm:p-3 lg:pt-4 lg:pb-3 lg:pl-3.5 lg:pr-3" : "p-4 sm:p-6"
            )}
          >
            <div className="mx-auto flex h-full min-h-0 w-full max-w-[1040px] flex-col">
              {!isModal ? (
                <div className="catalog-placeholder mb-3 h-4 w-24 shrink-0 rounded-md border border-orange-100/60 sm:mb-5" />
              ) : null}

              {/* 顶部主图框 + 标题摘要 + 真实白底三列指标框 */}
              <div className="grid shrink-0 gap-4 sm:gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center">
                <div className="relative mx-auto aspect-square w-full max-w-[160px] self-center overflow-hidden rounded-[25%] border border-white/90 bg-white/85 shadow-[0_14px_28px_-18px_rgba(15,23,42,0.22)] ring-1 ring-black/[0.04] sm:max-w-[220px]">
                  <div className="catalog-placeholder h-full w-full" />
                </div>

                <div className="min-w-0">
                  <div
                    className="catalog-placeholder h-7 w-3/5 rounded-xl border border-orange-100/65 sm:h-8"
                    style={{ animationDelay: "35ms" }}
                  />
                  <div
                    className="catalog-placeholder mt-2.5 h-4 w-4/5 rounded-lg border border-orange-100/55 sm:mt-3"
                    style={{ animationDelay: "70ms" }}
                  />
                  <div
                    data-testid="checkout-skeleton-metrics-frame"
                    className="mt-3.5 grid w-full grid-cols-1 gap-3 rounded-xl border border-border bg-white p-3.5 sm:mt-5 sm:grid-cols-3 sm:gap-4 sm:p-5"
                  >
                    {["商品单价", "商品库存", "商品发货方式"].map((label, i) => (
                      <div key={label}>
                        <div className="text-sm text-muted-foreground/70">{label}</div>
                        <div
                          className="catalog-placeholder mt-2 h-5 w-24 rounded-md border border-orange-100/65"
                          style={{ animationDelay: `${100 + i * 40}ms` }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 真实商品详情内容框（空白预加载容器，加载完成后直接覆盖） */}
              <div
                data-testid="checkout-skeleton-detail-frame"
                className="mt-6 flex min-h-[260px] w-full flex-1 flex-col overflow-hidden rounded-2xl border border-border/80 bg-white/88 shadow-2xs sm:mt-8"
              >
                <div
                  className="catalog-placeholder h-full w-full flex-1 opacity-75"
                  style={{ animationDelay: "160ms" }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 右侧操作栏（分享 + 关闭）与下方真实下单表单内容框 */}
        <div className={cn("hidden min-h-0 flex-col lg:flex", isModal ? "gap-2.5 lg:h-full" : "lg:h-full")}>
          {isModal ? <div className="flex w-full shrink-0">{actionRow}</div> : null}

          <div
            data-testid="checkout-skeleton-purchase-panel"
            className={cn(
              "flex min-h-0 flex-col overflow-hidden rounded-[26px] border border-white/86 bg-white/78 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_14px_36px_-18px_rgba(15,23,42,0.16)]",
              isModal ? "flex-1" : "h-full"
            )}
          >
            {/* 顶部规格与表单输入内容框 */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
              <div className="shrink-0">
                <div className="mb-1.5 text-xs font-medium text-muted-foreground/70">选择规格</div>
                <div className="grid grid-cols-2 gap-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="catalog-placeholder h-11 rounded-xl border border-slate-200/80 bg-white/90"
                      style={{ animationDelay: `${60 + i * 35}ms` }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 flex-col gap-3">
                <div>
                  <div className="mb-1 text-xs font-medium text-muted-foreground/70">联系邮箱</div>
                  <div
                    className="catalog-placeholder h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50/90"
                    style={{ animationDelay: "180ms" }}
                  />
                </div>

                <div>
                  <div className="mb-1 text-xs font-medium text-muted-foreground/70">优惠券</div>
                  <div className="flex items-center gap-1.5">
                    <div
                      className="catalog-placeholder h-9 flex-1 rounded-xl border border-slate-200/90 bg-slate-50/90"
                      style={{ animationDelay: "220ms" }}
                    />
                    <div
                      className="catalog-placeholder h-9 w-14 shrink-0 rounded-xl border border-slate-200/90 bg-white/90"
                      style={{ animationDelay: "245ms" }}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-xs font-medium text-muted-foreground/70">提交信息或备注</div>
                  <div
                    className="catalog-placeholder h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50/90"
                    style={{ animationDelay: "270ms" }}
                  />
                </div>
              </div>
            </div>

            {/* 底部固定区：支付方式 + 数量与下单按钮 + 协议确认 */}
            <div className="mt-auto flex shrink-0 flex-col gap-2.5 pt-3">
              <div className="border-t border-border pt-3">
                <div className="mb-1 text-xs font-medium text-muted-foreground/70">支付方式</div>
                <div
                  className="catalog-placeholder h-12 w-full rounded-2xl border border-[#ead9cc]/85 bg-[#fffaf6]/90"
                  style={{ animationDelay: "310ms" }}
                />
              </div>

              <div className="border-t border-border pt-2.5">
                <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                  <div
                    className="catalog-placeholder h-10 rounded-full border border-border bg-white/90"
                    style={{ animationDelay: "345ms" }}
                  />
                  <div
                    className="catalog-placeholder h-10 rounded-full border border-orange-200/80"
                    style={{ animationDelay: "375ms" }}
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 border-t border-border pt-2.5">
                <div className="catalog-placeholder mt-0.5 h-4 w-4 shrink-0 rounded border border-orange-100/80" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="catalog-placeholder h-3 w-full rounded" style={{ animationDelay: "400ms" }} />
                  <div className="catalog-placeholder h-3 w-3/4 rounded" style={{ animationDelay: "420ms" }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
