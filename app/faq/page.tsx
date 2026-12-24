import { permanentRedirect, redirect } from "next/navigation";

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
  if (queryString) {
    redirect(`/tickets?${queryString}`);
  }

  permanentRedirect("/tickets");
}
