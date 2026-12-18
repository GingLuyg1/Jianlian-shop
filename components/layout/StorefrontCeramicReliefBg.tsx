"use client";

import { useEffect, useMemo, useRef } from "react";
import { usePathname } from "next/navigation";

import styles from "./StorefrontCeramicReliefBg.module.css";

interface ReliefNodePose {
  readonly x: number; // vw
  readonly y: number; // vh
  readonly s: number; // scale
}

type CompositionPoseSet = readonly [
  ReliefNodePose,
  ReliefNodePose,
  ReliefNodePose,
  ReliefNodePose,
  ReliefNodePose,
];

// Deterministic SSR/fallback architectural keyframes; on the client, fresh stratified
// random compositions are generated per session/route while maintaining wide separation
// and bold sweeping motion across the viewport.
const COMPOSITION_POSES: readonly CompositionPoseSet[] = [
  [
    { x: -6, y: -14, s: 1.04 },
    { x: 70, y: 44, s: 1.0 },
    { x: 23, y: 66, s: 1.0 },
    { x: 62, y: -5, s: 1.04 },
    { x: 44, y: 23, s: 1.0 },
  ],
  [
    { x: 56, y: -12, s: 0.94 },
    { x: 10, y: 54, s: 1.08 },
    { x: 64, y: 58, s: 1.1 },
    { x: 14, y: 10, s: 1.12 },
    { x: 76, y: 16, s: 1.14 },
  ],
  [
    { x: 64, y: 42, s: 1.09 },
    { x: -8, y: 4, s: 0.94 },
    { x: 34, y: 14, s: 0.92 },
    { x: 72, y: 34, s: 0.95 },
    { x: 20, y: 40, s: 0.9 },
  ],
  [
    { x: -6, y: 46, s: 0.96 },
    { x: 56, y: -12, s: 1.07 },
    { x: 10, y: 52, s: 1.09 },
    { x: 28, y: 66, s: 1.1 },
    { x: 66, y: 62, s: 1.12 },
  ],
  [
    { x: 18, y: -16, s: 1.06 },
    { x: 72, y: 48, s: 0.99 },
    { x: 50, y: 68, s: 1.03 },
    { x: 66, y: 6, s: 1.02 },
    { x: 14, y: 18, s: 1.05 },
  ],
];

// 5 well-spaced architectural viewport sectors so randomized placements stay bold,
// balanced, and full-bleed without awkwardly clumping two large sculptures together.
const VIEWPORT_SECTORS: ReadonlyArray<{
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}> = [
  { xMin: -10, xMax: 16, yMin: -16, yMax: 12 },  // 0: Upper-Left
  { xMin: 54, xMax: 78, yMin: -14, yMax: 14 },   // 1: Upper-Right
  { xMin: -8, xMax: 24, yMin: 44, yMax: 70 },    // 2: Lower-Left
  { xMin: 52, xMax: 78, yMin: 40, yMax: 68 },    // 3: Lower-Right
  { xMin: 26, xMax: 54, yMin: 16, yMax: 44 },    // 4: Center-Field
];

function createCryptoRandomFloat(): () => number {
  const buf = new Uint32Array(1);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    return () => {
      window.crypto.getRandomValues(buf);
      return buf[0] / 4294967296;
    };
  }
  // Fallback deterministic LCG seeded by current timestamp (avoids SSR mismatch)
  let state = (Date.now() ^ 0x9e3779b9) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function generateStratifiedRandomPoseSet(
  rand: () => number,
  prevAssignment?: readonly number[],
): { poses: CompositionPoseSet; assignment: number[] } {
  const sectors = [0, 1, 2, 3, 4];
  // Try a few shuffles so large hero pieces jump to fresh quadrants between consecutive keyframes
  let best = [...sectors];
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = [0, 1, 2, 3, 4];
    for (let i = candidate.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = candidate[i];
      candidate[i] = candidate[j];
      candidate[j] = tmp;
    }
    // Keep the two largest plinths (0 & 1) out of the dead-center sector and well-separated,
    // and ensure hero pieces move to a different sector than the previous keyframe for bold sweep.
    const heroInCenter = candidate[0] === 4 || candidate[1] === 4;
    const repeatedHero =
      prevAssignment &&
      (candidate[0] === prevAssignment[0] ||
        candidate[1] === prevAssignment[1] ||
        candidate[2] === prevAssignment[2]);
    best = candidate;
    if (!heroInCenter && !repeatedHero) break;
  }

  const scaleRanges: ReadonlyArray<readonly [number, number]> = [
    [0.94, 1.09],
    [0.93, 1.08],
    [0.92, 1.11],
    [0.93, 1.14],
    [0.90, 1.16],
  ];

  const poses = best.map((sectorIdx, pieceIdx) => {
    const sector = VIEWPORT_SECTORS[sectorIdx];
    const [sMin, sMax] = scaleRanges[pieceIdx];
    return {
      x: sector.xMin + rand() * (sector.xMax - sector.xMin),
      y: sector.yMin + rand() * (sector.yMax - sector.yMin),
      s: sMin + rand() * (sMax - sMin),
    };
  }) as unknown as CompositionPoseSet;

  return { poses, assignment: best };
}

function generateRandomScrollJourney(rand: () => number, count = 5): CompositionPoseSet[] {
  const journey: CompositionPoseSet[] = [];
  let prevAssignment: number[] | undefined;
  for (let i = 0; i < count; i += 1) {
    const next = generateStratifiedRandomPoseSet(rand, prevAssignment);
    journey.push(next.poses);
    prevAssignment = next.assignment;
  }
  return journey;
}

function formatPoseTransform(pose: ReliefNodePose): string {
  return `translate3d(${pose.x.toFixed(2)}vw, ${pose.y.toFixed(2)}vh, 0) scale(${pose.s.toFixed(3)})`;
}

// Balanced 5-piece architectural ceramic relief base composition (viewport-relative).
// Outer node containers intentionally omit `contain: paint` so soft ceramic drop-shadows
// disperse smoothly without rectangular clipping boundaries.
const STATIC_TRANSFORMS = [
  formatPoseTransform(COMPOSITION_POSES[0][0]),
  formatPoseTransform(COMPOSITION_POSES[0][1]),
  formatPoseTransform(COMPOSITION_POSES[0][2]),
  formatPoseTransform(COMPOSITION_POSES[0][3]),
  formatPoseTransform(COMPOSITION_POSES[0][4]),
] as const;

// 5 curated deterministic architectural compositions that serve as SSR/fallback baselines
// while client-side sessions generate fresh randomized layouts.
const COMPOSITION_PRESETS: ReadonlyArray<readonly [string, string, string, string, string]> =
  COMPOSITION_POSES.map((poseSet) => [
    formatPoseTransform(poseSet[0]),
    formatPoseTransform(poseSet[1]),
    formatPoseTransform(poseSet[2]),
    formatPoseTransform(poseSet[3]),
    formatPoseTransform(poseSet[4]),
  ]);

/** Catmull-Rom spline sample for C1-continuous, whiplash-free background motion across [0, 1]. */
function sampleCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function interpolatePoseSet(
  posesList: readonly CompositionPoseSet[],
  progress: number,
): CompositionPoseSet {
  const clamped = Math.max(0, Math.min(1, progress));
  const lastIdx = posesList.length - 1;
  const scaled = clamped * lastIdx;
  const seg = Math.min(lastIdx - 1, Math.floor(scaled));
  const localT = scaled - seg;

  const i0 = Math.max(0, seg - 1);
  const i1 = seg;
  const i2 = Math.min(lastIdx, seg + 1);
  const i3 = Math.min(lastIdx, seg + 2);

  const samplePiece = (pieceIdx: number): ReliefNodePose => {
    const a = posesList[i0][pieceIdx];
    const b = posesList[i1][pieceIdx];
    const c = posesList[i2][pieceIdx];
    const d = posesList[i3][pieceIdx];
    return {
      x: sampleCatmullRom(a.x, b.x, c.x, d.x, localT),
      y: sampleCatmullRom(a.y, b.y, c.y, d.y, localT),
      s: sampleCatmullRom(a.s, b.s, c.s, d.s, localT),
    };
  };

  return [samplePiece(0), samplePiece(1), samplePiece(2), samplePiece(3), samplePiece(4)];
}

function resolveRoutePresetIndex(pathname: string | null): number {
  if (!pathname || pathname === "/") return 0;
  let hash = 0;
  for (let i = 0; i < pathname.length; i += 1) {
    hash = (hash * 31 + pathname.charCodeAt(i)) % 997;
  }
  return (hash % (COMPOSITION_PRESETS.length - 1)) + 1;
}

export default function StorefrontCeramicReliefBg() {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const homeSectionIndexRef = useRef(0);
  const lastRouteAssignmentRef = useRef<number[] | undefined>(undefined);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Array<HTMLDivElement | null>>([null, null, null, null, null]);
  const skylightRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<HTMLDivElement | null>(null);

  // Track section-change telemetry in a ref (never triggers React re-renders during continuous scroll)
  useEffect(() => {
    if (!isHome) {
      homeSectionIndexRef.current = 0;
      return;
    }
    const onSectionChange = (event: Event) => {
      const idx = (event as CustomEvent<{ index?: number }>).detail?.index;
      if (typeof idx === "number" && Number.isInteger(idx) && idx >= 0) {
        homeSectionIndexRef.current = idx % COMPOSITION_PRESETS.length;
      }
    };
    window.addEventListener("jianlian:home-section-change", onSectionChange);
    return () => window.removeEventListener("jianlian:home-section-change", onSectionChange);
  }, [isHome]);

  // Continuous critically-damped scroll choreography with fresh randomized architectural
  // layouts per visit/route (direct GPU compositor transforms, zero React re-renders,
  // auto-sleeps at 0% idle CPU/GPU when scroll momentum settles).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (reducedMotion) {
      if (skylightRef.current) skylightRef.current.style.transform = "";
      if (sceneRef.current) sceneRef.current.style.transform = "";
      return;
    }

    if (backdropRef.current) {
      backdropRef.current.dataset.scrolling = "false";
    }
    const rand = createCryptoRandomFloat();
    // On homepage: generate a brand-new 5-keyframe full-canvas random orbital journey per visit.
    // On inner routes: generate a fresh well-spaced random composition on every route transition.
    const activeJourney: readonly CompositionPoseSet[] = isHome
      ? generateRandomScrollJourney(rand, COMPOSITION_POSES.length)
      : COMPOSITION_POSES;

    let routePoseTimerId = 0;
    if (!isHome) {
      const applyRandomRouteLayout = () => {
        const nextRouteLayout = generateStratifiedRandomPoseSet(rand, lastRouteAssignmentRef.current);
        lastRouteAssignmentRef.current = nextRouteLayout.assignment;
        for (let i = 0; i < 5; i += 1) {
          const el = nodeRefs.current[i];
          if (el) {
            el.style.transform = formatPoseTransform(nextRouteLayout.poses[i]);
          }
        }
      };
      // 避开路由切页首帧渲染尖峰：低配机直接无动画换位，高配机在目标页落稳后 180ms 优雅滑移
      const isLite = document.documentElement.dataset.perfTier === "lite";
      if (isLite) {
        applyRandomRouteLayout();
      } else {
        routePoseTimerId = window.setTimeout(() => {
          routePoseTimerId = 0;
          applyRandomRouteLayout();
        }, 180);
      }
    }

    let maxScroll = 1;
    const measureScrollRange = () => {
      const doc = document.documentElement;
      const vh = window.innerHeight || 900;
      maxScroll = Math.max(1, doc.scrollHeight - vh);
    };

    const readProgress = () => Math.max(0, Math.min(1, window.scrollY / maxScroll));

    let targetProgress = 0;
    let currentProgress = 0;
    let rafId = 0;
    let initRafId = 0;
    let idleTimerId = 0;
    let lastTime = 0;

    const markScrolling = () => {
      if (backdropRef.current && backdropRef.current.dataset.scrolling !== "true") {
        backdropRef.current.dataset.scrolling = "true";
      }
      if (idleTimerId) {
        window.clearTimeout(idleTimerId);
        idleTimerId = 0;
      }
    };

    const scheduleIdleResume = () => {
      if (idleTimerId) window.clearTimeout(idleTimerId);
      idleTimerId = window.setTimeout(() => {
        idleTimerId = 0;
        if (backdropRef.current) {
          backdropRef.current.dataset.scrolling = "false";
        }
      }, 220);
    };

    const applyFrame = (progress: number, velocity: number) => {
      if (isHome) {
        const poses = interpolatePoseSet(activeJourney, progress);
        // Subtle velocity-driven depth surge: foreground discs react crisper during fast wheel spins
        const vClamped = Math.max(-0.18, Math.min(0.18, velocity));
        const depthBoost = [0.6, -0.8, 1.4, -1.9, 2.4];
        const scalePulse = Math.min(0.035, Math.abs(vClamped) * 0.24);
        for (let i = 0; i < 5; i += 1) {
          const el = nodeRefs.current[i];
          if (el) {
            const p = poses[i];
            const dynamicPose: ReliefNodePose = {
              x: p.x + vClamped * depthBoost[i] * 8,
              y: p.y - vClamped * Math.abs(depthBoost[i]) * 12,
              s: p.s + (i >= 3 ? scalePulse : -scalePulse * 0.45),
            };
            el.style.transform = formatPoseTransform(dynamicPose);
          }
        }
        if (skylightRef.current) {
          const shiftX = Math.sin(progress * Math.PI * 2) * 9.5;
          const shiftY = -progress * 8.5;
          skylightRef.current.style.transform = `translate3d(${shiftX.toFixed(2)}%, ${shiftY.toFixed(2)}%, 0)`;
        }
        if (sceneRef.current) {
          sceneRef.current.style.transform = "";
        }
      } else {
        // Inner pages: preserve smooth CSS route-preset transitions on nodes while adding a
        // weightless vertical parallax cushion on the scene during continuous wheel scroll.
        if (sceneRef.current) {
          const driftVh = -progress * 4.5;
          sceneRef.current.style.transform = `translate3d(0, ${driftVh.toFixed(2)}vh, 0)`;
        }
        if (skylightRef.current) {
          const shiftY = -progress * 3.8;
          skylightRef.current.style.transform = `translate3d(0, ${shiftY.toFixed(2)}%, 0)`;
        }
      }
    };

    // Defer initial scrollHeight read to next animation frame so route commits never suffer forced synchronous reflow
    initRafId = window.requestAnimationFrame(() => {
      initRafId = 0;
      measureScrollRange();
      targetProgress = readProgress();
      currentProgress = targetProgress;
      applyFrame(currentProgress, 0);
    });

    const tick = (now: number) => {
      rafId = 0;
      const dt = lastTime > 0 ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000)) : 1 / 60;
      lastTime = now;

      // Frame-rate-independent weighty inertial damping (~0.26s grand architectural follow-through)
      const smoothing = isHome ? 3.8 : 6.0;
      const factor = 1 - Math.exp(-dt * smoothing);
      const delta = targetProgress - currentProgress;
      currentProgress += delta * factor;

      const remaining = Math.abs(targetProgress - currentProgress);
      if (remaining < 0.00012) {
        currentProgress = targetProgress;
        applyFrame(currentProgress, 0);
        lastTime = 0;
        scheduleIdleResume();
        return;
      }

      applyFrame(currentProgress, targetProgress - currentProgress);
      rafId = window.requestAnimationFrame(tick);
    };

    const scheduleTick = () => {
      if (!rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onScroll = () => {
      markScrolling();
      const vh = window.innerHeight || 900;
      const nextMax = Math.max(1, document.documentElement.scrollHeight - vh);
      if (Math.abs(nextMax - maxScroll) > 16) {
        maxScroll = nextMax;
      }
      targetProgress = readProgress();
      scheduleTick();
    };

    const onResize = () => {
      measureScrollRange();
      targetProgress = readProgress();
      scheduleTick();
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && document.body) {
      ro = new ResizeObserver(() => {
        measureScrollRange();
        targetProgress = readProgress();
      });
      ro.observe(document.body);
    }

    const backdropEl = backdropRef.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
      if (initRafId) window.cancelAnimationFrame(initRafId);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (idleTimerId) window.clearTimeout(idleTimerId);
      if (routePoseTimerId) window.clearTimeout(routePoseTimerId);
      if (backdropEl) {
        backdropEl.dataset.scrolling = "false";
      }
    };
  }, [isHome, pathname]);

  // 初始 SSR / 首次挂载使用确定性基准位，后续跨页换位统一交由 client effect 单源驱动，避免切页瞬间与随机位冲突双跳
  const initialTransforms = useMemo(() => {
    const presetIndex = isHome ? 0 : resolveRoutePresetIndex(pathname);
    return COMPOSITION_PRESETS[presetIndex] ?? STATIC_TRANSFORMS;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={backdropRef}
      aria-hidden="true"
      data-testid="storefront-ceramic-relief-bg"
      data-relief-preset="b1-light"
      data-scroll-mode={isHome ? "continuous" : "route"}
      data-scrolling="false"
      className={styles.backdrop}
    >
      <div ref={sceneRef} className={styles.scene}>
        <div ref={skylightRef} className={styles.skylightBeam} />

        {/* 1. 超大号双层嵌金台阶盘 */}
        <div
          ref={(el) => {
            nodeRefs.current[0] = el;
          }}
          className={`${styles.node} ${styles.pieceLarge}`}
          style={{ transform: initialTransforms[0] }}
        >
          <div className={styles.driftSlow}>
            <div className={styles.plinthOuter} />
            <div className={styles.plinthInlay} />
            <div className={styles.plinthInner} />
          </div>
        </div>

        {/* 2. 大号双层陶瓷台阶盘 */}
        <div
          ref={(el) => {
            nodeRefs.current[1] = el;
          }}
          className={`${styles.node} ${styles.pieceMedium}`}
          style={{ transform: initialTransforms[1] }}
        >
          <div className={styles.driftMedium}>
            <div className={styles.plinthOuter} />
            <div className={`${styles.plinthInner} ${styles.plinthInnerMedium}`} />
          </div>
        </div>

        {/* 3. 中号内凹陶瓷碟 + 中心浮核 */}
        <div
          ref={(el) => {
            nodeRefs.current[2] = el;
          }}
          className={`${styles.node} ${styles.pieceDish}`}
          style={{ transform: initialTransforms[2] }}
        >
          <div className={styles.driftGentle}>
            <div className={styles.carvedDish} />
            <div className={styles.carvedCore} />
          </div>
        </div>

        {/* 4. 小号高光光学镜片 */}
        <div
          ref={(el) => {
            nodeRefs.current[3] = el;
          }}
          className={`${styles.node} ${styles.pieceLens}`}
          style={{ transform: initialTransforms[3] }}
        >
          <div className={`${styles.driftMedium} ${styles.driftPhaseB}`}>
            <div className={styles.glassLens} />
          </div>
        </div>

        {/* 5. 极小号细金环浮雕圆纽 */}
        <div
          ref={(el) => {
            nodeRefs.current[4] = el;
          }}
          className={`${styles.node} ${styles.piecePebble}`}
          style={{ transform: initialTransforms[4] }}
        >
          <div className={`${styles.driftSlow} ${styles.driftPhaseC}`}>
            <div className={styles.pebbleOuter} />
            <div className={styles.pebbleCore} />
          </div>
        </div>
      </div>
    </div>
  );
}
