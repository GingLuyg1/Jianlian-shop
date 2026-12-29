import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[LIVE-CHAT-MORPH-V2] uses pure GPU clip-path orb geometry with drop-shadow stage and zero egg distortion", () => {
  const widget = read("components/support/LiveChatBubbleWidget.tsx");
  const globals = read("app/globals.css");

  assert.match(widget, /panelMorphExpanded/);
  assert.match(widget, /orbRadius = Math\.round\(bubbleSize \/ 2\)/);
  assert.match(widget, /orbClipPath = `inset\(\$\{insetTop\}px \$\{insetRight\}px \$\{insetBottom\}px \$\{insetLeft\}px round \$\{orbRadius\}px\)`/);
  assert.match(widget, /expandedClipPath = "inset\(0px 0px 0px 0px round 22px\)"/);
  assert.doesNotMatch(widget, /borderRadius:\s*9999/);
  assert.match(widget, /live-chat-morph-stage/);
  assert.match(widget, /live-chat-morph-shell/);
  assert.match(widget, /live-chat-morph-orb/);
  assert.match(widget, /live-chat-morph-content/);
  assert.match(widget, /panelRendered\s*\?\s*"pointer-events-none opacity-0 transition-none"/);
  assert.match(widget, /输入消息，Enter 发送 \/ 粘贴截图/);

  assert.match(globals, /\.live-chat-morph-stage\s*\{/);
  assert.match(globals, /filter:\s*drop-shadow\(/);
  assert.match(globals, /transition:\s*clip-path/);
  assert.match(globals, /\.live-chat-morph-shell\[data-state="closing"\]/);
  assert.match(globals, /\.live-chat-morph-orb\s*\{/);
  assert.match(globals, /\.live-chat-morph-content\s*\{/);
  assert.match(globals, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.live-chat-morph-stage/);
  assert.match(globals, /html\[data-perf-tier="lite"\] \.live-chat-morph-stage/);
  assert.match(globals, /@keyframes live-chat-panel-enter/);
  assert.match(globals, /@keyframes live-chat-panel-exit/);
});
