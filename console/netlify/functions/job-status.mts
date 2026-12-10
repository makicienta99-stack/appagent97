// GET /api/job-status?id=<jobId>: progress of the caller's own background job (the browser polls every 2-3 s).
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, json } from './_lib/http.mts';
import { rateLimit } from './_lib/limits.mts';
import { getJob, jobView } from './_lib/jobs.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context);
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('job-status', gate.userId, 60);
  if (limited) return limited;
  const job = await getJob(new URL(req.url).searchParams.get('id'));
  if (!job || job.userId !== gate.userId) return fail(404, 'not_found');
  return json(200, { job: jobView(job) });
};

export const config: Config = { path: '/api/job-status', method: ['GET'] };
