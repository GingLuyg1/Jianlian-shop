"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import styles from "./StorefrontCeramicReliefBg.module.css";

type SculptPose = {
  xVw: number;
  yVh: number;
  scale: number;
};

/**
 * 4 balanced, non-overlapping architectural presets (viewport-relative) for B1 极简陶瓷浮雕.
 * On each storefront route change, a different preset is chosen at random with subtle jitter
 * so the relief feels quietly alive across pages without continuous looping motion.
 */
const RELIEF_PRESETS: readonly (readonly [SculptPose, SculptPose, SculptPose, SculptPose])[] = [
  [
    { xVw: -6, yVh: -14, scale: 1.02 },
    { xVw: 70, yVh: 42, scale: 1.0 },
    { xVw: 25, yVh: 64, scale: 1.0 },
    { xVw: 62, yVh: -4, scale: 1.04 },
  ],
  [
    { xVw: 66, yVh: -18, scale: 1.04 },
    { xVw: -4, yVh: 46, scale: 0.96 },
    { xVw: 49, yVh: 62, scale: 0.98 },
    { xVw: 26, yVh: -2, scale: 0.96 },
  ],
  [
    { xVw: 64, yVh: 36, scale: 1.0 },
    { xVw: -3, yVh: -10, scale: 0.95 },
    { xVw: 32, yVh: -6, scale: 0.92 },
    { xVw: 20, yVh: 70, scale: 1.04 },
  ],
  [
    { xVw: -5, yVh: 36, scale: 1.05 },
    { xVw: 68, yVh: -12, scale: 0.98 },
    { xVw: 46, yVh: 22, scale: 0.9 },
    { xVw: 80, yVh: 66, scale: 1.0 },
  ],
];

function formatPoseTransform(pose: SculptPose, jitterX = 0, jitterY = 0) {
  const x = (pose.xVw + jitterX).toFixed(2);
  const y = (pose.yVh + jitterY).toFixed(2);
  return `translate3d(${x}vw, ${y}vh, 0) scale(${pose.scale})`;
}

function buildPresetTransforms(presetIndex: number, withJitter: boolean): [string, string, string, string] {
  const preset = RELIEF_PRESETS[presetIndex % RELIEF_PRESETS.length];
  return [
    formatPoseTransform(preset[0], withJitter ? (Math.random() - 0.5) * 4 : 0, withJitter ? (Math.random() - 0.5) * 4.5 : 0),
    formatPoseTransform(preset[1], withJitter ? (Math.random() - 0.5) * 4 : 0, withJitter ? (Math.random() - 0.5) * 4.5 : 0),
    formatPoseTransform(preset[2], withJitter ? (Math.random() - 0.5) * 4 : 0, withJitter ? (Math.random() - 0.5) * 4.5 : 0),
    formatPoseTransform(preset[3], withJitter ? (Math.random() - 0.5) * 4 : 0, withJitter ? (Math.random() - 0.5) * 4.5 : 0),
  ];
}

// Module-level memory keeps the relief pose stable across re-renders on the same route
// while smoothly picking a fresh randomized composition whenever pathname changes.
let lastPresetIndex = 0;
let lastVisitedPath: string | null = null;
let cachedTransforms: [string, string, string, string] = buildPresetTransforms(0, false);

export default function StorefrontCeramicReliefBg() {
  const pathname = usePathname();
  const [transforms, setTransforms] = useState<[string, string, string, string]>(() => cachedTransforms);

  useEffect(() => {
    if (lastVisitedPath === pathname) {
      setTransforms(cachedTransforms);
      return;
    }

    let nextIndex = Math.floor(Math.random() * RELIEF_PRESETS.length);
    if (lastVisitedPath !== null && nextIndex === lastPresetIndex) {
      nextIndex = (nextIndex + 1) % RELIEF_PRESETS.length;
    }
    lastPresetIndex = nextIndex;
    lastVisitedPath = pathname;
    cachedTransforms = buildPresetTransforms(nextIndex, true);
    setTransforms(cachedTransforms);
  }, [pathname]);

  return (
    <div
      aria-hidden="true"
      data-testid="storefront-ceramic-relief-bg"
      data-relief-preset="b1-light"
      className={styles.backdrop}
    >
      <div className={styles.scene}>
        <div className={styles.skylightBeam} />

        <div className={`${styles.node} ${styles.pieceLarge}`} style={{ transform: transforms[0] }}>
          <div className={styles.plinthOuter} />
          <div className={styles.plinthInlay} />
          <div className={styles.plinthInner} />
        </div>

        <div className={`${styles.node} ${styles.pieceMedium}`} style={{ transform: transforms[1] }}>
          <div className={styles.plinthOuter} />
          <div className={`${styles.plinthInner} ${styles.plinthInnerMedium}`} />
        </div>

        <div className={`${styles.node} ${styles.pieceDish}`} style={{ transform: transforms[2] }}>
          <div className={styles.carvedDish} />
          <div className={styles.carvedCore} />
        </div>

        <div className={`${styles.node} ${styles.pieceLens}`} style={{ transform: transforms[3] }}>
          <div className={styles.glassLens} />
        </div>

        <div className={styles.porcelainGrain} />
      </div>
    </div>
  );
}
