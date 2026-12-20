/**
 * Pure physics & geometry helpers for the unified homepage sidebar drawer.
 * - The caramel/porcelain handle is physically fused to the sidebar panel edge (single GPU layer, 0px gap).
 * - Dragging smoothly shrinks/expands the right-hand main page and floating topbar in lockstep.
 */

export const SIDEBAR_DRAG_PANEL_LEFT_GUTTER = 20;
export const SIDEBAR_DRAG_CARAMEL_BASE_LEFT = -16;
export const SIDEBAR_DRAG_CARAMEL_EXPANDED_EMBED_OFFSET = 6;
export const SIDEBAR_DRAG_CLOSED_PANEL_OVERSHOOT = 0;

/**
 * Applies subtle rubber-band resistance past [0, 1].
 * - Rightward over-pull (> 1) softly saturates near +0.06 (~15px tactile give without jerky snap).
 * - Leftward over-push (< 0) softly resists near -0.015 (~3px screen bumper).
 */
export function applySidebarDragRubberBand(rawProgress: number): number {
  if (!Number.isFinite(rawProgress)) return 0;
  if (rawProgress > 1) {
    const over = rawProgress - 1;
    return 1 + (over * 0.09) / (1 + over * 1.5);
  }
  if (rawProgress < 0) {
    const under = -rawProgress;
    return -((under * 0.04) / (1 + under * 2.5));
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
    if (clamped >= 0.32) return true;
    if (vx >= 0.3 && clamped >= 0.08) return true;
    return false;
  }

  if (clamped <= 0.68) return false;
  if (vx <= -0.3 && clamped <= 0.92) return false;
  return true;
}

export interface SidebarDragGeometry {
  openEdge: number;
  /** Unified panel + integrated handle GPU translateX (0px when open, -openEdge when closed). */
  panelTranslateX: number;
  /** Softly eased content visibility so the sidebar glides in smoothly without an abrupt opacity jump. */
  panelOpacity: number;
  /** Right-hand main stage & floating topbar left offset so the right page smoothly shrinks as drawer opens. */
  mainOffsetPx: number;
  /** Topbar brand lockup cross-fade opacity (1 when closed -> 0 as sidebar logo enters). */
  topbarBrandOpacity: number;
  /** Caramel glaze overlay opacity on the integrated tab (1 when closed -> 0 as it fuses into warm porcelain). */
  caramelOverlayOpacity: number;
  /** Inverted concave corner fillets & seam bridge opacity (0 when closed -> 1 when fusing with sidebar). */
  seamBlendOpacity: number;
  /** Subtle ambient edge depth veil opacity during active drag. */
  scrimOpacity: number;
  /** Smooth arrow rotation (0deg closed -> 180deg open). */
  chevronRotateDeg: number;
  /** Legacy compatibility coordinate for non-integrated preview handle variants. */
  caramelHandleTranslateX: number;
}

/**
 * Computes synchronized GPU transform & cross-fade parameters for the unified sidebar + handle
 * and the right-hand main page contraction across drag progress.
 */
export function computeSidebarDragGeometry(progress: number, sidebarWidth: number): SidebarDragGeometry {
  const width = Number.isFinite(sidebarWidth) && sidebarWidth > 0 ? sidebarWidth : 232;
  const openEdge = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + width;
  const clampedUnit = Math.max(0, Math.min(1, progress));

  // Unified drawer translateX: closed right edge sits flush at x=0px; open right edge sits at x=openEdge.
  const panelTranslateX = (progress - 1) * openEdge;

  // Smooth progressive opacity curve without an abrupt flash at small drag distances.
  const panelOpacity = clampedUnit <= 0.005 ? 0 : Math.min(1, 0.16 + 0.84 * Math.pow(clampedUnit, 0.72));

  // Right-hand page shrinks in lockstep with drawer expansion; clamps tightly during over-pull to avoid jitter.
  const mainOffsetPx = Math.max(0, Math.min(openEdge, clampedUnit * openEdge));
  const topbarBrandOpacity = Math.max(0, Math.min(1, 1 - clampedUnit * 1.45));

  // Handle glaze smoothly dissolves from caramel -> warm porcelain to fuse visually with the sidebar card.
  const caramelOverlayOpacity = Math.max(0, Math.min(1, 1 - clampedUnit * 1.35));
  const seamBlendOpacity = Math.max(0, Math.min(1, (clampedUnit - 0.08) / 0.55));
  const scrimOpacity = clampedUnit * 0.22;
  const chevronRotateDeg = clampedUnit * 180;
  const caramelHandleTranslateX = progress * (openEdge - SIDEBAR_DRAG_CARAMEL_EXPANDED_EMBED_OFFSET);

  return {
    openEdge,
    panelTranslateX,
    panelOpacity,
    mainOffsetPx,
    topbarBrandOpacity,
    caramelOverlayOpacity,
    seamBlendOpacity,
    scrimOpacity,
    chevronRotateDeg,
    caramelHandleTranslateX,
  };
}
