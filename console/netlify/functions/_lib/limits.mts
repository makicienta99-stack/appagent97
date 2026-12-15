// Blobs counters: per-user rate limits for endpoints without a platform rule (D-003/D-016),
// the daily token budget, and the TOTP failure lockout (5 wrong codes -> 15 minutes, D-016 item 5).
import { createHash } from 'node:crypto';
import { deps, wasModified, type BlobStore } from './deps.mts';
import { env, intEnv } from './env.mts';
import { fail, json } from './http.mts';

/** Fixed-window counter with optimistic concurrency (knowledge/netlify-engineer/examples/03). Fails closed. */
export async function hit(store: BlobStore, key: string, limit: number, windowSec: number, now = deps.now()) {
  const windowStart = Math.floor(now / 1000 / windowSec) * windowSec;
  const k = `${key}/${windowStart}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await store.getWithMetadata(k, { type: 'json', consistency: 'strong' });
    const count = ((cur?.data as { count?: number } | undefined)?.count ?? 0) + 1;
    if (count > limit) return { allowed: false, count: count - 1 };
    const res = await store.setJSON(k, { count }, cur ? (cur.etag ? { onlyIfMatch: cur.etag } : {}) : { onlyIfNew: true });
    if (wasModified(res)) return { allowed: true, count };
  }
  return { allowed: false, count: -1 };
}

/** Per-user limit (user id is the key; the IP is not needed after the guard). Returns a 429 or null. */
export async function rateLimit(name: string, userId: string, limit: number, windowSec = 60): Promise<Response | null> {
  try {
    const r = await hit(deps.store('ratelimits'), `${name}/${userId}`, limit, windowSec);
    return r.allowed ? null : json(429, { error: 'rate_limited' }, { 'Retry-After': String(windowSec) });
  } catch {
    return fail(503, 'unavailable');
  }
}

// ---- daily token budget (AGENT_DAILY_TOKEN_BUDGET, input + output tokens per UTC day) ----
const dayKey = (now = deps.now()) => `day/${new Date(now).toISOString().slice(0, 10)}`;
export const dailyBudget = () => intEnv('AGENT_DAILY_TOKEN_BUDGET', 2_000_000, 1, 1_000_000_000);

export async function budgetLeft(): Promise<number> {
  const v = (await deps.store('budget').get(dayKey(), { type: 'json', consistency: 'strong' })) as { used?: number } | null;
  return dailyBudget() - (v?.used ?? 0);
}

export async function recordUsage(usage: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null } | undefined) {
  if (!usage) return;
  const add = (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  const store = deps.store('budget');
  const k = dayKey();
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(k, { type: 'json', consistency: 'strong' });
    const used = ((cur?.data as { used?: number } | undefined)?.used ?? 0) + add;
    const res = await store.setJSON(k, { used }, cur ? (cur.etag ? { onlyIfMatch: cur.etag } : {}) : { onlyIfNew: true });
    if (wasModified(res)) return;
  }
  console.error('budget: usage not recorded (contention)');
}

// ---- TOTP lockout ----
export const TOTP_MAX_FAILS = 5;
export const TOTP_LOCK_MS = 15 * 60 * 1000;
interface LockState { fails: number; lockedUntil: number }

export async function lockStatus(userId: string): Promise<{ locked: boolean; minutes: number }> {
  const v = (await deps.store('lockouts').get(`totp/${userId}`, { type: 'json', consistency: 'strong' })) as LockState | null;
  const left = (v?.lockedUntil ?? 0) - deps.now();
  return left > 0 ? { locked: true, minutes: Math.ceil(left / 60000) } : { locked: false, minutes: 0 };
}

export async function recordTotpFailure(userId: string): Promise<{ locked: boolean; minutes: number; fails: number }> {
  const store = deps.store('lockouts');
  const k = `totp/${userId}`;
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(k, { type: 'json', consistency: 'strong' });
    const prev = (cur?.data as LockState | undefined) ?? { fails: 0, lockedUntil: 0 };
    const fails = (prev.lockedUntil > 0 && prev.lockedUntil <= deps.now() ? 0 : prev.fails) + 1;
    const next: LockState = fails >= TOTP_MAX_FAILS ? { fails: 0, lockedUntil: deps.now() + TOTP_LOCK_MS } : { fails, lockedUntil: 0 };
    const res = await store.setJSON(k, next, cur ? (cur.etag ? { onlyIfMatch: cur.etag } : {}) : { onlyIfNew: true });
    if (wasModified(res)) return { locked: next.lockedUntil > 0, minutes: next.lockedUntil > 0 ? 15 : 0, fails };
  }
  return { locked: true, minutes: 15, fails: TOTP_MAX_FAILS }; // fail closed under contention
}

export async function clearTotpFailures(userId: string) {
  await deps.store('lockouts').setJSON(`totp/${userId}`, { fails: 0, lockedUntil: 0 });
}

// ---- TOTP replay guard (Vera G1 F43) ----
// A code is valid for ~30 s (plus clock skew), so an accepted code could be replayed inside that window. Each code
// is CLAIMED atomically (etag) before it is sent to Supabase; a repeat within TOTP_REUSE_WINDOW_STEPS is refused.
// Several recent claims are kept, so a wrong code can never push an accepted one out of the list.
export const TOTP_STEP_MS = 30_000;
export const TOTP_REUSE_WINDOW_STEPS = 3;
interface TotpClaims { used: { h: string; step: number }[] }
const codeHash = (userId: string, code: string) => createHash('sha256').update(`cc-console-totp:${userId}:${code}`).digest('hex');

/** 'ok' when this code was not used recently (and is now recorded), else 'reused'. Fails closed on contention. */
export async function claimTotpCode(userId: string, code: string): Promise<'ok' | 'reused'> {
  const store = deps.store('lockouts');
  const k = `totp-used/${userId}`;
  const h = codeHash(userId, code);
  for (let i = 0; i < 5; i++) {
    const step = Math.floor(deps.now() / TOTP_STEP_MS);
    const cur = await store.getWithMetadata(k, { type: 'json', consistency: 'strong' });
    const recent = ((cur?.data as TotpClaims | undefined)?.used ?? []).filter((u) => step - u.step < TOTP_REUSE_WINDOW_STEPS);
    if (recent.some((u) => u.h === h)) return 'reused';
    const next: TotpClaims = { used: [...recent, { h, step }].slice(-20) };
    const res = await store.setJSON(k, next, cur ? (cur.etag ? { onlyIfMatch: cur.etag } : {}) : { onlyIfNew: true });
    if (wasModified(res)) return 'ok';
  }
  return 'reused';
}

export const hasAnthropicKey = () => !!env('ANTHROPIC_API_KEY');
