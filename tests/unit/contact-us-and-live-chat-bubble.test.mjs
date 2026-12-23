import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Storefront navigation renames Online Support to Contact Us and adds Telegram group & channel links", () => {
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const mobileMenu = read("components/layout/MobileMenu.tsx");
  const layout = read("components/layout/PublicLayout.tsx");
  const rootLayout = read("app/layout.tsx");
  const globalChat = read("components/support/GlobalStorefrontLiveChat.tsx");

  assert.match(sidebar, /<span>联系我们<\/span>/);
  assert.doesNotMatch(sidebar, /<span>在线客服<\/span>/);
  assert.match(mobileMenu, /<span>联系我们<\/span>/);
  assert.doesNotMatch(mobileMenu, /<span>在线客服<\/span>/);

  assert.match(layout, /const SUPPORT_TELEGRAM_GROUP_URL = "https:\/\/t\.me\/XiluHub";/);
  assert.match(layout, /const SUPPORT_TELEGRAM_CHANNEL_URL = "https:\/\/t\.me\/XiluHubTZ";/);
  assert.match(layout, /<DialogTitle>联系我们<\/DialogTitle>/);
  assert.match(layout, /Telegram 官方群组/);
  assert.match(layout, /Telegram 通知频道/);
  assert.doesNotMatch(layout, />\{supportTelegramUrl\}</);
  assert.doesNotMatch(layout, />\{SUPPORT_TELEGRAM_GROUP_URL\}</);
  assert.doesNotMatch(layout, />\{SUPPORT_TELEGRAM_CHANNEL_URL\}</);
  assert.match(layout, /站内在线客服/);
  assert.doesNotMatch(layout, /<LiveChatBubbleWidget/);
  assert.match(rootLayout, /<GlobalStorefrontLiveChat \/>/);
  assert.match(globalChat, /<LiveChatBubbleWidget/);
});

test("Floating live-chat bubble connects directly to existing /api/tickets workflow and guards guest users", () => {
  const widget = read("components/support/LiveChatBubbleWidget.tsx");
  const route = read("app/api/tickets/route.ts");
  const server = read("lib/tickets/server.ts");

  // Widget wired to /api/tickets with live_chat create, reply, mark_read, unread badge & enter/exit motion
  const globals = read("app/globals.css");
  assert.match(widget, /fetch\("\/api\/tickets"/);
  assert.match(widget, /channel:\s*"live_chat"/);
  assert.match(widget, /action:\s*"reply"/);
  assert.match(widget, /action:\s*"mark_read"/);
  assert.match(widget, /live-chat-unread-badge/);
  assert.match(widget, /live-chat-bubble-trigger/);
  assert.match(widget, /DOCK_HIDDEN_OFFSET/);
  assert.match(widget, /PROXIMITY_RADIUS_PX/);
  assert.match(widget, /data-dock-state=/);
  assert.match(widget, /setPointerCapture/);
  assert.match(widget, /live-chat-panel-enter/);
  assert.match(widget, /live-chat-panel-exit/);
  assert.match(widget, /live-chat-view-enter/);
  assert.match(widget, /live-chat-msg-enter/);
  assert.match(widget, /document\.addEventListener\("pointerdown", onPointerDown, true\)/);
  assert.match(widget, /prevRouteKeyRef/);
  assert.match(globals, /@keyframes live-chat-panel-enter/);
  assert.match(globals, /@keyframes live-chat-panel-exit/);
  assert.match(widget, /登录 \/ 注册后开始聊天/);
  assert.match(widget, /supportTelegramGroupUrl/);
  assert.match(widget, /supportTelegramChannelUrl/);

  // Server accepts channel=live_chat without breaking standard ticket 6-char rule
  assert.match(route, /channel:\s*body\.channel/);
  assert.match(route, /recall_message/);
  assert.match(route, /delete_message/);
  assert.match(server, /const isLiveChat = input\.channel === "live_chat";/);
  assert.match(server, /请详细描述遇到的问题（至少6个字）/);
  assert.match(server, /modifyUserServerTicketMessage/);
  assert.match(server, /adminModifyServerTicketMessage/);

  const contextMenu = read("components/support/ChatMessageContextMenu.tsx");
  const ticketsCenter = read("components/support/TicketsCenterClient.tsx");
  const adminTickets = read("app/admin/tickets/page.tsx");
  const adminRoute = read("app/api/admin/tickets/route.ts");
  assert.match(contextMenu, /chat-context-reply/);
  assert.match(contextMenu, /chat-context-recall/);
  assert.match(contextMenu, /chat-context-delete/);
  assert.match(widget, /ChatMessageContextMenu/);
  assert.match(widget, /ChatComposerReplyBar/);
  assert.match(widget, /ChatMessageReplyBubble/);
  assert.match(widget, /replyToMessageId/);
  assert.match(ticketsCenter, /ChatMessageContextMenu/);
  assert.match(ticketsCenter, /ChatComposerReplyBar/);
  assert.match(ticketsCenter, /ChatMessageReplyBubble/);
  assert.match(ticketsCenter, /replyToMessageId/);
  assert.match(adminTickets, /ChatMessageContextMenu/);
  assert.match(adminTickets, /ChatComposerReplyBar/);
  assert.match(adminTickets, /ChatMessageReplyBubble/);
  assert.match(adminTickets, /replyToMessageId/);
  assert.match(route, /replyToMessageId:\s*body\.replyToMessageId/);
  assert.match(adminRoute, /replyToMessageId:\s*body\.replyToMessageId/);
  assert.match(server, /resolveAuthoritativeReplyQuote/);
  assert.match(adminRoute, /recall_support_ticket_message/);
  assert.match(adminRoute, /delete_support_ticket_message/);
});
