"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import { GiftCardDeliveryView, type GiftCardOrderSummary } from "@/components/orders/GiftCardDeliveryView";
import type { ParsedGiftCardItem } from "@/lib/orders/gift-card-delivery";
import { cn } from "@/lib/utils";

type PreviewMode = "manual_inventory" | "api_auto";

const MANUAL_INVENTORY_CARDS: ParsedGiftCardItem[] = Array.from({ length: 8 }, (_, idx) => {
  const n = idx + 1;
  return {
    id: `preview-gp-co-${n}`,
    index: n,
    code: `GPCO-9K4M-7X2Q-8V${String(10 + n * 7).slice(0, 2)}-JL0${n}`,
    pin: null,
    productName: "Google Play 哥伦比亚 20000.00 COP",
    faceValueLabel: "20000.00",
    currencyLabel: "COP",
    deliveredAt: "2026-12-12T11:37:00+08:00",
    note: null,
  };
});

const API_AUTO_CARDS: ParsedGiftCardItem[] = [
  {
    id: "preview-api-apple-1",
    index: 1,
    code: "X8Q2-M9K7-PL4N-6VR3",
    pin: "8492",
    productName: "Apple Gift Card 美区 100.00 USD",
    faceValueLabel: "100.00",
    currencyLabel: "USD",
    deliveredAt: "2026-12-12T19:45:00+08:00",
    note: null,
  },
  {
    id: "preview-api-apple-2",
    index: 2,
    code: "X4T9-H2W8-BC5K-3YM7",
    pin: "3106",
    productName: "Apple Gift Card 美区 100.00 USD",
    faceValueLabel: "100.00",
    currencyLabel: "USD",
    deliveredAt: "2026-12-12T19:45:00+08:00",
    note: null,
  },
];

const MODE_CONFIG: Record<
  PreviewMode,
  {
    label: string;
    badge: string;
    hint: string;
    summary: GiftCardOrderSummary;
    cards: ParsedGiftCardItem[];
  }
> = {
  manual_inventory: {
    label: "模式一：现货纯卡密导入发货（8张多卡）",
    badge: "卡密库存直发",
    hint: "现货纯兑换码由简联官方卡密库自动出货，客户下单即呈现此专属交付页，干净直达无外链干扰。",
    summary: {
      orderNo: "JL202612121137882001",
      customerEmail: "demo***@gmail.com",
      paymentMethodLabel: "站内余额支付",
      purchasedAtLabel: "2026/12/12 11:37",
      productName: "Google Play 哥伦比亚",
      quantity: 8,
      unitFaceValueLabel: "20000.00 COP 面值",
      totalAmountLabel: "¥342.80",
      tutorialHref: "/tutorials?topic=google-region",
      isPreview: true,
    },
    cards: MANUAL_INVENTORY_CARDS,
  },
  api_auto: {
    label: "模式二：API 自动出货发货（纯卡密 + PIN 码）",
    badge: "官方卡密直发",
    hint: "系统直连简联官方库存池自动配码，仅交付纯净兑换码与 PIN 码，无缝呈现统一专属交付页。",
    summary: {
      orderNo: "JL202612121945901002",
      customerEmail: "vip***@icloud.com",
      paymentMethodLabel: "支付宝",
      purchasedAtLabel: "2026/12/12 19:45",
      productName: "Apple Gift Card 美区",
      quantity: 2,
      unitFaceValueLabel: "100.00 USD 面值",
      totalAmountLabel: "¥1460.00",
      tutorialHref: "/tutorials?topic=apple-id",
      isPreview: true,
    },
    cards: API_AUTO_CARDS,
  },
};

export default function GiftCardDeliveryPreviewPage() {
  const [mode, setMode] = useState<PreviewMode>("manual_inventory");
  const current = MODE_CONFIG[mode];

  return (
    <PublicLayout>
      <div className="min-h-[calc(100vh-140px)] px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto mb-5 max-w-[1080px] rounded-2xl border border-[#ebd8c7]/85 bg-white/88 p-3.5 shadow-2xs backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(["manual_inventory", "api_auto"] as PreviewMode[]).map((key) => {
                const active = mode === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMode(key)}
                    className={cn(
                      "rounded-xl px-3.5 py-2 text-xs font-bold transition",
                      active
                        ? "bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-xs"
                        : "bg-white text-slate-600 ring-1 ring-[#ebd8c7]/80 hover:bg-[#fff8f1] hover:text-[#c2410c]"
                    )}
                  >
                    {MODE_CONFIG[key].label}
                  </button>
                );
              })}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
              <ShieldCheck className="h-3.5 w-3.5" />
              官方纯净卡密 · 一键复制核销
            </span>
          </div>
          <p className="mt-2.5 text-xs text-slate-500">{current.hint}</p>
        </div>

        <GiftCardDeliveryView summary={current.summary} cards={current.cards} />
      </div>
    </PublicLayout>
  );
}
