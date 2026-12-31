import Link from "next/link";

import { absoluteUrl, SITE_NAME, SITE_URL, type SeoLocale } from "@/lib/seo";
import { SEO_TUTORIAL_GUIDES, type SeoTutorialGuide } from "@/lib/seo-tutorials";

export function SeoTutorialLandingPage(props: {
  guide: SeoTutorialGuide;
  locale: SeoLocale;
}) {
  const { guide, locale } = props;
  const isEn = locale === "en";
  const content = isEn ? guide.en : guide.zh;
  const pageUrl = absoluteUrl(isEn ? `/en/tutorials/${guide.slug}` : `/tutorials/${guide.slug}`);
  const switchHref = isEn ? `/tutorials/${guide.slug}` : `/en/tutorials/${guide.slug}`;
  const ctaHref = isEn ? guide.ctaHrefEn : guide.ctaHrefZh;
  const toolHref = isEn ? guide.relatedToolHrefEn : guide.relatedToolHrefZh;
  const allTutorialsHref = isEn ? "/en/tutorials" : "/tutorials";
  const homeHref = isEn ? "/en" : "/";
  const otherGuides = SEO_TUTORIAL_GUIDES.filter((g) => g.slug !== guide.slug).slice(0, 4);

  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: content.title,
      description: content.description,
      inLanguage: locale,
      dateModified: guide.updatedAt,
      datePublished: guide.updatedAt,
      mainEntityOfPage: pageUrl,
      author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
      publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: content.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: isEn ? "Home" : "首页", item: absoluteUrl(homeHref) },
        { "@type": "ListItem", position: 2, name: isEn ? "Tutorials" : "使用教程", item: absoluteUrl(allTutorialsHref) },
        { "@type": "ListItem", position: 3, name: content.title, item: pageUrl },
      ],
    },
  ];

  return (
    <div lang={locale} className="relative z-10 min-h-screen bg-transparent text-stone-800">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />

      <header className="border-b border-orange-200/60 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3 text-sm">
            <Link href={homeHref} className="font-semibold text-orange-700 hover:underline">
              {SITE_NAME}
            </Link>
            <span className="text-stone-300">/</span>
            <Link href={allTutorialsHref} className="text-stone-600 hover:text-orange-700">
              {isEn ? "Tutorials" : "使用教程"}
            </Link>
          </div>
          <div className="flex items-center gap-3 text-xs sm:text-sm">
            <Link
              href={switchHref}
              className="rounded-full border border-orange-200 bg-orange-50/70 px-3 py-1 font-medium text-orange-800 hover:bg-orange-100"
            >
              {isEn ? "中文版" : "English Version"}
            </Link>
            <Link
              href={ctaHref}
              className="rounded-full bg-orange-600 px-3.5 py-1.5 font-medium text-white hover:bg-orange-700"
            >
              {isEn ? "Shop Now" : "浏览现货"}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        <article className="space-y-8 rounded-3xl border border-orange-200/70 bg-white/95 p-6 shadow-sm sm:p-10">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-orange-700">
              <span className="rounded-full bg-orange-100 px-3 py-1">{content.eyebrow}</span>
              <span className="text-stone-400">
                {isEn ? `Updated ${guide.updatedAt}` : `更新于 ${guide.updatedAt}`}
              </span>
            </div>
            <h1 className="text-2xl font-bold leading-tight text-stone-900 sm:text-3xl">
              {content.title}
            </h1>
            <p className="text-base leading-relaxed text-stone-600">{content.intro}</p>
          </div>

          <section className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-5">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-amber-900">
              {isEn ? "Key Takeaways" : "核心要点速览"}
            </h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-stone-700">
              {content.highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <div className="space-y-7">
            {content.sections.map((sec) => (
              <section key={sec.heading} className="space-y-3">
                <h2 className="text-lg font-semibold text-stone-900 sm:text-xl">{sec.heading}</h2>
                {sec.paragraphs.map((p) => (
                  <p key={p} className="text-sm leading-7 text-stone-700 sm:text-base">
                    {p}
                  </p>
                ))}
                {sec.bullets && sec.bullets.length > 0 ? (
                  <ul className="list-disc space-y-1.5 pl-5 text-sm leading-7 text-stone-700 sm:text-base">
                    {sec.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>

          <section className="space-y-4 border-t border-stone-200 pt-6">
            <h2 className="text-lg font-semibold text-stone-900 sm:text-xl">
              {isEn ? "Frequently Asked Questions" : "常见问题解答（FAQ）"}
            </h2>
            <div className="space-y-4">
              {content.faqs.map((faq) => (
                <div key={faq.question} className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4">
                  <h3 className="font-semibold text-stone-900">{faq.question}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl bg-gradient-to-r from-orange-600 to-amber-600 p-6 text-white">
            <h2 className="text-lg font-bold sm:text-xl">{content.ctaTitle}</h2>
            <p className="mt-1.5 text-sm text-orange-50">{content.ctaDescription}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href={ctaHref}
                className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-orange-700 shadow-sm hover:bg-orange-50"
              >
                {content.ctaLabel}
              </Link>
              {toolHref ? (
                <Link
                  href={toolHref}
                  className="rounded-xl border border-white/40 bg-white/15 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/25"
                >
                  {isEn ? "Open Free Utilities" : "打开免费实用工具箱"}
                </Link>
              ) : null}
              <Link
                href={allTutorialsHref}
                className="rounded-xl border border-white/40 bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/20"
              >
                {isEn ? "Full Interactive Tutorial Hub" : "查看完整交互式教程中心"}
              </Link>
            </div>
          </section>
        </article>

        <section className="mt-8 space-y-3">
          <h2 className="text-base font-semibold text-stone-800">
            {isEn ? "More Guides on Jianlian Shop" : "更多热门教程指南"}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {otherGuides.map((g) => {
              const gBlock = isEn ? g.en : g.zh;
              return (
                <Link
                  key={g.slug}
                  href={isEn ? `/en/tutorials/${g.slug}` : `/tutorials/${g.slug}`}
                  className="rounded-2xl border border-orange-200/70 bg-white/90 p-4 transition hover:border-orange-400 hover:shadow-sm"
                >
                  <div className="text-xs font-medium text-orange-700">{gBlock.eyebrow}</div>
                  <div className="mt-1 font-semibold text-stone-900">{gBlock.title}</div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
