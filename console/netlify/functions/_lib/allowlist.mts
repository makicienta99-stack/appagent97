// Proposal validation, run when a proposal is created AND again at Approve (D-002, D-005, D-006, D-012, D-018, D-019).
// Rules are enforced here in code, never in a prompt. Deny always wins; a single bad file rejects the whole proposal.

export const LIMITS = { maxFiles: 10, maxFileBytes: 100 * 1024, maxTotalBytes: 200 * 1024, maxPathLength: 200, maxSummary: 2000 } as const;
export const BATCH_MAX_FILES = 20; // D-010 item 3

// Text files only: proposal content is a UTF-8 string, so binary images (.png/.webp in docs/04 §5) are not accepted
// until a base64 blob path exists (reported as a deviation).
export const ALLOWED_EXTENSIONS = ['.html', '.css', '.js', '.mjs', '.json', '.md', '.svg', '.sql', '.txt'];

// tests/e2e/ only: tests/unit and tests/helpers run in the Netlify build (F36; also denied below as a second layer).
export const ALLOW_PREFIXES = ['public/', 'docs/', 'supabase/migrations/', 'supabase/tests/', 'tests/e2e/'];

/** Deny rules, matched against the lower-cased path. Each has a reason for the UI and the audit log. */
export const DENY_RULES: { re: RegExp; why: string }[] = [
  { re: /^console\//, why: 'console project (D-012)' },
  { re: /(^|\/)\./, why: 'dotfile or dot-directory (.claude, .github, .env, ...)' },
  { re: /^netlify\//, why: 'customer Functions (D-005)' },
  { re: /^netlify\.toml$/, why: 'netlify.toml (D-005)' },
  { re: /^scripts\//, why: 'build scripts (D-005)' },
  { re: /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/, why: 'package manifest or lockfile (D-005)' },
  { re: /^public\/console\.html$/, why: 'console UI (D-005)' },
  { re: /^public\/js\/console[^/]*\.js$/, why: 'console UI (D-005)' },
  { re: /^public\/css\/console[^/]*\.css$/, why: 'console UI (D-005)' },
  { re: /^public\/sw\.js$/, why: 'service worker (D-005)' },
  { re: /^public\/_headers$/, why: 'headers file (D-005)' },
  { re: /^public\/_redirects$/, why: 'redirects file (D-005)' },
  { re: /^public\/dist\//, why: 'generated bundle (D-019)' },
  { re: /^public\/js\/config\.js$/, why: 'generated config (D-019)' },
  { re: /^public\/sw-manifest\.js$/, why: 'generated service worker manifest (D-019)' },
  { re: /^supabase\/tests\/(.*\/)?(profiles|roles)_[^/]*$/, why: 'role-protecting test (D-018, D-019)' },
  // Vera G1 F36: tests/unit (and the helpers it imports) run INSIDE the customer Netlify build, after _headers,
  // dist/ and config.js are generated, so a test could rewrite build output or delete gate tests. tests/e2e stays open.
  { re: /^tests\/(unit|helpers)\//, why: 'runs in the Netlify build (D-005, D-008)' },
];

// Secret-looking strings (docs/04 §5, secrets-management). Built so that docs mentioning a bare prefix still pass.
export const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{10,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /gh[pousr]_[A-Za-z0-9]{30,}/,
  /sb_secret_[A-Za-z0-9_-]{10,}/,
  /sk_(live|test)_[A-Za-z0-9]{10,}/,
  /rk_(live|test)_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

// D-018: SQL that touches roles is flagged (substring, case-insensitive; over-flagging is intended).
export const ROLE_SQL = /profiles|role|user_role|auth\.users|security\s+definer|grant|revoke|alter\s+default\s+privileges|polic(y|ies)|row\s+level\s+security/i;

// Vera G1 F36 + F48: public/** JavaScript is imported by the leader's unit tests, which run in Node inside the
// Netlify build. A line that can reach Node/server APIs, or build code at run time, needs the explicit security
// verdict (like D-018 role SQL). This is a tripwire for review, not a sandbox: over-flagging is intended.
// `Function` and `global` skip English use in comments ("every Function returns ..."): followed by a space and a word.
export const SERVER_API_JS =
  /\bnode:|child_process|\brequire\s*\(|\bprocess\b|\bBuffer\b|getBuiltinModule|writeFile|\bglobalThis\b|\bglobal\b(?!\s+[A-Za-z])|constructor\s*\.\s*constructor|\[\s*['"`]constructor['"`]\s*\]|\bimport\.meta\b|\beval\b|\bFunction\b(?!\s+[A-Za-z])|prepareStackTrace/;
// Any use of the word `constructor` reaches the Function constructor ([].constructor.constructor, split across
// statements, destructured { constructor }), so it is flagged too, except a class constructor definition line.
const CONSTRUCTOR_WORD = /\bconstructor\b/;
const CLASS_CONSTRUCTOR_DEF = /^\s*constructor\s*\([^()]*\)\s*\{?\s*\}?\s*$/;
export const usesConstructor = (line: string) => CONSTRUCTOR_WORD.test(line) && !CLASS_CONSTRUCTOR_DEF.test(line);
const ANY_IMPORT_CALL = /\bimport\s*\(/g;
const LITERAL_IMPORT_CALL = /\bimport\s*\(\s*(['"])[^'"\n`$]*\1\s*\)/g;
/** True when a line has an import( whose argument is not a plain string literal. */
export function hasDynamicImport(line: string) {
  return (line.match(ANY_IMPORT_CALL)?.length ?? 0) > (line.match(LITERAL_IMPORT_CALL)?.length ?? 0);
}
/** True when a public/** JS line needs the explicit security verdict (per-line checks). */
export const serverApiLine = (line: string) => SERVER_API_JS.test(line) || usesConstructor(line) || hasDynamicImport(line);

// Vera G1 F48: module specifiers. A bare 'fs', a data:/https:/file: URL, an absolute path or a relative path that
// leaves public/ (e.g. into node_modules) loads Node code without any of the words above. Allowed: relative paths
// that stay inside public/, and the one bundled package the customer site uses. Scanned over the whole file, so a
// specifier on its own line (multi-line import) is still caught.
export const ALLOWED_BARE_IMPORTS = ['@supabase/supabase-js'];
// Whitespace and comments may sit between the keyword and the string (`from /* x */ 'fs'`). A property access
// such as supabase.from('bookings') is not an import, so a keyword right after `.` ON THE SAME LINE is skipped
// (a line ending in `.` followed by `import 'fs'` is still caught).
const GAP = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*`;
const SPECIFIER = new RegExp(String.raw`(?<!\.[ \t]*)(?<!\$)\b(?:from|import)${GAP}\(?${GAP}(['"\`])([^'"\`\n]*)\1`, 'g');
export function badImportSpecifier(filePath: string, spec: string): boolean {
  if (ALLOWED_BARE_IMPORTS.includes(spec)) return false;
  if (!/^\.{1,2}\//.test(spec) || /node_modules|\\|%|\?|#/i.test(spec)) return true;
  const out: string[] = filePath.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') { if (!out.length) return true; out.pop(); } else if (seg !== '.' && seg !== '') out.push(seg);
  }
  return out[0] !== 'public' || out.length < 2;
}
export function importFlags(filePath: string, content: string): SqlFlag[] {
  const found: SqlFlag[] = [];
  const lines = content.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) { starts.push(at); at += l.length + 1; }
  let li = 0;
  for (const m of content.matchAll(SPECIFIER)) {
    if (!badImportSpecifier(filePath, m[2])) continue;
    while (li + 1 < starts.length && starts[li + 1] <= (m.index ?? 0)) li++;
    found.push({ path: filePath, line: li + 1, text: lines[li].trim().slice(0, 200) });
    if (found.length >= 200) break;
  }
  return found;
}

export type Action = 'create' | 'update' | 'delete';
export interface ProposalFile { path: string; action: Action; content: string }
export interface SqlFlag { path: string; line: number; text: string }
export interface Flags {
  sql: SqlFlag[];
  sqlDeleted: string[];
  /** Every file under supabase/migrations/** (Vera G1 F38: keyword flags can be dodged with dynamic SQL). */
  migrations?: string[];
  /** public/** JS lines using Node/server APIs or a non-literal import() (Vera G1 F36). */
  serverApi?: SqlFlag[];
  externalOrigins: string[];
  scriptSrc: string[];
}
export type Validated = { ok: true; value: { summary: string; files: ProposalFile[] }; flags: Flags; errors: [] } | { ok: false; errors: string[] };

const bytes = (s: string) => new TextEncoder().encode(s).byteLength;

/** Path syntax and policy. Returns an error string or null. Deny is checked before allow. */
export function checkPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return 'empty path';
  const p = raw;
  if (p.length > LIMITS.maxPathLength) return `path too long: ${p.slice(0, 60)}…`;
  if (/[\u0000-\u001f\u007f]/.test(p)) return 'control character in path';
  if (p.includes('\\')) return `backslash in path: ${p}`;
  if (p.includes('%')) return `encoded character in path: ${p}`;
  if (p.startsWith('/')) return `absolute path: ${p}`;
  if (!/^[A-Za-z0-9._\-/]+$/.test(p)) return `unsupported character in path: ${p}`;
  const segs = p.split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..')) return `unsafe path: ${p}`;
  const lower = p.toLowerCase();
  const denied = DENY_RULES.find((r) => r.re.test(lower));
  if (denied) return `denied path: ${p} (${denied.why})`;
  if (!ALLOW_PREFIXES.some((a) => p.startsWith(a))) return `path not in allow-list: ${p}`;
  const dot = p.lastIndexOf('.');
  const ext = dot > p.lastIndexOf('/') ? p.slice(dot).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.includes(ext)) return `file type not allowed: ${p}`;
  return null;
}

export const isDeniedPath = (p: string) => /denied path/.test(checkPath(p) ?? '');

function findSecrets(s: string) { return SECRET_PATTERNS.some((r) => r.test(s)); }

export function flagsFor(files: ProposalFile[]): Flags {
  const flags: Flags = { sql: [], sqlDeleted: [], migrations: [], serverApi: [], externalOrigins: [], scriptSrc: [] };
  const origins = new Set<string>();
  for (const f of files) {
    const lower = f.path.toLowerCase();
    if (lower.startsWith('supabase/migrations/')) flags.migrations!.push(f.path);
    if (lower.endsWith('.sql')) {
      if (f.action === 'delete') flags.sqlDeleted.push(f.path);
      f.content.split('\n').forEach((text, i) => {
        if (ROLE_SQL.test(text)) flags.sql.push({ path: f.path, line: i + 1, text: text.trim().slice(0, 200) });
      });
    }
    if (lower.startsWith('public/') && /\.m?js$/.test(lower)) {
      const seen = new Set<number>();
      f.content.split('\n').forEach((text, i) => {
        if (serverApiLine(text)) { seen.add(i + 1); flags.serverApi!.push({ path: f.path, line: i + 1, text: text.trim().slice(0, 200) }); }
      });
      for (const x of importFlags(f.path, f.content)) if (!seen.has(x.line)) { seen.add(x.line); flags.serverApi!.push(x); }
      flags.serverApi!.sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
    }
    if (/\.(m?js|html|css|svg)$/.test(lower)) {
      for (const m of f.content.matchAll(/https?:\/\/[A-Za-z0-9.-]+(?::\d+)?/g)) origins.add(m[0].toLowerCase());
      if (/<script\b[^>]*\bsrc\s*=/i.test(f.content)) flags.scriptSrc.push(f.path);
    }
  }
  flags.externalOrigins = [...origins].sort().slice(0, 50);
  flags.serverApi = flags.serverApi!.slice(0, 200);
  return flags;
}

/**
 * True when a proposal needs the explicit security verdict (security PASS with role_sql_reviewed = true):
 * role SQL (D-018), any deleted SQL file, ANY migration (F38), or server-API JS under public/ (F36).
 * Over-flagging is intended. Approve recomputes flags from the stored content, never from stored flags.
 */
export const needsSecurityVerdict = (flags: Flags) =>
  flags.sql.length > 0 || flags.sqlDeleted.length > 0 || (flags.migrations?.length ?? 0) > 0 || (flags.serverApi?.length ?? 0) > 0;
/** Kept for existing callers: same rule as needsSecurityVerdict. */
export const needsRoleSqlVerdict = needsSecurityVerdict;

/** Validate a propose_change input (model output = untrusted). Unknown fields are rejected. */
export function validateProposal(input: unknown): Validated {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['malformed proposal'] };
  const o = input as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'summary' && k !== 'files')) return { ok: false, errors: ['unknown field in proposal'] };
  if (typeof o.summary !== 'string' || !o.summary.trim()) errors.push('summary is required');
  else if (o.summary.length > LIMITS.maxSummary) errors.push('summary is too long');
  else if (findSecrets(o.summary)) errors.push('possible secret in summary');
  if (!Array.isArray(o.files) || o.files.length === 0) return { ok: false, errors: [...errors, 'at least one file is required'] };
  if (o.files.length > LIMITS.maxFiles) errors.push(`at most ${LIMITS.maxFiles} files per proposal`);

  const files: ProposalFile[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const raw of o.files) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { errors.push('malformed file entry'); continue; }
    const f = raw as Record<string, unknown>;
    if (Object.keys(f).some((k) => !['path', 'action', 'content'].includes(k))) { errors.push('unknown field in file entry'); continue; }
    const pathErr = checkPath(f.path);
    if (pathErr) { errors.push(pathErr); continue; }
    const path = f.path as string;
    if (seen.has(path.toLowerCase())) { errors.push(`duplicate path: ${path}`); continue; }
    seen.add(path.toLowerCase());
    if (f.action !== 'create' && f.action !== 'update' && f.action !== 'delete') { errors.push(`invalid action for ${path}`); continue; }
    if (typeof f.content !== 'string') { errors.push(`content must be text: ${path}`); continue; }
    if (f.action === 'delete' && f.content !== '') { errors.push(`delete must have empty content: ${path}`); continue; }
    const size = bytes(f.content);
    if (size > LIMITS.maxFileBytes) errors.push(`file too large (over 100 KB): ${path}`);
    total += size;
    if (f.content.includes('\u0000')) errors.push(`NUL byte in content: ${path}`);
    if (findSecrets(f.content)) errors.push(`possible secret in ${path}`);
    files.push({ path, action: f.action, content: f.content });
  }
  if (total > LIMITS.maxTotalBytes) errors.push('proposal too large (over 200 KB)');
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { summary: (o.summary as string).trim(), files }, flags: flagsFor(files), errors: [] };
}
