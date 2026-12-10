// Decision table for requireUser (netlify/functions/_lib/auth.mts), docs/07 section 6 and docs/05 section 1.
// STUBBED: Supabase is replaced by an injected fetch (deps.fetch). No network. The stub answers
//   GET {url}/auth/v1/user          -> user for a known token, else 401
//   GET {url}/rest/v1/profiles...   -> [{ id, role }] (or [] for "no profile row")
//   GET {url}/auth/v1/.well-known/jwks.json -> 404 (forces the getUser fallback for HS256 tokens)
import { describe, it, expect, vi } from 'vitest';
import { makeJwt } from '../helpers/jwt.mjs';

const { requireUser } = await import('../../netlify/functions/_lib/auth.mts');

const URL_ = 'https://project-ref.example.test';
const SITE = 'https://shop.example.test';
const context = { site: { url: SITE } };
const A = '00000000-0000-0000-0000-00000000000a';

function supabaseStub({ users = {}, profiles = {}, throwOn = null, down = false } = {}) {
  return vi.fn(async (input, init = {}) => {
    if (down) throw new TypeError('fetch failed');
    const u = new URL(typeof input === 'string' ? input : input.url);
    const auth = new Headers(init.headers ?? input.headers).get('authorization') ?? '';
    const token = auth.replace(/^Bearer /i, '');
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (throwOn && u.pathname.startsWith(throwOn)) throw new TypeError('boom');
    if (u.pathname.endsWith('/jwks.json')) return json(404, {});
    if (u.pathname === '/auth/v1/user') {
      const user = users[token];
      return user ? json(200, { id: user, aud: 'authenticated', role: 'authenticated', email: 'x@example.test' }) : json(401, { msg: 'invalid JWT' });
    }
    if (u.pathname.startsWith('/rest/v1/profiles')) {
      const role = profiles[users[token]];
      return json(200, role ? [{ id: users[token], role }] : []);
    }
    return json(404, {});
  });
}

async function run({ token, header, role, aal = 'aal1', opts = {}, req = {}, stub = {} }) {
  const jwt = token === undefined ? makeJwt({ aal, iss: `${URL_}/auth/v1` }) : token;
  const f = supabaseStub({ users: { [jwt]: A }, profiles: role ? { [A]: role } : {}, ...stub });
  const headers = new Headers(req.headers ?? {});
  const authHeader = header !== undefined ? header : `Bearer ${jwt}`;
  if (authHeader !== null) headers.set('authorization', authHeader);
  const request = new Request(`${SITE}/api/checkout`, { method: req.method ?? 'POST', headers, body: req.method === 'GET' ? undefined : '{}' });
  const res = await requireUser(request, context, { ...opts, deps: { url: URL_, key: 'sb_publishable_test', fetch: f } });
  return { res, f };
}
const bodyOf = async (r) => { try { return await r.response.clone().json(); } catch { return {}; } };

describe('requireUser: authentication (STUBBED Supabase)', () => {
  it('no Authorization header -> 401 sign_in_required', async () => {
    const { res } = await run({ header: null, role: 'customer' });
    expect(res.ok).toBe(false);
    expect(res.response.status).toBe(401);
    expect((await bodyOf(res)).error).toBe('sign_in_required');
  });
  it('not a Bearer scheme -> 401', async () => {
    const { res } = await run({ header: 'Basic abc', role: 'customer' });
    expect(res.response.status).toBe(401);
  });
  it('empty bearer token -> 401', async () => {
    const { res } = await run({ header: 'Bearer ', role: 'customer' });
    expect(res.response.status).toBe(401);
  });
  it('token the auth server rejects (bad signature, expired, signed out, banned) -> 401', async () => {
    const f = supabaseStub({ users: {} });
    const req = new Request(`${SITE}/api/checkout`, { method: 'POST', headers: { authorization: `Bearer ${makeJwt()}` }, body: '{}' });
    const res = await requireUser(req, context, { deps: { url: URL_, key: 'k', fetch: f } });
    expect(res.ok).toBe(false);
    expect(res.response.status).toBe(401);
  });
  it('valid user but no profiles row -> 403', async () => {
    const { res } = await run({ role: null });
    expect(res.response.status).toBe(403);
  });
});

describe('requireUser: roles and aal', () => {
  it.each(['customer', 'cleaner', 'admin'])('%s passes by default (aal1)', async (role) => {
    const { res } = await run({ role });
    expect(res.ok).toBe(true);
    expect(res.userId).toBe(A);
    expect(res.role).toBe(role);
  });

  it('super_admin is NEVER accepted on the customer site -> 403 not_allowed (aal1 and aal2)', async () => {
    for (const aal of ['aal1', 'aal2']) {
      const { res } = await run({ role: 'super_admin', aal });
      expect(res.ok).toBe(false);
      expect(res.response.status).toBe(403);
      expect((await bodyOf(res)).error).toBe('not_allowed');
    }
  });

  it('roles: ["customer"] rejects a cleaner and an admin with 403', async () => {
    for (const role of ['cleaner', 'admin']) {
      const { res } = await run({ role, opts: { roles: ['customer'] } });
      expect(res.response.status).toBe(403);
    }
  });
  it('roles: ["cleaner"] accepts a cleaner', async () => {
    const { res } = await run({ role: 'cleaner', opts: { roles: ['cleaner'] } });
    expect(res.ok).toBe(true);
  });
  it('roles: ["customer","cleaner"] accepts both and rejects admin', async () => {
    expect((await run({ role: 'customer', opts: { roles: ['customer', 'cleaner'] } })).res.ok).toBe(true);
    expect((await run({ role: 'cleaner', opts: { roles: ['customer', 'cleaner'] } })).res.ok).toBe(true);
    expect((await run({ role: 'admin', opts: { roles: ['customer', 'cleaner'] } })).res.response.status).toBe(403);
  });

  it('aal2: true with an aal1 admin -> 403 mfa_required', async () => {
    const { res } = await run({ role: 'admin', aal: 'aal1', opts: { roles: ['admin'], aal2: true } });
    expect(res.response.status).toBe(403);
    expect((await bodyOf(res)).error).toBe('mfa_required');
  });
  it('aal2: true with an aal2 admin -> ok, aal reported', async () => {
    const { res } = await run({ role: 'admin', aal: 'aal2', opts: { roles: ['admin'], aal2: true } });
    expect(res.ok).toBe(true);
    expect(res.aal).toBe('aal2');
  });
  it('a customer cannot reach an admin-only route even with aal2', async () => {
    const { res } = await run({ role: 'customer', aal: 'aal2', opts: { roles: ['admin'], aal2: true } });
    expect(res.response.status).toBe(403);
  });
  it('success result carries a db client (RLS applies: publishable key + caller token)', async () => {
    const { res } = await run({ role: 'customer' });
    expect(res.db).toBeTruthy();
  });
});

describe('requireUser: failing closed', () => {
  it('Supabase unreachable -> 503 and never ok', async () => {
    const { res } = await run({ role: 'customer', stub: { down: true } });
    expect(res.ok).toBe(false);
    expect(res.response.status).toBe(503);
  });
  it('profiles lookup throws -> 503', async () => {
    const { res } = await run({ role: 'customer', stub: { throwOn: '/rest/v1/profiles' } });
    expect(res.ok).toBe(false);
    expect(res.response.status).toBe(503);
  }, 20_000); // supabase-js retries a thrown network error with back-off, so the 503 arrives late (reported to Alma)
  it('error bodies are generic: no token, no upstream text', async () => {
    const jwt = makeJwt();
    const { res } = await run({ token: jwt, role: null });
    const text = await res.response.clone().text();
    expect(text).not.toContain(jwt);
    expect(text).not.toMatch(/invalid JWT|boom|fetch failed|project-ref/);
  });
  it('error responses are not cacheable', async () => {
    const { res } = await run({ header: null, role: 'customer' });
    expect(res.response.headers.get('cache-control')).toMatch(/no-store/);
  });
});

describe('requireUser: Origin check for state-changing calls (CSRF)', () => {
  const opts = { stateChanging: true };
  it('foreign Origin -> 403', async () => {
    const { res } = await run({ role: 'customer', opts, req: { headers: { origin: 'https://evil.example.test' } } });
    expect(res.response.status).toBe(403);
  });
  it('missing Origin -> 403', async () => {
    const { res } = await run({ role: 'customer', opts });
    expect(res.response.status).toBe(403);
  });
  it('Origin equal to context.site.url origin -> ok', async () => {
    const { res } = await run({ role: 'customer', opts, req: { headers: { origin: SITE } } });
    expect(res.ok).toBe(true);
  });
  it('an Origin that only starts with the site origin is rejected', async () => {
    const { res } = await run({ role: 'customer', opts, req: { headers: { origin: `${SITE}.evil.example.test` } } });
    expect(res.response.status).toBe(403);
  });
  it('the Origin check does not apply when stateChanging is false', async () => {
    const { res } = await run({ role: 'customer', req: { headers: { origin: 'https://evil.example.test' } } });
    expect(res.ok).toBe(true);
  });
});
