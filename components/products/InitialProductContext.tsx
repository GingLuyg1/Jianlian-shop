"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { PublicCategory, PublicProductRow } from "@/lib/supabase/public-catalog";

export type InitialLocalizedSummary = {
  locale: "zh-CN" | "en";
  name: string;
  categoryPath: string;
  shortDescription?: string;
  description: string;
  priceText: string;
};

export type InitialProductContextValue = {
  product: PublicProductRow | null;
  categories: PublicCategory[];
  localizedSummary?: InitialLocalizedSummary | null;
};

const InitialProductContext = createContext<InitialProductContextValue>({
  product: null,
  categories: [],
  localizedSummary: null,
});

export function InitialProductProvider({
  product,
  categories,
  localizedSummary = null,
  children,
}: InitialProductContextValue & { children: ReactNode }) {
  return (
    <InitialProductContext.Provider value={{ product, categories, localizedSummary }}>
      {children}
    </InitialProductContext.Provider>
  );
}

export function useInitialSeoProduct(): InitialProductContextValue {
  return useContext(InitialProductContext);
}
