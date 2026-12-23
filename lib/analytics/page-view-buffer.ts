import "server-only";

export type PageViewInsertRow = {
  visit_date?: string;
  page_path: string;
  referrer_path: string | null;
  visitor_key: string;
  user_id: string | null;
  session_key: string | null;
  user_agent_hash: string | null;
  ip_hash: string | null;
  metadata: {
    device?: string;
    source: string;
    version: number;
    page_type: string;
    environment: string | undefined;
  };
};

const SB_AUTH_COOKIE_PATTERN = /(?:^|;\s*)sb-[^=;\s]+=/i;

/**
 * Returns true only when the request carries a Supabase auth cookie (`sb-*`).
 * Skipping supabase.auth.getUser() for anonymous visitors eliminates the largest
 * source of redundant Supabase Auth requests and Log Ingestion volume.
 */
export function hasSupabaseAuthCookie(request: Request): boolean {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return false;
  return SB_AUTH_COOKIE_PATTERN.test(cookieHeader);
}

export type PageViewBatchWriter = (rows: PageViewInsertRow[]) => Promise<{ error: unknown | null }>;

export function createPageViewBuffer(options: {
  duplicateWindowMs?: number;
  maxDedupEntries?: number;
  flushIntervalMs?: number;
  flushBatchSize?: number;
  maxBufferSize?: number;
  writeBatch: PageViewBatchWriter;
  onFlushError?: (error: unknown, batchSize: number) => void;
}) {
  const duplicateWindowMs = options.duplicateWindowMs ?? 2500;
  const maxDedupEntries = options.maxDedupEntries ?? 10_000;
  const flushIntervalMs = options.flushIntervalMs ?? 12_000;
  const flushBatchSize = options.flushBatchSize ?? 50;
  const maxBufferSize = options.maxBufferSize ?? 500;

  // Bounded LRU Map: key = `${visitorKey}\n${pagePath}`, value = expiresAt epoch ms.
  const dedupMap = new Map<string, number>();
  let pending: PageViewInsertRow[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let flushInFlight: Promise<void> | null = null;

  const pruneDedup = (now: number) => {
    if (dedupMap.size < maxDedupEntries) return;
    dedupMap.forEach((expiresAt, key) => {
      if (expiresAt <= now) dedupMap.delete(key);
    });
    while (dedupMap.size >= maxDedupEntries) {
      const oldestKey = dedupMap.keys().next().value;
      if (oldestKey === undefined) break;
      dedupMap.delete(oldestKey);
    }
  };

  const isDuplicate = (visitorKey: string, pagePath: string, now = Date.now()): boolean => {
    const key = `${visitorKey}\n${pagePath}`;
    const expiresAt = dedupMap.get(key);
    if (expiresAt !== undefined && expiresAt > now) {
      // Refresh LRU recency
      dedupMap.delete(key);
      dedupMap.set(key, expiresAt);
      return true;
    }
    if (expiresAt !== undefined) {
      dedupMap.delete(key);
    }
    pruneDedup(now);
    dedupMap.set(key, now + duplicateWindowMs);
    return false;
  };

  const clearFlushTimer = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const scheduleFlush = () => {
    if (flushTimer !== null || pending.length === 0) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush();
    }, flushIntervalMs);
    if (typeof flushTimer === "object" && flushTimer !== null && "unref" in flushTimer) {
      (flushTimer as { unref?: () => void }).unref?.();
    }
  };

  const flush = async (): Promise<void> => {
    clearFlushTimer();
    if (flushInFlight) {
      await flushInFlight;
      if (pending.length === 0) return;
    }
    if (pending.length === 0) return;

    const drainLoop = async () => {
      while (pending.length > 0) {
        const batch = pending.splice(0, flushBatchSize);
        try {
          const { error } = await options.writeBatch(batch);
          if (error) {
            options.onFlushError?.(error, batch.length);
          }
        } catch (err) {
          options.onFlushError?.(err, batch.length);
        }
      }
    };

    const run = drainLoop().finally(() => {
      if (flushInFlight === run) {
        flushInFlight = null;
      }
      if (pending.length > 0) {
        scheduleFlush();
      }
    });
    flushInFlight = run;
    await run;
  };

  const enqueue = (row: PageViewInsertRow, now = Date.now()): { duplicate: boolean; flushed: boolean } => {
    if (isDuplicate(row.visitor_key, row.page_path, now)) {
      return { duplicate: true, flushed: false };
    }
    if (pending.length >= maxBufferSize) {
      // Bound memory strictly under prolonged DB outage by dropping oldest buffered telemetry.
      pending.splice(0, pending.length - maxBufferSize + 1);
    }
    pending.push(row);

    if (pending.length >= flushBatchSize) {
      void flush();
      return { duplicate: false, flushed: true };
    }
    scheduleFlush();
    return { duplicate: false, flushed: false };
  };

  const stats = () => ({
    dedupSize: dedupMap.size,
    pendingSize: pending.length,
  });

  const reset = () => {
    clearFlushTimer();
    dedupMap.clear();
    pending = [];
  };

  return {
    enqueue,
    flush,
    isDuplicate,
    stats,
    reset,
  };
}

export type BehaviorEventInsertRow = {
  visitor_key: string;
  session_key: string;
  kind: string;
  product_id: string | null;
  sku_id: string | null;
};

export type BehaviorEventBatchWriter = (
  rows: BehaviorEventInsertRow[],
) => Promise<{ error: unknown | null }>;

export function createBehaviorEventBuffer(options: {
  duplicateWindowMs?: number;
  maxDedupEntries?: number;
  flushIntervalMs?: number;
  flushBatchSize?: number;
  maxBufferSize?: number;
  writeBatch: BehaviorEventBatchWriter;
  onFlushError?: (error: unknown, batchSize: number) => void;
}) {
  const duplicateWindowMs = options.duplicateWindowMs ?? 5000;
  const maxDedupEntries = options.maxDedupEntries ?? 10_000;
  const flushIntervalMs = options.flushIntervalMs ?? 12_000;
  const flushBatchSize = options.flushBatchSize ?? 50;
  const maxBufferSize = options.maxBufferSize ?? 500;

  // Bounded LRU Map: key = `${visitorKey}\n${sessionKey}\n${kind}\n${productId}\n${skuId}`
  const dedupMap = new Map<string, number>();
  let pending: BehaviorEventInsertRow[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let flushInFlight: Promise<void> | null = null;

  const pruneDedup = (now: number) => {
    if (dedupMap.size < maxDedupEntries) return;
    dedupMap.forEach((expiresAt, key) => {
      if (expiresAt <= now) dedupMap.delete(key);
    });
    while (dedupMap.size >= maxDedupEntries) {
      const oldestKey = dedupMap.keys().next().value;
      if (oldestKey === undefined) break;
      dedupMap.delete(oldestKey);
    }
  };

  const buildDedupKey = (row: BehaviorEventInsertRow): string =>
    `${row.visitor_key}\n${row.session_key}\n${row.kind}\n${row.product_id ?? ""}\n${row.sku_id ?? ""}`;

  const isDuplicate = (row: BehaviorEventInsertRow, now = Date.now()): boolean => {
    const key = buildDedupKey(row);
    const expiresAt = dedupMap.get(key);
    if (expiresAt !== undefined && expiresAt > now) {
      dedupMap.delete(key);
      dedupMap.set(key, expiresAt);
      return true;
    }
    if (expiresAt !== undefined) {
      dedupMap.delete(key);
    }
    pruneDedup(now);
    dedupMap.set(key, now + duplicateWindowMs);
    return false;
  };

  const clearFlushTimer = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const scheduleFlush = () => {
    if (flushTimer !== null || pending.length === 0) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush();
    }, flushIntervalMs);
    if (typeof flushTimer === "object" && flushTimer !== null && "unref" in flushTimer) {
      (flushTimer as { unref?: () => void }).unref?.();
    }
  };

  const flush = async (): Promise<void> => {
    clearFlushTimer();
    if (flushInFlight) {
      await flushInFlight;
      if (pending.length === 0) return;
    }
    if (pending.length === 0) return;

    const drainLoop = async () => {
      while (pending.length > 0) {
        const batch = pending.splice(0, flushBatchSize);
        try {
          const { error } = await options.writeBatch(batch);
          if (error) {
            options.onFlushError?.(error, batch.length);
          }
        } catch (err) {
          options.onFlushError?.(err, batch.length);
        }
      }
    };

    const run = drainLoop().finally(() => {
      if (flushInFlight === run) {
        flushInFlight = null;
      }
      if (pending.length > 0) {
        scheduleFlush();
      }
    });
    flushInFlight = run;
    await run;
  };

  const enqueue = (
    row: BehaviorEventInsertRow,
    now = Date.now(),
  ): { duplicate: boolean; flushed: boolean } => {
    if (isDuplicate(row, now)) {
      return { duplicate: true, flushed: false };
    }
    if (pending.length >= maxBufferSize) {
      pending.splice(0, pending.length - maxBufferSize + 1);
    }
    pending.push(row);

    if (pending.length >= flushBatchSize) {
      void flush();
      return { duplicate: false, flushed: true };
    }
    scheduleFlush();
    return { duplicate: false, flushed: false };
  };

  const stats = () => ({
    dedupSize: dedupMap.size,
    pendingSize: pending.length,
  });

  const reset = () => {
    clearFlushTimer();
    dedupMap.clear();
    pending = [];
  };

  return {
    enqueue,
    flush,
    isDuplicate,
    stats,
    reset,
  };
}
