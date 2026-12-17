import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  detectTicketImageMimeFromMagicBytes,
  isSafeTicketAttachmentFilename,
  isSafeTicketAttachmentUrl,
  isSafeTicketImageUrl,
  validateTicketAttachmentDataUrl,
  validateTicketImageDataUrl,
} from "../../lib/tickets/media-validation.mjs";

const root = process.cwd();

function toDataUrl(mime, buf) {
  return `data:${mime};base64,${buf.toString("base64")}`;
}

test("Ticket image magic-bytes validation accepts genuine PNG/JPEG/WebP/GIF payloads", () => {
  const realPng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("0000000d49484452", "hex"),
  ]);
  const realJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    Buffer.from("JFIF\0\x01\x01\x00\x00\x01\x00\x01\x00\x00", "latin1"),
  ]);
  const realWebp = Buffer.concat([
    Buffer.from("RIFF", "ascii"),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from("WEBPVP8 ", "ascii"),
  ]);
  const realGif = Buffer.from("GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00", "latin1");

  assert.equal(detectTicketImageMimeFromMagicBytes(realPng), "image/png");
  assert.equal(detectTicketImageMimeFromMagicBytes(realJpeg), "image/jpeg");
  assert.equal(detectTicketImageMimeFromMagicBytes(realWebp), "image/webp");
  assert.equal(detectTicketImageMimeFromMagicBytes(realGif), "image/gif");

  assert.equal(validateTicketImageDataUrl(toDataUrl("image/png", realPng)).ok, true);
  assert.equal(validateTicketImageDataUrl(toDataUrl("image/jpeg", realJpeg)).ok, true);
  assert.equal(validateTicketImageDataUrl(toDataUrl("image/jpg", realJpeg)).ok, true);
  assert.equal(validateTicketImageDataUrl(toDataUrl("image/webp", realWebp)).ok, true);
  assert.equal(validateTicketImageDataUrl(toDataUrl("image/gif", realGif)).ok, true);
});

test("Ticket image validation blocks PHP WebShells, polyglots, MIME spoofing, and external IP-grabber URLs", () => {
  // Exact attack vector observed in GD-20261217-203131-29G5: PHP file manager disguised as JPEG
  const phpWebshell = Buffer.from(
    "<?php\nsession_start();\n$dir = isset($_GET['dir']) ? realpath($_GET['dir']) : realpath('.');\n?>",
    "utf8"
  );
  const forgedJpeg = toDataUrl("image/jpeg", phpWebshell);
  const res1 = validateTicketImageDataUrl(forgedJpeg);
  assert.equal(res1.ok, false);
  assert.equal(res1.reason, "MAGIC_BYTES_MISMATCH");
  assert.equal(isSafeTicketImageUrl(forgedJpeg, { allowExternalHttps: false }), false);
  assert.equal(isSafeTicketImageUrl(forgedJpeg, { allowExternalHttps: true }), false);

  // GIF89a + PHP polyglot
  const gifPolyglot = Buffer.from("GIF89a\x01\x00\x01\x00<?php system($_GET['c']); ?>", "latin1");
  const res2 = validateTicketImageDataUrl(toDataUrl("image/gif", gifPolyglot));
  assert.equal(res2.ok, false);
  assert.equal(res2.reason, "ACTIVE_SCRIPT_PAYLOAD_BLOCKED");

  // PNG bytes declared as image/jpeg (MIME mismatch)
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const res3 = validateTicketImageDataUrl(toDataUrl("image/jpeg", pngBytes));
  assert.equal(res3.ok, false);
  assert.equal(res3.reason, "MAGIC_BYTES_MISMATCH");

  // External https tracking pixel blocked on new submissions, internal media proxy allowed
  assert.equal(
    isSafeTicketImageUrl("https://evil.example/grab-admin-ip.png", { allowExternalHttps: false }),
    false
  );
  assert.equal(
    isSafeTicketImageUrl(
      "/api/tickets/media?path=ticket-media%2FGD-20261217-203131-29G5%2F1797510775775-abc.jpg",
      { allowExternalHttps: false }
    ),
    true
  );
});

test("Ticket attachment validation checks PDF/Excel/text headers and blocks dangerous filenames", () => {
  const realPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "utf8");
  const fakePdf = Buffer.from("<?php echo 1; ?>\n", "utf8");
  assert.equal(validateTicketAttachmentDataUrl(toDataUrl("application/pdf", realPdf), "receipt.pdf").ok, true);
  assert.equal(validateTicketAttachmentDataUrl(toDataUrl("application/pdf", fakePdf), "receipt.pdf").ok, false);

  const realXlsx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00]);
  const fakeXlsx = Buffer.from("<?php phpinfo(); ?>", "utf8");
  assert.equal(
    validateTicketAttachmentDataUrl(
      toDataUrl("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", realXlsx),
      "orders.xlsx"
    ).ok,
    true
  );
  assert.equal(
    validateTicketAttachmentDataUrl(
      toDataUrl("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fakeXlsx),
      "orders.xlsx"
    ).ok,
    false
  );

  // Plain text / CSV: accept normal text, reject disguised PHP / HTML / SVG / binary NULs
  assert.equal(
    validateTicketAttachmentDataUrl(toDataUrl("text/plain", Buffer.from("订单号 JL12345 未到账", "utf8")), "note.txt").ok,
    true
  );
  assert.equal(
    validateTicketAttachmentDataUrl(toDataUrl("text/plain", Buffer.from("<?php system('id');", "utf8")), "note.txt").ok,
    false
  );
  assert.equal(
    validateTicketAttachmentDataUrl(toDataUrl("text/plain", Buffer.from("<html><script>alert(1)</script></html>", "utf8")), "note.txt").ok,
    false
  );

  // Dangerous filenames blocked
  for (const badName of ["shell.php", "shell.phtml", "a.php.jpg", "xss.html", "icon.svg", "run.sh", "../evil.txt"]) {
    assert.equal(isSafeTicketAttachmentFilename(badName), false, `must reject filename: ${badName}`);
    assert.equal(
      isSafeTicketAttachmentUrl(toDataUrl("application/pdf", realPdf), { allowExternalHttps: false, filename: badName }),
      false
    );
  }
  assert.equal(isSafeTicketAttachmentFilename("账单截图-2026.pdf"), true);
});

test("Source contract: lib/tickets/server.ts, media proxy sandbox, and disposable-email policy are hardened", () => {
  const serverTs = fs.readFileSync(path.join(root, "lib/tickets/server.ts"), "utf8");
  assert.ok(serverTs.includes("sanitizeSubmittedImages(input.images)"), "must strictly validate submitted images");
  assert.ok(serverTs.includes("sanitizeSubmittedAttachments(input.attachments)"), "must strictly validate submitted attachments");
  assert.ok(serverTs.includes("validateTicketImageDataUrl(url)"), "storage offload must re-verify magic bytes");
  assert.ok(serverTs.includes("allowExternalHttps: false"), "new submissions must reject arbitrary external https URLs");

  const mediaRoute = fs.readFileSync(path.join(root, "app/api/tickets/media/route.ts"), "utf8");
  assert.ok(
    mediaRoute.includes('"Content-Security-Policy": "sandbox; default-src \'none\'"'),
    "ticket media proxy must enforce strict sandbox CSP"
  );
  assert.ok(mediaRoute.includes('"X-Frame-Options": "DENY"'), "ticket media proxy must forbid framing");
  assert.ok(
    mediaRoute.includes('attachment; filename="'),
    "ticket media proxy must force attachment download for PDFs (never inline)"
  );
  assert.ok(!mediaRoute.includes("inline; filename="), "ticket media proxy must not serve PDFs inline");

  const disposablePolicy = fs.readFileSync(path.join(root, "lib/auth/disposable-email-policy.ts"), "utf8");
  assert.ok(disposablePolicy.includes('"blogwoman.com"'), "disposable email blocklist must block blogwoman.com");

  const proofRoute = fs.readFileSync(path.join(root, "app/api/recharges/[rechargeNo]/proof/route.ts"), "utf8");
  assert.ok(proofRoute.includes("containsActiveWebPayload(buffer)"), "recharge proof upload must scan for polyglot web payloads");
  assert.ok(proofRoute.includes("safeFileNameForMime(detectedMime)"), "recharge proof extension must derive from detected magic-bytes MIME");
  assert.ok(!proofRoute.includes("safeFileName(file.name)"), "recharge proof must never derive extension from untrusted file.name");

  const mediaService = fs.readFileSync(path.join(root, "lib/media/media-service.ts"), "utf8");
  assert.ok(mediaService.includes("containsActiveWebPayload(buffer)"), "admin media upload must scan for polyglot web payloads");

  const adminTicketsPage = fs.readFileSync(path.join(root, "app/admin/tickets/page.tsx"), "utf8");
  assert.ok(adminTicketsPage.includes("isSafeAdminTicketImageSrc"), "admin ticket UI must filter out external tracking image URLs");
  assert.ok(adminTicketsPage.includes('referrerPolicy="no-referrer"'), "admin ticket images must enforce no-referrer");
});
