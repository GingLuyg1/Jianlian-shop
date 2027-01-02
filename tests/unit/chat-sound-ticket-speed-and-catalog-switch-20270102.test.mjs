import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "../..");

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("chat-notification-sound contract: soft chime, mute pref, global dedupe, tab title flash", () => {
  const src = read("lib/support/chat-notification-sound.ts");
  assert.match(src, /jianlian_support_sound_muted_v1/);
  assert.match(src, /jianlian-support-sound-pref/);
  assert.match(src, /installSupportAudioUnlock/);
  assert.match(src, /playSupportReplyChime/);
  assert.match(src, /659\.25/);
  assert.match(src, /880/);
  assert.match(src, /CHIME_THROTTLE_MS\s*=\s*1500/);
  assert.match(src, /MAX_SEEN_IDS\s*=\s*300/);
  assert.match(src, /msg-ack-/);
  assert.match(src, /message\.sender !== "support"/);
  assert.match(src, /message\.recalled/);
  assert.match(src, /seedKnownSupportMessageIds/);
  assert.match(src, /detectNewSupportReplies/);
  assert.match(src, /flashTabTitleForSupportReply/);
  assert.match(src, /clearTabTitleSupportFlash/);
  assert.match(src, /document\.visibilityState === "visible"/);
});

test("LiveChatBubbleWidget & TicketsCenterClient integrate sound reminder and tiered polling", () => {
  const bubble = read("components/support/LiveChatBubbleWidget.tsx");
  assert.match(bubble, /POLL_ACTIVE_CLOSED_MS\s*=\s*15000/);
  assert.match(bubble, /POLL_HIDDEN_ACTIVE_MS\s*=\s*30000/);
  assert.match(bubble, /POLL_CLOSED_MS\s*=\s*120000/);
  assert.match(bubble, /seedKnownSupportMessageIds\(nextTickets\)/);
  assert.match(bubble, /detectNewSupportReplies\(nextTickets\)/);
  assert.match(bubble, /playSupportReplyChime\(\)/);
  assert.match(bubble, /flashTabTitleForSupportReply\(\)/);
  assert.match(bubble, /recentReplyPulse/);
  assert.match(bubble, /handleToggleSound/);
  assert.match(bubble, /Volume2/);
  assert.match(bubble, /VolumeX/);

  const center = read("components/support/TicketsCenterClient.tsx");
  assert.match(center, /seedKnownSupportMessageIds/);
  assert.match(center, /detectNewSupportReplies/);
  assert.match(center, /playSupportReplyChime/);
  assert.match(center, /sinceRev=/);
  assert.match(center, /handleToggleSound/);
});

test("ticket speed optimizations: no double DB read on pure text, sticker copy fast-path, sinceRev, cache", () => {
  const server = read("lib/tickets/server.ts");
  assert.match(server, /SAFE_ADMIN_STICKER_FILE_RE/);
  assert.match(server, /copyAdminStickerToTicketStorage/);
  assert.match(server, /precheckTicketExistsForUpload/);
  assert.match(server, /if \(rawImages\?\.length \|\| rawAttachments\?\.length\)/);
  assert.match(server, /if \(rawImages\?\.length \|\| rawAttachments\?\.length \|\| stickerFileName\)/);
  assert.match(server, /stickerFileName\.includes\("\.\."\)/);
  assert.match(server, /hasWarmTicketsCache/);
  assert.match(server, /\.copy\(sourcePath,\s*targetPath\)/);

  const adminRoute = read("app/api/admin/tickets/route.ts");
  assert.match(adminRoute, /sinceRev/);
  assert.match(adminRoute, /hasWarmTicketsCache\(\)/);
  assert.match(adminRoute, /unchanged:\s*true/);
  assert.match(adminRoute, /stickerFileName:\s*body\.stickerFileName/);
  assert.match(adminRoute, /revision:\s*getTicketsStoreRevision\(\)/);

  const stickersRoute = read("app/api/admin/tickets/stickers/route.ts");
  assert.match(stickersRoute, /STICKERS_CACHE_TTL_MS\s*=\s*60_000/);
  assert.match(stickersRoute, /stickersCache/);
  assert.match(stickersRoute, /refresh/);

  const popover = read("components/support/ChatEmojiPickerPopover.tsx");
  assert.match(popover, /CLIENT_STICKERS_CACHE_TTL_MS/);
  assert.match(popover, /cachedAdminStickers/);
  assert.match(popover, /onSendStickerFile/);

  const adminPage = read("app/admin/tickets/page.tsx");
  assert.match(adminPage, /sinceRev=/);
  assert.match(adminPage, /stickerFileName:\s*sticker\.fileName/);
  assert.match(adminPage, /onSendStickerFile=\{handleSendStickerDirect\}/);
  assert.match(adminPage, /window\.setInterval\(refresh,\s*10000\)/);
  assert.match(adminPage, /10s 自动同步/);
});

test("catalog subcategory switching optimizations: 10s timeout, 60s fresh cache, abortable immediate transition, non-blocking cold starts", () => {
  const catalogClient = read("lib/supabase/public-catalog.ts");
  assert.match(catalogClient, /CATALOG_REQUEST_TIMEOUT_MS\s*=\s*10_000/);
  assert.match(catalogClient, /商品加载超时，请点击重试/);
  assert.match(catalogClient, /CATALOG_TIMEOUT/);

  const queryCache = read("lib/catalog/public-product-query-cache.ts");
  assert.match(queryCache, /PRODUCT_FRESH_TTL_MS\s*=\s*60_000/);
  assert.match(queryCache, /entries\.delete\(key\)/);

  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /activeFetchAbortRef/);
  assert.match(mall, /fetchController\.abort\(\)/);
  assert.match(mall, /Immediate transition:/);
  assert.doesNotMatch(mall, /Wait-before-jump:/);
  assert.match(mall, /loadError as \{ name\?: string \}\)\?\.name === "AbortError"/);

  const ctr = read("lib/catalog/product-click-score.ts");
  assert.match(ctr, /Non-blocking cold start:/);
  assert.doesNotMatch(ctr, /return ctrInFlight;/);

  const catalogApi = read("app/api/catalog/products/route.ts");
  assert.match(catalogApi, /hasWarmOrderSalesSnapshot/);
});
