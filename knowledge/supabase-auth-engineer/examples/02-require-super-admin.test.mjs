// UNIT TEST WITH STUBBED HTTP. The real @supabase/supabase-js runs; only the network boundary (fetch) is a fake
// Supabase. This is NOT a live API test: it proves our branching (401/403/503), that the user's token and the
// publishable key are what is sent, that the secret key never appears, and (getClaims) that a real ES256 signature is checked.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { requireSuperAdmin } from './02-require-super-admin.mjs';

const URL_ = 'https://abc.supabase.co';
const KEY = 'sb_publishable_test';
const b64u = (b) => Buffer.from(b).toString('base64url');

// --- fake tokens ---
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' };
function mint(sub, { exp = Math.floor(Date.now() / 1000) + 600, signWith = privateKey, aal = 'aal2', aud = 'authenticated', role = 'authenticated', iss = `${URL_}/auth/v1` } = {}) {
  const head = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'k1' }));
  const body = b64u(JSON.stringify({ sub, role, aud, exp, iss, aal, session_id: 'sess-1' }));
  const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key: signWith, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64u(sig)}`;
}
const ADMIN = 'aaaaaaaa-0000-0000-0000-000000000001';
const PLAIN = 'bbbbbbbb-0000-0000-0000-000000000002';
const NOPROFILE = 'cccccccc-0000-0000-0000-000000000003';
const roles = { [ADMIN]: 'super_admin', [PLAIN]: 'customer' };   // what the DB holds
const tAdmin = mint(ADMIN), tPlain = mint(PLAIN), tNoProfile = mint(NOPROFILE);

// --- fake Supabase network ---
let calls, authFail, authDown, jwksDown, jwksThrows, dbDown;
const fakeFetch = async (input, init = {}) => {
  const u = new globalThis.URL(typeof input === 'string' ? input : input.url ?? String(input));
  const h = new Headers(init.headers ?? (typeof input === 'object' ? input.headers : {}));
  calls.push({ path: u.pathname + u.search, apikey: h.get('apikey'), authorization: h.get('authorization') });
  assert.ok(!JSON.stringify(calls).includes(['sb', 'secret'].join('_')), 'secret key must never be sent');  // prefix built at runtime
  if (u.pathname === '/auth/v1/user') {
    if (authDown) return new Response('upstream boom', { status: 503 });
    if (authFail) return Response.json({ msg: 'invalid JWT' }, { status: 401 });
    const sub = JSON.parse(Buffer.from(h.get('authorization').split('.')[1], 'base64url')).sub;
    return Response.json({ id: sub, aud: 'authenticated', role: 'authenticated', email: 'x@example.com' });
  }
  if (u.pathname === '/auth/v1/.well-known/jwks.json') {
    if (jwksThrows) throw new TypeError('fetch failed');
    if (jwksDown) return new Response('boom', { status: 500 });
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
const run = (token, extra = {}) => { calls = []; authFail = authDown = jwksDown = jwksThrows = dbDown = false; return requireSuperAdmin(req(token), { url: URL_, key: KEY, fetch: fakeFetch, ...extra }); };
let n = 0; const ok = () => { n++; };
const body = async (r) => (await r.response.json()).error;

// no / malformed header -> 401, no network at all
let r = await run(null); assert.equal(r.ok, false); assert.equal(r.response.status, 401); assert.equal(calls.length, 0); ok();
r = await run('not-a-jwt'); assert.equal(r.response.status, 401); assert.equal(calls.length, 0); ok();

// super_admin + aal2 -> ok; user's token + publishable key used on the profile read
r = await run(tAdmin); assert.equal(r.ok, true); assert.equal(r.userId, ADMIN); assert.equal(r.sessionId, 'sess-1'); ok();
const prof = calls.find((c) => c.path.startsWith('/rest/v1/profiles'));
assert.equal(prof.authorization, `Bearer ${tAdmin}`); assert.equal(prof.apikey, KEY);
assert.match(prof.path, /select=role/); assert.match(prof.path, new RegExp(`id=eq\\.${ADMIN}`));
assert.ok(calls.some((c) => c.path === '/auth/v1/user'), 'getUser (session check) must run'); ok();

// F19: aal1 super_admin -> 403 mfa_required
r = await run(mint(ADMIN, { aal: 'aal1' })); assert.equal(r.response.status, 403); assert.equal(await body(r), 'mfa_required'); ok();
// aal1 plain user -> 403 without revealing MFA state
r = await run(mint(PLAIN, { aal: 'aal1' })); assert.equal(r.response.status, 403); assert.equal(await body(r), 'Not allowed'); ok();
// aal2 but plain user / no profile -> 403
r = await run(tPlain); assert.equal(r.response.status, 403); ok();
r = await run(tNoProfile); assert.equal(r.response.status, 403); ok();

// F19: getClaims valid but getUser fails (signed out / deleted) -> 401
calls = []; authFail = false; dbDown = false;
authFail = true; r = await requireSuperAdmin(req(tAdmin), { url: URL_, key: KEY, fetch: fakeFetch }); assert.equal(r.response.status, 401); ok();

// F24: wrong aud / role claim / issuer -> 401 (and no profile read)
for (const bad of [{ aud: 'other' }, { role: 'anon' }, { iss: 'https://evil.supabase.co/auth/v1' }]) {
  r = await run(mint(ADMIN, bad)); assert.equal(r.response.status, 401); assert.ok(!calls.some((c) => c.path.startsWith('/rest/v1/'))); ok();
}

// expired -> 401; signed by a different key -> 401, no profile read
r = await run(mint(ADMIN, { exp: Math.floor(Date.now() / 1000) - 60 })); assert.equal(r.response.status, 401); ok();
const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
r = await run(mint(ADMIN, { signWith: other })); assert.equal(r.response.status, 401);
assert.ok(!calls.some((c) => c.path.startsWith('/rest/v1/')), 'no profile read after a bad signature'); ok();

// F23: outages -> 503 with no upstream detail (never 401)
// supabase-js keeps a module-level JWKS cache per project URL, so each JWKS-outage case uses its own project URL.
let pn = 0;
const outage = async (label, set) => {
  calls = []; authFail = authDown = jwksDown = jwksThrows = dbDown = false; set();
  const u = `https://outage${pn++}.supabase.co`;
  const x = await requireSuperAdmin(req(mint(ADMIN, { iss: `${u}/auth/v1` })), { url: u, key: KEY, fetch: fakeFetch });
  assert.equal(x.response.status, 503, label); const t = await x.response.text();
  assert.ok(!/boom|fetch failed/.test(t), label + ' leaks detail'); ok();
};
await outage('jwks 500', () => { jwksDown = true; });
await outage('jwks network error', () => { jwksThrows = true; });
await outage('auth /user 503', () => { authDown = true; });
await outage('database 500', () => { dbDown = true; });

console.log(`example 02: requireSuperAdmin unit test (stubbed HTTP, real supabase-js) - ${n} checks passed`);
