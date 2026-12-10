// Network and storage boundaries in one place, so tests can swap them for stubs
// (Supabase, GitHub and Claude HTTP are faked at `fetch`; Blobs by an in-memory store).
import { getStore } from '@netlify/blobs';

export interface BlobStore {
  get(key: string, opts?: { type?: 'json' | 'text'; consistency?: 'strong' | 'eventual' }): Promise<unknown>;
  getWithMetadata(key: string, opts?: { type?: 'json'; consistency?: 'strong' | 'eventual' }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string } | void>;
  list(opts?: { prefix?: string }): Promise<{ blobs: { key: string; etag?: string }[] }>;
  delete?(key: string): Promise<void>;
}

export const STORES = ['proposals', 'jobs', 'ratelimits', 'audit', 'deploys', 'budget', 'lockouts'] as const;
export type StoreName = (typeof STORES)[number];

export const deps = {
  fetch: ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args)) as typeof fetch,
  store: (name: StoreName): BlobStore => getStore({ name, consistency: 'strong' }) as unknown as BlobStore,
  now: (): number => Date.now(),
  id: (): string => crypto.randomUUID().replace(/-/g, ''),
};

/** setJSON resolves to { modified } on current @netlify/blobs; older versions resolve to undefined (treated as written). */
export function wasModified(res: { modified: boolean } | void): boolean {
  return res === undefined || res === null ? true : res.modified !== false;
}
