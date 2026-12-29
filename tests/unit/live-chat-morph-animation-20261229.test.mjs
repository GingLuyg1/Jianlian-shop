import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[LIVE-CHAT-MORPH] transitions seamlessly between orb and dialog as a single visual entity with reduced-motion fallback", () => {
  const widget = read("components/support/LiveChatBubbleWidget.tsx");
  const globals = read("app/globals.css");

  assert.match(widget, /panelMorphExpanded/);
  assert.match(widget, /morphGeometry/);
  assert.match(widget, /data-morph-state=\{panelMorphExpanded \? "expanded" : "orb"\}/);
  assert.match(widget, /live-chat-morph-shell/);
  assert.match(widget, /live-chat-morph-orb/);
  assert.match(widget, /live-chat-morph-content/);
  assert.match(widget, /panelRendered\s*\?\s*"pointer-events-none opacity-0 transition-none"/);
  assert.match(widget, /输入消息，Enter 发送 \/ 粘贴截图/);

  assert.match(globals, /\.live-chat-morph-shell\s*\{/);
  assert.match(globals, /\.live-chat-morph-shell\[data-morph-state="expanded"\]/);
  assert.match(globals, /\.live-chat-morph-shell\[data-state="closing"\]/);
  assert.match(globals, /\.live-chat-morph-orb\s*\{/);
  assert.match(globals, /\.live-chat-morph-content\s*\{/);
  assert.match(globals, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.live-chat-morph-shell/);
  assert.match(globals, /html\[data-perf-tier="lite"\] \.live-chat-morph-shell/);
  assert.match(globals, /@keyframes live-chat-panel-enter/);
  assert.match(globals, /@keyframes live-chat-panel-exit/);
});
