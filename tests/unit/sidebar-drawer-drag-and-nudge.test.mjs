import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const esbuild = require("esbuild");

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function loadDragPhysicsModule() {
  const tsSource = read("lib/motion/sidebar-drawer-drag.ts");
  const { code } = esbuild.transformSync(tsSource, {
    loader: "ts",
    format: "cjs",
    target: "node20",
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", code);
  fn(mod.exports, require, mod);
  return mod.exports;
}

test("Sidebar drag physics: unified panel/handle travel, progressive right-page contraction, and smooth glaze cross-fade", () => {
  const {
    applySidebarDragRubberBand,
    resolveSidebarDragCommit,
    computeSidebarDragGeometry,
    SIDEBAR_DRAG_PANEL_LEFT_GUTTER,
  } = loadDragPhysicsModule();

  // Linear inside [0, 1]
  assert.equal(applySidebarDragRubberBand(0), 0);
  assert.equal(applySidebarDragRubberBand(0.5), 0.5);
  assert.equal(applySidebarDragRubberBand(1), 1);

  // Subtle rubber-band resistance beyond bounds
  const overPulled = applySidebarDragRubberBand(1.8);
  assert.ok(overPulled > 1 && overPulled < 1.07, `Expected gentle right overshoot, got ${overPulled}`);
  const underPushed = applySidebarDragRubberBand(-0.6);
  assert.ok(underPushed < 0 && underPushed > -0.02, `Expected tiny left bumper, got ${underPushed}`);

  // Commit logic: open from closed via distance or rightward fling
  assert.equal(resolveSidebarDragCommit(false, 0.2, 0.05), false);
  assert.equal(resolveSidebarDragCommit(false, 0.35, 0), true);
  assert.equal(resolveSidebarDragCommit(false, 0.14, 0.4), true);

  // Commit logic: close from open via distance or leftward fling
  assert.equal(resolveSidebarDragCommit(true, 0.8, -0.05), true);
  assert.equal(resolveSidebarDragCommit(true, 0.64, 0), false);
  assert.equal(resolveSidebarDragCommit(true, 0.85, -0.4), false);

  const sidebarWidth = 232;
  const expectedOpenEdge = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + sidebarWidth; // 252px

  // Closed: flush at x=0, right page full width, caramel glaze fully visible, seam fillets hidden
  const closed = computeSidebarDragGeometry(0, sidebarWidth);
  assert.equal(closed.panelTranslateX, -expectedOpenEdge);
  assert.equal(closed.mainOffsetPx, 0);
  assert.equal(closed.topbarBrandOpacity, 1);
  assert.equal(closed.caramelOverlayOpacity, 1);
  assert.equal(closed.seamBlendOpacity, 0);

  // Mid-drag: right page smoothly contracts in lockstep while handle fuses into warm porcelain
  const mid = computeSidebarDragGeometry(0.5, sidebarWidth);
  assert.equal(mid.panelTranslateX, -expectedOpenEdge / 2);
  assert.equal(mid.mainOffsetPx, expectedOpenEdge / 2);
  assert.ok(mid.panelOpacity > 0.5 && mid.panelOpacity < 0.85, `Expected smooth mid opacity, got ${mid.panelOpacity}`);
  assert.ok(mid.caramelOverlayOpacity < 0.4, `Expected caramel glaze dissolving mid-drag, got ${mid.caramelOverlayOpacity}`);
  assert.ok(mid.seamBlendOpacity > 0.6, `Expected seam fillets emerging mid-drag, got ${mid.seamBlendOpacity}`);

  // Open: panel at 0px, right page contracted by full openEdge, caramel glaze dissolved, fillets fully fused
  const open = computeSidebarDragGeometry(1, sidebarWidth);
  assert.equal(open.panelTranslateX, 0);
  assert.equal(open.mainOffsetPx, expectedOpenEdge);
  assert.equal(open.topbarBrandOpacity, 0);
  assert.equal(open.caramelOverlayOpacity, 0);
  assert.equal(open.seamBlendOpacity, 1);

  // Over-pull clamps right-page contraction cleanly to openEdge so main stage never jitters
  const over = computeSidebarDragGeometry(1.06, sidebarWidth);
  assert.equal(over.mainOffsetPx, expectedOpenEdge);
  assert.ok(over.panelTranslateX > 0);
});

test("PublicSidebar, PublicLayout, TopBar & CSS wire physically integrated tab, smooth right-page sync, and homepage nudge", () => {
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  const layout = read("components/layout/PublicLayout.tsx");
  const topbar = read("components/layout/PublicTopInfoBar.tsx");

  // Layout wires live drag contraction callbacks and zero-lag data-sidebar-dragging state
  assert.match(layout, /handleManualSidebarOpenChange/);
  assert.match(layout, /handleDrawerDragStart/);
  assert.match(layout, /handleDrawerDragProgress/);
  assert.match(layout, /handleDrawerDragEnd/);
  assert.match(layout, /onDrawerOpenChange=\{handleManualSidebarOpenChange\}/);
  assert.match(layout, /onDrawerDragProgress=\{handleDrawerDragProgress\}/);
  assert.match(layout, /data-topbar-brand-slot="true"/);

  // Floating topbar smoothly follows --storefront-main-offset instead of snapping instantaneously
  assert.match(topbar, /var\(--storefront-main-offset,\s*0px\)/);
  assert.match(topbar, /transition-\[left\] duration-\[380ms\]/);

  // Integrated tab is fused inside navCardShell with seam bridge, concave fillets, and dual cross-fade layers
  assert.match(sidebar, /useIntegratedCaramelHandle/);
  assert.match(sidebar, /data-handle-integrated=/);
  assert.match(sidebar, /data-testid="sidebar-handle-seam-bridge"/);
  assert.match(sidebar, /edgeHandleFilletTop/);
  assert.match(sidebar, /edgeHandleFilletBottom/);
  assert.match(sidebar, /edgeHandleCaramelGlaze/);
  assert.match(sidebar, /edgeHandleLayerCaramel/);
  assert.match(sidebar, /edgeHandleLayerPorcelain/);
  assert.match(sidebar, /handleEdgePointerDown/);
  assert.match(sidebar, /handlePanelPointerDown/);
  assert.match(sidebar, /suppressNextClickRef/);
  assert.match(sidebar, /onDragStart=/);
  assert.match(sidebar, /data-testid="home-sidebar-drag-scrim"/);
  assert.match(sidebar, /data-home-nudge=/);
  assert.match(sidebar, /点击或向右拖出导航栏/);
  assert.match(sidebar, /点击或向左拖回导航栏/);

  // CSS rules: fused drawer, seam bridge, inverted fillets, synced drag transitions, nudge keyframes, reduced-motion
  const globalsCss = read("app/globals.css");
  assert.match(sidebarCss, /\.panelIntegratedDrawer/);
  assert.match(sidebarCss, /\.navCardShell/);
  assert.match(sidebarCss, /\.edgeHandleSeamBridge/);
  assert.match(sidebarCss, /\.edgeHandleFillet/);
  assert.match(sidebarCss, /\.edgeHandleCaramelGlaze/);
  assert.match(globalsCss, /\[data-sidebar-dragging="true"\][\s\S]*transition:\s*none !important/);
  assert.match(sidebarCss, /@keyframes edgeHandleHomeNudge/);
  assert.match(sidebarCss, /@keyframes edgeHandleChevronNudge/);
  assert.match(sidebarCss, /@keyframes edgeHandlePulseRing/);
  assert.match(sidebarCss, /\.edgeHandleHomeNudge/);
  assert.match(sidebarCss, /\.edgeHandleDragging/);
  assert.match(sidebarCss, /\.edgeHandleSnapping/);
  assert.match(sidebarCss, /\.panelDragging/);
  assert.match(sidebarCss, /\.panelSnapping/);
  assert.match(sidebarCss, /prefers-reduced-motion:reduce[\s\S]*edgeHandleHomeNudge/);

  // Regression guards for drag/snap re-render class persistence, fail-closed ::after extension,
  // zero-gap active/hover/snap isolation during drag, lost-pointer-capture/blur/Escape recovery,
  // viewport-anchored panel height stability, and scroll auto-collapse.
  assert.match(sidebar, /isDragging && styles\.edgeHandleDragging/);
  assert.match(sidebar, /isSnapping && styles\.edgeHandleSnapping/);
  assert.match(sidebar, /isDragging && styles\.panelDragging/);
  assert.match(sidebar, /isSnapping && styles\.panelSnapping/);
  assert.match(sidebar, /isDragging && styles\.dragScrimDragging/);
  assert.match(sidebar, /onLostPointerCapture=/);
  assert.match(sidebar, /window\.addEventListener\("blur", onWindowBlur\)/);
  assert.match(sidebar, /window\.addEventListener\("keydown", onWindowKeyDown, true\)/);
  assert.match(sidebarCss, /\.edgeHandleCaramel::after[\s\S]*opacity:\s*0;[\s\S]*visibility:\s*hidden;/);
  assert.match(
    sidebarCss,
    /\.edgeHandleCaramel:not\(\.edgeHandleExpanded\):not\(\.edgeHandleDragging\):not\(\.edgeHandleSnapping\):active/
  );
  assert.match(sidebarCss, /\.edgeHandleCaramel\.edgeHandleSnapping\s*\{[\s\S]*transition:/);
  assert.doesNotMatch(sidebarCss, /\.panel\s*\{[^}]*height:\s*calc\(100dvh - 36px\)/);
  assert.match(layout, /manualSidebarOpenedScrollYRef/);
});
