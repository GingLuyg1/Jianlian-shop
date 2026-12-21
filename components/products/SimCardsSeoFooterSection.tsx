import {
  SIM_CARDS_FAQ_ITEMS,
  SIM_CARDS_SELECTION_GUIDE,
} from "@/lib/seo/sim-cards-content";

export default function SimCardsSeoFooterSection() {
  return (
    <section
      data-testid="sim-cards-seo-guide-faq"
      aria-label="国际 SIM 卡与话费充值卡选型说明与常见问题"
      className="mt-4 space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-4 text-slate-700 sm:p-5"
    >
      <div>
        <h2 className="text-sm font-bold text-slate-900">选型说明</h2>
        <ul className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
          {SIM_CARDS_SELECTION_GUIDE.map((item, idx) => (
            <li
              key={item.title}
              className="rounded-xl border border-slate-200/75 bg-white/85 px-3 py-2.5 text-xs leading-5"
            >
              <div className="font-semibold text-slate-900">
                {idx + 1}. {item.title}
              </div>
              <p className="mt-1 text-slate-600">{item.detail}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-slate-200/80 pt-3.5">
        <h2 className="text-sm font-bold text-slate-900">常见问题（FAQ）</h2>
        <dl className="mt-2.5 space-y-2.5">
          {SIM_CARDS_FAQ_ITEMS.map((faq, idx) => (
            <div
              key={faq.question}
              className="rounded-xl border border-slate-200/70 bg-white/85 px-3.5 py-2.5"
            >
              <dt className="text-xs font-semibold text-slate-900">
                {idx + 1}. {faq.question}
              </dt>
              <dd className="mt-1 text-xs leading-5 text-slate-600">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
