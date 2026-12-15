// STUBBED HTTP: fake Supabase (guard + MFA challenge/verify) and fake GitHub REST behind deps.fetch; Blobs in memory.
// Proves D-002/D-006/D-007/D-010/D-017/D-018 rules of POST /api/proposal-approve. Not a live API test.
import { describe, it, expect, beforeEach } from 'vitest';
import { install, mint, req, ctx, IDS, GOOD_CODE, freshCode, proposalRecord } from './helpers/fakes.mjs';
import approve from '../netlify/functions/proposal-approve.mts';
import { saveProposal, getProposal } from '../netlify/functions/_lib/proposals.mts';
import { incrementDeployCount, getDeployCount } from '../netlify/functions/_lib/deploys.mts';
import { deps } from '../netlify/functions/_lib/deps.mts';

let w;
let stores;
const token = () => mint(IDS.SUPER);
const post = (body) => approve(req('/api/proposal-approve', { token: token(), method: 'POST', body }), ctx());
const err = async (res) => (await res.clone().json()).error;
const gh = () => w.calls.filter((c) => c.host === 'api.github.com').map((c) => `${c.method} ${c.path.replace('/repos/stub-owner/stub-repo', '')}`);
const setDeploys = async (count) => { for (let i = 0; i < count; i++) await incrementDeployCount(); };

beforeEach(() => { ({ w, stores } = install()); });

async function seed(over = {}) {
  const p = proposalRecord(w, over);
  await saveProposal(p);
  return p;
}

describe('TOTP at every Approve (D-017)', () => {
  it('missing code -> 403 code_required, no GitHub call, no MFA call', async () => {
    const p = await seed();
    const res = await post({ proposalIds: [p.id] });
    expect(res.status).toBe(403);
    expect(await err(res)).toBe('code_required');
    expect(gh()).toEqual([]);
    expect(w.totpCalls).toBe(0);
  });

  it('wrong code -> 403 wrong_code, counted, nothing committed', async () => {
    const p = await seed();
    const res = await post({ proposalIds: [p.id], totpCode: '000000' });
    expect(res.status).toBe(403);
    expect(await err(res)).toBe('wrong_code');
    expect(gh()).toEqual([]);
    expect((await getProposal(p.id)).status).toBe('pending');
    expect(stores.lockouts.data.get(`totp/${IDS.SUPER}`).value.fails).toBe(1);
  });

  it('5 wrong codes -> 429 locked for 15 minutes; even the right code is refused while locked', async () => {
    const p = await seed();
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await post({ proposalIds: [p.id], totpCode: `00000${i}` })).status);
    expect(codes).toEqual([403, 403, 403, 403, 429]);
    const before = w.totpCalls;
    const res = await post({ proposalIds: [p.id], totpCode: GOOD_CODE });
    expect(res.status).toBe(429);
    expect(await err(res)).toBe('locked');
    expect((await res.json()).minutes).toBeGreaterThan(0);
    expect(w.totpCalls).toBe(before); // no further guessing reaches Supabase
    expect(gh()).toEqual([]);
  });

  it('the code is verified with the caller token and the publishable key (no secret key)', async () => {
    const p = await seed();
    await post({ proposalIds: [p.id], totpCode: GOOD_CODE });
    const verify = w.calls.find((c) => c.path.endsWith('/verify'));
    expect(verify.apikey).toBe('sb_publishable_stub');
    expect(verify.auth).toMatch(/^Bearer ey/);
    expect(JSON.parse(verify.body)).toEqual({ challenge_id: 'chal-1', code: GOOD_CODE });
  });
});

describe('atomic commit (D-002, Git Data API)', () => {
  it('request sequence: ref -> commit -> contents (base check) -> trees -> commits -> PATCH force:false', async () => {
    const p = await seed();
    const res = await post({ proposalIds: [p.id], totpCode: freshCode() });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.commitSha).toBe(w.gh.newCommit);
    expect(body.url).toBe(`https://github.com/stub-owner/stub-repo/commit/${w.gh.newCommit}`);
    expect(gh()).toEqual([
      'GET /git/ref/heads/main',
      `GET /git/commits/${'c0ffee0000000000000000000000000000000001'}`,
      'GET /contents/public/index.html?ref=c0ffee0000000000000000000000000000000001',
      'POST /git/trees',
      'POST /git/commits',
      'PATCH /git/refs/heads/main',
    ]);
    const calls = w.calls.filter((c) => c.host === 'api.github.com');
    const tree = JSON.parse(calls[3].body);
    expect(tree.base_tree).toBe('tree000000000000000000000000000000000001');
    expect(tree.tree).toEqual([{ path: 'public/index.html', mode: '100644', type: 'blob', content: '<h1>new</h1>\n' }]);
    const commit = JSON.parse(calls[4].body);
    expect(commit.parents).toEqual(['c0ffee0000000000000000000000000000000001']);
    expect(commit.message).toContain(`[${p.id}]`);
    expect(commit.message).toContain(`Approved-by: console super_admin ${IDS.SUPER}`);
    expect(JSON.parse(calls[5].body)).toEqual({ sha: w.gh.newCommit, force: false });
    expect((await getProposal(p.id)).status).toBe('committed');
    expect(body.deploys).toBe(true);
    expect(body.deployCount.used).toBe(1);
  });

  it('non-fast-forward (422) on the ref update -> 409 stale_base, proposal stays pending, counter unchanged', async () => {
    const p = await seed();
    w.gh.patchStatus = 422;
    const res = await post({ proposalIds: [p.id], totpCode: freshCode() });
    expect(res.status).toBe(409);
    expect(await err(res)).toBe('stale_base');
    expect((await getProposal(p.id)).status).toBe('pending');
    expect(await getDeployCount()).toBe(0);
  });

  it('main changed the file since the proposal -> 409 stale_base before any write', async () => {
    const p = await seed();
    w.gh.files['public/index.html'] = '<h1>someone else</h1>\n';
    const res = await post({ proposalIds: [p.id], totpCode: freshCode() });
    expect(await err(res)).toBe('stale_base');
    expect(gh().some((c) => c.startsWith('POST') || c.startsWith('PATCH'))).toBe(false);
  });

  it('GitHub error -> 502 commit_failed with a generic body (no upstream text)', async () => {
    const p = await seed();
    w.gh.patchStatus = 500;
    const res = await post({ proposalIds: [p.id], totpCode: freshCode() });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'commit_failed' });
  });
});

describe('batch rules (D-006, D-010, D-018)', () => {
  it('several proposals -> ONE commit with all files', async () => {
    const a = await seed({ id: 'p_aaaaaaaaaaaa0001' });
    const b = await seed({ id: 'p_aaaaaaaaaaaa0002', files: [{ path: 'docs/README.md', action: 'update', content: '# Docs v2\n' }] });
    const res = await post({ proposalIds: [a.id, b.id], totpCode: freshCode() });
    expect(res.status).toBe(200);
    expect(gh().filter((c) => c === 'POST /git/commits').length).toBe(1);
    const tree = JSON.parse(w.calls.find((c) => c.path.endsWith('/git/trees')).body);
    expect(tree.tree.map((t) => t.path).sort()).toEqual(['docs/README.md', 'public/index.html']);
  });

  it('two proposals touching the same file -> 409 same_file', async () => {
    const a = await seed({ id: 'p_aaaaaaaaaaaa0001' });
    const b = await seed({ id: 'p_aaaaaaaaaaaa0002' });
    expect(await err(await post({ proposalIds: [a.id, b.id], totpCode: freshCode() }))).toBe('same_file');
  });

  it('more than 20 files in a batch -> 409 batch_too_large', async () => {
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const files = Array.from({ length: 7 }, (_, k) => ({ path: `docs/b${i}-${k}.md`, action: 'create', content: 'x\n' }));
      ids.push((await seed({ id: `p_bbbbbbbbbbbb000${i}`, files })).id);
    }
    expect(await err(await post({ proposalIds: ids, totpCode: freshCode() }))).toBe('batch_too_large');
    expect(gh()).toEqual([]);
  });

  it('security or QA not PASS -> 409 checks_failed', async () => {
    const missingQa = await seed({ id: 'p_cccccccccccc0001' });
    delete missingQa.reviews.qa;
    await stores.proposals.setJSON(`p/${missingQa.id}`, missingQa);
    expect(await err(await post({ proposalIds: [missingQa.id], totpCode: freshCode() }))).toBe('checks_failed');
    const failed = await seed({ id: 'p_cccccccccccc0002', files: [{ path: 'docs/README.md', action: 'update', content: 'y\n' }] });
    failed.reviews.security.verdict = 'FAIL';
    await stores.proposals.setJSON(`p/${failed.id}`, failed);
    expect(await err(await post({ proposalIds: [failed.id], totpCode: freshCode() }))).toBe('checks_failed');
  });

  it('role SQL (D-018) needs security PASS with role_sql_reviewed, recomputed from content not stored flags', async () => {
    const sql = { path: 'supabase/migrations/20261210_x.sql', action: 'create', content: 'grant select on bookings to anon;\n' };
    const p = await seed({ id: 'p_dddddddddddd0001', files: [sql], flags: { sql: [], sqlDeleted: [], externalOrigins: [], scriptSrc: [] } });
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('role_sql_verdict_required');
    p.reviews.security.roleSqlReviewed = true;
    await stores.proposals.setJSON(`p/${p.id}`, p);
    const ok = await post({ proposalIds: [p.id], totpCode: freshCode() });
    expect(ok.status).toBe(200);
    expect((await ok.json()).deploys).toBe(false); // migrations do not deploy the customer site
  });

  it('a stored proposal that now fails validation (e.g. deny-list grew) -> 409 validation_failed', async () => {
    const p = await seed({ id: 'p_eeeeeeeeeeee0001' });
    p.files = [{ path: 'netlify.toml', action: 'update', content: 'x' }];
    p.base = { 'netlify.toml': null };
    await stores.proposals.setJSON(`p/${p.id}`, p);
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('validation_failed');
    expect(gh()).toEqual([]);
  });

  it('expired, already committed, unknown -> refused', async () => {
    const old = await seed({ id: 'p_ffffffffffff0001', createdAt: new Date(Date.now() - 25 * 3600e3).toISOString() });
    expect(await err(await post({ proposalIds: [old.id], totpCode: freshCode() }))).toBe('expired');
    const done = await seed({ id: 'p_ffffffffffff0002', status: 'committed' });
    expect(await err(await post({ proposalIds: [done.id], totpCode: freshCode() }))).toBe('not_pending');
    expect((await post({ proposalIds: ['p_000000000000dead'], totpCode: freshCode() })).status).toBe(404);
  });

  it('malformed body -> 400 (ids from the body are never trusted beyond their format)', async () => {
    expect((await post({ proposalIds: ['../../x'], totpCode: freshCode() })).status).toBe(400);
    expect((await post({ proposalIds: [], totpCode: freshCode() })).status).toBe(400);
    expect((await post({ proposalIds: ['p_aaaaaaaaaaaa0001'], totpCode: freshCode(), files: [] })).status).toBe(400);
  });
});

describe('deploy limit at approve time (D-007)', () => {
  it('14 used: needs acknowledgement, then commits and counts 15', async () => {
    await setDeploys(14);
    const p = await seed();
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('deploy_warning_ack_required');
    const ok = await post({ proposalIds: [p.id], totpCode: freshCode(), acknowledgeWarning: true });
    expect(ok.status).toBe(200);
    expect((await ok.json()).deployCount.used).toBe(15);
    expect([...stores.audit.data.values()].some((x) => x.value.action === 'deploy_warning_acknowledged')).toBe(true);
  });
  it('20 used: needs the exact phrase (plus TOTP), audited as an override', async () => {
    await setDeploys(20);
    const p = await seed();
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode(), acknowledgeWarning: true }))).toBe('deploy_limit_reached');
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode(), overridePhrase: 'please' }))).toBe('override_phrase_mismatch');
    const ok = await post({ proposalIds: [p.id], totpCode: freshCode(), overridePhrase: 'DEPLOY OVER LIMIT' });
    expect(ok.status).toBe(200);
    expect([...stores.audit.data.values()].some((x) => x.value.action === 'deploy_override')).toBe(true);
  });
  it('20 used but docs-only: commits without override and does not count', async () => {
    await setDeploys(20);
    const p = await seed({ files: [{ path: 'docs/README.md', action: 'update', content: '# v3\n' }] });
    const ok = await post({ proposalIds: [p.id], totpCode: freshCode() });
    expect(ok.status).toBe(200);
    expect(await getDeployCount()).toBe(20);
  });
});

describe('Vera G1 follow-ups', () => {
  const doc = (n) => [{ path: `docs/g1-${n}.md`, action: 'create', content: `# ${n}\n` }];

  it('F43: a TOTP code works once; the repeat is refused before Supabase and does not count as a failure', async () => {
    const a = await seed({ id: 'p_abababababab0001' });
    const b = await seed({ id: 'p_abababababab0002', files: doc('b') });
    const code = freshCode();
    expect((await post({ proposalIds: [a.id], totpCode: code })).status).toBe(200);
    const before = w.totpCalls;
    const res = await post({ proposalIds: [b.id], totpCode: code });
    expect(res.status).toBe(403);
    expect(await err(res)).toBe('code_reused');
    expect(w.totpCalls).toBe(before); // never reaches Supabase
    expect((await getProposal(b.id)).status).toBe('pending');
    expect([...stores.audit.data.values()].some((x) => x.value.action === 'totp_reused')).toBe(true);
    expect(stores.lockouts.data.get(`totp/${IDS.SUPER}`)?.value.fails ?? 0).toBe(0); // not counted as a wrong code
    expect((await post({ proposalIds: [b.id], totpCode: freshCode() })).status).toBe(200);
  });

  it('F43: the code is used up even when the Approve is refused later (no replay after a refusal)', async () => {
    const done = await seed({ id: 'p_acacacacacac0001', status: 'committed' });
    const code = freshCode();
    expect(await err(await post({ proposalIds: [done.id], totpCode: code }))).toBe('not_pending');
    const p = await seed({ id: 'p_acacacacacac0002', files: doc('c') });
    expect(await err(await post({ proposalIds: [p.id], totpCode: code }))).toBe('code_reused');
  });

  it('F43: the same code is accepted again only after the reuse window (3 time steps)', async () => {
    const a = await seed({ id: 'p_adadadadadad0001' });
    const b = await seed({ id: 'p_adadadadadad0002', files: doc('d') });
    const code = freshCode();
    const t0 = Date.now();
    const real = deps.now;
    try {
      deps.now = () => t0;
      expect((await post({ proposalIds: [a.id], totpCode: code })).status).toBe(200);
      deps.now = () => t0 + 60_000;
      expect(await err(await post({ proposalIds: [b.id], totpCode: code }))).toBe('code_reused');
      deps.now = () => t0 + 4 * 30_000;
      expect((await post({ proposalIds: [b.id], totpCode: code })).status).toBe(200);
    } finally {
      deps.now = real;
    }
  });

  it('F37: a verdict recorded by the proposing agent is refused at Approve', async () => {
    const p = await seed({ id: 'p_aeaeaeaeaeae0001', agent: 'qa-engineer' });
    expect(p.reviews.qa.by).toBe('qa-engineer');
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('self_review');
    expect(gh()).toEqual([]);
    const s = await seed({ id: 'p_aeaeaeaeaeae0002', agent: 'security-expert', files: doc('e') });
    expect(await err(await post({ proposalIds: [s.id], totpCode: freshCode() }))).toBe('self_review');
  });

  it('F38: every migration needs the explicit security verdict, even without role keywords', async () => {
    const mig = { path: 'supabase/migrations/20261215_dyn.sql', action: 'create', content: "do $$ begin execute 'gr' || 'ant all on t to anon'; end $$;\n" };
    const p = await seed({ id: 'p_afafafafafaf0001', files: [mig] });
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('role_sql_verdict_required');
    p.reviews.security.roleSqlReviewed = true;
    await stores.proposals.setJSON(`p/${p.id}`, p);
    expect((await post({ proposalIds: [p.id], totpCode: freshCode() })).status).toBe(200);
  });

  it('F36: public JS using Node/server APIs needs the explicit security verdict', async () => {
    const js = { path: 'public/js/pages/g1.js', action: 'create', content: 'const m = await import(name);\n' };
    const p = await seed({ id: 'p_b0b0b0b0b0b00001', files: [js] });
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('role_sql_verdict_required');
    p.reviews.security.roleSqlReviewed = true;
    await stores.proposals.setJSON(`p/${p.id}`, p);
    expect((await post({ proposalIds: [p.id], totpCode: freshCode() })).status).toBe(200);
  });

  it('F48: Vera\'s constructor payload and a bare Node import each need the explicit security verdict', async () => {
    for (const [i, content] of ["[].constructor.constructor('return process')().getBuiltinModule('fs');\n", "import fs from 'fs';\n"].entries()) {
      const js = { path: `public/js/pages/f48-${i}.js`, action: 'create', content };
      const p = await seed({ id: `p_b2b2b2b2b2b2000${i}`, files: [js] });
      expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('role_sql_verdict_required');
    }
  });

  it('F36: a stored proposal under tests/unit is refused at Approve (validation re-run)', async () => {
    const p = await seed({ id: 'p_b1b1b1b1b1b10001' });
    p.files = [{ path: 'tests/unit/guard.test.mjs', action: 'update', content: 'x' }];
    p.base = { 'tests/unit/guard.test.mjs': null };
    await stores.proposals.setJSON(`p/${p.id}`, p);
    expect(await err(await post({ proposalIds: [p.id], totpCode: freshCode() }))).toBe('validation_failed');
  });
});
