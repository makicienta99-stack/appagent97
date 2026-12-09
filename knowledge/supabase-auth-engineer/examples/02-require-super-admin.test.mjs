// UNIT TEST WITH STUBBED HTTP. The real @supabase/supabase-js runs; only the network boundary (fetch) is a fake
// Supabase. This is NOT a live API test: it proves our branching (401/403/503), that the user's token and the
// publishable key are what is sent, that the secret key never appears, and (getClaims) that a real ES256 signature is checked.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { requireSuperAdmin } from './02-require-super-admin.mjs';

const URL_ = 'https://abc.supabase.co';
const KEY = 'sb_publishable_test';
const SECRET = 'sb_secret_DO_NOT_USE';
const b64u = (b) => Buffer.from(b).toString('base64url');

// --- fake tokens ---
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' };
function mint(sub, { exp = Math.floor(Date.now() / 1000) + 600, signWith = privateKey } = {}) {
  const head = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'k1' }));
  const body = b64u(JSON.stringify({ sub, role: 'authenticated', aud: 'authenticated', exp, iss: `${URL_}/auth/v1` }));
  const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key: signWith, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64u(sig)}`;
}
const ADMIN = 'aaaaaaaa-0000-0000-0000-000000000001';
const PLAIN = 'bbbbbbbb-0000-0000-0000-000000000002';
const NOPROFILE = 'cccccccc-0000-0000-0000-000000000003';
const roles = { [ADMIN]: 'super_admin', [PLAIN]: 'user' };   // what the DB holds
const tAdmin = mint(ADMIN), tPlain = mint(PLAIN), tNoProfile = mint(NOPROFILE);

// --- fake Supabase network ---
let calls, authFail, dbDown;
const fakeFetch = async (input, init = {}) => {
  const u = new globalThis.URL(typeof input === 'string' ? input : input.url ?? String(input));
  const h = new Headers(init.headers ?? (typeof input === 'object' ? input.headers : {}));
  calls.push({ path: u.pathname + u.search, apikey: h.get('apikey'), authorization: h.get('authorization') });
  assert.ok(!JSON.stringify(calls).includes('sb_secret'), 'secret key must never be sent');
  if (u.pathname === '/auth/v1/user') {
    if (authFail) return Response.json({ msg: 'invalid JWT' }, { status: 401 });
    const sub = JSON.parse(Buffer.from(h.get('authorization').split('.')[1], 'base64url')).sub;
    return Response.json({ id: sub, aud: 'authenticated', role: 'authenticated', email: 'x@example.com' });
  }
  if (u.pathname === '/auth/v1/.well-known/jwks.json') return Response.json({ keys: [jwk] });
  if (u.pathname === '/rest/v1/profiles') {
    if (dbDown) return new Response('boom', { status: 500 });
    // emulate RLS: the user's own token only ever sees its own row
    const sub = JSON.parse(Buffer.from(h.get('authorization').split('.')[1], 'base64url')).sub;
    const wanted = u.searchParams.get('id')?.replace('eq.', '');
    const rows = sub === wanted && roles[sub] ? [{ role: roles[sub] }] : [];
    return Response.json(rows);
  }
  return new Response('unexpected ' + u.pathname, { status: 500 });
};
const req = (token) => new Request('https://x/api/agent-chat', { headers: token ? { authorization: `Bearer ${token}` } : {} });
const run = (token, extra = {}) => { calls = []; authFail = false; dbDown = false; return requireSuperAdmin(req(token), { url: URL_, key: KEY, fetch: fakeFetch, ...extra }); };
let n = 0; const ok = (m) => { n++; };

for (const verify of ['getUser', 'getClaims']) {
  // no / malformed header -> 401, no network at all
  let r = await run(null, { verify }); assert.equal(r.ok, false); assert.equal(r.response.status, 401); assert.equal(calls.length, 0); ok();
  r = await run('not-a-jwt', { verify }); assert.equal(r.response.status, 401); assert.equal(calls.length, 0); ok();

  // super_admin -> ok; user's token + publishable key used on the profile read
  r = await run(tAdmin, { verify }); assert.equal(r.ok, true); assert.equal(r.userId, ADMIN); ok();
  const prof = calls.find((c) => c.path.startsWith('/rest/v1/profiles'));
  assert.equal(prof.authorization, `Bearer ${tAdmin}`); assert.equal(prof.apikey, KEY);
  assert.match(prof.path, /select=role/); assert.match(prof.path, new RegExp(`id=eq\\.${ADMIN}`)); ok();

  // valid user without the role -> 403; valid user with no profile row -> 403
  r = await run(tPlain, { verify }); assert.equal(r.response.status, 403); ok();
  r = await run(tNoProfile, { verify }); assert.equal(r.response.status, 403); ok();

  // database error -> 503 with no upstream detail
  dbDown = false; calls = []; authFail = false;
  const down = (async () => { dbDown = true; return requireSuperAdmin(req(tAdmin), { url: URL_, key: KEY, fetch: fakeFetch, verify }); })();
  r = await down; assert.equal(r.response.status, 503); assert.ok(!(await r.response.text()).includes('boom')); ok();
}

// getUser: the Auth server rejects the token -> 401
authFail = true; calls = [];
let r = await requireSuperAdmin(req(tAdmin), { url: URL_, key: KEY, fetch: fakeFetch }); assert.equal(r.response.status, 401); ok();

// getClaims: expired token -> 401; token signed by a different key -> 401
r = await run(mint(ADMIN, { exp: Math.floor(Date.now() / 1000) - 60 }), { verify: 'getClaims' }); assert.equal(r.response.status, 401); ok();
const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
r = await run(mint(ADMIN, { signWith: other }), { verify: 'getClaims' }); assert.equal(r.response.status, 401); ok();
assert.ok(!calls.some((c) => c.path.startsWith('/rest/v1/')), 'no profile read after a bad signature'); ok();

console.log(`example 02: requireSuperAdmin unit test (stubbed HTTP, real supabase-js) - ${n} checks passed`);
