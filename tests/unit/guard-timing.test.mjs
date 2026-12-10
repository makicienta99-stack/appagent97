// requireUser must fail closed in bounded time (3 s default deadline, no retries). STUBBED HTTP, real supabase-js,
// real ES256 signatures. deps.timeoutMs shortens the deadline so the hang cases run fast.
import { describe, it, expect } from 'vitest';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { requireUser } from '../../netlify/functions/_lib/auth.mts';

const b64u = (b) => Buffer.from(b).toString('base64url');
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' };
const SUB = 'aaaaaaaa-0000-0000-0000-000000000001';
const mint = (url) => {
  const h = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'k1' }));
  const b = b64u(JSON.stringify({ sub: SUB, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600, iss: `${url}/auth/v1`, aal: 'aal1', session_id: 's' }));
  return `${h}.${b}.${b64u(createSign('SHA256').update(`${h}.${b}`).sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }))}`;
};
const hang = (init) => new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));

let n = 0;
async function run(behave, timeoutMs = 400) {
  const url = `https://timing${n++}.supabase.co`; // fresh URL each time: supabase-js caches JWKS per URL
  const fetchStub = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    const r = await behave(u, init);
    if (r) return r;
    if (u.pathname === '/auth/v1/user') return Response.json({ id: SUB, aud: 'authenticated', role: 'authenticated' });
    if (u.pathname.endsWith('jwks.json')) return Response.json({ keys: [jwk] });
    return Response.json([{ role: 'customer' }]);
  };
  const t = Date.now();
  const res = await requireUser(new Request('https://x.example.test/y', { headers: { authorization: `Bearer ${mint(url)}` } }), {},
    { deps: { url, key: 'sb_publishable_test', fetch: fetchStub, timeoutMs } });
  return { res, ms: Date.now() - t };
}

describe('requireUser fails closed and fast (STUBBED HTTP)', () => {
  it('profile read returns 503 -> 503 immediately (no retries)', async () => {
    const { res, ms } = await run((u) => (u.pathname === '/rest/v1/profiles' ? new Response('x', { status: 503 }) : null));
    expect(res.ok).toBe(false);
    expect(res.response.status).toBe(503);
    expect(ms).toBeLessThan(1000);
  });
  it('profile read throws a network error -> 503 immediately (no back-off)', async () => {
    const { res, ms } = await run((u) => { if (u.pathname === '/rest/v1/profiles') throw new TypeError('fetch failed'); return null; });
    expect(res.response.status).toBe(503);
    expect(ms).toBeLessThan(1000);
  });
  it('profile read hangs forever -> 503 at the deadline, never ok', async () => {
    const { res, ms } = await run((u, init) => (u.pathname === '/rest/v1/profiles' ? hang(init) : null), 300);
    expect(res.ok).toBe(false);
    expect(res.response.status).toBe(503);
    expect(ms).toBeGreaterThanOrEqual(250);
    expect(ms).toBeLessThan(2000);
    expect(await res.response.json()).toEqual({ error: 'unavailable' });
  });
  it('JWKS hangs forever -> 503 at the deadline', async () => {
    const { res, ms } = await run((u, init) => (u.pathname.endsWith('jwks.json') ? hang(init) : null), 300);
    expect(res.response.status).toBe(503);
    expect(ms).toBeLessThan(2000);
  });
  it('the Auth /user check hangs forever -> 503 at the deadline', async () => {
    const { res, ms } = await run((u, init) => (u.pathname === '/auth/v1/user' ? hang(init) : null), 300);
    expect(res.response.status).toBe(503);
    expect(ms).toBeLessThan(2000);
  });
});
