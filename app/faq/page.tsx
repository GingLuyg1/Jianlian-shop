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

const MAX_LEGACY_QUERY_VALUE_LENGTH = 200;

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
    for (const key of LEGACY_TICKET_QUERY_KEYS) {
      const value = params?.[key];
      if (Array.isArray(value)) {
        for (const item of value) {
          const safeValue = String(item ?? "").trim().slice(0, MAX_LEGACY_QUERY_VALUE_LENGTH);
          if (safeValue) qs.append(key, safeValue);
        }
      } else if (value !== undefined) {
        const safeValue = String(value).trim().slice(0, MAX_LEGACY_QUERY_VALUE_LENGTH);
        if (safeValue) qs.set(key, safeValue);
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
