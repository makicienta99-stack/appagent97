// SUPERSEDED by D-016/D-017: the console no longer uses a password gate or session cookie (Supabase Auth + super_admin + aal2).
// Kept as a generic reference for cookie/session hardening only; do not apply to the console.
// Example 01: console session cookie per the OWASP Session Management Cheat Sheet.
// scrypt password hash, signed (HMAC-SHA256) cookie, __Host- prefix, HttpOnly, Secure, SameSite=Strict, idle + absolute timeouts,
// 128-bit random session id, constant-time comparisons. Runnable: `node 01-console-session-cookie.mjs`
import crypto from 'node:crypto';

const NAME = '__Host-cc_console';
const IDLE_MS = 15 * 60_000, ABSOLUTE_MS = 8 * 3_600_000;
const b64u = (b) => Buffer.from(b).toString('base64url');
const sign = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');
const safeEqual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Store only a salted, slow hash: "scrypt:<salt hex>:<key hex>" in the env var CONSOLE_PASSWORD_HASH.
export function hashPassword(password, salt = crypto.randomBytes(16)) {
  return ['scrypt', salt.toString('hex'), crypto.scryptSync(password, salt, 64).toString('hex')].join(':');
}
export function checkPassword(given, stored) {
  const [algo, saltHex, keyHex] = String(stored).split(':');
  const expected = Buffer.from(keyHex ?? '', 'hex');
  if (algo !== 'scrypt' || expected.length !== 64) return false;          // fail closed on bad config
  return crypto.timingSafeEqual(crypto.scryptSync(String(given), Buffer.from(saltHex, 'hex'), 64), expected);
}

export function issueSession(secret, now = Date.now()) {
  const payload = b64u(JSON.stringify({ sid: crypto.randomBytes(16).toString('hex'), iat: now, last: now }));
  return `${NAME}=${payload}.${sign(secret, payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ABSOLUTE_MS / 1000}`;
}

export function readSession(secret, cookieHeader, now = Date.now()) {
  const raw = (cookieHeader ?? '').split(/;\s*/).find((c) => c.startsWith(NAME + '='))?.slice(NAME.length + 1);
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig || !safeEqual(sig, sign(secret, payload))) return null;   // fail closed
  let s; try { s = JSON.parse(Buffer.from(payload, 'base64url')); } catch { return null; }
  if (now - s.iat > ABSOLUTE_MS || now - s.last > IDLE_MS) return null;
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const secret = crypto.randomBytes(32);              // in production: Netlify env var CONSOLE_SESSION_SECRET
  const t0 = 1_700_000_000_000;
  const setCookie = issueSession(secret, t0);
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(setCookie.includes(attr), attr);
  assert.ok(setCookie.startsWith('__Host-') && !/Domain=/i.test(setCookie));
  const cookie = setCookie.split(';')[0];
  const s = readSession(secret, `other=1; ${cookie}`, t0 + 60_000);
  assert.ok(s && s.sid.length === 32, '128-bit session id');
  assert.equal(readSession(secret, cookie, t0 + IDLE_MS + 1), null, 'idle timeout');
  const tampered = cookie.replace(/\.(.)/, (m, c) => '.' + (c === 'A' ? 'B' : 'A'));
  assert.equal(readSession(secret, tampered, t0), null, 'tampered signature rejected');
  assert.equal(readSession(crypto.randomBytes(32), cookie, t0), null, 'wrong secret rejected');
  assert.notEqual(issueSession(secret, t0).split(';')[0], cookie, 'new id at every login');
  const stored = hashPassword('correct horse');
  assert.equal(checkPassword('correct horse', stored), true);
  assert.equal(checkPassword('correct', stored), false);
  assert.equal(checkPassword('correct horse', 'correct horse'), false, 'plaintext config is rejected');
  console.log('example 01: OWASP session cookie attributes, signing, timeouts — passed');
}
