// Network-layer stubs for the Agent Console. LABELLED STUBS: they replace /api/agent-chat, /api/proposals and friends
// with deterministic data. The response SHAPES below are QA's reading of docs/04 and docs/07 section 8; Ezra owns
// the real contract. If a shape differs, change it HERE (one place) and keep the UI tests.
import { walk, read, parseFrontmatter, exists } from './paths.mjs';

const hdr = { 'cache-control': 'no-store' };
const j = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: hdr, body: JSON.stringify(body) });

/** The 13 agents as build-agents.mjs would publish them, derived from the repo files (not hand-typed). */
export function agentsFixture() {
  return walk('.claude/agents', { filter: (f) => f.endsWith('.md') }).map((f) => {
    const fm = parseFrontmatter(read(f));
    const list = (sub) => (exists('knowledge', fm.name, sub) ? walk(`knowledge/${fm.name}/${sub}`).map((p) => ({ file: p.split('/').slice(3).join('/'), title: p.split('/').pop() })) : []);
    return { name: fm.name, firstName: fm.personality.split(':')[0], description: fm.description, model: fm.model, modelId: `claude-${fm.model}`,
      personality: fm.personality, skills: fm.skills ?? [], knowledge: { docs: list('docs'), examples: list('examples') },
      canPropose: /Write|Edit/.test(fm.tools ?? ''), canReview: ['security-expert', 'qa-engineer'].includes(fm.name) };
  });
}

const FILE = (path, added, removed) => ({ path, added, removed,
  patch: [{ type: 'context', n: 11, text: 'const form = $("#zip");' }, { type: 'removed', n: 12, text: 'const z = el.value;' }, { type: 'added', n: 12, text: 'const z = el.value.trim();' }].slice(0, 3),
  denied: false });

export const PROPOSALS = {
  deploys: { used: 7, limit: 20, resetsOn: '2027-01-01' },
  proposals: [
    { id: 'p-ready', title: 'Trim ZIP input', agent: 'mobile-pwa-expert', agentFirstName: 'Kai', status: 'ready', files: [FILE('public/js/pages/search.js', 1, 1)],
      reviews: { security: 'PASS', qa: 'PASS' }, flags: { sql: false }, touchesProduction: true },
    { id: 'p-waiting', title: 'Add index', agent: 'supabase-integration-expert', agentFirstName: 'Rafael', status: 'pending', files: [FILE('supabase/migrations/20270101000000_idx.sql', 2, 0)],
      reviews: { security: 'PASS', qa: 'WAITING' }, flags: { sql: true }, touchesProduction: false },
  ],
};

/** STUB the console data endpoints. `agents` is left to the real backend unless `stubAgents` is true. */
export async function stubConsoleApi(page, { stubAgents = false, proposals = PROPOSALS } = {}) {
  const calls = { approve: [], chat: [] };
  if (stubAgents) await page.route('**/api/agents', (r) => j(r, { agents: agentsFixture() }));
  await page.route('**/api/proposals', (r) => j(r, proposals));
  await page.route('**/api/proposal-approve', async (r) => {
    const body = r.request().postDataJSON();
    calls.approve.push(body);
    if (!body?.code || String(body.code) !== '123456') return j(r, { error: 'invalid_code' }, 403);
    return j(r, { commit: 'abc1234def', url: 'https://github.example.test/o/r/commit/abc1234def', deploysUsed: 8 });
  });
  await page.route('**/api/agent-chat', async (r) => {
    calls.chat.push(r.request().postDataJSON());
    const sse = (e, d) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', ...hdr },
      body: sse('delta', { text: 'Stubbed reply: ' }) + sse('delta', { text: 'done.' }) + sse('done', {}) });
  });
  return calls;
}
