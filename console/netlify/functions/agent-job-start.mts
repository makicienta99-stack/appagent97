// POST /api/agent-job-start {agent, messages} -> 202 {jobId}. Creates the job record, then invokes the background
// function with the caller's own bearer token (D-016 item 6: no internal HMAC; the background runs the same guard).
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin, siteOrigin } from './_lib/auth.mts';
import { fail, json, readJson, onlyKeys } from './_lib/http.mts';
import { rateLimit, budgetLeft, hasAnthropicKey } from './_lib/limits.mts';
import { getAgent } from './_lib/agents.mts';
import { validateMessages } from './_lib/claude.mts';
import { createJob, putJob, type Job } from './_lib/jobs.mts';
import { audit } from './_lib/audit.mts';
import { deps } from './_lib/deps.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context, { stateChanging: true });
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('job-start', gate.userId, 5);
  if (limited) return limited;
  const body = await readJson(req, 300 * 1024);
  if (!body.ok) return body.response;
  if (!onlyKeys(body.value, ['agent', 'messages'])) return fail(400, 'bad_request');
  const agent = getAgent(body.value.agent);
  if (!agent) return fail(404, 'unknown_agent');
  const messages = validateMessages(body.value.messages);
  if (!messages) return fail(400, 'bad_messages');
  if (!hasAnthropicKey()) return fail(503, 'not_configured');
  if ((await budgetLeft()) <= 0) return fail(429, 'budget_reached');

  const now = new Date(deps.now()).toISOString();
  const job: Job = {
    id: deps.id(), userId: gate.userId, agent: agent.name, messages, status: 'queued', attempts: 0,
    partialText: '', proposals: [], createdAt: now, updatedAt: now,
  };
  await createJob(job);
  const origin = siteOrigin(context);
  try {
    const res = await deps.fetch(`${origin}/api/agent-job`, {
      method: 'POST',
      headers: { Authorization: req.headers.get('authorization') ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: job.id }),
    });
    if (res.status !== 202 && !res.ok) throw new Error('trigger');
  } catch {
    job.status = 'failed';
    job.error = 'start_failed';
    await putJob(job);
    return fail(503, 'unavailable');
  }
  await audit({ action: 'job_started', user_id: gate.userId, session_id: gate.sessionId, ip: context.ip, agent: agent.name, details: { jobId: job.id } });
  return json(202, { jobId: job.id });
};

export const config: Config = { path: '/api/agent-job-start', method: ['POST'] };
