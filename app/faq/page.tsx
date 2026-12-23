import { redirect } from "next/navigation";

import FaqCenterClient from "@/components/support/FaqCenterClient";
import { SITE_URL } from "@/lib/seo";
import {
  buildFaqPageJsonLd,
  FAQ_CATEGORIES,
  FAQ_ITEMS,
} from "@/lib/seo/faq-content";

export const dynamic = "force-dynamic";

const LEGACY_TICKET_QUERY_KEYS = [
  "ticket",
  "compose",
  "order",
  "orderNo",
  "subject",
  "title",
  "tab",
  "id",
] as const;

type FaqPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function FaqPage({ searchParams }: FaqPageProps) {
  const params = searchParams ? await searchParams : {};
  const hasLegacyTicketQuery = LEGACY_TICKET_QUERY_KEYS.some((key) => {
    const val = params?.[key];
    if (Array.isArray(val)) return val.some((entry) => String(entry ?? "").trim().length > 0);
    return String(val ?? "").trim().length > 0;
  });

  if (hasLegacyTicketQuery) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params ?? {})) {
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== undefined) qs.append(key, String(item));
        }
      } else if (value !== undefined) {
        qs.set(key, String(value));
      }
    }
    const queryString = qs.toString();
    redirect(queryString ? `/tickets?${queryString}` : "/tickets");
  }

  const jsonLd = buildFaqPageJsonLd(SITE_URL);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <FaqCenterClient categories={FAQ_CATEGORIES} items={FAQ_ITEMS} />
    </>
  );
}
