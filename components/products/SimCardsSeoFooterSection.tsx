import { ChevronDown } from "lucide-react";

import {
  SIM_CARDS_FAQ_ITEMS,
  SIM_CARDS_FAQ_ITEMS_EN,
  SIM_CARDS_SELECTION_GUIDE,
  SIM_CARDS_SELECTION_GUIDE_EN,
} from "@/lib/seo/sim-cards-content";

export default function SimCardsSeoFooterSection({
  locale = "zh-CN",
}: {
  locale?: "zh-CN" | "en";
}) {
  const isEn = locale === "en";
  const guideItems = isEn ? SIM_CARDS_SELECTION_GUIDE_EN : SIM_CARDS_SELECTION_GUIDE;
  const faqItems = isEn ? SIM_CARDS_FAQ_ITEMS_EN : SIM_CARDS_FAQ_ITEMS;

  return (
    <section
      data-testid="sim-cards-seo-guide-faq"
      aria-label={
        isEn
          ? "International SIM cards and mobile top-up PIN selection guide and FAQ"
          : "国际 SIM 卡与话费充值卡选型导语及常见问题"
      }
      className="mt-4 space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/85 p-3.5 text-slate-700 sm:p-4"
    >
      <details
        open
        className="group rounded-xl border border-slate-200/75 bg-white/80 px-3.5 py-2.5"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-slate-800 sm:text-[13px] [&::-webkit-details-marker]:hidden">
          <span>{isEn ? "SIM & Top-Up Selection Guide" : "SIM 卡与话费充值选型导语"}</span>
          <ChevronDown
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180"
          />
        </summary>
        <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {guideItems.map((item, idx) => (
            <li
              key={item.title}
              className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2 text-xs leading-5"
            >
              <div className="font-semibold text-slate-800">
                {idx + 1}. {item.title}
              </div>
              <p className="mt-0.5 text-slate-600">{item.detail}</p>
            </li>
          ))}
        </ul>
      </details>

      <div className="space-y-2">
        <h2 className="px-1 text-xs font-bold text-slate-800 sm:text-[13px]">
          {isEn ? "Frequently Asked Questions (FAQ)" : "常见问题（FAQ）"}
        </h2>
        <div className="space-y-1.5">
          {faqItems.map((faq, idx) => (
            <details
              key={faq.question}
              className="group rounded-xl border border-slate-200/75 bg-white/85 px-3.5 py-2.5 transition-colors open:border-slate-300/90 open:bg-white"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
                <span>
                  {idx + 1}. {faq.question}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180"
                />
              </summary>
              <p className="mt-2 border-t border-slate-100 pt-2 text-xs leading-5 text-slate-600">
                {faq.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
