// POST /api/proposal-reject {proposalId}: marks a pending proposal rejected. Nothing is committed.
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, json, readJson, onlyKeys } from './_lib/http.mts';
import { rateLimit } from './_lib/limits.mts';
import { getProposal, updateProposal, ID_RE } from './_lib/proposals.mts';
import { audit } from './_lib/audit.mts';
import { deps } from './_lib/deps.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context, { stateChanging: true });
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('reject', gate.userId, 10);
  if (limited) return limited;
  const body = await readJson(req, 4096);
  if (!body.ok) return body.response;
  const id = body.value.proposalId;
  if (!onlyKeys(body.value, ['proposalId']) || typeof id !== 'string' || !ID_RE.test(id)) return fail(400, 'bad_request');
  if (!(await getProposal(id))) return fail(404, 'not_found');
  const updated = await updateProposal(id, (p) => {
    if (p.status !== 'pending') return null;
    p.status = 'rejected';
    p.decidedAt = new Date(deps.now()).toISOString();
    p.decidedBy = gate.userId;
    return p;
  });
  if (!updated) return fail(409, 'not_pending');
  await audit({ action: 'proposal_rejected', user_id: gate.userId, session_id: gate.sessionId, ip: context.ip, agent: updated.agent, proposalIds: [id] });
  return json(200, { id, status: 'rejected' });
};

export const config: Config = { path: '/api/proposal-reject', method: ['POST'] };
