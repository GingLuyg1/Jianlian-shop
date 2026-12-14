export type PerfTier = "full" | "lite";

export interface HardwarePerfSignals {
  hardwareConcurrency?: number | null;
  deviceMemory?: number | null;
  reducedMotion?: boolean;
  saveData?: boolean;
}

/**
 * Pure hardware-based tier evaluator (also unit-testable in Node).
 * - Low-core CPUs (<= 4 logical cores)
 * - Low-RAM machines (<= 4 GB reported deviceMemory)
 * - Explicit reduced-motion or Data-Saver preference
 * automatically start in `lite` mode so older laptops stay near 60fps.
 */
export function evaluateHardwarePerfTier(signals: HardwarePerfSignals): PerfTier {
  if (signals.reducedMotion || signals.saveData) return "lite";
  const cores = typeof signals.hardwareConcurrency === "number" ? signals.hardwareConcurrency : null;
  const mem = typeof signals.deviceMemory === "number" ? signals.deviceMemory : null;
  if (cores !== null && cores > 0 && cores <= 4) return "lite";
  if (mem !== null && mem > 0 && mem <= 4) return "lite";
  return "full";
}

export function isLitePerfTierActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.perfTier === "lite";
}

/**
 * Installs site-wide 60Hz adaptive performance tiering and tab-visibility animation freezing.
 * - Sets `html[data-perf-tier="full" | "lite"]`
 * - Samples 12 post-mount frames once; if >= 4 frames exceed 34ms (< ~29fps), dynamically downgrades to `lite`
 * - Sets `html[data-page-hidden="true"]` whenever tab is hidden so all CSS animations pause immediately
 */
export function installStorefrontPerfTierGuard(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => undefined;
  }

  const root = document.documentElement;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const reducedMotionMq =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  const applyTier = (tier: PerfTier) => {
    if (root.dataset.perfTier !== tier) {
      root.dataset.perfTier = tier;
    }
  };

  const initialTier = evaluateHardwarePerfTier({
    hardwareConcurrency: typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : null,
    deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    reducedMotion: Boolean(reducedMotionMq?.matches),
    saveData: Boolean(nav.connection?.saveData),
  });
  applyTier(initialTier);

  const syncVisibility = () => {
    if (document.visibilityState !== "visible") {
      root.dataset.pageHidden = "true";
    } else {
      delete root.dataset.pageHidden;
    }
  };
  syncVisibility();
  document.addEventListener("visibilitychange", syncVisibility);

  const onReducedMotionChange = () => {
    if (reducedMotionMq?.matches) {
      applyTier("lite");
    }
  };
  reducedMotionMq?.addEventListener?.("change", onReducedMotionChange);

  // Lightweight 12-frame jank sampler for machines that spoof/hide hardware specs (e.g. old iGPUs).
  let rafId = 0;
  let sampleTimer = 0;
  if (initialTier === "full") {
    sampleTimer = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      let frames = 0;
      let slowFrames = 0;
      let prevTime = performance.now();

      const step = (now: number) => {
        if (document.visibilityState !== "visible") return;
        const delta = now - prevTime;
        prevTime = now;
        // Ignore extreme >250ms tab-switch/GC spikes; focus on sustained render jank (>34ms).
        if (delta > 34 && delta < 250) {
          slowFrames += 1;
        }
        frames += 1;
        if (slowFrames >= 4) {
          applyTier("lite");
          return;
        }
        if (frames < 12) {
          rafId = window.requestAnimationFrame(step);
        }
      };

      rafId = window.requestAnimationFrame(step);
    }, 1200);
  }

  return () => {
    document.removeEventListener("visibilitychange", syncVisibility);
    reducedMotionMq?.removeEventListener?.("change", onReducedMotionChange);
    if (sampleTimer) window.clearTimeout(sampleTimer);
    if (rafId) window.cancelAnimationFrame(rafId);
  };
}
