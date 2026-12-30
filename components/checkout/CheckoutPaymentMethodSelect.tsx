"use client";

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { useLocalizedStorefrontHref } from "@/hooks/use-localized-href";
import { Check, CreditCard, Wallet } from "lucide-react";
import {
  getPaymentMethodOption,
  type PaymentMethodCode,
} from "@/lib/payments/payment-methods";
import type { PaymentChannel } from "@/lib/payments/channel-types";
import { cn } from "@/lib/utils";
import { ORDER_ENABLED_PAYMENT_METHODS } from "@/components/checkout/checkout-helpers";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

export const THIRD_PARTY_CARD_METHODS: Array<{
  code: PaymentMethodCode;
  shortLabel: string;
  feeTag: string;
  isFree: boolean;
  fullRow?: boolean;
  isUsdtGroup?: boolean;
}> = [
  { code: "wechat_pay", shortLabel: "微信支付", feeTag: "（约4.55%手续费）", isFree: false },
  { code: "alipay", shortLabel: "支付宝", feeTag: "（3%手续费）", isFree: false },
  { code: "alipay_invoice", shortLabel: "支付宝开票", feeTag: "（约8.15%手续费）", isFree: false },
  { code: "usdt_bep20", shortLabel: "USDT", feeTag: "（无手续费 · BSC / TRC）", isFree: true, isUsdtGroup: true },
];

export function getPaymentMethodDisplayMeta(
  code: PaymentMethodCode,
  availableBalance: number | null
): { label: string; feeTag: string; isFree: boolean } {
  if (code === "balance") {
    return {
      label: "余额支付",
      feeTag: availableBalance !== null ? `（可用 ¥${availableBalance.toFixed(2)} · 无手续费）` : "（无手续费）",
      isFree: true,
    };
  }
  if (code === "usdt_bep20" || code === "usdt_trc20") {
    return {
      label: "USDT",
      feeTag: "（无手续费 · BSC / TRC）",
      isFree: true,
    };
  }
  const found = THIRD_PARTY_CARD_METHODS.find((item) => item.code === code);
  if (found) return { label: found.shortLabel, feeTag: found.feeTag, isFree: found.isFree };
  const fallback = getPaymentMethodOption(code);
  return { label: fallback?.label ?? "支付方式", feeTag: "", isFree: false };
}

export function PaymentMethodSelect({
  open,
  rootRef,
  selected,
  onOpenChange,
  onSelect,
  channels,
  rechargeHref,
  isGuestUser = false,
  availableBalance = null,
  balanceInsufficient = false,
  disabled,
}: {
  open: boolean;
  rootRef: RefObject<HTMLDivElement>;
  selected: PaymentMethodCode;
  onOpenChange: (open: boolean) => void;
  onSelect: (method: PaymentMethodCode) => void;
  channels: PaymentChannel[];
  rechargeHref?: string;
  isGuestUser?: boolean;
  availableBalance?: number | null;
  balanceInsufficient?: boolean;
  disabled?: boolean;
}) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const lh = useLocalizedStorefrontHref();
  const router = useRouter();
  const [hoveredMethod, setHoveredMethod] = useState<PaymentMethodCode | null>(null);
  const selectedMeta = getPaymentMethodDisplayMeta(selected, availableBalance);

  useEffect(() => {
    if (!open) setHoveredMethod(null);
  }, [open]);

  const isMethodAvailable = (code: PaymentMethodCode) => {
    if (code === "balance") return !isGuestUser;
    const option = getPaymentMethodOption(code);
    return Boolean(
      option &&
        ORDER_ENABLED_PAYMENT_METHODS.has(code) &&
        channels.some((channel) => option.channelCodes.includes(channel.code) && channel.enabled)
    );
  };

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      onOpenChange(false);
    }
  }

  return localizeReactNodeForEn(__jlIsEn, (
    <div ref={rootRef} className="relative z-30" onKeyDown={handleKeyDown}>
      <button
        type="button"
        role="combobox"
        data-testid="checkout-payment-trigger"
        className={cn(
          "flex h-12 min-h-[48px] w-full items-center justify-between gap-2.5 rounded-2xl border px-3 py-2 text-left text-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary/20",
          open
            ? "border-primary/50 bg-white shadow-sm ring-2 ring-primary/10"
            : "border-[#ead9cc] bg-[#fffaf6] hover:border-primary/40 hover:bg-white"
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="checkout-payment-method-options"
        onClick={() => onOpenChange(!open)}
        disabled={disabled}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <PaymentMethodIcon method={selected} />
          <span className="flex min-w-0 items-baseline gap-0.5 truncate">
            <span className="truncate font-semibold text-slate-900">{selectedMeta.label}</span>
            {selectedMeta.feeTag ? (
              <span
                className={cn(
                  "shrink-0 text-[11px] font-medium",
                  selectedMeta.isFree ? "text-emerald-600" : "text-slate-500"
                )}
              >
                {selectedMeta.feeTag}
              </span>
            ) : null}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition-transform duration-300 ease-apple",
            open && "rotate-180 text-primary"
          )}
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3 fill-current">
            <path d="M2.2 4.1a.75.75 0 0 1 1.06 0L6 6.84l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L2.2 5.16a.75.75 0 0 1 0-1.06Z" />
          </svg>
        </span>
      </button>

      {/* 细腻平滑展开与回收的支付方式面板 */}
      <div
        id="checkout-payment-method-options"
        role="listbox"
        aria-hidden={!open}
        className={cn(
          "grid transition-[grid-template-rows,opacity,transform] duration-300 ease-apple origin-top",
          open
            ? "mt-2 grid-rows-[1fr] opacity-100 translate-y-0 scale-100 pointer-events-auto"
            : "mt-0 grid-rows-[0fr] opacity-0 -translate-y-1 scale-[0.985] pointer-events-none"
        )}
      >
        <div className="overflow-hidden">
          <div
            onMouseLeave={() => setHoveredMethod(null)}
            className="rounded-2xl border border-[#ead9cc]/90 bg-[#fffdfb] p-2 shadow-sm"
          >
            {!isGuestUser ? (() => {
              const balanceActive = selected === "balance";
              const balancePreselected = hoveredMethod === "balance" && !balanceActive;
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={balanceActive}
                  data-preselected={balancePreselected ? "true" : undefined}
                  tabIndex={open ? 0 : -1}
                  onMouseEnter={() => setHoveredMethod("balance")}
                  onFocus={() => setHoveredMethod("balance")}
                  onBlur={() => setHoveredMethod((curr) => (curr === "balance" ? null : curr))}
                  onClick={() => {
                    onSelect("balance");
                    onOpenChange(false);
                  }}
                  className={cn(
                    "group mb-2 flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-all duration-200 ease-out active:scale-[0.99]",
                    balanceActive
                      ? "border-primary bg-orange-50/90 shadow-xs ring-1 ring-primary/20"
                      : balancePreselected
                        ? "-translate-y-[1px] border-primary/70 bg-gradient-to-r from-orange-50/95 via-orange-50/75 to-amber-50/55 shadow-[0_6px_16px_-10px_rgba(234,88,12,0.45)] ring-2 ring-primary/20"
                        : "border-slate-200/80 bg-white hover:border-primary/60 hover:bg-orange-50/60"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn("transition-transform duration-200", balancePreselected && "scale-105")}>
                      <PaymentMethodIcon method="balance" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 text-xs font-semibold">
                        <span className={cn("transition-colors", (balanceActive || balancePreselected) ? "text-primary" : "text-slate-900")}>
                          余额支付
                        </span>
                        <span className="font-medium text-emerald-600">（无手续费）</span>
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        {availableBalance !== null
                          ? `当前可用 ¥${availableBalance.toFixed(2)}${balanceInsufficient ? " · 余额不足" : ""}`
                          : "点击核对账户余额"}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span
                      role="link"
                      tabIndex={open ? 0 : -1}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenChange(false);
                        router.push(rechargeHref || lh("/products/account-recharge"));
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          onOpenChange(false);
                          router.push(rechargeHref || lh("/products/account-recharge"));
                        }
                      }}
                      className="shrink-0 cursor-pointer rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-primary transition hover:border-orange-300 hover:bg-orange-100"
                    >
                      去充值
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-200",
                        balanceActive
                          ? "border-primary bg-primary text-white shadow-2xs"
                          : balancePreselected
                            ? "scale-105 border-primary/80 bg-white ring-2 ring-primary/15"
                            : "border-slate-300/80 bg-white/80"
                      )}
                    >
                      {balanceActive ? (
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      ) : balancePreselected ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                      ) : null}
                    </span>
                  </span>
                </button>
              );
            })() : null}

            <div data-testid="checkout-payment-cards" className="grid grid-cols-2 gap-2">
              {THIRD_PARTY_CARD_METHODS.map((card) => {
                const isUsdtCard = Boolean(card.isUsdtGroup);
                const resolvedCode: PaymentMethodCode = isUsdtCard
                  ? isMethodAvailable("usdt_bep20")
                    ? "usdt_bep20"
                    : isMethodAvailable("usdt_trc20")
                      ? "usdt_trc20"
                      : "usdt_bep20"
                  : card.code;
                const active = isUsdtCard
                  ? selected === "usdt_bep20" || selected === "usdt_trc20"
                  : selected === card.code;
                const unavailable = isUsdtCard
                  ? !isMethodAvailable("usdt_bep20") && !isMethodAvailable("usdt_trc20")
                  : !isMethodAvailable(card.code);
                const preselected = !unavailable && hoveredMethod === card.code && !active;
                return (
                  <button
                    key={card.code}
                    id={`checkout-payment-method-${card.code}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-disabled={unavailable}
                    data-preselected={preselected ? "true" : undefined}
                    disabled={unavailable}
                    tabIndex={open && !unavailable ? 0 : -1}
                    onMouseEnter={() => {
                      if (!unavailable) setHoveredMethod(card.code);
                    }}
                    onFocus={() => {
                      if (!unavailable) setHoveredMethod(card.code);
                    }}
                    onBlur={() => setHoveredMethod((curr) => (curr === card.code ? null : curr))}
                    onClick={() => {
                      if (unavailable) return;
                      onSelect(resolvedCode);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "group relative flex flex-col justify-between rounded-xl border px-2.5 py-2 text-left transition-all duration-200 ease-out active:scale-[0.985]",
                      card.fullRow && "col-span-2",
                      active
                        ? "border-primary bg-orange-50/90 shadow-xs ring-1 ring-primary/20"
                        : preselected
                          ? "-translate-y-[1px] border-primary/70 bg-gradient-to-br from-orange-50/95 via-orange-50/75 to-amber-50/55 shadow-[0_6px_16px_-10px_rgba(234,88,12,0.45)] ring-2 ring-primary/20"
                          : "border-slate-200/85 bg-white hover:border-primary/60 hover:bg-orange-50/60",
                      unavailable && "cursor-not-allowed border-slate-200/60 bg-slate-50/70 opacity-60 hover:translate-y-0 hover:border-slate-200/60 hover:bg-slate-50/70 hover:shadow-none hover:ring-0"
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className={cn("transition-transform duration-200", preselected && "scale-105")}>
                          <PaymentMethodIcon method={card.code} />
                        </span>
                        <span
                          className={cn(
                            "truncate text-xs font-semibold transition-colors",
                            (active || preselected) ? "text-primary" : "text-slate-900"
                          )}
                        >
                          {card.shortLabel}
                        </span>
                      </span>
                      {!unavailable ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-200",
                            active
                              ? "border-primary bg-primary text-white shadow-2xs"
                              : preselected
                                ? "scale-105 border-primary/80 bg-white ring-2 ring-primary/15"
                                : "border-slate-300/75 bg-white/80"
                          )}
                        >
                          {active ? (
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          ) : preselected ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "truncate text-[10px] font-medium",
                          unavailable
                            ? "text-amber-700"
                            : card.isFree
                              ? "text-emerald-600"
                              : preselected
                                ? "text-orange-700/80"
                                : "text-slate-500"
                        )}
                      >
                        {unavailable ? "暂未开放" : card.feeTag}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  ));
}

export function PaymentMethodIcon({ method }: { method: PaymentMethodCode }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  if (method === "wechat_pay") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#07C160]/12 text-[#07C160]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M9.5 4C5.36 4 2 6.86 2 10.4c0 2.02 1.1 3.82 2.82 4.99l-.71 2.13 2.47-1.24c.9.25 1.88.39 2.92.39.3 0 .59-.02.88-.05a5.88 5.88 0 0 1-.28-1.78c0-3.28 3.07-5.94 6.86-5.94.28 0 .56.02.83.05C16.92 6.08 13.56 4 9.5 4Zm-2.6 4.9a1.05 1.05 0 1 1 0-2.1 1.05 1.05 0 0 1 0 2.1Zm5.2 0a1.05 1.05 0 1 1 0-2.1 1.05 1.05 0 0 1 0 2.1ZM22 14.84c0-2.86-2.76-5.19-6.16-5.19-3.4 0-6.16 2.33-6.16 5.19 0 2.86 2.76 5.19 6.16 5.19.76 0 1.48-.12 2.15-.33l1.95.98-.56-1.69c1.59-.96 2.62-2.47 2.62-4.15Zm-8.21-.82a.88.88 0 1 1 0-1.76.88.88 0 0 1 0 1.76Zm4.1 0a.88.88 0 1 1 0-1.76.88.88 0 0 1 0 1.76Z" />
        </svg>
      </span>
    );
  }
  if (method === "alipay" || method === "alipay_invoice") {
    return (
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#1677FF]/12 text-[#1677FF]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7.85 4.2h-1.7v1.7H7.3v1.35h3.85v1.3H7.8v1.3h6.35c-.5 1.15-1.26 2.15-2.16 2.94-1.36-.56-2.76-.88-3.83-.68-1.15.22-1.91 1.02-1.83 1.97.08.97.97 1.69 2.28 1.69 1.62 0 3.16-.83 4.39-2.09 1.72.77 3.85 1.64 5.7 2.09V16.6c-1.48-.36-3.18-.97-4.5-1.52.89-1.08 1.62-2.36 2.1-3.53h-1.62v-1.3h2.97V8.9h-3.8V7.2Zm-3.85 9.1c.73-.1 1.56.11 2.34.43-.84.71-1.78 1.14-2.67 1.14-.7 0-1.13-.29-1.15-.69-.02-.43.47-.75 1.48-.88Z" />
        </svg>
        {method === "alipay_invoice" ? (
          <span
            aria-hidden="true"
            className="absolute -bottom-1.5 -right-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-orange-500 text-[9px] font-bold leading-none text-white shadow-2xs ring-1 ring-white"
          >
            {__jlIsEn ? "INV" : "票"}
          </span>
        ) : null}
      </span>
    );
  }
  if (method === "usdt_bep20") {
    return (
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#26A17B]/12 text-[#26A17B]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M12 2L4.5 6.3v11.4L12 22l7.5-4.3V6.3L12 2Zm3.9 7.1h-2.8v1.65c1.94.13 3.4.55 3.4 1.06 0 .52-1.46.94-3.4 1.07V17h-2.2v-4.12c-1.94-.13-3.4-.55-3.4-1.07 0-.51 1.46-.93 3.4-1.06V9.1H8.1V7.2h7.8v1.9Z" />
        </svg>
        <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#F0B90B] ring-1 ring-white" />
      </span>
    );
  }
  if (method === "usdt_trc20") {
    return (
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#26A17B]/12 text-[#26A17B]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M12 2L4.5 6.3v11.4L12 22l7.5-4.3V6.3L12 2Zm3.9 7.1h-2.8v1.65c1.94.13 3.4.55 3.4 1.06 0 .52-1.46.94-3.4 1.07V17h-2.2v-4.12c-1.94-.13-3.4-.55-3.4-1.07 0-.51 1.46-.93 3.4-1.06V9.1H8.1V7.2h7.8v1.9Z" />
        </svg>
        <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#EF0027] ring-1 ring-white" />
      </span>
    );
  }
  if (method === "balance") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-orange-500/12 text-primary">
        <Wallet className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
      <CreditCard className="h-3.5 w-3.5" />
    </span>
  );
}
