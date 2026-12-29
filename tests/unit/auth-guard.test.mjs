// Adopted from Alma's requireUser/http.mts unit test (STUBBED HTTP, not a live test): the real @supabase/supabase-js runs with real
// ES256 signatures and a fake JWKS; only fetch is replaced. Complements guard.test.mjs. One vitest case wraps the sequential checks.
import { describe, it, expect } from 'vitest';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { requireUser } from '../../netlify/functions/_lib/auth.mts';
import { json, notEnabled, readJson, NO_STORE } from '../../netlify/functions/_lib/http.mts';

const URL_ = 'https://abc.supabase.co';
const KEY = 'sb_publishable_test';
const SITE = 'https://cleanconnect.example';
const ctx = { site: { url: SITE } };
const b64u = (b) => Buffer.from(b).toString('base64url');
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' };
function mint(sub, { exp = Math.floor(Date.now() / 1000) + 600, signWith = privateKey, aal = 'aal1', aud = 'authenticated', role = 'authenticated', iss = `${URL_}/auth/v1` } = {}) {
  const head = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'k1' }));
  const body = b64u(JSON.stringify({ sub, role, aud, exp, iss, aal, session_id: 'sess-1' }));
  const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key: signWith, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64u(sig)}`;
}
const ID = { cust: 'aaaaaaaa-0000-0000-0000-000000000001', cleaner: 'aaaaaaaa-0000-0000-0000-000000000002', admin: 'aaaaaaaa-0000-0000-0000-000000000003',
  sa: 'aaaaaaaa-0000-0000-0000-000000000004', none: 'aaaaaaaa-0000-0000-0000-000000000005', weird: 'aaaaaaaa-0000-0000-0000-000000000006' };
const roles = { [ID.cust]: 'customer', [ID.cleaner]: 'cleaner', [ID.admin]: 'admin', [ID.sa]: 'super_admin', [ID.weird]: 'root' };

let calls, authFail, authDown, jwksDown, jwksThrows, dbDown;
const fakeFetch = async (input, init = {}) => {
  const u = new globalThis.URL(typeof input === 'string' ? input : input.url ?? String(input));
  const h = new Headers(init.headers ?? (typeof input === 'object' ? input.headers : {}));
  calls.push({ path: u.pathname + u.search, apikey: h.get('apikey'), authorization: h.get('authorization') });
  assert.ok(!JSON.stringify(calls).includes(['sb', 'secret'].join('_')), 'secret key must never be sent');
  if (u.pathname === '/auth/v1/user') {
    if (authDown) return new Response('upstream boom', { status: 503 });
    if (authFail) return Response.json({ msg: 'invalid JWT' }, { status: 401 });
    const sub = JSON.parse(Buffer.from(h.get('authorization').split('.')[1], 'base64url')).sub;
    return Response.json({ id: sub, aud: 'authenticated', role: 'authenticated', email: 'x@example.com' });
  }
  if (u.pathname === '/auth/v1/.well-known/jwks.json') {
    if (jwksThrows) throw new TypeError('fetch failed');
    if (jwksDown) return new Response('boom', { status: 500 });
    return Response.json({ keys: [jwk] });
  }
  if (u.pathname === '/rest/v1/profiles') {
    if (dbDown) return new Response('boom', { status: 500 });
    const sub = JSON.parse(Buffer.from(h.get('authorization').split('.')[1], 'base64url')).sub;
    const wanted = u.searchParams.get('id')?.replace('eq.', '');
    return Response.json(sub === wanted && roles[sub] ? [{ role: roles[sub] }] : []);   // emulates RLS: own row only
  }
  return new Response('unexpected ' + u.pathname, { status: 500 });
};
const req = (token, { method = 'GET', origin } = {}) => new Request(`${SITE}/api/x`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}) } });
const run = (token, opts = {}, r = {}) => { calls = []; authFail = authDown = jwksDown = jwksThrows = dbDown = false; return requireUser(req(token, r), ctx, { deps: { url: URL_, key: KEY, fetch: fakeFetch }, ...opts }); };
const err = async (r) => (await r.response.json()).error;
let n = 0; const ok = () => { n++; };
console.warn = () => {};   // silence the deny log lines

describe('requireUser + http.mts (stubbed HTTP, real supabase-js, real JWT signatures)', () => {
  it('passes every decision-table and http helper check', async () => {
  // no / malformed header -> 401, no network at all
  let r = await run(null); assert.equal(r.ok, false); assert.equal(r.response.status, 401); assert.equal(await err(r), 'sign_in_required'); assert.equal(calls.length, 0); ok();
  r = await run('not-a-jwt'); assert.equal(r.response.status, 401); assert.equal(calls.length, 0); ok();
  // every response is no-store
  assert.equal(r.response.headers.get('cache-control'), 'private, no-store'); ok();

  // valid roles pass; user's token and the publishable key are what is sent
  for (const [who, role] of [['cust', 'customer'], ['cleaner', 'cleaner'], ['admin', 'admin']]) {
    const t = mint(ID[who]); r = await run(t);
    assert.equal(r.ok, true, who); assert.equal(r.role, role); assert.equal(r.userId, ID[who]); assert.equal(r.sessionId, 'sess-1'); assert.equal(r.aal, 'aal1'); assert.ok(r.db); ok();
    const prof = calls.find((c) => c.path.startsWith('/rest/v1/profiles'));
    assert.equal(prof.authorization, `Bearer ${t}`); assert.equal(prof.apikey, KEY); assert.match(prof.path, /select=role/); assert.match(prof.path, new RegExp(`id=eq\\.${ID[who]}`));
    assert.ok(calls.some((c) => c.path === '/auth/v1/user'), 'getUser (session check) must run'); ok();
  }
  // the returned db client sends the caller's token too
  { const t = mint(ID.cust); r = await run(t); calls.length = 0; await r.db.from('profiles').select('role'); assert.equal(calls[0].authorization, `Bearer ${t}`); assert.equal(calls[0].apikey, KEY); ok(); }

  // super_admin is never accepted on the customer site, even aal2, even if listed in roles
  r = await run(mint(ID.sa, { aal: 'aal2' })); assert.equal(r.ok, false); assert.equal(r.response.status, 403); assert.equal(await err(r), 'not_allowed'); ok();
  r = await run(mint(ID.sa, { aal: 'aal2' }), { roles: ['super_admin', 'admin'], aal2: true }); assert.equal(r.response.status, 403); assert.equal(await err(r), 'not_allowed'); ok();
  // no profile row / unknown role -> 403
  r = await run(mint(ID.none)); assert.equal(r.response.status, 403); ok();
  r = await run(mint(ID.weird)); assert.equal(r.response.status, 403); ok();
  // role list narrowing: customer on a cleaner-only endpoint -> 403; cleaner passes
  r = await run(mint(ID.cust), { roles: ['cleaner'] }); assert.equal(r.response.status, 403); assert.equal(await err(r), 'not_allowed'); ok();
  r = await run(mint(ID.cleaner), { roles: ['cleaner'] }); assert.equal(r.ok, true); ok();
  r = await run(mint(ID.admin), { roles: ['customer'] }); assert.equal(r.response.status, 403); ok();

  // aal2 option
  r = await run(mint(ID.admin, { aal: 'aal1' }), { roles: ['admin'], aal2: true }); assert.equal(r.response.status, 403); assert.equal(await err(r), 'mfa_required'); ok();
  r = await run(mint(ID.admin, { aal: 'aal2' }), { roles: ['admin'], aal2: true }); assert.equal(r.ok, true); assert.equal(r.aal, 'aal2'); ok();
  r = await run(mint(ID.cust, { aal: 'aal1' }), { roles: ['admin'], aal2: true }); assert.equal(r.response.status, 403); assert.equal(await err(r), 'not_allowed'); ok(); // no MFA hint for non-members

  // state-changing: Origin must match
  r = await run(mint(ID.cust), { stateChanging: true }, { method: 'POST', origin: 'https://evil.example' }); assert.equal(r.response.status, 403); assert.equal(await err(r), 'not_allowed'); assert.equal(calls.length, 0); ok();
  r = await run(mint(ID.cust), { stateChanging: true }, { method: 'POST' }); assert.equal(r.response.status, 403); ok();      // no Origin header
  r = await run(mint(ID.cust), { stateChanging: true }, { method: 'POST', origin: SITE }); assert.equal(r.ok, true); ok();
  r = await run(mint(ID.cust), {}, { method: 'GET', origin: 'https://evil.example' }); assert.equal(r.ok, true); ok();    // GET is not state-changing
  r = await requireUser(req(mint(ID.cust), { method: 'POST', origin: SITE }), {}, { stateChanging: true, deps: { url: URL_, key: KEY, fetch: fakeFetch } }); assert.equal(r.response.status, 403); ok(); // unknown site url fails closed
  // foreign origin and no token: 403 first (cheap check), still never reaches the network
  r = await run(null, { stateChanging: true }, { method: 'POST', origin: 'https://evil.example' }); assert.equal(r.response.status, 403); ok();

  // getClaims valid but getUser fails (signed out / deleted) -> 401
  calls = []; authFail = true; authDown = jwksDown = jwksThrows = dbDown = false;
  r = await requireUser(req(mint(ID.cust)), ctx, { deps: { url: URL_, key: KEY, fetch: fakeFetch } }); assert.equal(r.response.status, 401); ok();

  // wrong aud / role claim / issuer -> 401 and no profile read
  for (const bad of [{ aud: 'other' }, { role: 'anon' }, { iss: 'https://evil.supabase.co/auth/v1' }]) {
    r = await run(mint(ID.cust, bad)); assert.equal(r.response.status, 401); assert.ok(!calls.some((c) => c.path.startsWith('/rest/v1/'))); ok();
  }
  // expired -> 401; other key -> 401 with no profile read
  r = await run(mint(ID.cust, { exp: Math.floor(Date.now() / 1000) - 60 })); assert.equal(r.response.status, 401); ok();
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  r = await run(mint(ID.cust, { signWith: other })); assert.equal(r.response.status, 401); assert.ok(!calls.some((c) => c.path.startsWith('/rest/v1/'))); ok();

  // outages -> 503, no upstream detail (a fresh project URL each: supabase-js caches the JWKS per URL)
  let pn = 0;
  const outage = async (label, set) => {
    calls = []; authFail = authDown = jwksDown = jwksThrows = dbDown = false; set();
    const u = `https://outage${pn++}.supabase.co`;
    const x = await requireUser(req(mint(ID.cust, { iss: `${u}/auth/v1` })), ctx, { deps: { url: u, key: KEY, fetch: fakeFetch } });
    assert.equal(x.response.status, 503, label); const t = await x.response.text();
    assert.equal(JSON.parse(t).error, 'unavailable'); assert.ok(!/boom|fetch failed/.test(t), label + ' leaks detail'); ok();
  };
  await outage('jwks 500', () => { jwksDown = true; });
  await outage('jwks network error', () => { jwksThrows = true; });
  await outage('auth /user 503', () => { authDown = true; });
  await outage('database 500', () => { dbDown = true; });
  // missing config -> 503 (never a pass)
  r = await requireUser(req(mint(ID.cust)), ctx, { deps: { fetch: fakeFetch } }); assert.equal(r.response.status, 503); ok();

  // ---- http.mts ----
  assert.equal(NO_STORE['Cache-Control'], 'private, no-store'); ok();
  let j = json(418, { a: 1 }); assert.equal(j.status, 418); assert.equal(j.headers.get('cache-control'), 'private, no-store'); assert.deepEqual(await j.json(), { a: 1 }); ok();
  j = notEnabled('payments_not_enabled'); assert.equal(j.status, 501); assert.deepEqual(await j.json(), { error: 'payments_not_enabled' }); assert.equal(j.headers.get('cache-control'), 'private, no-store'); ok();
  const post = (body, headers = {}) => new Request(`${SITE}/x`, { method: 'POST', body, headers });
  let rj = await readJson(post('{"planId":"plus"}'), 4096); assert.equal(rj.ok, true); assert.deepEqual(rj.data, { planId: 'plus' }); ok();
  rj = await readJson(post('{not json'), 4096); assert.equal(rj.ok, false); assert.equal(rj.response.status, 400); ok();
  rj = await readJson(post(''), 4096); assert.equal(rj.ok, false); assert.equal(rj.response.status, 400); ok();
  rj = await readJson(post('x'.repeat(5000)), 4096); assert.equal(rj.ok, false); assert.equal(rj.response.status, 413); ok();
  // streamed body with no content-length is still capped
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new TextEncoder().encode('"' + 'a'.repeat(1000) + '"')); c.close(); } });
  rj = await readJson(new Request(`${SITE}/x`, { method: 'POST', body: stream, duplex: 'half' }), 4096); assert.equal(rj.ok, false); assert.equal(rj.response.status, 413); ok();
  rj = await readJson(post('{}', { 'content-length': '999999' }), 4096); assert.equal(rj.response?.status ?? rj.ok, 413); ok();


    expect(n).toBeGreaterThanOrEqual(40);
  }, 60_000);
});
