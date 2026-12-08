// Example 03: server-side validation of a propose_change input before it is stored or committed.
// Allow-list + deny-list on normalized paths, size and count caps, no secrets.
// Runnable: `node 03-validate-proposal.mjs`
import path from 'node:path';

const ALLOW = [/^public\//, /^netlify\/functions\//, /^supabase\/migrations\//, /^supabase\/tests\//, /^docs\//, /^tests\//];
const DENY = [/^\.claude\//, /^\.github\//, /(^|\/)\.env/, /^netlify\.toml$/, /^package(-lock)?\.json$/, /(^|\/)\.git\//];
const SECRET_PATTERNS = [/sb_secret_[A-Za-z0-9_-]{10,}/, /sk-ant-[A-Za-z0-9_-]{10,}/, /github_pat_[A-Za-z0-9_]{20,}/, /sk_(live|test)_[A-Za-z0-9]{10,}/, /whsec_[A-Za-z0-9]{10,}/];
const MAX_FILES = 20, MAX_BYTES = 200 * 1024;

export function validateProposal(input) {
  const errors = [];
  if (!input || typeof input.summary !== 'string' || !Array.isArray(input.files)) return ['malformed proposal'];
  if (input.files.length === 0 || input.files.length > MAX_FILES) errors.push(`1-${MAX_FILES} files allowed`);
  const seen = new Set();
  for (const f of input.files) {
    const raw = String(f.path ?? '');
    const norm = path.posix.normalize(raw.replaceAll('\\', '/'));
    if (raw !== norm || norm.startsWith('../') || norm.startsWith('/') || norm.includes('\0')) { errors.push(`unsafe path: ${raw}`); continue; }
    if (DENY.some((r) => r.test(norm))) { errors.push(`denied path: ${norm}`); continue; }
    if (!ALLOW.some((r) => r.test(norm))) { errors.push(`path not in allow-list: ${norm}`); continue; }
    if (seen.has(norm)) errors.push(`duplicate path: ${norm}`); seen.add(norm);
    if (Buffer.byteLength(f.content ?? '', 'utf8') > MAX_BYTES) errors.push(`too large: ${norm}`);
    if (SECRET_PATTERNS.some((r) => r.test(f.content ?? ''))) errors.push(`possible secret in ${norm}`);
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const ok = { summary: 's', files: [{ path: 'public/index.html', content: '<h1>Hi</h1>' }] };
  assert.deepEqual(validateProposal(ok), []);
  const bad = (p, c = 'x') => validateProposal({ summary: 's', files: [{ path: p, content: c }] });
  assert.match(bad('../etc/passwd')[0], /unsafe/);
  assert.match(bad('public/../.claude/agents/x.md')[0], /unsafe/);
  assert.match(bad('/public/a.js')[0], /unsafe/);
  assert.match(bad('.claude/agents/orchestrator.md')[0], /denied/);
  assert.match(bad('.github/workflows/ci.yml')[0], /denied/);
  assert.match(bad('public/.env')[0], /denied/);
  assert.match(bad('netlify.toml')[0], /denied/);
  assert.match(bad('src/random.js')[0], /allow-list/);
  assert.match(bad('public/a.js', `const k="${'sb_secret_' + 'x'.repeat(20)}"`)[0], /secret/); // built at runtime so the repo scans clean
  assert.match(bad('public/a.js', 'x'.repeat(MAX_BYTES + 1))[0], /too large/);
  assert.deepEqual(validateProposal({ files: [] }), ['malformed proposal']);
  console.log('example 03: path allow/deny-list, traversal, size and secret checks — passed');
}
