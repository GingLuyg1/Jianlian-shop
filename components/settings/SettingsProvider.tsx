"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { setStorefrontUsdtRate } from "@/lib/i18n/storefront-translator";
import { fetchPublicSettings, getCachedPublicSettings } from "@/lib/settings/client";
import {
  DEFAULT_PUBLIC_SETTINGS,
  type PublicSettingsResponse,
} from "@/lib/settings/types";

type SettingsContextValue = {
  settings: PublicSettingsResponse;
  loading: boolean;
};

const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_PUBLIC_SETTINGS,
  loading: true,
});

const SettingsProviderMountedContext = createContext(false);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const alreadyMounted = useContext(SettingsProviderMountedContext);
  if (alreadyMounted) {
    return <>{children}</>;
  }
  return <SettingsProviderInner>{children}</SettingsProviderInner>;
}

function SettingsProviderInner({ children }: { children: ReactNode }) {
  const initialCached = getCachedPublicSettings();
  const [settings, setSettings] = useState<PublicSettingsResponse>(
    () => initialCached ?? DEFAULT_PUBLIC_SETTINGS
  );
  const [loading, setLoading] = useState(() => !initialCached);

  useEffect(() => {
    let mounted = true;

    if (typeof initialCached?.usdt_display_rate === "number") {
      setStorefrontUsdtRate(initialCached.usdt_display_rate, {
        effectiveDate: initialCached.usdt_rate_effective_date,
        source: initialCached.usdt_rate_source,
      });
    }

    fetchPublicSettings()
      .then((nextSettings) => {
        if (typeof nextSettings.usdt_display_rate === "number") {
          setStorefrontUsdtRate(nextSettings.usdt_display_rate, {
            effectiveDate: nextSettings.usdt_rate_effective_date,
            source: nextSettings.usdt_rate_source,
          });
        }
        if (mounted) setSettings(nextSettings);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [initialCached]);

  const value = useMemo(() => ({ settings, loading }), [settings, loading]);

  return (
    <SettingsProviderMountedContext.Provider value={true}>
      <SettingsContext.Provider value={value}>
        {children}
      </SettingsContext.Provider>
    </SettingsProviderMountedContext.Provider>
  );
}

export function usePublicSettings() {
  const context = useContext(SettingsContext);
  const [fallbackSettings, setFallbackSettings] = useState(context.settings);
  const [fallbackLoading, setFallbackLoading] = useState(context.loading);

  useEffect(() => {
    if (!context.loading) {
      setFallbackSettings(context.settings);
      setFallbackLoading(false);
      return;
    }

    let mounted = true;
    fetchPublicSettings()
      .then((nextSettings) => {
        if (mounted) setFallbackSettings(nextSettings);
      })
      .finally(() => {
        if (mounted) setFallbackLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [context.loading, context.settings]);

  return context.loading
    ? { settings: fallbackSettings, loading: fallbackLoading }
    : context;
}
