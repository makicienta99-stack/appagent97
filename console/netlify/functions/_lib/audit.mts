// Append-only audit log in Blobs (docs/04 §5). Identity = Supabase user id + session id, never an email or a token.
// Keys are time-ordered and written with onlyIfNew, so an entry is never overwritten.
import { createHash } from 'node:crypto';
import { deps } from './deps.mts';

export type AuditAction =
  | 'auth_denied' | 'origin_denied' | 'rate_limited'
  | 'totp_failed' | 'totp_locked' | 'totp_reused'
  | 'proposal_created' | 'proposal_rejected_by_validator' | 'review_recorded' | 'review_refused'
  | 'approve_refused' | 'approve_committed' | 'deploy_warning_acknowledged' | 'deploy_override'
  | 'proposal_rejected' | 'job_started' | 'job_failed';

export interface AuditEntry {
  action: AuditAction;
  user_id?: string | null;
  session_id?: string | null;
  ip?: string | null;          // hashed before storage, never stored raw
  agent?: string;
  proposalIds?: string[];
  commitSha?: string;
  status?: number;
  code?: string;
  details?: Record<string, unknown>;
}

/** Pseudonymous, day-scoped IP hash (not anonymous: IPv4 space is small; enough to correlate one day's abuse). */
export function ipHash(ip: string | null | undefined, now = deps.now()): string | null {
  if (!ip) return null;
  const day = new Date(now).toISOString().slice(0, 10);
  return createHash('sha256').update(`cc-console:${day}:${ip}`).digest('hex').slice(0, 16);
}

/** Best effort: an audit failure never changes the response, and never logs the entry's contents. */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    const now = deps.now();
    const { ip, ...rest } = entry;
    const key = `a/${new Date(now).toISOString()}-${deps.id().slice(0, 8)}`;
    await deps.store('audit').setJSON(key, { ts: new Date(now).toISOString(), ip_hash: ipHash(ip, now), ...rest }, { onlyIfNew: true });
  } catch {
    console.error('audit: write failed');
  }
}
