// Monthly production-deploy counter (D-007, refined by D-015): successful production deploys of the CUSTOMER site,
// counted per Netlify billing cycle. Warn from 14, hard stop at 20 (override = TOTP code + typed phrase, D-017).
import { deps, wasModified } from './deps.mts';
import { intEnv } from './env.mts';

/**
 * The path list of the customer `ignore` command (D-015, guarded form). A batch that touches none of these does not
 * deploy the customer site and is not counted. tests/deploys.test.mjs compares this with D-015 and netlify.toml.
 */
export const CUSTOMER_BUILD_PATHS = ['public/', 'netlify/', 'scripts/', 'netlify.toml', 'package.json', 'package-lock.json'] as const;
export const WARN_AT = 14;
export const STOP_AT = 20;
export const OVERRIDE_PHRASE = 'DEPLOY OVER LIMIT';

export function touchesCustomerBuild(paths: string[]): boolean {
  return paths.some((p) => CUSTOMER_BUILD_PATHS.some((c) => (c.endsWith('/') ? p.startsWith(c) : p === c)));
}

/** Start of the billing cycle containing `now` (UTC). `day` = NETLIFY_BILLING_CYCLE_DAY, 1-28 (assumption: Netlify cycles in UTC). */
export function cycleStart(now: number, day = intEnv('NETLIFY_BILLING_CYCLE_DAY', 1, 1, 28)): Date {
  const d = new Date(now);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  if (d.getUTCDate() < day) { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  return new Date(Date.UTC(y, m, day));
}
export function nextCycleStart(now: number, day?: number): Date {
  const s = cycleStart(now, day);
  return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, s.getUTCDate()));
}
const cycleKey = (now: number) => `cycle/${cycleStart(now).toISOString().slice(0, 10)}`;

export type DeployState = 'normal' | 'warning' | 'stop';
export const deployState = (count: number): DeployState => (count >= STOP_AT ? 'stop' : count >= WARN_AT ? 'warning' : 'normal');

export async function getDeployCount(now = deps.now()): Promise<number> {
  const v = (await deps.store('deploys').get(cycleKey(now), { type: 'json', consistency: 'strong' })) as { count?: number } | null;
  return v?.count ?? 0;
}

/** Called only after the ref update succeeded. Counting before the build result errs on the safe side (D-015). */
export async function incrementDeployCount(now = deps.now()): Promise<number> {
  const store = deps.store('deploys');
  const k = cycleKey(now);
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(k, { type: 'json', consistency: 'strong' });
    const count = ((cur?.data as { count?: number } | undefined)?.count ?? 0) + 1;
    const res = await store.setJSON(k, { count, updatedAt: new Date(now).toISOString() }, cur ? (cur.etag ? { onlyIfMatch: cur.etag } : {}) : { onlyIfNew: true });
    if (wasModified(res)) return count;
  }
  throw new Error('deploy counter contention');
}

export type DeployGate =
  | { ok: true; state: DeployState; deploys: boolean; override: boolean; acknowledged: boolean }
  | { ok: false; status: number; code: 'deploy_warning_ack_required' | 'deploy_limit_reached' | 'override_phrase_mismatch' };

/**
 * D-007 thresholds on the count BEFORE this Approve. A batch that does not deploy (docs/, supabase/, tests/ only)
 * costs no credits and is never blocked. The TOTP code itself is verified earlier for every Approve.
 */
export function checkDeployGate(o: { count: number; deploys: boolean; acknowledgeWarning?: unknown; overridePhrase?: unknown }): DeployGate {
  const state = deployState(o.count);
  if (!o.deploys) return { ok: true, state, deploys: false, override: false, acknowledged: false };
  if (state === 'warning' && o.acknowledgeWarning !== true) return { ok: false, status: 409, code: 'deploy_warning_ack_required' };
  if (state === 'stop') {
    if (o.overridePhrase === undefined || o.overridePhrase === null || o.overridePhrase === '') return { ok: false, status: 409, code: 'deploy_limit_reached' };
    if (o.overridePhrase !== OVERRIDE_PHRASE) return { ok: false, status: 409, code: 'override_phrase_mismatch' };
    return { ok: true, state, deploys: true, override: true, acknowledged: true };
  }
  return { ok: true, state, deploys: true, override: false, acknowledged: state === 'warning' };
}

export function deploySummary(count: number, now = deps.now()) {
  return { used: count, limit: STOP_AT, warnAt: WARN_AT, state: deployState(count), resetsOn: nextCycleStart(now).toISOString().slice(0, 10), overridePhrase: OVERRIDE_PHRASE };
}
