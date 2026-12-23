import "server-only";

export type ServerCacheNamespace =
  | "catalog"
  | "seo"
  | "dashboard"
  | "dashboard_series"
  | "fivemail"
  | "settings"
  | "admin_badges"
  | "admin_coupons_summary";

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
  staleUntil: number;
};

const invalidationListeners = new Map<ServerCacheNamespace, Set<() => void>>();

export function registerServerCacheInvalidator(
  namespaces: ServerCacheNamespace | ServerCacheNamespace[],
  clearFn: () => void
): void {
  const list = Array.isArray(namespaces) ? namespaces : [namespaces];
  for (const ns of list) {
    let set = invalidationListeners.get(ns);
    if (!set) {
      set = new Set();
      invalidationListeners.set(ns, set);
    }
    set.add(clearFn);
  }
}

export function invalidateServerCache(namespaces: ServerCacheNamespace | ServerCacheNamespace[]): void {
  const list = Array.isArray(namespaces) ? namespaces : [namespaces];
  for (const ns of list) {
    const listeners = invalidationListeners.get(ns);
    if (!listeners) continue;
    listeners.forEach((clearFn) => {
      try {
        clearFn();
      } catch {
        // Never allow cache invalidation errors to break mutations.
      }
    });
  }
}

export function createSingletonTtlCache<T>(options: {
  ttlMs: number;
  staleWhileRevalidateMs?: number;
  namespaces?: ServerCacheNamespace | ServerCacheNamespace[];
}) {
  const swrMs = Math.max(0, options.staleWhileRevalidateMs ?? 0);
  let cached: CacheEntry<T> | null = null;
  let inFlight: Promise<T> | null = null;
  let generation = 0;

  const clear = () => {
    generation += 1;
    cached = null;
  };

  if (options.namespaces) {
    registerServerCacheInvalidator(options.namespaces, clear);
  }

  const startLoad = (loader: () => Promise<T>): Promise<T> => {
    const loadGen = generation;
    const promise = loader()
      .then((value) => {
        if (loadGen === generation) {
          const loadedAt = Date.now();
          cached = {
            value,
            expiresAt: loadedAt + options.ttlMs,
            staleUntil: loadedAt + options.ttlMs + swrMs,
          };
        }
        return value;
      })
      .finally(() => {
        if (inFlight === promise) {
          inFlight = null;
        }
      });
    inFlight = promise;
    return promise;
  };

  return {
    async getOrLoad(loader: () => Promise<T>, forceFresh = false): Promise<T> {
      const now = Date.now();
      if (!forceFresh && cached) {
        if (cached.expiresAt > now) {
          return cached.value;
        }
        if (swrMs > 0 && cached.staleUntil > now) {
          if (!inFlight) {
            void startLoad(loader).catch(() => {
              // Keep serving the warm stale snapshot if background refresh fails.
            });
          }
          return cached.value;
        }
      }
      if (!forceFresh && inFlight) {
        return inFlight;
      }
      return startLoad(loader);
    },
    clear,
  };
}

export function createKeyedTtlCache<T>(options: {
  ttlMs: number;
  staleWhileRevalidateMs?: number;
  maxEntries: number;
  namespaces?: ServerCacheNamespace | ServerCacheNamespace[];
}) {
  const swrMs = Math.max(0, options.staleWhileRevalidateMs ?? 0);
  const store = new Map<string, CacheEntry<T>>();
  const inFlight = new Map<string, Promise<T>>();
  let generation = 0;

  const clear = () => {
    generation += 1;
    store.clear();
  };

  if (options.namespaces) {
    registerServerCacheInvalidator(options.namespaces, clear);
  }

  const prune = () => {
    if (store.size <= options.maxEntries) return;
    const now = Date.now();
    store.forEach((entry, key) => {
      if (entry.staleUntil <= now) {
        store.delete(key);
      }
    });
    while (store.size > options.maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  };

  const startLoad = (key: string, loader: () => Promise<T>): Promise<T> => {
    const loadGen = generation;
    const promise = loader()
      .then((value) => {
        if (loadGen === generation) {
          const loadedAt = Date.now();
          store.delete(key);
          store.set(key, {
            value,
            expiresAt: loadedAt + options.ttlMs,
            staleUntil: loadedAt + options.ttlMs + swrMs,
          });
          prune();
        }
        return value;
      })
      .finally(() => {
        if (inFlight.get(key) === promise) {
          inFlight.delete(key);
        }
      });

    inFlight.set(key, promise);
    return promise;
  };

  return {
    async getOrLoad(key: string, loader: () => Promise<T>, forceFresh = false): Promise<T> {
      const now = Date.now();
      if (!forceFresh) {
        const hit = store.get(key);
        if (hit) {
          if (hit.expiresAt > now) {
            // Refresh insertion order for LRU behavior
            store.delete(key);
            store.set(key, hit);
            return hit.value;
          }
          if (swrMs > 0 && hit.staleUntil > now) {
            if (!inFlight.has(key)) {
              void startLoad(key, loader).catch(() => {
                // Keep serving stale entry if background refresh fails.
              });
            }
            return hit.value;
          }
        }
        const pending = inFlight.get(key);
        if (pending) return pending;
      }

      return startLoad(key, loader);
    },
    clear,
  };
}
