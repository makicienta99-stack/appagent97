// POST /api/agent-job {jobId}: background function (15 min; the caller gets 202 at once; Netlify retries a failed
// run after 1 and 2 minutes). Runs the SAME guard on the forwarded bearer token (D-016 item 6). Idempotent:
// a finished job is never re-run, and proposal ids are derived from the job id so a retry never duplicates one.
// It never commits anything: approval is always a separate, human-triggered call.
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, json } from './_lib/http.mts';
import { getAgent } from './_lib/agents.mts';
import { runAgentTurn } from './_lib/claude.mts';
import { getJob, putJob, jobProposalId, MAX_ATTEMPTS } from './_lib/jobs.mts';
import { audit } from './_lib/audit.mts';
import { deps } from './_lib/deps.mts';

export const JOB_DEADLINE_MS = 14 * 60 * 1000;

async function readJobId(req: Request): Promise<string | null> {
  try {
    const text = await req.text();
    if (text.length > 1024) return null;
    const v = JSON.parse(text) as { jobId?: unknown };
    return typeof v?.jobId === 'string' ? v.jobId : null;
  } catch { return null; }
}

/** A queued/running job whose token was missing or expired is marked failed ("sign in again"); nothing else is touched. */
async function failForAuth(req: Request) {
  const job = await getJob(await readJobId(req));
  if (job && (job.status === 'queued' || job.status === 'running')) {
    job.status = 'failed';
    job.error = 'sign_in_again';
    await putJob(job);
  }
}

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context);
  if (!gate.ok) { await failForAuth(req).catch(() => {}); return gate.response; }
  const job = await getJob(await readJobId(req));
  if (!job) return fail(404, 'not_found');
  if (job.userId !== gate.userId) return fail(403, 'not_allowed');
  if (job.status === 'done' || job.status === 'failed') return json(200, { status: job.status }); // idempotent retry
  const agent = getAgent(job.agent);
  job.attempts += 1;
  if (!agent || job.attempts > MAX_ATTEMPTS) {
    job.status = 'failed';
    job.error = agent ? 'too_many_attempts' : 'unknown_agent';
    await putJob(job);
    await audit({ action: 'job_failed', user_id: gate.userId, agent: job.agent, details: { jobId: job.id, error: job.error } });
    return json(200, { status: job.status });
  }
  job.status = 'running';
  job.partialText = '';
  job.proposals = [];
  await putJob(job);

  let lastWrite = 0;
  const flush = async (force = false) => {
    if (!force && deps.now() - lastWrite < 2000) return;
    lastWrite = deps.now();
    await putJob(job).catch(() => {});
  };
  const result = await runAgentTurn({
    agent, messages: job.messages, mode: 'job', deadlineMs: JOB_DEADLINE_MS,
    ctx: { agent, userId: gate.userId, sessionId: gate.sessionId, ip: context.ip, proposalId: (n) => jobProposalId(job.id, n) },
    emit: (event, data) => {
      if (event === 'text') { job.partialText += String(data); void flush(); }
      if (event === 'proposal') {
        const p = data as { id: string; summary: string; files: unknown[] };
        if (!job.proposals.some((x) => x.id === p.id)) job.proposals.push({ id: p.id, summary: p.summary.slice(0, 300), files: p.files.length });
        void flush(true);
      }
    },
  });
  job.status = ['done', 'cut_off', 'time_limit'].includes(result.status) ? 'done' : 'failed';
  job.result = { status: result.status };
  if (job.status === 'failed') job.error = result.status;
  await putJob(job);
  return json(200, { status: job.status });
};

export const config: Config = { path: '/api/agent-job', method: ['POST'], background: true };
