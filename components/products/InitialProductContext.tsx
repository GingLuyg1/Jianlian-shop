"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { PublicCategory, PublicProductRow, PublicProductSkuRow } from "@/lib/supabase/public-catalog";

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
  skus?: PublicProductSkuRow[];
  categories: PublicCategory[];
  localizedSummary?: InitialLocalizedSummary | null;
};

const InitialProductContext = createContext<InitialProductContextValue>({
  product: null,
  skus: [],
  categories: [],
  localizedSummary: null,
});

export function InitialProductProvider({
  product,
  skus = [],
  categories,
  localizedSummary = null,
  children,
}: InitialProductContextValue & { children: ReactNode }) {
  return (
    <InitialProductContext.Provider value={{ product, skus, categories, localizedSummary }}>
      {children}
    </InitialProductContext.Provider>
  );
}

export function useInitialSeoProduct(): InitialProductContextValue {
  return useContext(InitialProductContext);
}
