// CleanConnect SF customer site build. Owner: netlify-engineer (Nico).
// Decisions: D-001, D-008 (the build is the gate), D-014 (no hostnames or secrets in the repo),
// D-016 (browser holds only the URL and the publishable key), D-019 (generated config, headers
// and bundles are gitignored and deny-listed).
//
//   node scripts/build-web.mjs            one build
//   node scripts/build-web.mjs --watch    rebuild on change (used by npm run dev)
//
// It fails (exit 1) when SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is missing or malformed, when a
// secret-type key or a secret value reaches the build, or when a file the service worker precaches is missing.
// Nothing here prints a secret value. Secret-shaped strings are built at runtime so this file
// does not contain them.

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
// Env names that must never be present in the build environment on Netlify (D-014, D-016).
// Customer secrets live in Functions scope only, so the build never sees them.
const FORBIDDEN_BUILD_ENV = [
  'SUPABASE_SECRET_KEY', 'SESSION_SECRET', 'CONSOLE_PASSWORD_HASH',
  'ANTHROPIC_API_KEY', 'GITHUB_TOKEN',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
  'BACKGROUND_CHECK_API_KEY', 'BACKGROUND_CHECK_WEBHOOK_SECRET',
];
// Values of these must not appear in anything under public/ (checked by value, never printed).
const SECRET_VALUE_NAMES = FORBIDDEN_BUILD_ENV;

// Pages the service worker precaches (spec §7). Each must exist, or sw.js install fails.
const PRECACHE_FILES = {
  '/': 'index.html',
  '/offline': 'offline.html',
  '/css/tokens.css': 'css/tokens.css',
  '/css/app.css': 'css/app.css',
  '/i18n/en.json': 'i18n/en.json',
  '/i18n/es.json': 'i18n/es.json',
};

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
    fail(`${name} is not set. Locally, put it in .env (copy .env.example). On Netlify, set it in the UI for the Builds scope.`);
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
  // Netlify sets NETLIFY=true in its builds. Locally, a developer may have other keys in .env for the console.
  if (process.env.NETLIFY !== 'true') return;
  const present = FORBIDDEN_BUILD_ENV.filter((name) => (process.env[name] ?? '') !== '');
  if (present.length > 0) {
    fail(`these variables must not be in the Builds scope: ${present.join(', ')}. Remove the Builds scope for them (D-014).`);
  }
}

function buildId() {
  // Netlify sets COMMIT_REF. Locally, 'dev' keeps the service worker cache name stable during development.
  const ref = process.env.COMMIT_REF;
  if (!ref) return 'dev';
  return /^[0-9a-f]{7,40}$/i.test(ref) ? ref.slice(0, 7).toLowerCase() : 'dev';
}

function pageEntries() {
  const dir = join(ROOT, 'public', 'js', 'pages');
  if (!existsSync(dir)) fail('public/js/pages/ does not exist. Each page needs one entry module (spec §2).');
  const files = readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
  if (files.length === 0) fail('no page entry modules in public/js/pages/*.js.');
  return files.map((f) => join(dir, f));
}

function assertNoConsoleFiles() {
  const found = [];
  if (existsSync(join(PUBLIC, 'console.html'))) found.push('console.html');
  for (const [dirRel, prefix] of [['js', 'console'], ['css', 'console']]) {
    const dir = join(PUBLIC, dirRel);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.startsWith(prefix)) found.push(`${dirRel}/${f}`);
  }
  if (found.length > 0) {
    fail(`console files found on the customer site: public/${found.join(', public/')}. Console code lives only in console/ (D-012).`);
  }
}

function assertPrecacheFiles() {
  for (const [url, file] of Object.entries(PRECACHE_FILES)) {
    if (!existsSync(join(PUBLIC, file))) fail(`precache target ${url} needs public/${file}, which is missing.`);
  }
  if (!existsSync(join(PUBLIC, 'sw.js'))) fail('public/sw.js is missing. The service worker is required (pwa skill).');
}

// Non-watch builds always rewrite every generated file, so a second build run overwrites anything
// a test changed (gate, F36). Watch builds write only on change: esbuild watches these files as
// inputs, so an unconditional rewrite would trigger another rebuild, forever.
function writeGenerated(file, content) {
  if (WATCH && existsSync(file) && readFileSync(file, 'utf8') === content) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

// config.js must exist before the bundle, because pages import it.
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

// Needs the bundle's file list (precache) and writes after each build: sw-manifest.js and _headers.
function writeOutputs(origin, id, distUrls) {
  const precache = [...Object.keys(PRECACHE_FILES), ...distUrls];
  const swManifest = [
    '// Generated by scripts/build-web.mjs. Imported by public/sw.js with importScripts. Gitignored (D-019).',
    `self.CC_BUILD = ${JSON.stringify(id)};`,
    `self.CC_PRECACHE = ${JSON.stringify(precache, null, 2)};`,
    '',
  ].join('\n');
  writeGenerated(join(PUBLIC, 'sw-manifest.js'), swManifest);

  // Static headers apply only to files Netlify serves itself. Functions set their own (spec §6).
  // sw.js has its Cache-Control in netlify.toml; keep the two files disjoint.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${origin}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  const headers = [
    '# Generated by scripts/build-web.mjs (D-019). Do not edit. Gitignored.',
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  Strict-Transport-Security: max-age=63072000; includeSubDomains',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  Permissions-Policy: camera=(), geolocation=(), microphone=()',
    '  Cross-Origin-Opener-Policy: same-origin',
    '',
    '/dist/*',
    '  Cache-Control: no-cache',
    '',
    '/sw-manifest.js',
    '  Cache-Control: no-cache',
    '',
    '/manifest.webmanifest',
    '  Content-Type: application/manifest+json',
    '',
  ].join('\n');
  writeGenerated(join(PUBLIC, '_headers'), headers);
}

// Distribution URLs of the bundle outputs (for the precache list), relative to public/.
function distUrlsFromMetafile(metafile) {
  return Object.keys(metafile.outputs)
    .filter((out) => out.endsWith('.js'))
    .map((out) => '/' + relative(PUBLIC, join(ROOT, out)).split(sep).join('/'))
    .sort();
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
  if (hits.length > 0) fail(`secret scan failed on the built public/ folder:\n  ${hits.join('\n  ')}`);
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
  assertNoConsoleFiles();
  assertPrecacheFiles();
  const entries = pageEntries();
  const id = buildId();
  const production = !WATCH;

  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  writeConfig(origin, key, id);

  if (WATCH) {
    const ctx = await context({
      ...esbuildOptions(entries, production),
      plugins: [{
        name: 'cc-outputs',
        setup(b) {
          b.onEnd((result) => {
            if (result.errors.length === 0) writeOutputs(origin, id, distUrlsFromMetafile(result.metafile));
          });
        },
      }],
    });
    await ctx.watch();
    console.log(`build-web: watching ${entries.length} page entries (BUILD_ID ${id}).`);
    process.on('SIGINT', async () => { await ctx.dispose(); process.exit(0); });
    return;
  }

  const result = await build(esbuildOptions(entries, production));
  const urls = distUrlsFromMetafile(result.metafile);
  writeOutputs(origin, id, urls);
  scanPublic();
  console.log(`build-web: ${entries.length} pages, ${urls.length} bundle files, BUILD_ID ${id}. Headers written to public/_headers.`);
}

main().catch((err) => {
  console.error('build-web: failed:', err?.message ?? err);
  process.exit(1);
});
