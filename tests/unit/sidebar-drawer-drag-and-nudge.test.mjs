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

test("Sidebar drag physics: rubber-band resistance, fling velocity commit, and zero-gap overlap across entire travel", () => {
  const {
    applySidebarDragRubberBand,
    resolveSidebarDragCommit,
    computeSidebarDragGeometry,
    SIDEBAR_DRAG_CARAMEL_BASE_LEFT,
    SIDEBAR_DRAG_PANEL_LEFT_GUTTER,
  } = loadDragPhysicsModule();

  // Linear inside [0, 1]
  assert.equal(applySidebarDragRubberBand(0), 0);
  assert.equal(applySidebarDragRubberBand(0.5), 0.5);
  assert.equal(applySidebarDragRubberBand(1), 1);

  // Soft rubber-band resistance beyond bounds
  const overPulled = applySidebarDragRubberBand(1.8);
  assert.ok(overPulled > 1 && overPulled < 1.1, `Expected gentle right overshoot, got ${overPulled}`);
  const underPushed = applySidebarDragRubberBand(-0.6);
  assert.ok(underPushed < 0 && underPushed > -0.02, `Expected tiny left bumper, got ${underPushed}`);

  // Commit logic: open from closed via distance or rightward fling
  assert.equal(resolveSidebarDragCommit(false, 0.2, 0.05), false);
  assert.equal(resolveSidebarDragCommit(false, 0.36, 0), true);
  assert.equal(resolveSidebarDragCommit(false, 0.14, 0.45), true);

  // Commit logic: close from open via distance or leftward fling
  assert.equal(resolveSidebarDragCommit(true, 0.8, -0.05), true);
  assert.equal(resolveSidebarDragCommit(true, 0.62, 0), false);
  assert.equal(resolveSidebarDragCommit(true, 0.85, -0.45), false);

  // Zero-gap guarantee: across progress [0 .. 1.08], panel right edge stays >= 12px ahead of caramel handle left edge
  const sidebarWidth = 232;
  for (const progress of [0, 0.05, 0.15, 0.35, 0.5, 0.75, 1.0, 1.08]) {
    const geom = computeSidebarDragGeometry(progress, sidebarWidth);
    const panelRight = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + sidebarWidth + geom.panelTranslateX;
    const handleLeft = SIDEBAR_DRAG_CARAMEL_BASE_LEFT + geom.caramelHandleTranslateX;
    const overlap = panelRight - handleLeft;
    assert.ok(
      overlap >= 11.9,
      `Expected zero-gap overlap >= 12px at progress=${progress}, got overlap=${overlap.toFixed(2)}px`
    );
  }
});

test("PublicSidebar & CSS wire click + live drag gestures, spring snap, and homepage rightward nudge hint", () => {
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  const layout = read("components/layout/PublicLayout.tsx");

  // Layout passes explicit open-state callback for drag commits
  assert.match(layout, /handleManualSidebarOpenChange/);
  assert.match(layout, /onDrawerOpenChange=\{handleManualSidebarOpenChange\}/);

  // Click + pointer drag handlers on handle & expanded panel + native dragstart suppression
  assert.match(sidebar, /handleEdgePointerDown/);
  assert.match(sidebar, /handleEdgePointerMove/);
  assert.match(sidebar, /handleEdgePointerEnd/);
  assert.match(sidebar, /handlePanelPointerDown/);
  assert.match(sidebar, /suppressNextClickRef/);
  assert.match(sidebar, /onDragStart=/);
  assert.match(sidebar, /data-testid="home-sidebar-drag-scrim"/);
  assert.match(sidebar, /data-home-nudge=/);
  assert.match(sidebar, /点击或向右拖出导航栏/);
  assert.match(sidebar, /点击或向左拖回导航栏/);

  // Homepage rightward nudge & spring snap keyframes/classes + reduced-motion guard
  assert.match(sidebarCss, /@keyframes edgeHandleHomeNudge/);
  assert.match(sidebarCss, /@keyframes edgeHandleChevronNudge/);
  assert.match(sidebarCss, /@keyframes edgeHandlePulseRing/);
  assert.match(sidebarCss, /\.edgeHandleHomeNudge/);
  assert.match(sidebarCss, /\.edgeHandleDragging/);
  assert.match(sidebarCss, /\.edgeHandleSnapping/);
  assert.match(sidebarCss, /\.panelDragging/);
  assert.match(sidebarCss, /\.panelSnapping/);
  assert.match(sidebarCss, /prefers-reduced-motion:reduce[\s\S]*edgeHandleHomeNudge/);
});
