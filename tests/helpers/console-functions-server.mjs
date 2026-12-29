// Runs the REAL console Functions (console/netlify/functions/*.mts) locally, because the Netlify CLI is not available.
//   node tests/helpers/console-functions-server.mjs <port>      (needs SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY)
// Real: the guard (Supabase getClaims/getUser/profiles/aal2), routing, rate limits, TOTP step-up code, validation.
// Faked on purpose, at the `deps` boundary the code itself exposes for tests:
//   * Netlify Blobs -> an in-memory store (optionally seeded with ONE pending proposal that passed security + QA);
//   * fetch -> only the Supabase host is reachable. EVERY other host (GitHub, Anthropic, ...) is refused and recorded
//     at GET /__harness/outbound, so a test can prove nothing tried to commit or call Claude.
// GITHUB_* and ANTHROPIC_* are never read from this process: the Functions see them unset and fail closed.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

// The Functions import generated JSON without an import attribute (Netlify's bundler allows it, plain Node does not).
register('data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export async function load(url, context, next) {
  if (url.startsWith('file:') && url.endsWith('.json')) return { format: 'json', shortCircuit: true, source: await fs.readFile(fileURLToPath(url), 'utf8') };
  return next(url, context);
}`));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FN = path.join(ROOT, 'console/netlify/functions');
const STATIC = path.join(ROOT, 'console/public');
const port = Number(process.argv[2] ?? 4174);
for (const k of Object.keys(process.env)) if (/^(GITHUB_|ANTHROPIC_)/.test(k)) delete process.env[k];
const SUPA_HOST = new URL(process.env.SUPABASE_URL).host;

const { deps } = await import(pathToFileURL(path.join(FN, '_lib/deps.mts')));

// ---- in-memory Blobs ----
const stores = new Map();
const memStore = (name) => {
  if (!stores.has(name)) stores.set(name, new Map());
  const m = stores.get(name);
  let n = 0;
  return {
    async get(key) { return m.get(key)?.v ?? null; },
    async getWithMetadata(key) { const e = m.get(key); return e ? { data: e.v, etag: e.etag } : null; },
    async setJSON(key, v, o = {}) {
      const cur = m.get(key);
      if (o.onlyIfNew && cur) return { modified: false };
      if (o.onlyIfMatch && cur?.etag !== o.onlyIfMatch) return { modified: false };
      const etag = `e${++n}-${Date.now()}`;
      m.set(key, { v: structuredClone(v), etag });
      return { modified: true, etag };
    },
    async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, etag: m.get(key).etag })) }; },
    async delete(key) { m.delete(key); },
  };
};
const cache = new Map();
deps.store = (name) => { if (!cache.has(name)) cache.set(name, memStore(name)); return cache.get(name); };

// ---- fetch: Supabase only ----
const outbound = [];
const realFetch = globalThis.fetch;
deps.fetch = async (input, init) => {
  const host = new URL(typeof input === 'string' ? input : input.url ?? String(input)).host;
  if (host === SUPA_HOST) return realFetch(input, init);
  outbound.push(host);
  throw new TypeError('blocked by the test harness: only the Supabase host is reachable');
};
// supabase-js inside the guard uses global fetch unless handed one; keep it limited to Supabase too.
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  const host = url.host;
  // F50: only real loopback (localhost or a 127.x.y.z address), never a name that merely starts with "127."
  const loopback = url.hostname === 'localhost' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(url.hostname);
  if (host === SUPA_HOST || loopback) return realFetch(input, init);
  outbound.push(host);
  return Promise.reject(new TypeError('blocked by the test harness'));
};

if (process.env.HARNESS_SEED_PROPOSAL) {
  const now = new Date().toISOString();
  const review = (by) => ({ verdict: 'PASS', notes: `${by}: harness fixture`, at: now, by, userId: '00000000-0000-4000-8000-000000000001' });
  await deps.store('proposals').setJSON('p/p_0123456789abcdef', {
    id: 'p_0123456789abcdef', agent: 'mobile-pwa-expert', summary: 'QA harness note\nA docs-only fixture that must never be committed.',
    files: [{ path: 'docs/qa-harness-note.md', action: 'create', content: '# QA harness note\n' }], base: { 'docs/qa-harness-note.md': null }, baseCommit: '0'.repeat(40),
    flags: { sql: [], sqlDeleted: [], migrations: [], serverApi: [], externalOrigins: [], scriptSrc: [] },
    createdAt: now, createdBy: '00000000-0000-4000-8000-000000000001', status: 'pending',
    reviews: { security: review('security-expert'), qa: review('qa-engineer') },
  });
}

// ---- routes from each Function's own `config` ----
const routes = [];
for (const f of (await fs.readdir(FN)).filter((x) => x.endsWith('.mts'))) {
  const mod = await import(pathToFileURL(path.join(FN, f)));
  const c = mod.config;
  if (c?.path && typeof mod.default === 'function') routes.push({ path: c.path, methods: c.method ?? ['GET', 'POST'], handler: mod.default });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const tryFile = async (p) => { try { return (await fs.stat(p)).isFile() ? await fs.readFile(p) : null; } catch { return null; } };

http.createServer(async (req, res) => {
  const origin = `http://${req.headers.host}`;
  const url = new URL(req.url, origin);
  if (url.pathname === '/__harness/outbound') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(outbound)); }
  const route = routes.find((r) => r.path === url.pathname);
  if (route) {
    if (!route.methods.includes(req.method)) { res.writeHead(405); return res.end(); }
    const chunks = []; for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
    try {
      const r = await route.handler(request, { ip: req.socket.remoteAddress, site: { url: origin }, waitUntil: () => {}, geo: {}, requestId: 'harness', params: {} });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) { for await (const c of r.body) res.write(c); }
      return res.end();
    } catch (e) { console.error('function threw', e?.message); res.writeHead(500); return res.end('{"error":"server_error"}'); }
  }
  let rel = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  if (rel.includes('..')) { res.writeHead(400); return res.end(); }
  const candidates = [rel === '/' ? '/index.html' : rel, `${rel}.html`, `${rel}/index.html`];
  if (/^\/(agents|proposals|auth)(\/|$)/.test(rel)) candidates.push('/index.html');
  let body = null; let file = null;
  for (const c of candidates) { body = await tryFile(path.join(STATIC, c)); if (body) { file = c; break; } }
  if (!body) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  res.end(body);
}).listen(port, '127.0.0.1', () => console.log(`console + functions on http://127.0.0.1:${port} (${routes.length} routes)`));
