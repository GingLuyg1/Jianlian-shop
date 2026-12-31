import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function loadPureTs(rel) {
  const compiled = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", compiled)(() => ({}), mod, mod.exports);
  return mod.exports;
}

const ticketTypes = loadPureTs("lib/tickets/types.ts");

test("isAutoImagePlaceholderContent and isPureImageTicketMessage detect pure-image bubbles accurately", () => {
  assert.equal(ticketTypes.isAutoImagePlaceholderContent(""), true);
  assert.equal(ticketTypes.isAutoImagePlaceholderContent("（已发送图片附件）"), true);
  assert.equal(ticketTypes.isAutoImagePlaceholderContent("(已发送图片附件)"), true);
  assert.equal(ticketTypes.isAutoImagePlaceholderContent("请查收截图"), false);

  assert.equal(
    ticketTypes.isPureImageTicketMessage({ content: "（已发送图片附件）", images: ["/img.png"] }),
    true
  );
  assert.equal(
    ticketTypes.isPureImageTicketMessage({ content: "这张是订单截图", images: ["/img.png"] }),
    false
  );
  assert.equal(
    ticketTypes.isPureImageTicketMessage({ content: "", images: ["/img.png"], attachments: [{ url: "/a.pdf" }] }),
    false
  );
  assert.equal(
    ticketTypes.isPureImageTicketMessage({ content: "", images: ["/img.png"], replyTo: { messageId: "1" } }),
    false
  );
});

test("admin stickers API enforces admin auth, magic-byte validation, and security headers", () => {
  const src = read("app/api/admin/tickets/stickers/route.ts");
  assert.match(src, /getServerAdminContext\(\{\s*request\s*\}\)/);
  assert.match(src, /adminAuthErrorResponse/);
  assert.match(src, /detectSafeImageFormat/);
  assert.match(src, /file\.includes\("\.\."\)/);
  assert.match(src, /X-Content-Type-Options":\s*"nosniff"/);
  assert.match(src, /Content-Security-Policy":\s*"sandbox; default-src 'none'"/);
  assert.doesNotMatch(src, /manifest\.json/);
  assert.doesNotMatch(src, /application\/json/);
  assert.match(src, /\.list\(STICKERS_PREFIX/);
});

test("mobile catalog cards and tutorials avoid horizontal marquee clipping and uneven grids", () => {
  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.doesNotMatch(mall, /<HoverMarqueeText text=\{displayName\} autoScroll enabled=\{isMobile\} \/>/);
  assert.match(mall, /line-clamp-2 break-words/);

  const allProducts = read("components/products/AllProductsContent.tsx");
  assert.doesNotMatch(allProducts, /<HoverMarqueeText text=\{displayName\} autoScroll enabled=\{isMobile\} \/>/);

  const tutorials = read("app/tutorials/page.tsx");
  assert.match(tutorials, /!grid !grid-cols-1 !gap-2 !mt-2\.5/);

  const recharge = read("components/account/AccountRechargeContent.tsx");
  assert.match(recharge, /pb-\[calc\(5\.5rem\+env\(safe-area-inset-bottom\)\)\]/);
});
