// POST /api/agent-chat {agent, messages}: one streamed agent turn as Server-Sent Events (docs/04 §3).
// Events: text {delta} | proposal | proposal_rejected | review | warning {code} | error {code} | done {status}.
// Longer work goes to /api/agent-job-start (background, 15 min). Platform rate limit: 20 / 60 s (D-016).
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, readJson, onlyKeys, sse, NO_STORE } from './_lib/http.mts';
import { getAgent } from './_lib/agents.mts';
import { budgetLeft } from './_lib/limits.mts';
import { runAgentTurn, validateMessages, makeClient } from './_lib/claude.mts';
import { freshProposalId } from './_lib/tools.mts';

export const CHAT_DEADLINE_MS = 50_000; // the whole stream must end inside Netlify's 60 s limit

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context, { stateChanging: true });
  if (!gate.ok) return gate.response;
  const body = await readJson(req, 300 * 1024);
  if (!body.ok) return body.response;
  if (!onlyKeys(body.value, ['agent', 'messages'])) return fail(400, 'bad_request');
  const agent = getAgent(body.value.agent);
  if (!agent) return fail(404, 'unknown_agent');
  const messages = validateMessages(body.value.messages);
  if (!messages) return fail(400, 'bad_messages');
  const client = makeClient();
  if (!client) return fail(503, 'not_configured');
  try {
    if ((await budgetLeft()) <= 0) return fail(429, 'budget_reached');
  } catch {
    return fail(503, 'unavailable');
  }

  const enc = new TextEncoder();
  const stop = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (event: string, data: unknown) => { if (open) { try { controller.enqueue(enc.encode(sse(event, data))); } catch { open = false; } } };
      const result = await runAgentTurn({
        agent, messages, mode: 'chat', client, signal: stop.signal, deadlineMs: CHAT_DEADLINE_MS,
        ctx: { agent, userId: gate.userId, sessionId: gate.sessionId, ip: context.ip, proposalId: () => freshProposalId() },
        emit: (event, data) => send(event, event === 'text' ? { delta: data } : data),
      });
      const errors: Record<string, string> = { refusal: 'refusal', failed: 'agent_failed', rate_limited: 'rate_limited', budget: 'budget_reached', not_configured: 'not_configured' };
      if (result.status === 'cut_off') send('warning', { code: 'cut_off' });
      if (result.status === 'time_limit') send('warning', { code: 'time_limit' });
      if (errors[result.status]) send('error', { code: errors[result.status] });
      send('done', { status: result.status });
      open = false;
      try { controller.close(); } catch { /* client already gone */ }
    },
    cancel() { stop.abort(); }, // Stop button or a dropped connection ends the Claude stream too
  });
  return new Response(stream, {
    status: 200,
    headers: { ...NO_STORE, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
  });
};

export const config: Config = {
  path: '/api/agent-chat',
  method: ['POST'],
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
