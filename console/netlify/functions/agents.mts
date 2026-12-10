// GET /api/agents: the agent list (no prompts), served only after the guard (D-016 item 6).
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { json } from './_lib/http.mts';
import { rateLimit } from './_lib/limits.mts';
import { listPublicAgents } from './_lib/agents.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context);
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('agents', gate.userId, 60);
  if (limited) return limited;
  return json(200, { agents: listPublicAgents() });
};

export const config: Config = { path: '/api/agents', method: ['GET'] };
