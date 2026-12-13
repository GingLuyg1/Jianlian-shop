"use client";

import styles from "./StorefrontCeramicReliefBg.module.css";

// Static balanced architectural relief composition (viewport-relative).
// Keeping the ceramic relief stationary across storefront route changes avoids
// triggering 60fps full-screen backdrop-filter re-sampling and prevents visual
// flash/jitter when switching level-1 categories.
const STATIC_TRANSFORMS = [
  "translate3d(-6vw, -14vh, 0) scale(1.02)",
  "translate3d(70vw, 42vh, 0) scale(1)",
  "translate3d(25vw, 64vh, 0) scale(1)",
  "translate3d(62vw, -4vh, 0) scale(1.04)",
] as const;

export default function StorefrontCeramicReliefBg() {
  return (
    <div
      aria-hidden="true"
      data-testid="storefront-ceramic-relief-bg"
      data-relief-preset="b1-light"
      className={styles.backdrop}
    >
      <div className={styles.scene}>
        <div className={styles.skylightBeam} />

        <div className={`${styles.node} ${styles.pieceLarge}`} style={{ transform: STATIC_TRANSFORMS[0] }}>
          <div className={styles.plinthOuter} />
          <div className={styles.plinthInlay} />
          <div className={styles.plinthInner} />
        </div>

        <div className={`${styles.node} ${styles.pieceMedium}`} style={{ transform: STATIC_TRANSFORMS[1] }}>
          <div className={styles.plinthOuter} />
          <div className={`${styles.plinthInner} ${styles.plinthInnerMedium}`} />
        </div>

        <div className={`${styles.node} ${styles.pieceDish}`} style={{ transform: STATIC_TRANSFORMS[2] }}>
          <div className={styles.carvedDish} />
          <div className={styles.carvedCore} />
        </div>

        <div className={`${styles.node} ${styles.pieceLens}`} style={{ transform: STATIC_TRANSFORMS[3] }}>
          <div className={styles.glassLens} />
        </div>
      </div>
    </div>
  );
}
