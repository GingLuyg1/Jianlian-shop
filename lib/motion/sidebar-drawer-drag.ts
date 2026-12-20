/**
 * Pure physics & geometry helpers for the homepage desktop sidebar drawer drag gesture.
 * Keeps the caramel edge handle and sidebar panel locked together with zero gap at every progress value.
 */

export const SIDEBAR_DRAG_PANEL_LEFT_GUTTER = 20;
export const SIDEBAR_DRAG_CARAMEL_BASE_LEFT = -16;
export const SIDEBAR_DRAG_CARAMEL_EXPANDED_EMBED_OFFSET = 6;
export const SIDEBAR_DRAG_CLOSED_PANEL_OVERSHOOT = 4;

/**
 * Applies gentle rubber-band resistance when dragging past [0, 1].
 * - Over-pulling right (> 1) smoothly saturates near +0.10 (~25px tactile stretch).
 * - Over-pushing left (< 0) softly resists near -0.02 (~4px edge bumper).
 */
export function applySidebarDragRubberBand(rawProgress: number): number {
  if (!Number.isFinite(rawProgress)) return 0;
  if (rawProgress > 1) {
    const over = rawProgress - 1;
    return 1 + (over * 0.14) / (1 + over * 1.4);
  }
  if (rawProgress < 0) {
    const under = -rawProgress;
    return -((under * 0.05) / (1 + under * 2.5));
  }
  return rawProgress;
}

/**
 * Decides whether releasing a drag commits to open or closed, combining
 * distance threshold and quick-fling horizontal velocity (px/ms).
 */
export function resolveSidebarDragCommit(
  initialOpen: boolean,
  progress: number,
  velocityPxPerMs: number
): boolean {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : initialOpen ? 1 : 0));
  const vx = Number.isFinite(velocityPxPerMs) ? velocityPxPerMs : 0;

  if (!initialOpen) {
    if (clamped >= 0.34) return true;
    if (vx >= 0.32 && clamped >= 0.08) return true;
    return false;
  }

  if (clamped <= 0.66) return false;
  if (vx <= -0.32 && clamped <= 0.92) return false;
  return true;
}

export interface SidebarDragGeometry {
  openEdge: number;
  panelTranslateX: number;
  panelOpacity: number;
  caramelHandleTranslateX: number;
  scrimOpacity: number;
  chevronRotateDeg: number;
}

/**
 * Computes GPU transform coordinates for both panel and caramel handle at a given drag progress.
 * Guarantees caramel handle left edge stays 12px..22px+ behind the panel right edge across [0, 1+].
 */
export function computeSidebarDragGeometry(progress: number, sidebarWidth: number): SidebarDragGeometry {
  const width = Number.isFinite(sidebarWidth) && sidebarWidth > 0 ? sidebarWidth : 232;
  const openEdge = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + width;
  const clampedUnit = Math.max(0, Math.min(1, progress));

  const panelTranslateX = (progress - 1) * (openEdge + SIDEBAR_DRAG_CLOSED_PANEL_OVERSHOOT);
  const panelOpacity = progress <= 0.01 ? 0 : Math.min(1, 0.25 + clampedUnit * 4.5);
  const caramelHandleTranslateX = progress * (openEdge - SIDEBAR_DRAG_CARAMEL_EXPANDED_EMBED_OFFSET);
  const scrimOpacity = clampedUnit * 0.88;
  const chevronRotateDeg = clampedUnit * 180;

  return {
    openEdge,
    panelTranslateX,
    panelOpacity,
    caramelHandleTranslateX,
    scrimOpacity,
    chevronRotateDeg,
  };
}
