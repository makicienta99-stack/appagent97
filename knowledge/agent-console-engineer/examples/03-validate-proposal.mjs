// Example 03: server-side validation of a propose_change input before it is stored or committed.
// Mirrors console/netlify/functions/_lib/allowlist.mts (D-002, D-005, D-006, D-010, D-012, D-018, D-019).
// Deny always wins over allow; size/count caps; no secrets. Rules live in code, never in a prompt.
// Runnable: `node 03-validate-proposal.mjs`
import path from 'node:path';

const ALLOW = ['public/', 'docs/', 'supabase/migrations/', 'supabase/tests/', 'tests/e2e/'];
const ALLOWED_EXT = ['.html', '.css', '.js', '.mjs', '.json', '.md', '.svg', '.sql', '.txt']; // text only (UTF-8 content)
// Checked on the lower-cased path, BEFORE the allow-list.
const DENY = [
  [/^console\//, 'console project (D-012)'],
  [/(^|\/)\./, 'dotfile or dot-directory (.claude, .github, .env, ...)'],
  [/^netlify\//, 'customer Functions (D-005)'],
  [/^netlify\.toml$/, 'netlify.toml (D-005)'],
  [/^scripts\//, 'build scripts (D-005)'],
  [/(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/, 'manifest or lockfile (D-005)'],
  [/^public\/console\.html$/, 'console UI (D-005)'],
  [/^public\/js\/console[^/]*\.js$/, 'console UI (D-005)'],
  [/^public\/css\/console[^/]*\.css$/, 'console UI (D-005)'],
  [/^public\/sw\.js$/, 'service worker (D-005)'],
  [/^public\/_headers$/, 'headers file (D-005)'],
  [/^public\/_redirects$/, 'redirects file (D-005)'],
  [/^public\/dist\//, 'generated bundle (D-019)'],
  [/^public\/js\/config\.js$/, 'generated config (D-019)'],
  [/^public\/sw-manifest\.js$/, 'generated service worker manifest (D-019)'],
  [/^tests\/(unit|helpers)\//, 'unit tests and helpers run in the Netlify build; the leader commits them (D-008)'],
  [/^supabase\/tests\/(.*\/)?(profiles|roles)_[^/]*$/, 'role-protecting test (D-018, D-019)'],
];
const SECRET_PATTERNS = [/sb_secret_[A-Za-z0-9_-]{10,}/, /sk-ant-[A-Za-z0-9_-]{10,}/, /github_pat_[A-Za-z0-9_]{20,}/, /sk_(live|test)_[A-Za-z0-9]{10,}/, /whsec_[A-Za-z0-9]{10,}/];
const MAX_FILES = 10, MAX_FILE_BYTES = 100 * 1024, MAX_TOTAL_BYTES = 200 * 1024; // one Approve batch: 20 files (D-010)
const ROLE_SQL = /profiles|role|user_role|auth\.users|security\s+definer|grant|revoke|alter\s+default\s+privileges|polic(y|ies)|row\s+level\s+security/i;

/** Returns a list of error strings (empty = valid). */
export function validateProposal(input) {
  const errors = [];
  if (!input || typeof input.summary !== 'string' || !Array.isArray(input.files)) return ['malformed proposal'];
  if (input.files.length === 0 || input.files.length > MAX_FILES) errors.push(`1-${MAX_FILES} files allowed`);
  const seen = new Set();
  let total = 0;
  for (const f of input.files) {
    const raw = String(f.path ?? '');
    const norm = path.posix.normalize(raw.replaceAll('\\', '/'));
    if (raw !== norm || norm.startsWith('../') || norm.startsWith('/') || norm.includes('\0') || raw.includes('%')) { errors.push(`unsafe path: ${raw}`); continue; }
    const lower = norm.toLowerCase();
    const hit = DENY.find(([re]) => re.test(lower));
    if (hit) { errors.push(`denied path: ${norm} (${hit[1]})`); continue; }
    if (!ALLOW.some((a) => norm.startsWith(a))) { errors.push(`path not in allow-list: ${norm}`); continue; }
    const ext = path.posix.extname(lower);
    if (!ALLOWED_EXT.includes(ext)) { errors.push(`file type not allowed: ${norm}`); continue; }
    if (seen.has(lower)) errors.push(`duplicate path: ${norm}`);
    seen.add(lower);
    const size = Buffer.byteLength(f.content ?? '', 'utf8');
    total += size;
    if (size > MAX_FILE_BYTES) errors.push(`too large: ${norm}`);
    if (SECRET_PATTERNS.some((r) => r.test(f.content ?? ''))) errors.push(`possible secret in ${norm}`);
  }
  if (total > MAX_TOTAL_BYTES) errors.push('proposal too large (over 200 KB)');
  return errors;
}

const NODE_API = /node:|child_process|require\(|process\.|writeFile|globalThis\[|import\(\s*[^'"\s]/;
/** D-018: SQL that touches roles needs an explicit security verdict; every migration file needs one; public JS using node APIs is flagged. */
export const needsRoleSqlVerdict = (files) => files.some((f) => {
  const p = f.path.toLowerCase();
  return (p.startsWith('supabase/migrations/') && p.endsWith('.sql')) || (p.endsWith('.sql') && (f.action === 'delete' || ROLE_SQL.test(f.content ?? '')));
});
export const needsNodeApiVerdict = (files) => files.some((f) => /^public\/.*\.(js|mjs)$/.test(f.path.toLowerCase()) && NODE_API.test(f.content ?? ''));

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const ok = { summary: 's', files: [{ path: 'public/index.html', content: '<h1>Hi</h1>' }] };
  assert.deepEqual(validateProposal(ok), []);
  assert.deepEqual(validateProposal({ summary: 's', files: [{ path: 'supabase/tests/bookings_rls.test.sql', content: 'select 1;' }] }), []);
  const bad = (p, c = 'x') => validateProposal({ summary: 's', files: [{ path: p, content: c }] });
  assert.match(bad('../etc/passwd')[0], /unsafe/);
  assert.match(bad('public/../.claude/agents/x.md')[0], /unsafe/);
  assert.match(bad('/public/a.js')[0], /unsafe/);
  assert.match(bad('.claude/agents/orchestrator.md')[0], /denied/);
  assert.match(bad('.github/workflows/ci.yml')[0], /denied/);
  assert.match(bad('public/.env')[0], /denied/);
  assert.match(bad('netlify.toml')[0], /denied/);
  assert.match(bad('netlify/functions/x.mts')[0], /denied/);   // customer Functions are no longer proposable
  assert.match(bad('console/netlify/functions/x.mts')[0], /D-012/);
  assert.match(bad('console/src/app.js')[0], /D-012/);
  assert.match(bad('public/sw.js')[0], /denied/);
  assert.match(bad('public/js/config.js')[0], /D-019/);
  assert.match(bad('public/dist/app.js')[0], /D-019/);
  assert.match(bad('public/sw-manifest.js')[0], /D-019/);
  assert.match(bad('supabase/tests/profiles_rls.test.sql')[0], /D-018/);
  assert.match(bad('src/random.js')[0], /allow-list/);
  assert.match(bad('public/logo.png')[0], /file type/);
  assert.match(bad('public/a.js', `const k="${'sb_secret_' + 'x'.repeat(20)}"`)[0], /secret/); // built at runtime so the repo scans clean
  assert.match(bad('public/a.js', 'x'.repeat(MAX_FILE_BYTES + 1))[0], /too large/);
  assert.deepEqual(validateProposal({ files: [] }), ['malformed proposal']);
  assert.equal(needsRoleSqlVerdict([{ path: 'supabase/migrations/1.sql', action: 'create', content: 'create policy p on t;' }]), true);
  assert.equal(needsRoleSqlVerdict([{ path: 'supabase/migrations/1.sql', action: 'create', content: 'select 1;' }]), true); // every migration
  assert.equal(needsRoleSqlVerdict([{ path: 'supabase/tests/a.test.sql', action: 'create', content: 'select 1;' }]), false);
  assert.match(bad('tests/unit/a.test.js')[0], /denied/);
  assert.match(bad('tests/helpers/h.js')[0], /denied/);
  assert.deepEqual(bad('tests/e2e/a.spec.js'), []);
  const nodeJs = (c) => needsNodeApiVerdict([{ path: 'public/js/a.js', content: c }]);
  for (const c of ["import fs from 'node:fs'", "require('x')", "process.env.X", "fs.writeFile(a)", "globalThis['x']", "import(name)"]) assert.equal(nodeJs(c), true, c);
  assert.equal(nodeJs("const m = await import('./a.js')"), false);
  console.log('example 03: allow/deny-list (D-005/D-012/D-018/D-019), traversal, size and secret checks — passed');
}
