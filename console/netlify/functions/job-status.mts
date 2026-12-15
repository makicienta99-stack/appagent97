// GET /api/job-status?id=<jobId>: progress of the caller's own background job (the browser polls every 2-3 s).
// Only here, after the guard and the owner check, is a stale job marked failed: queued > 2 min (never started,
// e.g. the forwarded token was refused) or running with no update for 16 min. No unauthenticated caller can
// change a job's state (Iris G3 R4).
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, json } from './_lib/http.mts';
import { rateLimit } from './_lib/limits.mts';
import { getJob, jobView, staleReason, updateJob } from './_lib/jobs.mts';
import { audit } from './_lib/audit.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context);
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('job-status', gate.userId, 60);
  if (limited) return limited;
  const job = await getJob(new URL(req.url).searchParams.get('id'));
  if (!job || job.userId !== gate.userId) return fail(404, 'not_found');
  const reason = staleReason(job);
  if (!reason) return json(200, { job: jobView(job) });
  try {
    const failed = await updateJob(job.id, (j) => {
      if (!staleReason(j)) return null; // the background run moved it on in the meantime
      j.status = 'failed';
      j.error = staleReason(j) ?? 'timed_out';
      return j;
    });
    if (failed) await audit({ action: 'job_failed', user_id: gate.userId, agent: failed.agent, details: { jobId: failed.id, error: failed.error } });
    return json(200, { job: jobView(failed ?? (await getJob(job.id)) ?? job) });
  } catch {
    return fail(503, 'unavailable');
  }
};

export const config: Config = { path: '/api/job-status', method: ['GET'] };
