import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const readRepo = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

function loadPureTs(rel) {
  const compiled = ts.transpileModule(readRepo(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", compiled)(() => ({}), mod, mod.exports);
  return mod.exports;
}

const ticketTypes = loadPureTs("lib/tickets/types.ts");

test("classifyTicketFile accepts PNG/JPG/WebP/PDF aligned with private Storage bucket and blocks non-offloadable or dangerous files", () => {
  assert.deepEqual(
    ticketTypes.classifyTicketFile("voucher.pdf", "application/pdf"),
    { kind: "document", mimeType: "application/pdf" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("shot.png", "image/png"),
    { kind: "image", mimeType: "image/png" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("photo.jpg", "image/jpeg"),
    { kind: "image", mimeType: "image/jpeg" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("clip.webp", "image/webp"),
    { kind: "image", mimeType: "image/webp" }
  );

  // Non-Storage-bucket types and dangerous files must be rejected on new uploads
  assert.equal(ticketTypes.classifyTicketFile("卡密清单.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), null);
  assert.equal(ticketTypes.classifyTicketFile("export.csv", "text/csv"), null);
  assert.equal(ticketTypes.classifyTicketFile("evil.html", "text/html"), null);
  assert.equal(ticketTypes.classifyTicketFile("xss.svg", "image/svg+xml"), null);
  assert.equal(ticketTypes.classifyTicketFile("payload.exe", "application/octet-stream"), null);
  assert.equal(ticketTypes.classifyTicketFile("script.js", "application/javascript"), null);
});

test("normalizeTicketDataUrl rewrites octet-stream / empty data URL headers to canonical safe MIME", () => {
  assert.equal(
    ticketTypes.normalizeTicketDataUrl("data:application/octet-stream;base64,JVBERi0=", "application/pdf"),
    "data:application/pdf;base64,JVBERi0="
  );
  assert.equal(
    ticketTypes.normalizeTicketDataUrl("data:;base64,iVBORw0=", "image/png"),
    "data:image/png;base64,iVBORw0="
  );
  assert.equal(ticketTypes.isExcelAttachment({ name: "订单.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), true);
  assert.equal(ticketTypes.isExcelAttachment({ name: "voucher.pdf", mimeType: "application/pdf" }), false);
});

test("server ticket validation enforces Storage-only fail-closed offload and both UIs share TICKET_ALLOWED_ATTACHMENT_ACCEPT", () => {
  const serverSrc = readRepo("lib/tickets/server.ts");
  assert.match(serverSrc, /STORAGE_OFFLOAD_MIN_CHARS = 0/);
  assert.match(serverSrc, /failClosed:\s*true/);
  assert.match(serverSrc, /cleanupOrphanTicketStoragePaths/);
  assert.match(serverSrc, /enqueueTicketReplyEmailNotification/);

  const userRoute = readRepo("app/api/tickets/route.ts");
  assert.match(userRoute, /attachments:\s*body\.attachments/);

  const adminUi = readRepo("app/admin/tickets/page.tsx");
  assert.match(adminUi, /TICKET_ALLOWED_ATTACHMENT_ACCEPT/);
  assert.match(adminUi, /normalizeTicketDataUrl/);

  const userUi = readRepo("components/support/TicketsCenterClient.tsx");
  assert.match(userUi, /TICKET_ALLOWED_ATTACHMENT_ACCEPT/);
  assert.match(userUi, /msg\.attachments && msg\.attachments\.length > 0/);
  assert.match(userUi, /download=\{att\.name\}/);
});

test("admin ticket media proxy enforces admin auth/security headers and all 3 UIs share compressTicketImageFile", () => {
  const adminMediaRoute = readRepo("app/api/admin/tickets/media/route.ts");
  assert.match(adminMediaRoute, /getServerAdminContext\(\{\s*request\s*\}\)/);
  assert.match(adminMediaRoute, /adminAuthErrorResponse/);
  assert.match(adminMediaRoute, /rawPath\.includes\("\.\."\)/);
  assert.match(adminMediaRoute, /X-Content-Type-Options":\s*"nosniff"/);
  assert.match(adminMediaRoute, /X-Frame-Options":\s*"DENY"/);
  assert.match(adminMediaRoute, /Content-Security-Policy":\s*"sandbox; default-src 'none'"/);

  const adminUi = readRepo("app/admin/tickets/page.tsx");
  assert.match(adminUi, /function toAdminTicketMediaSrc/);
  assert.match(adminUi, /\/api\/admin\/tickets\/media/);
  assert.match(adminUi, /toAdminTicketMediaSrc\(img\)/);
  assert.match(adminUi, /toAdminTicketMediaSrc\(att\.url\)/);
  assert.doesNotMatch(adminUi, /添加图片\/Excel\/TXT\/PDF/);
  assert.match(adminUi, /compressTicketImageFile/);

  const userUi = readRepo("components/support/TicketsCenterClient.tsx");
  assert.match(userUi, /compressTicketImageFile/);
  // classifyTicketFile must run before the PDF 5MB hard check so large images auto-compress
  assert.ok(
    userUi.indexOf("const classified = classifyTicketFile(file.name, file.type);") <
      userUi.indexOf("if (file.size > TICKET_MAX_FILE_BYTES)")
  );

  const widgetUi = readRepo("components/support/LiveChatBubbleWidget.tsx");
  assert.match(widgetUi, /compressTicketImageFile/);
  assert.doesNotMatch(widgetUi, /accept="image\/png,image\/jpeg,image\/webp,image\/gif"/);
});
