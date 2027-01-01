import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();

test("register/complete stamps immutable app_metadata.signup_source = server_verified", () => {
  const source = fs.readFileSync(
    path.join(rootDir, "app/api/auth/register/complete/route.ts"),
    "utf8",
  );
  assert.match(source, /app_metadata:\s*\{[\s\S]*?signup_source:\s*"server_verified"/);
});

test("guest-session stamps immutable app_metadata.signup_source = server_guest alongside is_guest", () => {
  const source = fs.readFileSync(
    path.join(rootDir, "app/api/auth/guest-session/route.ts"),
    "utf8",
  );
  assert.match(
    source,
    /app_metadata:\s*\{[\s\S]*?is_guest:\s*true[\s\S]*?signup_source:\s*"server_guest"/,
  );
});

test("Google OAuth routes remain wired to NEXT_PUBLIC_GOOGLE_AUTH_ENABLED and AUTH_OAUTH_INTENT_SECRET", () => {
  const googleStart = fs.readFileSync(
    path.join(rootDir, "app/api/auth/google/route.ts"),
    "utf8",
  );
  const callback = fs.readFileSync(
    path.join(rootDir, "app/auth/callback/route.ts"),
    "utf8",
  );
  const button = fs.readFileSync(
    path.join(rootDir, "components/auth/AlternateLoginMethods.tsx"),
    "utf8",
  );
  assert.match(googleStart, /NEXT_PUBLIC_GOOGLE_AUTH_ENABLED/);
  assert.match(googleStart, /AUTH_OAUTH_INTENT_SECRET/);
  assert.match(googleStart, /getRequestSiteOrigin\(request\)/);
  assert.doesNotMatch(googleStart, /new URL\(request\.url\)\.origin/);
  assert.match(googleStart, /getSafeInternalRedirect\(typeof body\.next === "string" \? body\.next : null, "\/"\)/);
  assert.match(callback, /AUTH_OAUTH_INTENT_SECRET/);
  assert.match(callback, /provider === "google"/);
  assert.match(callback, /"google_failed"/);
  assert.match(callback, /"google_cancelled"/);
  assert.match(callback, /requestUrl\.searchParams\.get\("returnTo"\),\s*"\/"/);
  assert.match(button, /NEXT_PUBLIC_GOOGLE_AUTH_ENABLED/);
  assert.match(button, /GoogleMark/);
  assert.match(button, /serverError/);
  assert.match(button, /或使用快捷登录/);
  assert.match(button, /onError\?: \(message: string\) => void/);

  const authScreen = fs.readFileSync(
    path.join(rootDir, "components/auth/AuthScreen.tsx"),
    "utf8",
  );
  assert.doesNotMatch(authScreen, /欢迎回来/);
  assert.doesNotMatch(authScreen, /创建新账号/);
  assert.match(authScreen, /data-testid="auth-top-alert"/);
  assert.match(authScreen, /reason === "google_failed"/);
  assert.match(authScreen, /redirectTo=\{postLoginTarget\}/);
});

test("Before User Created Auth Hook migration enforces strict ACL, search_path, allowlist, and 403 reject", () => {
  const sql = fs.readFileSync(
    path.join(
      rootDir,
      "supabase/migrations/20270101201500_before_user_created_signup_guard_hook.sql",
    ),
    "utf8",
  );
  assert.match(sql, /create or replace function public\.hook_before_user_created_guard\(event jsonb\)/i);
  assert.match(sql, /set search_path = ''/i);
  assert.match(sql, /'server_verified'/);
  assert.match(sql, /'server_guest'/);
  assert.match(sql, /v_provider\s*=\s*'google'/i);
  assert.match(sql, /\(v_providers \? 'google'\)/i);
  assert.match(sql, /'http_code',\s*403/i);
  assert.match(sql, /grant usage on schema public to supabase_auth_admin;/i);
  assert.match(
    sql,
    /grant execute on function public\.hook_before_user_created_guard\(jsonb\) to supabase_auth_admin;/i,
  );
  assert.match(
    sql,
    /revoke execute on function public\.hook_before_user_created_guard\(jsonb\) from authenticated, anon, public;/i,
  );
  assert.doesNotMatch(sql, /security definer/i);
});
