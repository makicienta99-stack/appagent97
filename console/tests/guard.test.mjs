// STUBBED HTTP: fake Supabase behind deps.fetch (real supabase-js, real ES256 signature check). Not a live test.
// docs/05 §1 guard table, run through real console Functions, not just the helper.
import { describe, it, expect, beforeEach } from 'vitest';
import { install, mint, req, ctx, IDS, SITE } from './helpers/fakes.mjs';
import agents from '../netlify/functions/agents.mts';
import proposalReject from '../netlify/functions/proposal-reject.mts';
import fileFn from '../netlify/functions/file.mts';

let w;
let stores;
beforeEach(() => { ({ w, stores } = install()); });
const code = async (res) => (await res.clone().json()).error;

describe('guard table (stubbed Supabase)', () => {
  it('no token -> 401, no network call at all', async () => {
    const res = await agents(req('/api/agents'), ctx());
    expect(res.status).toBe(401);
    expect(await code(res)).toBe('sign_in_required');
    expect(w.calls.length).toBe(0);
  });

  it('malformed bearer -> 401', async () => {
    const res = await agents(req('/api/agents', { headers: { authorization: 'Bearer not-a-jwt' } }), ctx());
    expect(res.status).toBe(401);
  });

  it('customer with aal2 -> 403 not_allowed', async () => {
    const res = await agents(req('/api/agents', { token: mint(IDS.CUSTOMER) }), ctx());
    expect(res.status).toBe(403);
    expect(await code(res)).toBe('not_allowed');
  });

  it('admin (D-019) with aal2 -> 403 not_allowed: only super_admin reaches the console', async () => {
    const res = await agents(req('/api/agents', { token: mint(IDS.ADMIN) }), ctx());
    expect(res.status).toBe(403);
    expect(await code(res)).toBe('not_allowed');
  });

  it('admin with aal1 -> 403 not_allowed (MFA state is not revealed to non-super_admins)', async () => {
    const res = await agents(req('/api/agents', { token: mint(IDS.ADMIN, { aal: 'aal1' }) }), ctx());
    expect(await code(res)).toBe('not_allowed');
  });

  it('super_admin with aal1 -> 403 mfa_required', async () => {
    const res = await agents(req('/api/agents', { token: mint(IDS.SUPER, { aal: 'aal1' }) }), ctx());
    expect(res.status).toBe(403);
    expect(await code(res)).toBe('mfa_required');
  });

  it('super_admin with aal2 -> 200, profile read uses the caller token + publishable key only', async () => {
    const token = mint(IDS.SUPER);
    const res = await agents(req('/api/agents', { token }), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const prof = w.calls.find((c) => c.path.startsWith('/rest/v1/profiles'));
    expect(prof.auth).toBe(`Bearer ${token}`);
    expect(prof.apikey).toBe('sb_publishable_stub');
    expect(w.calls.some((c) => c.path === '/auth/v1/user')).toBe(true);
  });

  it('token signed for another project (issuer mismatch) -> 401', async () => {
    const res = await agents(req('/api/agents', { token: mint(IDS.SUPER, { url: 'https://other.supabase.co' }) }), ctx());
    expect(res.status).toBe(401);
  });

  it('expired token -> 401', async () => {
    const res = await agents(req('/api/agents', { token: mint(IDS.SUPER, { exp: Math.floor(Date.now() / 1000) - 60 }) }), ctx());
    expect(res.status).toBe(401);
  });

  it('Supabase outage -> 503 unavailable (fresh project URL so no JWKS cache hides it)', async () => {
    const down = 'https://outage-project.supabase.co';
    ({ w } = install({ SUPABASE_URL: down }));
    w.supabaseDown = true;
    const res = await agents(req('/api/agents', { token: mint(IDS.SUPER, { url: down }) }), ctx());
    expect(res.status).toBe(503);
    expect(await code(res)).toBe('unavailable');
  });

  it('missing Supabase env -> 503, never a crash', async () => {
    install({ SUPABASE_URL: undefined });
    const res = await agents(req('/api/agents', { token: mint(IDS.SUPER) }), ctx());
    expect(res.status).toBe(503);
  });

  it('denials are written to the audit log', async () => {
    await agents(req('/api/agents', { token: mint(IDS.ADMIN) }), ctx());
    const rows = [...stores.audit.data.values()].map((x) => x.value);
    expect(rows.some((r) => r.action === 'auth_denied' && r.status === 403)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('203.0.113.9'); // IPs are hashed
  });
});

describe('state-changing Functions also check Origin (CSRF second layer)', () => {
  it('wrong Origin -> 403 even for super_admin aal2', async () => {
    const res = await proposalReject(req('/api/proposal-reject', { token: mint(IDS.SUPER), method: 'POST', body: { proposalId: 'p_0123456789abcdef' }, origin: 'https://evil.example' }), ctx());
    expect(res.status).toBe(403);
  });
  it('missing Origin -> 403', async () => {
    const res = await proposalReject(req('/api/proposal-reject', { token: mint(IDS.SUPER), method: 'POST', body: { proposalId: 'p_0123456789abcdef' }, origin: null }), ctx());
    expect(res.status).toBe(403);
  });
  it('own Origin -> passes the guard (404 for an unknown proposal)', async () => {
    const res = await proposalReject(req('/api/proposal-reject', { token: mint(IDS.SUPER), method: 'POST', body: { proposalId: 'p_0123456789abcdef' }, origin: SITE }), ctx());
    expect(res.status).toBe(404);
  });
});

describe('file reader uses the same allow-list', () => {
  it('denied path -> 400 and no GitHub call', async () => {
    const res = await fileFn(req('/api/file?path=.claude/agents/orchestrator.md', { token: mint(IDS.SUPER) }), ctx());
    expect(res.status).toBe(400);
    expect(w.calls.some((c) => c.host === 'api.github.com')).toBe(false);
  });
  it('allowed path -> content from main', async () => {
    const res = await fileFn(req('/api/file?path=public/index.html', { token: mint(IDS.SUPER) }), ctx());
    expect(res.status).toBe(200);
    expect((await res.json()).content).toBe('<h1>old</h1>\n');
  });
});
