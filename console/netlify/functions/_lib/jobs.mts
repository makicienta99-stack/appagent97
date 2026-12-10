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

/** Deterministic proposal id for the n-th proposal of a job, so a Netlify retry never stores a duplicate. */
export const jobProposalId = (jobId: string, n: number) => `p_${jobId.slice(0, 16)}${n.toString(16).padStart(4, '0')}`;

export function jobView(j: Job) {
  return {
    id: j.id, agent: j.agent, status: j.status, partialText: j.partialText.slice(-60_000),
    proposals: j.proposals, result: j.result ?? null, error: j.error ?? null, updatedAt: j.updatedAt,
  };
}
