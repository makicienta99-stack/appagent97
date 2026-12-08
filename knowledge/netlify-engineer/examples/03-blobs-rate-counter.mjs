// Example 03: a per-IP fixed-window counter in Netlify Blobs for endpoints beyond the 2 Free-plan
// rate-limit rules. Uses strong consistency + onlyIfMatch/onlyIfNew (optimistic concurrency).
// Runnable: `node 03-blobs-rate-counter.mjs` — the self-test uses an in-memory store that follows the
// documented get/set semantics. In a Function: `import { getStore } from '@netlify/blobs'`.

export async function hit(store, key, { limit, windowSec, now = Date.now() }) {
  const windowStart = Math.floor(now / 1000 / windowSec) * windowSec;
  const k = `${key}/${windowStart}`;               // keys: no leading '/', ≤ 600 bytes
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await store.getWithMetadata(k, { type: 'json', consistency: 'strong' });
    const count = (cur?.data?.count ?? 0) + 1;
    if (count > limit) return { allowed: false, count: count - 1 };
    const opts = cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true };
    const res = await store.setJSON(k, { count }, opts);
    if (res.modified) return { allowed: true, count };
    // someone else wrote first: retry with the new etag
  }
  return { allowed: false, count: -1 };             // fail closed under heavy contention
}

export async function rateLimited(req, context, getStore) {
  const store = getStore({ name: 'rate-counters', consistency: 'strong' });
  const r = await hit(store, `agent-status/${context.ip}`, { limit: 30, windowSec: 60 });
  return r.allowed ? null : new Response('Too many requests', { status: 429, headers: { 'Retry-After': '60' } });
}

// ---- self-test ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  class MemStore {           // mirrors the documented contract: modified/etag, onlyIfMatch, onlyIfNew, null when missing
    m = new Map(); n = 0;
    async getWithMetadata(k) { const v = this.m.get(k); return v ? { data: JSON.parse(v.body), etag: v.etag, metadata: {} } : null; }
    async setJSON(k, val, { onlyIfMatch, onlyIfNew } = {}) {
      const cur = this.m.get(k);
      if (onlyIfNew && cur) return { modified: false };
      if (onlyIfMatch && cur?.etag !== onlyIfMatch) return { modified: false };
      const etag = `"e${++this.n}"`; this.m.set(k, { body: JSON.stringify(val), etag }); return { modified: true, etag };
    }
  }
  const store = new MemStore();
  const t = 1_700_000_000_000;
  const results = await Promise.all(Array.from({ length: 8 }, () => hit(store, 'ip-1', { limit: 5, windowSec: 60, now: t })));
  assert.equal(results.filter((r) => r.allowed).length, 5, 'exactly 5 allowed even with concurrent hits');
  assert.equal((await hit(store, 'ip-2', { limit: 5, windowSec: 60, now: t })).allowed, true, 'separate key per IP');
  assert.equal((await hit(store, 'ip-1', { limit: 5, windowSec: 60, now: t + 61_000 })).allowed, true, 'new window resets');
  const res = await rateLimited(new Request('https://x'), { ip: '1.2.3.4' }, () => ({ getWithMetadata: async () => ({ data: { count: 30 }, etag: '"x"' }), setJSON: async () => ({ modified: true }) }));
  assert.equal(res.status, 429);
  console.log('example 03: Blobs counter with onlyIfMatch/onlyIfNew under concurrency — passed');
}
