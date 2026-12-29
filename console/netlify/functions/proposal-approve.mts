// POST /api/proposal-approve {proposalIds[], totpCode, acknowledgeWarning?, overridePhrase?}
// Guard + Origin, then TOTP step-up, then the D-006/D-007/D-010/D-018 checks, then one atomic commit to main.
// The ONLY place in the console that writes to GitHub. Platform rate limit: 10 / 60 s (D-016).
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { readJson } from './_lib/http.mts';
import { approveBatch } from './_lib/approve.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context, { stateChanging: true });
  if (!gate.ok) return gate.response;
  const body = await readJson(req, 8 * 1024);
  if (!body.ok) return body.response;
  return approveBatch(gate, body.value, context.ip ?? null);
};

export const config: Config = {
  path: '/api/proposal-approve',
  method: ['POST'],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
