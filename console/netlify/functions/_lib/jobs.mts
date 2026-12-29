// Background agent jobs (docs/04 §6): record in Blobs store "jobs", key "j/<jobId>".
import { deps, wasModified } from './deps.mts';
import type { ChatMessage } from './claude.mts';

export const JOB_ID_RE = /^[a-f0-9]{32}$/;
export const MAX_ATTEMPTS = 3;

export interface Job {
  id: string;
  userId: string;
  agent: string;
  messages: ChatMessage[];
  status: 'queued' | 'running' | 'done' | 'failed';
  attempts: number;
  partialText: string;
  proposals: { id: string; summary: string; files: number }[];
  result?: { status: string };
  error?: string;
  createdAt: string;
  updatedAt: string;
}

const store = () => deps.store('jobs');

export async function createJob(job: Job) {
  return wasModified(await store().setJSON(`j/${job.id}`, job, { onlyIfNew: true }));
}

export async function getJob(id: unknown): Promise<Job | null> {
  if (typeof id !== 'string' || !JOB_ID_RE.test(id)) return null;
  return ((await store().get(`j/${id}`, { type: 'json', consistency: 'strong' })) as Job | null) ?? null;
}

export async function putJob(job: Job) {
  job.updatedAt = new Date(deps.now()).toISOString();
  await store().setJSON(`j/${job.id}`, job);
}

/**
 * Optimistic read-modify-write (etag + onlyIfMatch), so job-status and the background run never overwrite each
 * other's status change. `mutate` returns null to leave the job as it is.
 */
export async function updateJob(id: string, mutate: (j: Job) => Job | null): Promise<Job | null> {
  if (!JOB_ID_RE.test(id)) return null;
  for (let i = 0; i < 5; i++) {
    const cur = await store().getWithMetadata(`j/${id}`, { type: 'json', consistency: 'strong' });
    if (!cur?.data) return null;
    const next = mutate(structuredClone(cur.data as Job));
    if (!next) return null;
    next.updatedAt = new Date(deps.now()).toISOString();
    const res = await store().setJSON(`j/${id}`, next, cur.etag ? { onlyIfMatch: cur.etag } : {});
    if (wasModified(res)) return next;
  }
  throw new Error('job update contention');
}

/** A job still queued after this long never started (trigger lost, or the forwarded token was refused). */
export const QUEUED_TIMEOUT_MS = 2 * 60 * 1000;
/** A running job not updated for this long is dead (background limit 15 min, plus margin). */
export const RUNNING_STALE_MS = 16 * 60 * 1000;

/** Which stale state a job is in, or null. Used by job-status, which only ever runs for the job's owner. */
export function staleReason(j: Job, now = deps.now()): 'not_started' | 'timed_out' | null {
  if (j.status === 'queued' && now - Date.parse(j.createdAt) > QUEUED_TIMEOUT_MS) return 'not_started';
  if (j.status === 'running' && now - Date.parse(j.updatedAt) > RUNNING_STALE_MS) return 'timed_out';
  return null;
}

/** Deterministic proposal id for the n-th proposal of a job, so a Netlify retry never stores a duplicate. */
export const jobProposalId = (jobId: string, n: number) => `p_${jobId.slice(0, 16)}${n.toString(16).padStart(4, '0')}`;

export function jobView(j: Job) {
  return {
    id: j.id, agent: j.agent, status: j.status, partialText: j.partialText.slice(-60_000),
    proposals: j.proposals, result: j.result ?? null, error: j.error ?? null, updatedAt: j.updatedAt,
  };
}
