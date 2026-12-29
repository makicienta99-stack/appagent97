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
  [/^tests\/(unit|helpers)\//, 'runs in the Netlify build (D-005, D-008)'],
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

// F36 + F48: public/** JS is imported by the leader's unit tests (Node, inside the Netlify build). A tripwire for review, NOT a sandbox.
// `Function` and `global` skip English use in comments ("every Function returns ...").
export const SERVER_API_JS =
  /\bnode:|child_process|\brequire\s*\(|\bprocess\b|\bBuffer\b|getBuiltinModule|writeFile|\bglobalThis\b|\bglobal\b(?!\s+[A-Za-z])|constructor\s*\.\s*constructor|\[\s*['"`]constructor['"`]\s*\]|\bimport\.meta\b|\beval\b|\bFunction\b(?!\s+[A-Za-z])|prepareStackTrace/;
// Any `constructor` reaches the Function constructor, so flag it, except a class constructor definition line.
export const usesConstructor = (line) => /\bconstructor\b/.test(line) && !/^\s*constructor\s*\([^()]*\)\s*\{?\s*\}?\s*$/.test(line);
const ANY_IMPORT_CALL = /\bimport\s*\(/g;
const LITERAL_IMPORT_CALL = /\bimport\s*\(\s*(['"])[^'"\n`$]*\1\s*\)/g;
/** True when a line has an import( whose argument is not a plain string literal (also catches import('./a' + n)). */
export const hasDynamicImport = (line) => (line.match(ANY_IMPORT_CALL)?.length ?? 0) > (line.match(LITERAL_IMPORT_CALL)?.length ?? 0);
export const serverApiLine = (line) => SERVER_API_JS.test(line) || usesConstructor(line) || hasDynamicImport(line);

// Module specifiers, scanned over the WHOLE file (multi-line imports). Allowed: relative paths that resolve inside public/,
// and exactly @supabase/supabase-js. Bare 'fs', data:/https:/file: URLs, absolute paths, node_modules, or ../ out of public/ are flagged.
export const ALLOWED_BARE_IMPORTS = ['@supabase/supabase-js'];
const GAP = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*`;
const SPECIFIER = new RegExp(String.raw`(?<!\.[ \t]*)(?<!\$)\b(?:from|import)${GAP}\(?${GAP}(['"\`])([^'"\`\n]*)\1`, 'g');
export function badImportSpecifier(filePath, spec) {
  if (ALLOWED_BARE_IMPORTS.includes(spec)) return false;
  if (!/^\.{1,2}\//.test(spec) || /node_modules|\\|%|\?|#/i.test(spec)) return true;
  const out = filePath.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') { if (!out.length) return true; out.pop(); } else if (seg !== '.' && seg !== '') out.push(seg);
  }
  return out[0] !== 'public' || out.length < 2;
}
export function importFlags(filePath, content) {
  const lines = content.split('\n'), starts = [];
  let at = 0;
  for (const l of lines) { starts.push(at); at += l.length + 1; }
  const found = [];
  let li = 0;
  for (const m of content.matchAll(SPECIFIER)) {
    if (!badImportSpecifier(filePath, m[2])) continue;
    while (li + 1 < starts.length && starts[li + 1] <= (m.index ?? 0)) li++;
    found.push({ path: filePath, line: li + 1 });
  }
  return found;
}

/** Mirror of flagsFor in allowlist.mts (reduced): which files need the explicit security verdict. */
export function flagsFor(files) {
  const flags = { sql: [], sqlDeleted: [], migrations: [], serverApi: [] };
  for (const f of files) {
    const lower = f.path.toLowerCase();
    if (lower.startsWith('supabase/migrations/')) flags.migrations.push(f.path);
    if (lower.endsWith('.sql')) {
      if (f.action === 'delete') flags.sqlDeleted.push(f.path);
      (f.content ?? '').split('\n').forEach((t, i) => { if (ROLE_SQL.test(t)) flags.sql.push({ path: f.path, line: i + 1 }); });
    }
    if (lower.startsWith('public/') && /\.(js|mjs)$/.test(lower)) {
      const seen = new Set();
      (f.content ?? '').split('\n').forEach((t, i) => { if (serverApiLine(t)) { seen.add(i + 1); flags.serverApi.push({ path: f.path, line: i + 1 }); } });
      for (const x of importFlags(f.path, f.content ?? '')) if (!seen.has(x.line)) { seen.add(x.line); flags.serverApi.push(x); }
    }
  }
  return flags;
}
/** D-018 + F36/F38: role SQL, any deleted SQL, ANY migration, or server-API JS under public/ needs an explicit security verdict. */
export const needsSecurityVerdict = (flags) => flags.sql.length > 0 || flags.sqlDeleted.length > 0 || flags.migrations.length > 0 || flags.serverApi.length > 0;
export const needsRoleSqlVerdict = (files) => needsSecurityVerdict(flagsFor(files)); // alias kept for old callers
export const needsNodeApiVerdict = (files) => flagsFor(files).serverApi.length > 0;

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
  for (const c of ["import fs from 'node:fs'", "require('x')", "require (x)", "process.env.X", "const p = process", "Buffer.from(a)", "process.getBuiltinModule('fs')", "fs.writeFile(a)", "globalThis['x']", "globalThis [k]", "global.x", "[].constructor.constructor('x')", "const {constructor: C} = []", "x['constructor']", "import.meta.url", "eval(s)", "new Function(s)", "Error.prepareStackTrace = f", "import(name)", "import('./a' + n)", "import fs from 'fs'", "import x from 'https://e.com/a.js'", "import x from '../../node_modules/a.js'", "import x from '../../supabase/a.js'", "import x from '/etc/a.js'", "import {\n a\n} from\n 'fs'"]) assert.equal(nodeJs(c.replaceAll('\\n', '\n')), true, c);
  for (const c of ["class A {\n  constructor(x) {\n  }\n}", "// every Function returns a result", "import { createClient } from '@supabase/supabase-js'", "import { a } from './util.js'", "import { b } from '../lib/b.js'", "const r = await supabase.from('bookings').select()", "const m = await import('./a.js')"]) assert.equal(nodeJs(c), false, c);
  assert.equal(needsRoleSqlVerdict([{ path: 'supabase/tests/a.test.sql', action: 'delete', content: '' }]), true); // deleted SQL
  console.log('example 03: allow/deny-list (D-005/D-012/D-018/D-019), traversal, size and secret checks — passed');
}
