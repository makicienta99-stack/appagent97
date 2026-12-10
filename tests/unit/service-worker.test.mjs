// public/sw.js behaviour, run in a vm sandbox with a fake Cache Storage and a STUBBED fetch (docs/07 section 7, skill pwa).
import { describe, it, expect, beforeEach } from 'vitest';
import vm from 'node:vm';
import { read } from '../helpers/paths.mjs';

const ORIGIN = 'https://shop.example.test';
const SUPABASE = 'https://project-ref.supabase.co';

function makeWorker({ network = async () => new Response('net', { status: 200 }), precache = ['/', '/offline', '/css/app.css'] } = {}) {
  const listeners = {};
  const stores = new Map(); // cacheName -> Map(url -> Response)
  const puts = [];
  const netCalls = [];
  const cacheFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (req) => m.get(typeof req === 'string' ? new URL(req, ORIGIN).href : req.url)?.clone(),
      put: async (req, res) => { const url = typeof req === 'string' ? new URL(req, ORIGIN).href : req.url; puts.push(url); m.set(url, res.clone()); },
      add: async (req) => { const url = new URL(typeof req === 'string' ? req : req.url, ORIGIN).href; const r = await fetchFn(url); puts.push(url); m.set(url, r.clone()); },
      addAll: async (reqs) => { for (const r of reqs) await cacheFor(name).add(r); },
      delete: async (req) => m.delete(typeof req === 'string' ? new URL(req, ORIGIN).href : req.url),
      keys: async () => [...m.keys()].map((u) => new Request(u)),
    };
  };
  const fetchFn = async (req) => { const url = typeof req === 'string' ? req : req.url; netCalls.push(url); return network(req); };
  const caches = {
    open: async (n) => cacheFor(n),
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
    match: async (req) => { for (const [n] of stores) { const r = await cacheFor(n).match(req); if (r) return r; } return undefined; },
  };
  const self = {
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
    location: new URL(`${ORIGIN}/sw.js`), registration: {}, origin: ORIGIN,
  };
  const ctx = vm.createContext({
    self, caches, fetch: fetchFn, addEventListener: self.addEventListener, skipWaiting: self.skipWaiting, clients: self.clients, location: self.location, registration: self.registration, Request, Response, URL, Headers, Promise, console, setTimeout, clearTimeout,
    importScripts: () => { self.CC_BUILD = 'test1'; self.CC_PRECACHE = precache; },
  });
  ctx.globalThis = ctx;
  new vm.Script(read('public/sw.js'), { filename: 'public/sw.js' }).runInContext(ctx);

  const dispatch = async (type, extra = {}) => {
    const waits = []; let responded;
    const ev = { waitUntil: (p) => waits.push(Promise.resolve(p)), respondWith: (p) => { responded = Promise.resolve(p); }, ...extra };
    for (const fn of listeners[type] ?? []) fn(ev);
    await Promise.all(waits);
    return { responded: responded ? await responded : undefined, wasHandled: responded !== undefined };
  };
  return {
    stores, puts, netCalls, dispatch, self,
    install: () => dispatch('install'),
    activate: () => dispatch('activate'),
    get: async (url, init = {}, extraReq = {}) => {
      const request = new Request(url.startsWith('http') ? url : ORIGIN + url, init);
      Object.entries(extraReq).forEach(([k, v]) => Object.defineProperty(request, k, { value: v }));
      return dispatch('fetch', { request });
    },
  };
}

describe('install and activate', () => {
  it('precaches the shell into cc-shell-<build>', async () => {
    const w = makeWorker();
    await w.install();
    expect([...w.stores.keys()]).toEqual(['cc-shell-test1']);
    expect([...w.stores.get('cc-shell-test1').keys()].some((u) => u.endsWith('/offline'))).toBe(true);
  });
  it('activate deletes old cc-shell caches but keeps the current one', async () => {
    const w = makeWorker();
    await w.install();
    w.stores.set('cc-shell-old1', new Map());
    w.stores.set('cc-shell-old2', new Map());
    await w.activate();
    expect([...w.stores.keys()]).toEqual(['cc-shell-test1']);
  });
});

describe('network-only routes are never cached', () => {
  const urls = [
    `${ORIGIN}/api/checkout`,
    `${ORIGIN}/api/membership-subscribe`,
    `${SUPABASE}/rest/v1/rpc/search_cleaners`,
    `${SUPABASE}/rest/v1/bookings?select=*`,
    `${SUPABASE}/auth/v1/token?grant_type=password`,
    `${ORIGIN}/auth/callback?code=abc`,
    `${ORIGIN}/auth/callback`,
  ];
  it.each(urls)('%s: reaches the network, nothing is written to Cache Storage', async (url) => {
    const w = makeWorker();
    await w.install();
    const before = w.puts.length;
    const r = await w.get(url);
    if (r.wasHandled) expect(await r.responded.text()).toBe('net'); // straight from the network
    expect(w.puts.slice(before)).toEqual([]);
    for (const m of w.stores.values()) expect([...m.keys()].some((k) => /\/api\/|supabase|\/auth\/callback/.test(k))).toBe(false);
  });

  it('even a repeated request and a failing network never fall back to a cached API response', async () => {
    let down = false;
    const w = makeWorker({ network: async () => { if (down) throw new TypeError('offline'); return new Response('{"ok":1}'); } });
    await w.install();
    await w.get(`${ORIGIN}/api/checkout`);
    down = true;
    await w.get(`${ORIGIN}/api/checkout`).catch(() => {}); // a rejected network call is fine; a cached answer is not
    expect([...w.stores.values()].flatMap((m) => [...m.keys()]).filter((k) => k.includes('/api/'))).toEqual([]);
  });

  it('the precache list holds no /api/, Supabase or /auth/callback URL', () => {
    const w = makeWorker();
    const list = w.self.CC_PRECACHE.join(' ');
    expect(list).not.toMatch(/\/api\/|supabase|\/auth\/callback/);
  });

  it('non-GET requests are never cached', async () => {
    const w = makeWorker();
    await w.install();
    const before = w.puts.length;
    await w.get(`${ORIGIN}/css/app.css`, { method: 'POST', body: 'x' });
    expect(w.puts.slice(before)).toEqual([]);
  });
});

describe('shell and offline behaviour', () => {
  it('a failed navigation serves /offline from the cache', async () => {
    let down = false;
    const w = makeWorker({ network: async (req) => { if (down) throw new TypeError('offline'); return new Response(`page:${req.url ?? req}`); } });
    await w.install();
    down = true;
    const r = await w.get(`${ORIGIN}/bookings`, {}, { mode: 'navigate' });
    expect(r.wasHandled).toBe(true);
    expect(await r.responded.text()).toContain('/offline');
  });
  it('shell assets are served from the cache when present (stale-while-revalidate)', async () => {
    const w = makeWorker({ network: async (req) => new Response(`asset:${req.url ?? req}`) });
    await w.install();
    const r = await w.get(`${ORIGIN}/css/app.css`);
    expect(r.wasHandled).toBe(true);
    expect(await r.responded.text()).toContain('css/app.css');
  });
});
