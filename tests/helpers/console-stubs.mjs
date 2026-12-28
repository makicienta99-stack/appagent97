// Network-layer stubs for the Agent Console. LABELLED STUBS: they replace Supabase Auth/REST and the console /api/*
// endpoints with deterministic data, so the UI can be tested with no database, no Claude and no GitHub.
// Response shapes mirror what console/public/js/console/views/*.js read (agents.public.json, proposals, SSE events).
import { readJson } from './paths.mjs';

const hdr = { 'cache-control': 'no-store' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const j = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { ...hdr, ...CORS }, body: JSON.stringify(body) });
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** The 13 agents exactly as build-agents.mjs publishes them (generated file; run `node console/scripts/build-agents.mjs`). */
export const agentsFixture = () => readJson('console/netlify/functions/_generated/agents.public.json');

export const DEPLOYS = (used = 7, state = 'normal') => ({ used, limit: 20, state, resetsOn: '2027-01-01', overridePhrase: 'DEPLOY 21' });

const file = (path, content) => ({ path, action: 'update', content });
const proposal = (o) => ({ status: 'pending', expired: false, deploys: true, flags: {}, reviews: {}, ...o });

export const PROPOSALS = [
  proposal({ id: 'p_aaaaaaaaaaaa01', agent: 'mobile-pwa-expert', summary: 'Trim ZIP input\nTrim whitespace before searching.',
    files: [file('public/js/pages/search.js', 'const a = 1;\nconst z = el.value.trim();\nconst c = 3;\n')],
    gate: { security: 'pass', qa: 'pass', ready: true }, reviews: { security: { verdict: 'PASS', notes: 'No findings.' }, qa: { verdict: 'PASS', notes: 'Tests pass.' } } }),
  proposal({ id: 'p_bbbbbbbbbbbb02', agent: 'supabase-integration-expert', summary: 'Add index\nIndex bookings by cleaner.', deploys: false,
    files: [file('supabase/migrations/20270101000000_idx.sql', 'create index on public.bookings (cleaner_id);\ngrant select on public.bookings to authenticated;\n')],
    gate: { security: 'pass', qa: 'waiting', ready: false }, flags: { sql: [{ path: 'supabase/migrations/20270101000000_idx.sql', line: 2, text: 'grant select on public.bookings to authenticated;' }] } }),
];

/** A fake signed-in super_admin session at aal2, stored where console/auth.js reads it. No server involved. */
export async function fakeConsoleSession(page) {
  const now = Math.floor(Date.now() / 1000);
  const uid = '00000000-0000-4000-8000-0000000000aa';
  const jwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: uid, aud: 'authenticated', role: 'authenticated', aal: 'aal2',
    amr: [{ method: 'totp', timestamp: now }], session_id: 's1', exp: now + 3600, iat: now })}.c2ln`;
  const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
    user: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'console@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      factors: [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'x', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] } };
  await page.addInitScript((s) => { try { sessionStorage.setItem('cc.console.auth', JSON.stringify(s)); } catch { /* ignore */ } }, session);
  const pre = (route) => route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }).then(() => true) : Promise.resolve(false);
  await page.route(/\/rest\/v1\/profiles/, async (r) => { if (await pre(r)) return; await j(r, [{ role: 'super_admin' }]); });
  await page.route(/\/auth\/v1\//, async (r) => {
    if (await pre(r)) return;
    if (/\/auth\/v1\/user/.test(r.request().url())) return j(r, session.user);
    return j(r, {});
  });
  return session;
}

/**
 * STUB the console /api/* endpoints. Returns call logs for assertions.
 * `approve` decides the answer for a TOTP code: the only accepted code is '123456'.
 */
export async function stubConsoleApi(page, { proposals = PROPOSALS, deploys = DEPLOYS(), chatText = ['Stubbed reply: ', 'done.'] } = {}) {
  const calls = { approve: [], reject: [], chat: [] };
  await page.route('**/api/agents', (r) => j(r, { agents: agentsFixture() }));
  await page.route(/\/api\/proposals(\?.*)?$/, (r) => {
    const id = new URL(r.request().url()).searchParams.get('id');
    if (!id) return j(r, { proposals: proposals.filter((p) => p.status === 'pending'), recent: [], deploys });
    const p = proposals.find((x) => x.id === id);
    return p ? j(r, { proposal: p, deploys }) : j(r, { error: 'not_found' }, 404);
  });
  await page.route(/\/api\/file\?/, (r) => j(r, { exists: true, content: 'const a = 1;\nconst z = el.value;\nconst c = 3;\n' }));
  await page.route('**/api/proposal-approve', async (r) => {
    const body = r.request().postDataJSON();
    calls.approve.push(body);
    if (!body?.totpCode) return j(r, { error: 'code_required' }, 400);
    if (body.totpCode !== '123456') return j(r, { error: 'wrong_code' }, 403);
    return j(r, { commitSha: 'abc1234def5678', url: 'https://github.com/example/repo/commit/abc1234def5678' });
  });
  await page.route('**/api/proposal-reject', async (r) => { calls.reject.push(r.request().postDataJSON()); return j(r, { ok: true }); });
  await page.route('**/api/agent-chat', async (r) => {
    calls.chat.push(r.request().postDataJSON());
    const sse = (e, d) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', ...hdr },
      body: chatText.map((t) => sse('text', { delta: t })).join('') + sse('done', { status: 'complete' }) });
  });
  return calls;
}
