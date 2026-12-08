// Example 02: console-login Function — modern syntax, code-defined rate limit (one of the 2 Free-plan
// rules), env via Netlify.env, method check, cookie via context.cookies, generic errors.
// Runnable: `node 02-rate-limited-login.mjs` (Netlify globals mocked; the platform enforces rateLimit).
import crypto from 'node:crypto';

export const config = {
  path: '/api/console/login',
  method: ['POST'],
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] },   // 5 tries/min/IP
};

const handler = async (req, context) => {
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: 'Bad request' }, { status: 400 }); }
  // CONSOLE_PASSWORD_HASH = "scrypt:<salt hex>:<64-byte key hex>" (slow, salted hash; never the password itself)
  const [algo, saltHex, keyHex] = (Netlify.env.get('CONSOLE_PASSWORD_HASH') ?? '').split(':');
  const expected = Buffer.from(keyHex ?? '', 'hex');
  const given = algo === 'scrypt' && expected.length === 64 ? crypto.scryptSync(String(body.password ?? ''), Buffer.from(saltHex, 'hex'), 64) : null;
  if (!given || !crypto.timingSafeEqual(given, expected)) {
    return Response.json({ error: 'Wrong password' }, { status: 401 });  // same message for every failure
  }
  const sid = crypto.randomBytes(16).toString('hex');
  context.cookies.set({ name: '__Host-cc_console', value: sid, path: '/', httpOnly: true, secure: true, sameSite: 'Strict', expires: new Date(Date.now() + 8 * 3600e3) });
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
};
export default handler;

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const cfg = config;
  const salt = crypto.randomBytes(16);
  const hash = ['scrypt', salt.toString('hex'), crypto.scryptSync('s3cret-pass', salt, 64).toString('hex')].join(':');
  globalThis.Netlify = { env: { get: (k) => ({ CONSOLE_PASSWORD_HASH: hash })[k] } };
  const jar = [];
  const ctx = { cookies: { set: (c) => jar.push(c) } };
  const post = (b) => new Request('https://x/api/console/login', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) });
  assert.equal((await handler(post('not json'), ctx)).status, 400);
  assert.equal((await handler(post({ password: 'nope' }), ctx)).status, 401);
  assert.equal(jar.length, 0);
  const ok = await handler(post({ password: 's3cret-pass' }), ctx);
  assert.equal(ok.status, 200);
  assert.deepEqual([jar[0].httpOnly, jar[0].secure, jar[0].sameSite, jar[0].name.startsWith('__Host-')], [true, true, 'Strict', true]);
  assert.ok(cfg.rateLimit.windowSize <= 180 && cfg.rateLimit.aggregateBy.includes('ip'));
  console.log('example 02: login function, rate-limit config, secure cookie — passed');
}
