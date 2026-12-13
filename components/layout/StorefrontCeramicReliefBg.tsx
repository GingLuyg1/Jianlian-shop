"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";

import styles from "./StorefrontCeramicReliefBg.module.css";

// Balanced 5-piece architectural ceramic relief base composition (viewport-relative).
// Outer node containers intentionally omit `contain: paint` so soft ceramic drop-shadows
// disperse smoothly without rectangular clipping boundaries.
const STATIC_TRANSFORMS = [
  "translate3d(-6vw, -14vh, 0) scale(1.02)",
  "translate3d(70vw, 44vh, 0) scale(1)",
  "translate3d(23vw, 66vh, 0) scale(1)",
  "translate3d(62vw, -5vh, 0) scale(1.03)",
  "translate3d(44vw, 23vh, 0) scale(1)",
] as const;

// 5 curated deterministic architectural compositions that glide smoothly across
// storefront routes and homepage scroll chapters without runtime randomness.
const COMPOSITION_PRESETS: ReadonlyArray<readonly [string, string, string, string, string]> = [
  STATIC_TRANSFORMS,
  [
    "translate3d(64vw, -12vh, 0) scale(1.04)",
    "translate3d(-5vw, 48vh, 0) scale(0.98)",
    "translate3d(52vw, 68vh, 0) scale(1.02)",
    "translate3d(18vw, 4vh, 0) scale(1.01)",
    "translate3d(38vw, 34vh, 0) scale(0.96)",
  ],
  [
    "translate3d(-8vw, 36vh, 0) scale(1)",
    "translate3d(68vw, -10vh, 0) scale(1.03)",
    "translate3d(36vw, 70vh, 0) scale(0.98)",
    "translate3d(24vw, -4vh, 0) scale(1.04)",
    "translate3d(60vw, 36vh, 0) scale(1.02)",
  ],
  [
    "translate3d(58vw, 46vh, 0) scale(1.02)",
    "translate3d(-4vw, -10vh, 0) scale(1)",
    "translate3d(16vw, 64vh, 0) scale(1.03)",
    "translate3d(74vw, 4vh, 0) scale(0.98)",
    "translate3d(42vw, 18vh, 0) scale(1.04)",
  ],
  [
    "translate3d(28vw, -18vh, 0) scale(1.03)",
    "translate3d(72vw, 52vh, 0) scale(0.98)",
    "translate3d(-4vw, 56vh, 0) scale(1.02)",
    "translate3d(12vw, 10vh, 0) scale(1)",
    "translate3d(56vw, 28vh, 0) scale(0.98)",
  ],
];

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
  const [homeSectionIndex, setHomeSectionIndex] = useState(0);

  useEffect(() => {
    if (pathname !== "/") {
      setHomeSectionIndex(0);
      return;
    }
    const onSectionChange = (event: Event) => {
      const idx = (event as CustomEvent<{ index?: number }>).detail?.index;
      if (typeof idx === "number" && Number.isInteger(idx) && idx >= 0) {
        setHomeSectionIndex(idx % COMPOSITION_PRESETS.length);
      }
    };
    window.addEventListener("jianlian:home-section-change", onSectionChange);
    return () => window.removeEventListener("jianlian:home-section-change", onSectionChange);
  }, [pathname]);

  const activeTransforms = useMemo(() => {
    const presetIndex = pathname === "/" ? homeSectionIndex : resolveRoutePresetIndex(pathname);
    return COMPOSITION_PRESETS[presetIndex] ?? STATIC_TRANSFORMS;
  }, [pathname, homeSectionIndex]);

  return (
    <div
      aria-hidden="true"
      data-testid="storefront-ceramic-relief-bg"
      data-relief-preset="b1-light"
      className={styles.backdrop}
    >
      <div className={styles.scene}>
        <div className={styles.skylightBeam} />

        {/* 1. 超大号双层嵌金台阶盘 */}
        <div className={`${styles.node} ${styles.pieceLarge}`} style={{ transform: activeTransforms[0] }}>
          <div className={styles.driftSlow}>
            <div className={styles.plinthOuter} />
            <div className={styles.plinthInlay} />
            <div className={styles.plinthInner} />
          </div>
        </div>

        {/* 2. 大号双层陶瓷台阶盘 */}
        <div className={`${styles.node} ${styles.pieceMedium}`} style={{ transform: activeTransforms[1] }}>
          <div className={styles.driftMedium}>
            <div className={styles.plinthOuter} />
            <div className={`${styles.plinthInner} ${styles.plinthInnerMedium}`} />
          </div>
        </div>

        {/* 3. 中号内凹陶瓷碟 + 中心浮核 */}
        <div className={`${styles.node} ${styles.pieceDish}`} style={{ transform: activeTransforms[2] }}>
          <div className={styles.driftGentle}>
            <div className={styles.carvedDish} />
            <div className={styles.carvedCore} />
          </div>
        </div>

        {/* 4. 小号高光光学镜片 */}
        <div className={`${styles.node} ${styles.pieceLens}`} style={{ transform: activeTransforms[3] }}>
          <div className={styles.driftMedium}>
            <div className={styles.glassLens} />
          </div>
        </div>

        {/* 5. 极小号细金环浮雕圆纽 */}
        <div className={`${styles.node} ${styles.piecePebble}`} style={{ transform: activeTransforms[4] }}>
          <div className={styles.driftSlow}>
            <div className={styles.pebbleOuter} />
            <div className={styles.pebbleCore} />
          </div>
        </div>
      </div>
    </div>
  );
}
