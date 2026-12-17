import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DISPOSABLE_EMAIL_BLOCK_CODE,
  DISPOSABLE_EMAIL_BLOCK_MESSAGE,
  isDisposableEmail,
  parseBlockedEmailDomainsSetting,
  validateRegistrationEmail,
} from "../../lib/auth/disposable-email-policy.ts";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("blocks observed abuse domain euploading.com, subdomains, and mainstream disposable providers", () => {
  const blockedSamples = [
    "jli9eduyd0ak@euploading.com",
    "  TEST@EUPLOADING.COM  ",
    "abc@sub.euploading.com",
    "foo@euploading.net",
    "bot@mailinator.com",
    "bot@sub.mailinator.com",
    "bot@guerrillamail.com",
    "bot@10minutemail.com",
    "bot@yopmail.com",
    "bot@temp-mail.org",
    "bot@linshi-email.com",
    "bot@1secmail.com",
    "bot@fviainboxes.com",
    "bot@my-temp-mail.xyz",
    "guest_123@guest.jianlian.shop",
  ];

  for (const email of blockedSamples) {
    assert.equal(isDisposableEmail(email), true, `expected ${email} to be blocked`);
    const verdict = validateRegistrationEmail(email);
    assert.equal(verdict.allowed, false, `expected validateRegistrationEmail(${email}) to reject`);
    if (!verdict.allowed) {
      assert.equal(verdict.code, DISPOSABLE_EMAIL_BLOCK_CODE);
      assert.equal(verdict.message, DISPOSABLE_EMAIL_BLOCK_MESSAGE);
    }
  }
});

test("allows legitimate mainstream and corporate email providers without false positives", () => {
  const allowedSamples = [
    "3490228662@qq.com",
    "xuanyingziming@gmail.com",
    "zc3490228662@163.com",
    "1033685022@proton.me",
    "buyer@outlook.com",
    "buyer@hotmail.com",
    "buyer@icloud.com",
    "buyer@foxmail.com",
    "buyer@126.com",
    "buyer@yeah.net",
    "ops@jianlian.shop",
    "alice@company-corp.io",
  ];

  for (const email of allowedSamples) {
    assert.equal(isDisposableEmail(email), false, `expected ${email} to be allowed`);
    assert.equal(validateRegistrationEmail(email).allowed, true);
  }
});

test("supports dynamic site_settings blocked_email_domains extensions", () => {
  assert.deepEqual(parseBlockedEmailDomainsSetting(["custom-temp.xyz", "bad.io"]), ["custom-temp.xyz", "bad.io"]);
  assert.deepEqual(parseBlockedEmailDomainsSetting("custom-temp.xyz, bad.io\nanother.cc"), [
    "custom-temp.xyz",
    "bad.io",
    "another.cc",
  ]);
  assert.deepEqual(parseBlockedEmailDomainsSetting({ domains: ["foo.bar"] }), ["foo.bar"]);

  assert.equal(isDisposableEmail("user@brand-new-temp.xyz"), false);
  assert.equal(isDisposableEmail("user@brand-new-temp.xyz", ["brand-new-temp.xyz"]), true);
  assert.equal(isDisposableEmail("user@sub.brand-new-temp.xyz", ["brand-new-temp.xyz"]), true);
});

test("registration UI popup and all server email-code endpoints enforce disposable email blocking before sending OTP", () => {
  const authScreen = read("components/auth/AuthScreen.tsx");
  assert.match(authScreen, /validateRegistrationEmail\(normalizedEmail\)/);
  assert.match(authScreen, /fetch\("\/api\/auth\/check-email"/);
  assert.match(authScreen, /openBlockedEmailPopup/);
  assert.match(authScreen, /此邮箱不可用/);
  assert.doesNotMatch(authScreen, /更换常用邮箱/);

  // Ensure handleSendRegisterOtp runs local disposable check BEFORE calling /api/auth/register/send-code
  const sendOtpIdx = authScreen.indexOf("const handleSendRegisterOtp");
  const checkIdx = authScreen.indexOf("validateRegistrationEmail(normalizedEmail)", sendOtpIdx);
  const sendApiIdx = authScreen.indexOf("/api/auth/register/send-code", sendOtpIdx);
  assert.ok(sendOtpIdx > 0 && checkIdx > sendOtpIdx && sendApiIdx > checkIdx);

  const checkEmailRoute = read("app/api/auth/check-email/route.ts");
  assert.match(checkEmailRoute, /validateRegistrationEmailServer/);
  assert.match(checkEmailRoute, /checkRateLimit/);

  const resendRoute = read("app/api/auth/resend-verification/route.ts");
  assert.match(resendRoute, /validateRegistrationEmailServer/);

  const sendCodeRoute = read("app/api/account/security/send-code/route.ts");
  assert.match(sendCodeRoute, /validateRegistrationEmailServer/);

  const registerSendRoute = read("app/api/auth/register/send-code/route.ts");
  assert.match(registerSendRoute, /validateRegistrationEmailServer/);

  const registerCompleteRoute = read("app/api/auth/register/complete/route.ts");
  assert.match(registerCompleteRoute, /validateRegistrationEmailServer/);

  const changeEmailRoute = read("app/api/account/security/change-email/route.ts");
  assert.match(changeEmailRoute, /validateRegistrationEmailServer/);
});
