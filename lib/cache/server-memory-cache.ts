import "server-only";

export type ServerCacheNamespace = "catalog" | "seo" | "dashboard" | "fivemail";

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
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
  namespaces?: ServerCacheNamespace | ServerCacheNamespace[];
}) {
  let cached: CacheEntry<T> | null = null;
  let inFlight: Promise<T> | null = null;

  const clear = () => {
    cached = null;
  };

  if (options.namespaces) {
    registerServerCacheInvalidator(options.namespaces, clear);
  }

  return {
    async getOrLoad(loader: () => Promise<T>, forceFresh = false): Promise<T> {
      const now = Date.now();
      if (!forceFresh && cached && cached.expiresAt > now) {
        return cached.value;
      }
      if (!forceFresh && inFlight) {
        return inFlight;
      }
      const promise = loader()
        .then((value) => {
          cached = { value, expiresAt: Date.now() + options.ttlMs };
          return value;
        })
        .finally(() => {
          if (inFlight === promise) {
            inFlight = null;
          }
        });
      inFlight = promise;
      return promise;
    },
    clear,
  };
}

export function createKeyedTtlCache<T>(options: {
  ttlMs: number;
  maxEntries: number;
  namespaces?: ServerCacheNamespace | ServerCacheNamespace[];
}) {
  const store = new Map<string, CacheEntry<T>>();
  const inFlight = new Map<string, Promise<T>>();

  const clear = () => {
    store.clear();
  };

  if (options.namespaces) {
    registerServerCacheInvalidator(options.namespaces, clear);
  }

  const prune = () => {
    if (store.size <= options.maxEntries) return;
    const now = Date.now();
    store.forEach((entry, key) => {
      if (entry.expiresAt <= now) {
        store.delete(key);
      }
    });
    while (store.size > options.maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  };

  return {
    async getOrLoad(key: string, loader: () => Promise<T>, forceFresh = false): Promise<T> {
      const now = Date.now();
      if (!forceFresh) {
        const hit = store.get(key);
        if (hit && hit.expiresAt > now) {
          // Refresh insertion order for LRU behavior
          store.delete(key);
          store.set(key, hit);
          return hit.value;
        }
        const pending = inFlight.get(key);
        if (pending) return pending;
      }

      const promise = loader()
        .then((value) => {
          store.delete(key);
          store.set(key, { value, expiresAt: Date.now() + options.ttlMs });
          prune();
          return value;
        })
        .finally(() => {
          if (inFlight.get(key) === promise) {
            inFlight.delete(key);
          }
        });

      inFlight.set(key, promise);
      return promise;
    },
    clear,
  };
}
