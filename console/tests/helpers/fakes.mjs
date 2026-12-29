// STUBBED HTTP for console tests. Nothing here talks to a real service:
//  - Supabase Auth/PostgREST/MFA, GitHub REST and the Claude Messages API are fakes behind ONE fetch (deps.fetch);
//  - Netlify Blobs is an in-memory store with etag / onlyIfNew / onlyIfMatch semantics (deps.store).
// The real @supabase/supabase-js and @anthropic-ai/sdk run against these fakes, so request shapes are exercised.
import { generateKeyPairSync, createSign, createHash } from 'node:crypto';
import { deps } from '../../netlify/functions/_lib/deps.mts';

// ---------------- Netlify Blobs (in memory) ----------------
export function memStore() {
  const data = new Map();
  let n = 0;
  return {
    data,
    async get(key) { return data.has(key) ? structuredClone(data.get(key).value) : null; },
    async getWithMetadata(key) { return data.has(key) ? { data: structuredClone(data.get(key).value), etag: data.get(key).etag } : null; },
    async setJSON(key, value, opts = {}) {
      if (opts.onlyIfNew && data.has(key)) return { modified: false };
      if (opts.onlyIfMatch && data.get(key)?.etag !== opts.onlyIfMatch) return { modified: false };
      const etag = `"e${++n}"`;
      data.set(key, { value: structuredClone(value), etag });
      return { modified: true, etag };
    },
    async list({ prefix = '' } = {}) { return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, etag: data.get(key).etag })) }; },
    async delete(key) { data.delete(key); },
  };
}

export const SUPA_URL = 'https://stub-project.supabase.co';
export const SUPA_KEY = 'sb_publishable_stub';
export const SITE = 'https://console.stub.netlify.app';
export const IDS = {
  SUPER: 'aaaaaaaa-0000-4000-8000-000000000001',
  ADMIN: 'bbbbbbbb-0000-4000-8000-000000000002',
  CUSTOMER: 'cccccccc-0000-4000-8000-000000000003',
  FACTOR: 'dddddddd-0000-4000-8000-000000000004',
};
export const GOOD_CODE = '123456';
/** The fake authenticator accepts any code starting with 1 (codes starting with 0 are wrong). Each call to
 * freshCode() returns a new valid code, since the console refuses a reused code (Vera G1 F43). */
let codeN = 0;
export const freshCode = () => `1${String(++codeN % 100000).padStart(5, '0')}`;

const b64u = (b) => Buffer.from(b).toString('base64url');
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'stub-k1', alg: 'ES256', use: 'sig' };

/** A real ES256-signed Supabase-shaped access token (signed by the fake project's key). */
export function mint(sub, { aal = 'aal2', url = SUPA_URL, exp = Math.floor(Date.now() / 1000) + 600 } = {}) {
  const head = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'stub-k1' }));
  const body = b64u(JSON.stringify({ sub, role: 'authenticated', aud: 'authenticated', exp, iss: `${url}/auth/v1`, aal, session_id: 'sess-1' }));
  const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64u(sig)}`;
}
const subOf = (auth) => { try { return JSON.parse(Buffer.from(auth.split(' ')[1].split('.')[1], 'base64url')).sub; } catch { return null; } };

// ---------------- the world behind fetch ----------------
export function createWorld() {
  const w = {
    calls: [],
    roles: { [IDS.SUPER]: 'super_admin', [IDS.ADMIN]: 'admin', [IDS.CUSTOMER]: 'customer' },
    supabaseDown: false,
    totpCalls: 0,
    // GitHub fake repo
    gh: {
      head: 'c0ffee0000000000000000000000000000000001',
      tree: 'tree000000000000000000000000000000000001',
      files: { 'public/index.html': '<h1>old</h1>\n', 'docs/README.md': '# Docs\n' },
      patchStatus: 200,
      newCommit: 'c0ffee0000000000000000000000000000000002',
    },
    // Claude fake: queue of scripted responses, one per Messages API call
    claude: [],
    claudeRequests: [],
  };
  const blobSha = (c) => createHash('sha1').update(`blob ${Buffer.byteLength(c)}\0${c}`).digest('hex');
  w.blobSha = blobSha;

  w.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    const method = (init.method ?? (typeof input === 'object' && input.method) ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers ?? (typeof input === 'object' ? input.headers : undefined));
    let bodyText = init.body ?? null;
    if (bodyText === null && typeof input === 'object' && input.body) bodyText = await input.text();
    const call = { host: url.host, method, path: url.pathname + url.search, auth: headers.get('authorization'), apikey: headers.get('apikey'), body: bodyText };
    w.calls.push(call);
    // Credentials sent anywhere must never be a Supabase secret key (prompts may MENTION the prefix; headers may not).
    if (`${call.auth} ${call.apikey}`.includes(['sb', 'secret'].join('_'))) throw new Error('secret key must never be sent');

    // ---- Supabase ----
    if (url.origin === SUPA_URL || url.host.endsWith('.supabase.co')) {
      if (w.supabaseDown) return new Response('boom', { status: 503 });
      if (url.pathname === '/auth/v1/.well-known/jwks.json') return Response.json({ keys: [jwk] });
      const sub = subOf(call.auth ?? '');
      if (url.pathname === '/auth/v1/user') {
        return Response.json({ id: sub, aud: 'authenticated', role: 'authenticated', factors: sub === IDS.SUPER ? [{ id: IDS.FACTOR, factor_type: 'totp', status: 'verified' }] : [] });
      }
      if (url.pathname === '/rest/v1/profiles') {
        const wanted = url.searchParams.get('id')?.replace('eq.', '');
        return Response.json(sub === wanted && w.roles[sub] ? [{ role: w.roles[sub] }] : []);
      }
      const m = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(url.pathname);
      if (m && method === 'POST') {
        w.totpCalls++;
        if (m[1] !== IDS.FACTOR) return Response.json({ code: 'mfa_factor_not_found' }, { status: 404 });
        if (m[2] === 'challenge') return Response.json({ id: 'chal-1', type: 'totp', expires_at: 0 });
        const b = JSON.parse(bodyText);
        return /^1\d{5}$/.test(b.code) ? Response.json({ access_token: 'new-session-not-used' }) : Response.json({ code: 'mfa_verification_failed' }, { status: 422 });
      }
      return new Response('unexpected supabase path', { status: 500 });
    }

    // ---- GitHub ----
    if (url.host === 'api.github.com') {
      const base = '/repos/stub-owner/stub-repo';
      const p = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : null;
      if (call.auth !== 'Bearer ghp_stub_not_real') return new Response('bad auth', { status: 401 });
      if (p === '/git/ref/heads/main' && method === 'GET') return Response.json({ object: { sha: w.gh.head } });
      if (p?.startsWith('/git/commits/') && method === 'GET') return Response.json({ tree: { sha: w.gh.tree } });
      if (p?.startsWith('/contents/') && method === 'GET') {
        const path = decodeURIComponent(p.slice('/contents/'.length));
        const c = w.gh.files[path];
        if (c === undefined) return Response.json({ message: 'Not Found' }, { status: 404 });
        return Response.json({ type: 'file', sha: blobSha(c), encoding: 'base64', content: Buffer.from(c).toString('base64') });
      }
      if (p === '/git/trees' && method === 'POST') return Response.json({ sha: 'tree000000000000000000000000000000000002' }, { status: 201 });
      if (p === '/git/commits' && method === 'POST') return Response.json({ sha: w.gh.newCommit }, { status: 201 });
      if (p === '/git/refs/heads/main' && method === 'PATCH') {
        if (w.gh.patchStatus !== 200) return Response.json({ message: 'Update is not a fast forward' }, { status: w.gh.patchStatus });
        w.gh.head = JSON.parse(bodyText).sha;
        return Response.json({ object: { sha: w.gh.head } });
      }
      return new Response('unexpected github path', { status: 500 });
    }

    // ---- Claude Messages API (streaming) ----
    if (url.host === 'api.anthropic.com') {
      w.claudeRequests.push({ path: url.pathname + url.search, headers: Object.fromEntries(headers), body: JSON.parse(bodyText) });
      const next = w.claude.shift();
      if (!next) return Response.json({ type: 'error', error: { type: 'api_error', message: 'no script' } }, { status: 500 });
      if (next.status) return Response.json({ type: 'error', error: { type: next.errorType ?? 'api_error', message: 'stub' } }, { status: next.status });
      return new Response(claudeSse(next), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }

    // ---- the console's own background trigger ----
    if (url.origin === SITE && url.pathname === '/api/agent-job') return new Response(null, { status: 202 });
    return new Response('unexpected host', { status: 500 });
  };
  return w;
}

/** Build a Messages API SSE body: blocks = [{type:'text', text}|{type:'tool_use', id, name, input}], stop_reason. */
export function claudeSse({ blocks = [], stop_reason = 'end_turn' }) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  let out = ev('message_start', { message: { id: 'msg_stub', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  blocks.forEach((b, index) => {
    if (b.type === 'text') {
      out += ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      for (const piece of b.text.match(/.{1,8}/gs) ?? []) out += ev('content_block_delta', { index, delta: { type: 'text_delta', text: piece } });
    } else {
      out += ev('content_block_start', { index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } });
      const json = JSON.stringify(b.input);
      for (let i = 0; i < json.length; i += 40) out += ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: json.slice(i, i + 40) } });
    }
    out += ev('content_block_stop', { index });
  });
  out += ev('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 20 } });
  out += ev('message_stop', {});
  return out;
}

/** Install the world: fetch + in-memory Blobs + env. Returns the world and the stores. */
export function install(env = {}) {
  const w = createWorld();
  const stores = {};
  deps.fetch = w.fetch;
  deps.store = (name) => (stores[name] ??= memStore());
  deps.now = () => Date.now();
  const base = {
    SUPABASE_URL: SUPA_URL,
    SUPABASE_PUBLISHABLE_KEY: SUPA_KEY,
    GITHUB_TOKEN: 'ghp_stub_not_real',
    GITHUB_OWNER: 'stub-owner',
    GITHUB_REPO: 'stub-repo',
    GITHUB_BRANCH: 'main',
    ANTHROPIC_API_KEY: 'stub-anthropic-key',
    AGENT_DAILY_TOKEN_BUDGET: '1000000',
  };
  for (const [k, v] of Object.entries({ ...base, ...env })) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  return { w, stores };
}

export const ctx = (over = {}) => ({ ip: '203.0.113.9', site: { url: SITE }, ...over });

export function req(path, { token, method = 'GET', body, origin = SITE, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  if (origin) h.origin = origin;
  return new Request(`${SITE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

/** A stored proposal in the shape handleProposeChange writes (base = blob shas on main now). */
export function proposalRecord(w, over = {}) {
  const files = over.files ?? [{ path: 'public/index.html', action: 'update', content: '<h1>new</h1>\n' }];
  const base = {};
  for (const f of files) base[f.path] = w.gh.files[f.path] === undefined ? null : w.blobSha(w.gh.files[f.path]);
  const id = over.id ?? `p_${Math.random().toString(16).slice(2, 10).padEnd(8, '0')}abcd1234`;
  const pass = (by) => ({ verdict: 'PASS', notes: 'ok', at: new Date().toISOString(), by, userId: IDS.SUPER });
  return {
    id, agent: 'mobile-pwa-expert', summary: 'Change the heading', files, base, baseCommit: w.gh.head,
    flags: { sql: [], sqlDeleted: [], externalOrigins: [], scriptSrc: [] },
    createdAt: new Date().toISOString(), createdBy: IDS.SUPER, status: 'pending',
    reviews: { security: pass('security-expert'), qa: pass('qa-engineer') },
    ...over,
    ...(over.files ? { files, base: over.base ?? base } : {}),
  };
}
