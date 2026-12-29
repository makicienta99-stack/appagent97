// Network-layer stubs for the Agent Console. LABELLED STUBS: they replace Supabase Auth/REST and the console /api/*
// endpoints with deterministic data, so the UI can be tested with no database, no Claude and no GitHub.
// Response shapes mirror the console Functions (checked by Ezra against console/netlify/functions/*.mts and _lib/{proposals,
// deploys,approve}.mts): publicView() for proposals, deploySummary() for the counter, SSE `text` {delta} and `done` {status}.
import { readJson } from './paths.mjs';

const hdr = { 'cache-control': 'no-store' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const j = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { ...hdr, ...CORS }, body: JSON.stringify(body) });
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** The 13 agents exactly as build-agents.mjs publishes them (generated file; run `node console/scripts/build-agents.mjs`). */
export const agentsFixture = () => readJson('console/netlify/functions/_generated/agents.public.json');

export const DEPLOYS = (used = 7, state = 'normal') => ({ used, limit: 20, warnAt: 14, state, resetsOn: '2027-01-01', overridePhrase: 'DEPLOY OVER LIMIT' });

const file = (path, content) => ({ path, action: 'update', content });
const NO_FLAGS = { sql: [], sqlDeleted: [], migrations: [], serverApi: [], externalOrigins: [], scriptSrc: [] };
const review = (verdict, notes, extra = {}) => ({ verdict, notes, at: '2026-12-01T10:00:00.000Z', ...extra });
const proposal = (o) => ({ status: 'pending', expired: false, createdAt: '2026-12-01T09:00:00.000Z', deploys: true, commitSha: null,
  ...o, flags: { ...NO_FLAGS, ...o.flags }, reviews: { security: null, qa: null, ...o.reviews } });
/** GET /api/proposals (list) omits file contents and gives line counts, like publicView(p) without withContent. */
const listView = (p) => ({ ...p, files: p.files.map(({ content, ...f }) => ({ ...f, lines: content === '' ? 0 : content.split('\n').length })) });
const detailView = (p) => ({ ...p, files: p.files.map((f) => ({ ...f, lines: f.content === '' ? 0 : f.content.split('\n').length })) });

export const PROPOSALS = [
  proposal({ id: 'p_aaaaaaaaaaaa01', agent: 'mobile-pwa-expert', summary: 'Trim ZIP input\nTrim whitespace before searching.',
    files: [file('public/js/pages/search.js', 'const a = 1;\nconst z = el.value.trim();\nconst c = 3;\n')],
    gate: { security: 'pass', qa: 'pass', roleSqlNeeded: false, roleSqlOk: true, ready: true },
    reviews: { security: review('PASS', 'No findings.', { roleSqlReviewed: false }), qa: review('PASS', 'Tests pass.') } }),
  proposal({ id: 'p_bbbbbbbbbbbb02', agent: 'supabase-integration-expert', summary: 'Add index\nIndex bookings by cleaner.', deploys: false,
    files: [file('supabase/migrations/20270101000000_idx.sql', 'create index on public.bookings (cleaner_id);\ngrant select on public.bookings to authenticated;\n')],
    gate: { security: 'pass', qa: 'waiting', roleSqlNeeded: true, roleSqlOk: false, ready: false },
    reviews: { security: review('PASS', 'Grant reviewed.', { roleSqlReviewed: false }) },
    flags: { sql: [{ path: 'supabase/migrations/20270101000000_idx.sql', line: 2, text: 'grant select on public.bookings to authenticated;' }],
      migrations: ['supabase/migrations/20270101000000_idx.sql'] } }),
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
    if (!id) return j(r, { proposals: proposals.filter((p) => p.status === 'pending').map(listView), recent: proposals.filter((p) => p.status !== 'pending').map(listView), deploys });
    const p = proposals.find((x) => x.id === id);
    return p ? j(r, { proposal: detailView(p), deploys }) : j(r, { error: 'not_found' }, 404);
  });
  await page.route(/\/api\/file\?/, (r) => j(r, { path: new URL(r.request().url()).searchParams.get('path'), exists: true, sha: '0123456789abcdef0123456789abcdef01234567',
    content: 'const a = 1;\nconst z = el.value;\nconst c = 3;\n' }));
  await page.route('**/api/proposal-approve', async (r) => {
    const body = r.request().postDataJSON();
    calls.approve.push(body);
    if (!body?.totpCode) return j(r, { error: 'code_required' }, 403);
    if (body.totpCode !== '123456') return j(r, { error: 'wrong_code' }, 403);
    const chosen = proposals.filter((p) => body.proposalIds?.includes(p.id));
    const deploysNow = chosen.some((p) => p.deploys);
    return j(r, { commitSha: 'abc1234def5678', url: 'https://github.com/example/repo/commit/abc1234def5678', deploys: deploysNow,
      deployCount: deploysNow ? { ...deploys, used: deploys.used + 1 } : deploys });
  });
  await page.route('**/api/proposal-reject', async (r) => { const body = r.request().postDataJSON(); calls.reject.push(body); return j(r, { id: body?.proposalId, status: 'rejected' }); });
  await page.route('**/api/agent-chat', async (r) => {
    calls.chat.push(r.request().postDataJSON());
    const sse = (e, d) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', ...hdr },
      body: chatText.map((t) => sse('text', { delta: t })).join('') + sse('done', { status: 'done' }) });
  });
  return calls;
}
