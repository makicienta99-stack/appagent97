// Agent definitions, generated at build by scripts/build-agents.mjs and bundled into the Functions (D-016 item 6).
// agents.public.json has no prompts; agents.server.json (with prompts) is only ever read here, server-side.
import publicAgents from '../_generated/agents.public.json';
import serverAgents from '../_generated/agents.server.json';

export interface PublicAgent {
  name: string; firstName: string; description: string; model: string; modelId: string; modelFamily: string;
  effort: string | null; personality: string; skills: string[];
  knowledge: { docs: { file: string; title: string }[]; examples: { file: string; title: string }[] };
  canPropose: boolean; canReview: boolean;
}
export interface ServerAgent extends PublicAgent { systemPrompt: string }

export const ALLOWED_MODEL_IDS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

export const listPublicAgents = (): PublicAgent[] => publicAgents as PublicAgent[];

export function getAgent(name: unknown): ServerAgent | null {
  if (typeof name !== 'string' || !/^[a-z0-9-]{1,64}$/.test(name)) return null;
  const a = (serverAgents as ServerAgent[]).find((x) => x.name === name);
  if (!a || !ALLOWED_MODEL_IDS.includes(a.modelId)) return null;
  return a;
}
