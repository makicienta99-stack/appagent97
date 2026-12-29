// GET /api/proposals            -> pending proposals (no file contents), recent decided ones, deploy counter (D-007)
// GET /api/proposals?id=<id>    -> one proposal with full file contents, for the diff view
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, json } from './_lib/http.mts';
import { rateLimit } from './_lib/limits.mts';
import { getProposal, listProposals, publicView } from './_lib/proposals.mts';
import { getDeployCount, deploySummary, touchesCustomerBuild } from './_lib/deploys.mts';
import { deps } from './_lib/deps.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context);
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('proposals', gate.userId, 60);
  if (limited) return limited;
  try {
    const now = deps.now();
    const deploys = deploySummary(await getDeployCount(now), now);
    const id = new URL(req.url).searchParams.get('id');
    if (id !== null) {
      const p = await getProposal(id);
      if (!p) return fail(404, 'not_found');
      return json(200, { proposal: { ...publicView(p, { withContent: true, now }), deploys: touchesCustomerBuild(p.files.map((f) => f.path)) }, deploys });
    }
    const all = await listProposals();
    const pending = all.filter((p) => p.status === 'pending').map((p) => ({ ...publicView(p, { now }), deploys: touchesCustomerBuild(p.files.map((f) => f.path)) }));
    const recent = all.filter((p) => p.status !== 'pending').slice(0, 20).map((p) => publicView(p, { now }));
    return json(200, { proposals: pending, recent, deploys });
  } catch {
    return fail(503, 'unavailable');
  }
};

export const config: Config = { path: '/api/proposals', method: ['GET'] };
