import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadPureTypeScript } from '../helpers/load-pure-typescript.mjs';

const { encodePendingSignup, decodePendingSignup } = loadPureTypeScript(new URL('../../lib/auth/pending-signup.ts', import.meta.url));
const now = 1800000000000;
const progress = { email: 'fixture@example.invalid', userId: '11111111-1111-4111-8111-111111111111', invite: '' };

test('refresh restores only pending identity; storage contains no login credential', () => {
  const stored = encodePendingSignup(progress, now);
  assert.deepEqual(Object.keys(JSON.parse(stored)).sort(), ['email', 'invite', 'savedAt', 'userId']);
  assert.deepEqual(decodePendingSignup(stored, now + 1), progress);
  assert.equal(/password|token|session|otp/i.test(stored), false);
});

test('rejects corrupted, expired, future and unexpected credential-bearing progress', () => {
  for (const value of [null, '{', 'null', '[]', 'x'.repeat(1025)]) assert.equal(decodePendingSignup(value, now), null);
  for (const patch of [{ savedAt: now - 3600001 }, { savedAt: now + 1 }, { userId: 'other' },
    { email: 'invalid' }, { invite: 'invalid' }, { password: 'SYNTHETIC-ONLY' }, { token: 'SYNTHETIC-ONLY' }]) {
    assert.equal(decodePendingSignup(JSON.stringify({ ...progress, savedAt: now, ...patch }), now), null);
  }
});

test('registration uses direct Resend OTP endpoints and login blocks guest accounts without blocking legacy passwords', () => {
  const source = readFileSync(new URL('../../components/auth/AuthScreen.tsx', import.meta.url), 'utf8');
  assert.match(source, /\/api\/auth\/register\/send-code/);
  assert.match(source, /\/api\/auth\/register\/complete/);
  assert.doesNotMatch(source, /supabase\.auth\.signUp\(/);
  assert.match(source, /inviteWarning/);
  assert.match(source, /isGuestAuthUser\(signInData\.user\)/);
  assert.match(source, /@guest\.jianlian\.shop/);
});

const { validateAuthPassword, getSafeAuthErrorMessage, isSamePasswordAuthError } = loadPureTypeScript(
  new URL('../../lib/auth/password-policy.ts', import.meta.url),
);

test('password policy enforces 8..72 byte bounds and distinguishes same_password from strength errors', () => {
  assert.notEqual(validateAuthPassword('1234567'), '');
  assert.equal(validateAuthPassword('12345678'), '');
  assert.equal(validateAuthPassword('a'.repeat(72)), '');
  assert.match(validateAuthPassword('a'.repeat(73)), /72/);
  assert.match(validateAuthPassword('密'.repeat(25)), /72/);
  assert.equal(isSamePasswordAuthError({ code: 'same_password', message: 'New password should be different from the old password.' }), true);
  assert.match(
    getSafeAuthErrorMessage({ message: 'New password should be different from the old password.' }, 'fallback'),
    /不能与当前密码相同/,
  );
  assert.match(
    getSafeAuthErrorMessage({ message: 'Password cannot be longer than 72 characters' }, 'fallback'),
    /72/,
  );
});
