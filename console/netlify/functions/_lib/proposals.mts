// Proposal records in Blobs (store "proposals", key "p/<id>"). Approve always reloads from here, never from the body.
import { deps, wasModified } from './deps.mts';
import { needsRoleSqlVerdict, type Flags, type ProposalFile } from './allowlist.mts';

export const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000; // docs/04 §4: younger than 24 hours
export const ID_RE = /^p_[a-f0-9]{12,40}$/;

export type Verdict = 'PASS' | 'FAIL';
export interface Review { verdict: Verdict; notes: string; roleSqlReviewed?: boolean; at: string; by: string; userId: string }
export interface Proposal {
  id: string;
  agent: string;
  summary: string;
  files: ProposalFile[];
  /** Blob sha of each path on main when the proposal was made (null = did not exist). Approve requires main to still match. */
  base: Record<string, string | null>;
  baseCommit: string;
  flags: Flags;
  createdAt: string;
  createdBy: string;
  status: 'pending' | 'committed' | 'rejected';
  reviews: { security?: Review; qa?: Review };
  commitSha?: string;
  decidedAt?: string;
  decidedBy?: string;
}

const store = () => deps.store('proposals');
export const newProposalId = () => `p_${deps.id().slice(0, 16)}`;

/** Save a new proposal. With a fixed id (background jobs) a retry never creates a second copy. */
export async function saveProposal(p: Proposal): Promise<{ id: string; created: boolean }> {
  const res = await store().setJSON(`p/${p.id}`, p, { onlyIfNew: true });
  return { id: p.id, created: wasModified(res) };
}

export async function getProposal(id: unknown): Promise<Proposal | null> {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  const v = await store().get(`p/${id}`, { type: 'json', consistency: 'strong' });
  return (v as Proposal | null) ?? null;
}

export async function listProposals(): Promise<Proposal[]> {
  const { blobs } = await store().list({ prefix: 'p/' });
  const all = await Promise.all(blobs.slice(0, 200).map((b) => store().get(b.key, { type: 'json', consistency: 'strong' })));
  return (all.filter(Boolean) as Proposal[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Optimistic read-modify-write (etag + onlyIfMatch), so two writers never lose each other's update. */
export async function updateProposal(id: string, mutate: (p: Proposal) => Proposal | null): Promise<Proposal | null> {
  for (let i = 0; i < 5; i++) {
    const cur = await store().getWithMetadata(`p/${id}`, { type: 'json', consistency: 'strong' });
    if (!cur?.data) return null;
    const next = mutate(structuredClone(cur.data as Proposal));
    if (!next) return null;
    const res = await store().setJSON(`p/${id}`, next, cur.etag ? { onlyIfMatch: cur.etag } : {});
    if (wasModified(res)) return next;
  }
  throw new Error('proposal update contention');
}

export const isExpired = (p: Proposal, now = deps.now()) => now - Date.parse(p.createdAt) > PROPOSAL_TTL_MS;

export type GateState = 'pass' | 'fail' | 'waiting';
export function reviewState(p: Proposal) {
  // A verdict recorded by the proposing agent itself never counts (Vera G1 F37).
  const s = (r?: Review): GateState => (!r || r.by === p.agent ? 'waiting' : r.verdict === 'PASS' ? 'pass' : 'fail');
  const roleSqlNeeded = needsRoleSqlVerdict(p.flags);
  const roleSqlOk = !roleSqlNeeded || (p.reviews.security?.verdict === 'PASS' && p.reviews.security.roleSqlReviewed === true && p.reviews.security.by !== p.agent);
  const security = s(p.reviews.security);
  const qa = s(p.reviews.qa);
  return { security, qa, roleSqlNeeded, roleSqlOk, ready: security === 'pass' && qa === 'pass' && roleSqlOk };
}

/** Line counts for the list and the confirm sheet (exact diff is computed in the browser). */
export function lineCount(s: string) { return s === '' ? 0 : s.split('\n').length; }

/** What the browser may see: no internal fields; file contents only when asked for the detail view. */
export function publicView(p: Proposal, opts: { withContent?: boolean; now?: number } = {}) {
  return {
    id: p.id,
    agent: p.agent,
    summary: p.summary,
    status: p.status,
    expired: p.status === 'pending' && isExpired(p, opts.now),
    createdAt: p.createdAt,
    files: p.files.map((f) => ({ path: f.path, action: f.action, lines: lineCount(f.content), ...(opts.withContent ? { content: f.content } : {}) })),
    flags: p.flags,
    reviews: {
      security: p.reviews.security ? { verdict: p.reviews.security.verdict, notes: p.reviews.security.notes, roleSqlReviewed: !!p.reviews.security.roleSqlReviewed, at: p.reviews.security.at } : null,
      qa: p.reviews.qa ? { verdict: p.reviews.qa.verdict, notes: p.reviews.qa.notes, at: p.reviews.qa.at } : null,
    },
    gate: reviewState(p),
    commitSha: p.commitSha ?? null,
  };
}
