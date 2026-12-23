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

test("classifyTicketFile accepts Excel (.xlsx/.xls/.csv), TXT, PDF, and images including Windows/WPS octet-stream MIME fallback", () => {
  assert.deepEqual(
    ticketTypes.classifyTicketFile("卡密清单.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    { kind: "document", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("旧版表格.xls", "application/octet-stream"),
    { kind: "document", mimeType: "application/vnd.ms-excel" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("export.csv", ""),
    { kind: "document", mimeType: "text/csv" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("卡密.txt", "text/plain; charset=utf-8"),
    { kind: "document", mimeType: "text/plain" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("voucher.pdf", "application/pdf"),
    { kind: "document", mimeType: "application/pdf" }
  );
  assert.deepEqual(
    ticketTypes.classifyTicketFile("shot.png", "image/png"),
    { kind: "image", mimeType: "image/png" }
  );

  // Dangerous files must be rejected
  assert.equal(ticketTypes.classifyTicketFile("evil.html", "text/html"), null);
  assert.equal(ticketTypes.classifyTicketFile("xss.svg", "image/svg+xml"), null);
  assert.equal(ticketTypes.classifyTicketFile("payload.exe", "application/octet-stream"), null);
  assert.equal(ticketTypes.classifyTicketFile("script.js", "application/javascript"), null);
});

test("normalizeTicketDataUrl rewrites octet-stream / empty data URL headers to canonical safe MIME", () => {
  const xlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  assert.equal(
    ticketTypes.normalizeTicketDataUrl("data:application/octet-stream;base64,UEsDBAo=", xlsxMime),
    `data:${xlsxMime};base64,UEsDBAo=`
  );
  assert.equal(
    ticketTypes.normalizeTicketDataUrl("data:;base64,aGVsbG8=", "text/plain"),
    "data:text/plain;base64,aGVsbG8="
  );
  assert.equal(ticketTypes.isExcelAttachment({ name: "订单.xlsx", mimeType: xlsxMime }), true);
  assert.equal(ticketTypes.isExcelAttachment({ name: "卡密.txt", mimeType: "text/plain" }), false);
});

test("server ticket validation and both admin/user UIs support Excel, TXT, and PDF attachments end-to-end", () => {
  const serverSrc = readRepo("lib/tickets/server.ts");
  assert.match(serverSrc, /spreadsheetml\\\.sheet/);
  assert.match(serverSrc, /vnd\\\.ms-excel/);
  assert.match(serverSrc, /text\\\/csv/);
  assert.match(serverSrc, /text\\\/plain/);
  assert.match(serverSrc, /application\\\/pdf/);
  assert.match(serverSrc, /data:text\\\/html/);
  assert.match(serverSrc, /data:image\\\/svg/);

  const userRoute = readRepo("app/api/tickets/route.ts");
  assert.match(userRoute, /attachments:\s*body\.attachments/);

  const adminUi = readRepo("app/admin/tickets/page.tsx");
  assert.match(adminUi, /TICKET_ALLOWED_ATTACHMENT_ACCEPT/);
  assert.match(adminUi, /normalizeTicketDataUrl/);
  assert.match(adminUi, /FileSpreadsheet/);

  const userUi = readRepo("components/support/TicketsCenterClient.tsx");
  assert.match(userUi, /TICKET_ALLOWED_ATTACHMENT_ACCEPT/);
  assert.match(userUi, /msg\.attachments && msg\.attachments\.length > 0/);
  assert.match(userUi, /download=\{att\.name\}/);
});
