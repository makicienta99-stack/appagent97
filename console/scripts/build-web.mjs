// CleanConnect Agent Console build (static shell, bundles and headers). Owner: netlify-engineer (Nico).
// Decisions: D-012 (separate project, base directory console/, no service worker, no manifest),
// D-014 (no hostnames or secrets in the repo), D-016 (the browser holds only the URL and the
// publishable key), D-019 (the console CSP is generated at build from SUPABASE_URL).
//
//   node scripts/build-web.mjs            one build (run by npm run build, after build-agents.mjs)
//   node scripts/build-web.mjs --watch    rebuild on change (used by npm run dev)
//
// It fails (exit 1) when SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is missing or malformed, when a
// secret-type key or a secret value reaches the build, when a console-forbidden file (service worker,
// manifest) exists, or when there is no console entry module. Nothing here prints a secret value.

import { context, build } from 'esbuild';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const DIST = join(PUBLIC, 'dist');
const WATCH = process.argv.includes('--watch');

// Secret-shaped patterns, built at runtime so the literal strings never appear in this source.
// Each pattern needs a realistic key body. A bare prefix is not enough: supabase-js itself contains
// the text "sb_secret_" as a key-type check, which is not a key.
const s = (...parts) => parts.join('');
const SECRET_SHAPES = [
  [new RegExp(s('sb_', 'secret_') + '[A-Za-z0-9_-]{16,}'), 'Supabase secret key'],
  [new RegExp(s('sk-', 'ant-') + '[A-Za-z0-9_-]{20,}'), 'Anthropic API key'],
  [new RegExp(s('github_', 'pat_') + '[A-Za-z0-9_]{20,}'), 'GitHub personal access token'],
  [new RegExp(s('sk_', 'live_') + '[A-Za-z0-9]{16,}'), 'Stripe live secret key'],
  [new RegExp(s('sk_', 'test_') + '[A-Za-z0-9]{16,}'), 'Stripe test secret key'],
  [new RegExp(s('-----', 'BEGIN ') + '[A-Z ]*PRIVATE KEY' + s('-----')), 'PEM private key block'],
];
// Console secrets live in Functions scope only (D-012, D-014). The build must never see them.
const FORBIDDEN_BUILD_ENV = [
  'SUPABASE_SECRET_KEY', 'SESSION_SECRET', 'CONSOLE_PASSWORD_HASH',
  'ANTHROPIC_API_KEY', 'GITHUB_TOKEN',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
];
// Values of these must not appear in anything under public/ (checked by value, never printed).
const SECRET_VALUE_NAMES = FORBIDDEN_BUILD_ENV;

// Files the console must never ship: it has no service worker and no installable manifest (D-012).
const FORBIDDEN_FILES = ['sw.js', 'sw-manifest.js', 'manifest.webmanifest'];

function fail(message) {
  console.error(`build-web: ${message}`);
  process.exit(1);
}

function warn(message) {
  console.warn(`build-web: warning: ${message}`);
}

function requireEnv(name) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    fail(`${name} is not set. Locally, put it in console/.env (copy .env.example). On Netlify, set it in the UI for the Builds scope.`);
  }
  return raw.trim();
}

// Returns the origin only: https, or http for local Supabase on 127.0.0.1 or localhost.
function supabaseOrigin(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail('SUPABASE_URL is not a valid URL.');
  }
  const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    fail('SUPABASE_URL must use https. http is allowed only for local Supabase on 127.0.0.1 or localhost.');
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    fail('SUPABASE_URL must be the bare project URL, with no path, query or credentials.');
  }
  if (url.hostname.toLowerCase().includes('your-project')) {
    fail('SUPABASE_URL still holds the template placeholder. Set your project URL.');
  }
  return url.origin;
}

// The role claim of a legacy JWT-shaped key, or null. Never prints the key.
function jwtRole(key) {
  const parts = key.split('.');
  if (parts.length !== 3 || !key.startsWith('eyJ')) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role ?? null;
  } catch {
    return null;
  }
}

function checkPublishableKey(key) {
  if (/\s/.test(key)) fail('SUPABASE_PUBLISHABLE_KEY contains whitespace.');
  if (key.startsWith(s('sb_', 'publishable_'))) return;
  const role = jwtRole(key);
  if (role === 'anon') {
    warn('SUPABASE_PUBLISHABLE_KEY is a legacy anon key. It is public by design, but use the sb_publishable_ key where you can.');
    return;
  }
  if (role === 'service_role' || key.startsWith(s('sb_', 'secret_'))) {
    fail('SUPABASE_PUBLISHABLE_KEY holds a secret-level key. Only the publishable key may reach the build (D-016).');
  }
  for (const [shape] of SECRET_SHAPES) {
    if (shape.test(key)) fail('SUPABASE_PUBLISHABLE_KEY matches a secret pattern. Only the publishable key may reach the build.');
  }
  fail('SUPABASE_PUBLISHABLE_KEY must start with sb_publishable_.');
}

function checkForbiddenBuildEnv() {
  // Netlify sets NETLIFY=true in its builds. Locally, a developer may keep console secrets in console/.env.
  if (process.env.NETLIFY !== 'true') return;
  const present = FORBIDDEN_BUILD_ENV.filter((name) => (process.env[name] ?? '') !== '');
  if (present.length > 0) {
    fail(`these variables must not be in the Builds scope: ${present.join(', ')}. Set them for Functions scope only (D-012, D-014).`);
  }
}

function buildId() {
  // Netlify sets COMMIT_REF. Locally, 'dev' is used.
  const ref = process.env.COMMIT_REF;
  if (!ref) return 'dev';
  return /^[0-9a-f]{7,40}$/i.test(ref) ? ref.slice(0, 7).toLowerCase() : 'dev';
}

function consoleEntries() {
  const dir = join(PUBLIC, 'js');
  if (!existsSync(dir)) fail('console/public/js/ does not exist. Console entry modules are public/js/console-*.js.');
  const files = readdirSync(dir).filter((f) => f.startsWith('console-') && f.endsWith('.js')).sort();
  if (files.length === 0) fail('no console entry modules in public/js/console-*.js.');
  return files.map((f) => join(dir, f));
}

function assertShell() {
  if (!existsSync(join(PUBLIC, 'index.html'))) fail('console/public/index.html is missing. The console is a single page.');
  for (const file of FORBIDDEN_FILES) {
    if (existsSync(join(PUBLIC, file))) fail(`public/${file} must not exist on the console. It has no service worker and no manifest (D-012).`);
  }
}

// Non-watch builds always rewrite every generated file, so a second build run overwrites anything
// a test changed (gate, F36). Watch builds write only on change: esbuild watches these files as
// inputs, so an unconditional rewrite would trigger another rebuild, forever.
function writeGenerated(file, content) {
  if (WATCH && existsSync(file) && readFileSync(file, 'utf8') === content) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

// config.js must exist before the bundle, because console modules import it.
function writeConfig(origin, key, id) {
  const config = [
    '// Generated by scripts/build-web.mjs from the build environment. Do not edit. Gitignored (D-019).',
    `export const SUPABASE_URL = ${JSON.stringify(origin)};`,
    `export const SUPABASE_PUBLISHABLE_KEY = ${JSON.stringify(key)};`,
    `export const BUILD_ID = ${JSON.stringify(id)};`,
    '',
  ].join('\n');
  writeGenerated(join(PUBLIC, 'js', 'config.js'), config);
}

// Static headers apply only to files Netlify serves itself. Every console Function sets its own
// Cache-Control: no-store and security headers (docs/03-architecture.md, console section).
function writeHeaders(origin) {
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' ${origin}`,
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ');
  const headers = [
    '# Generated by scripts/build-web.mjs (D-012, D-019). Do not edit. Gitignored.',
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  Strict-Transport-Security: max-age=63072000; includeSubDomains',
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: camera=(), geolocation=(), microphone=()',
    '  Cross-Origin-Opener-Policy: same-origin',
    '  Cache-Control: no-store',
    '',
  ].join('\n');
  writeGenerated(join(PUBLIC, '_headers'), headers);
}

// Scan everything under public/ for secret shapes and for the actual values of secret env vars.
function scanPublic() {
  const secretValues = SECRET_VALUE_NAMES
    .map((name) => ({ name, value: (process.env[name] ?? '').trim() }))
    .filter((v) => v.value.length >= 8);
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const abs = join(dir, entry);
      if (statSync(abs).isDirectory()) {
        walk(abs);
        continue;
      }
      const text = readFileSync(abs, 'utf8');
      const rel = relative(ROOT, abs).split(sep).join('/');
      for (const [shape, label] of SECRET_SHAPES) {
        if (shape.test(text)) hits.push(`${rel}: matches the pattern of a ${label}`);
      }
      for (const { name, value } of secretValues) {
        if (text.includes(value)) hits.push(`${rel}: contains the value of ${name}`);
      }
    }
  };
  walk(PUBLIC);
  if (hits.length > 0) fail(`secret scan failed on the built console public/ folder:\n  ${hits.join('\n  ')}`);
}

function esbuildOptions(entries, production) {
  return {
    absWorkingDir: ROOT,
    entryPoints: entries,
    outdir: DIST,
    entryNames: '[name]',
    chunkNames: 'chunks/[name]-[hash]',
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: production,
    sourcemap: false,
    metafile: true,
    logLevel: 'warning',
    define: { 'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development') },
  };
}

async function main() {
  checkForbiddenBuildEnv();
  const origin = supabaseOrigin(requireEnv('SUPABASE_URL'));
  const key = requireEnv('SUPABASE_PUBLISHABLE_KEY');
  checkPublishableKey(key);
  assertShell();
  const entries = consoleEntries();
  const id = buildId();
  const production = !WATCH;

  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  writeConfig(origin, key, id);
  writeHeaders(origin);

  if (WATCH) {
    const ctx = await context(esbuildOptions(entries, production));
    await ctx.watch();
    console.log(`build-web: watching ${entries.length} console entries (BUILD_ID ${id}).`);
    process.on('SIGINT', async () => { await ctx.dispose(); process.exit(0); });
    return;
  }

  const result = await build(esbuildOptions(entries, production));
  scanPublic();
  console.log(`build-web: ${entries.length} console entries, ${Object.keys(result.metafile.outputs).length} bundle files, BUILD_ID ${id}. Headers written to public/_headers.`);
}

main().catch((err) => {
  console.error('build-web: failed:', err?.message ?? err);
  process.exit(1);
});
