"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { PublicCategory, PublicProductRow } from "@/lib/supabase/public-catalog";

export type InitialProductContextValue = {
  product: PublicProductRow | null;
  categories: PublicCategory[];
};

const InitialProductContext = createContext<InitialProductContextValue>({
  product: null,
  categories: [],
});

export function InitialProductProvider({
  product,
  categories,
  children,
}: InitialProductContextValue & { children: ReactNode }) {
  return (
    <InitialProductContext.Provider value={{ product, categories }}>
      {children}
    </InitialProductContext.Provider>
  );
}

export function useInitialSeoProduct(): InitialProductContextValue {
  return useContext(InitialProductContext);
}
