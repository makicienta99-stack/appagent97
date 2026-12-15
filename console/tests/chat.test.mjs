// STUBBED HTTP: fake Claude Messages API (SSE), fake GitHub and fake Supabase behind deps.fetch; Blobs in memory.
// The real @anthropic-ai/sdk parses the stubbed stream. Not a live API test.
import { describe, it, expect, beforeEach } from 'vitest';
import { install, mint, req, ctx, IDS } from './helpers/fakes.mjs';
import { readSse } from '../public/js/console/sse.js';
import agentChat from '../netlify/functions/agent-chat.mts';
import jobStart from '../netlify/functions/agent-job-start.mts';
import jobBg from '../netlify/functions/agent-job-background.mts';
import jobStatus from '../netlify/functions/job-status.mts';
import agentsFn from '../netlify/functions/agents.mts';
import { getJob, putJob } from '../netlify/functions/_lib/jobs.mts';
import { deps } from '../netlify/functions/_lib/deps.mts';
import { listProposals, saveProposal, getProposal } from '../netlify/functions/_lib/proposals.mts';
import { proposalRecord } from './helpers/fakes.mjs';

let w;
let stores;
beforeEach(() => { ({ w, stores } = install()); });

const msgs = [{ role: 'user', content: 'Change the home heading to "Hello".' }];
const chat = (body, token = mint(IDS.SUPER)) => agentChat(req('/api/agent-chat', { token, method: 'POST', body }), ctx());
async function events(res) {
  const out = [];
  await readSse(res.body, (event, data) => out.push({ event, data }));
  return out;
}
const PROPOSE = { type: 'tool_use', id: 'toolu_1', name: 'propose_change', input: { summary: 'Hello heading', files: [{ path: 'public/index.html', action: 'update', content: '<h1>Hello</h1>\n' }] } };

describe('agents list', () => {
  it('lists all 13 agents with model, personality and knowledge, and never a prompt', async () => {
    const res = await agentsFn(req('/api/agents', { token: mint(IDS.SUPER) }), ctx());
    const { agents } = await res.json();
    expect(agents.length).toBe(13);
    const text = JSON.stringify(agents);
    expect(text).not.toContain('systemPrompt');
    expect(text).not.toContain('## How you work'); // prompt body text
    const ezra = agents.find((a) => a.name === 'agent-console-engineer');
    expect(ezra).toMatchObject({ firstName: 'Ezra', modelId: 'claude-opus-5-5' });
    expect(ezra.personality).toBeTruthy();
    expect(agents.find((a) => a.name === 'netlify-engineer').modelId).toBe('claude-haiku-5-5');
    expect(agents.find((a) => a.name === 'security-expert')).toMatchObject({ canPropose: false, canReview: true });
  });
});

describe('agent-chat streaming', () => {
  it('streams text, runs propose_change server-side, saves the proposal, then finishes', async () => {
    w.claude.push({ blocks: [{ type: 'text', text: 'I will change the heading.' }, PROPOSE], stop_reason: 'tool_use' });
    w.claude.push({ blocks: [{ type: 'text', text: 'Done: proposal saved.' }], stop_reason: 'end_turn' });
    const res = await chat({ agent: 'mobile-pwa-expert', messages: msgs });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const ev = await events(res);
    const text = ev.filter((e) => e.event === 'text').map((e) => e.data.delta).join('');
    expect(text).toContain('I will change the heading.');
    expect(text).toContain('Done: proposal saved.');
    const prop = ev.find((e) => e.event === 'proposal');
    expect(prop.data.files[0]).toMatchObject({ path: 'public/index.html', action: 'update' });
    expect(ev.at(-1)).toEqual({ event: 'done', data: { status: 'done' } });
    const saved = await listProposals();
    expect(saved.length).toBe(1);
    expect(saved[0]).toMatchObject({ status: 'pending', agent: 'mobile-pwa-expert', reviews: {} });
    expect(saved[0].base['public/index.html']).toBe(w.blobSha('<h1>old</h1>\n'));
    // Nothing was written to GitHub: chat only proposes.
    expect(w.calls.some((c) => c.host === 'api.github.com' && c.method !== 'GET')).toBe(false);
  });

  it('request shape: model id, adaptive thinking, explicit effort, tool_choice auto, strict tool, prompt only server-side', async () => {
    w.claude.push({ blocks: [{ type: 'text', text: 'ok' }] });
    await events(await chat({ agent: 'mobile-pwa-expert', messages: msgs }));
    const r = w.claudeRequests[0];
    expect(r.body.model).toBe('claude-sonnet-5-5');
    expect(r.body.thinking).toEqual({ type: 'adaptive' });
    expect(['low', 'medium', 'high']).toContain(r.body.output_config.effort);
    expect(r.body.tool_choice).toEqual({ type: 'auto' });
    const tool = r.body.tools.find((t) => t.name === 'propose_change');
    expect(tool.strict).toBe(true);
    expect(r.body.stream).toBe(true);
    expect(r.body.system[0].text.length).toBeGreaterThan(1000);
    expect(r.headers.authorization).toBe('Bearer stub-anthropic-key'); // SDK 1.19 sends the API key as a bearer
    expect(r.path).toMatch(/^\/v1\/messages/);
  });

  it('a proposal that hits the deny-list is rejected, reported to the agent as an error, and not saved', async () => {
    const bad = { ...PROPOSE, input: { summary: 'x', files: [{ path: 'netlify.toml', action: 'update', content: 'x' }] } };
    w.claude.push({ blocks: [bad], stop_reason: 'tool_use' });
    w.claude.push({ blocks: [{ type: 'text', text: 'Understood.' }] });
    const ev = await events(await chat({ agent: 'mobile-pwa-expert', messages: msgs }));
    expect(ev.some((e) => e.event === 'proposal_rejected')).toBe(true);
    expect(await listProposals()).toEqual([]);
    const second = w.claudeRequests[1].body.messages.at(-1).content[0];
    expect(second).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1', is_error: true });
  });

  it('security-expert cannot propose (no propose_change tool) but can record a review', async () => {
    w.claude.push({ blocks: [{ type: 'text', text: 'ok' }] });
    await events(await chat({ agent: 'security-expert', messages: msgs }));
    const names = w.claudeRequests[0].body.tools.map((t) => t.name).sort();
    expect(names).toEqual(['get_proposal', 'record_review']);
  });

  it('Vera G1 F37: qa-engineer cannot record a verdict on its own proposal; it can on another agent\'s', async () => {
    const own = proposalRecord(w, { id: 'p_c0c0c0c0c0c00001', agent: 'qa-engineer', reviews: {} });
    const other = proposalRecord(w, { id: 'p_c0c0c0c0c0c00002', reviews: {} });
    await saveProposal(own);
    await saveProposal(other);
    const review = (id, tid) => ({ type: 'tool_use', id: tid, name: 'record_review', input: { proposal_id: id, verdict: 'PASS', notes: 'tests pass', role_sql_reviewed: false } });
    w.claude.push({ blocks: [review(own.id, 'toolu_r1')], stop_reason: 'tool_use' });
    w.claude.push({ blocks: [review(other.id, 'toolu_r2')], stop_reason: 'tool_use' });
    w.claude.push({ blocks: [{ type: 'text', text: 'ok' }] });
    const ev = await events(await chat({ agent: 'qa-engineer', messages: msgs }));
    const first = w.claudeRequests[1].body.messages.at(-1).content[0];
    expect(first).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_r1', is_error: true });
    expect((await getProposal(own.id)).reviews).toEqual({});
    expect([...stores.audit.data.values()].some((x) => x.value.action === 'review_refused')).toBe(true);
    const second = w.claudeRequests[2].body.messages.at(-1).content[0];
    expect(second.is_error).toBeFalsy();
    expect((await getProposal(other.id)).reviews.qa).toMatchObject({ verdict: 'PASS', by: 'qa-engineer' });
    expect(ev.filter((e) => e.event === 'review').map((e) => e.data.proposalId)).toEqual([other.id]);
  });

  it('refusal stop_reason -> error event "refusal" and done', async () => {
    w.claude.push({ blocks: [{ type: 'text', text: '' }], stop_reason: 'refusal' });
    const ev = await events(await chat({ agent: 'mobile-pwa-expert', messages: msgs }));
    expect(ev.find((e) => e.event === 'error').data).toEqual({ code: 'refusal' });
    expect(ev.at(-1).data.status).toBe('refusal');
  });

  it('max_tokens -> warning cut_off; a possibly truncated tool call is never executed', async () => {
    w.claude.push({ blocks: [PROPOSE], stop_reason: 'max_tokens' });
    const ev = await events(await chat({ agent: 'mobile-pwa-expert', messages: msgs }));
    expect(ev.find((e) => e.event === 'warning').data.code).toBe('cut_off');
    expect(await listProposals()).toEqual([]);
  });

  it('upstream error -> generic error code, no upstream text in the stream', async () => {
    w.claude.push({ status: 400, errorType: 'invalid_request_error' });
    const res = await chat({ agent: 'mobile-pwa-expert', messages: msgs });
    const raw = await res.clone().text();
    expect(raw).not.toContain('invalid_request_error');
    const ev = await events(res);
    expect(ev.find((e) => e.event === 'error').data.code).toBe('agent_failed');
  });

  it('input validation: unknown agent 404, bad history 400, unknown keys 400', async () => {
    expect((await chat({ agent: 'nobody', messages: msgs })).status).toBe(404);
    expect((await chat({ agent: 'mobile-pwa-expert', messages: [{ role: 'assistant', content: 'x' }] })).status).toBe(400);
    expect((await chat({ agent: 'mobile-pwa-expert', messages: [{ role: 'user', content: [{ type: 'thinking' }] }] })).status).toBe(400);
    expect((await chat({ agent: 'mobile-pwa-expert', messages: msgs, system: 'x' })).status).toBe(400);
  });

  it('daily budget used up -> 429 budget_reached before any Claude call', async () => {
    install({ AGENT_DAILY_TOKEN_BUDGET: '1' });
    const { recordUsage } = await import('../netlify/functions/_lib/limits.mts');
    await recordUsage({ input_tokens: 5, output_tokens: 5 });
    const res = await chat({ agent: 'mobile-pwa-expert', messages: msgs });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('budget_reached');
  });

  it('missing API key -> 503 not_configured', async () => {
    install({ ANTHROPIC_API_KEY: undefined });
    expect((await chat({ agent: 'mobile-pwa-expert', messages: msgs })).status).toBe(503);
  });
});

describe('background jobs (docs/04 §6)', () => {
  const token = () => mint(IDS.SUPER);
  async function start() {
    const res = await jobStart(req('/api/agent-job-start', { token: token(), method: 'POST', body: { agent: 'mobile-pwa-expert', messages: msgs } }), ctx());
    expect(res.status).toBe(202);
    const { jobId } = await res.json();
    const trigger = w.calls.find((c) => c.path === '/api/agent-job');
    expect(trigger.auth).toMatch(/^Bearer /); // the caller's own token, guard runs again in the background
    return jobId;
  }
  const runBg = (jobId, t = token()) => jobBg(req('/api/agent-job', { token: t, method: 'POST', body: { jobId } }), ctx());

  it('start -> run -> done; status shows text and proposals; proposal ids derive from the job id', async () => {
    const jobId = await start();
    w.claude.push({ blocks: [{ type: 'text', text: 'Working.' }, PROPOSE], stop_reason: 'tool_use' });
    w.claude.push({ blocks: [{ type: 'text', text: 'Finished.' }] });
    expect((await runBg(jobId)).status).toBe(200);
    const st = await (await jobStatus(req(`/api/job-status?id=${jobId}`, { token: token() }), ctx())).json();
    expect(st.job.status).toBe('done');
    expect(st.job.partialText).toContain('Finished.');
    expect(st.job.proposals[0].id).toBe(`p_${jobId.slice(0, 16)}0000`);
  });

  it('idempotent: a Netlify retry of a finished job does nothing', async () => {
    const jobId = await start();
    w.claude.push({ blocks: [{ type: 'text', text: 'Once.' }] });
    await runBg(jobId);
    const before = w.claudeRequests.length;
    await runBg(jobId);
    expect(w.claudeRequests.length).toBe(before);
  });

  it('a retry after a crash re-runs but never stores a duplicate proposal', async () => {
    const jobId = await start();
    const job = await getJob(jobId);
    w.claude.push({ blocks: [PROPOSE], stop_reason: 'tool_use' }, { blocks: [{ type: 'text', text: 'a' }] });
    await runBg(jobId);
    job.status = 'running'; job.attempts = 1; // simulate a crash after the proposal was stored
    await putJob(job);
    w.claude.push({ blocks: [PROPOSE], stop_reason: 'tool_use' }, { blocks: [{ type: 'text', text: 'b' }] });
    await runBg(jobId);
    expect((await listProposals()).length).toBe(1);
  });

  const status = async (jobId) => (await (await jobStatus(req(`/api/job-status?id=${jobId}`, { token: token() }), ctx())).json()).job;
  const later = (ms) => { const t0 = Date.now(); deps.now = () => t0 + ms; };

  it('a refused token at run time changes nothing (Iris G3 R4: no unauthenticated writes), no Claude call', async () => {
    const jobId = await start();
    const expired = mint(IDS.SUPER, { exp: Math.floor(Date.now() / 1000) - 5 });
    expect((await runBg(jobId, expired)).status).toBe(401);
    expect((await jobBg(req('/api/agent-job', { method: 'POST', body: { jobId } }), ctx())).status).toBe(401); // no token at all
    expect((await jobBg(req('/api/agent-job', { token: mint(IDS.CUSTOMER), method: 'POST', body: { jobId } }), ctx())).status).toBe(403);
    const j = await getJob(jobId);
    expect(j).toMatchObject({ status: 'queued', attempts: 0 });
    expect(j.error).toBeUndefined();
    expect(w.claudeRequests.length).toBe(0);
  });

  it('job-status marks a job still queued after 2 minutes as failed "not_started" (owner only)', async () => {
    const jobId = await start();
    expect((await status(jobId)).status).toBe('queued');
    later(2 * 60 * 1000 + 1000);
    expect(await status(jobId)).toMatchObject({ status: 'failed', error: 'not_started' });
    expect([...stores.audit.data.values()].some((x) => x.value.action === 'job_failed')).toBe(true);
  });

  it('a late background run after "not_started" does nothing', async () => {
    const jobId = await start();
    later(3 * 60 * 1000);
    await status(jobId);
    deps.now = () => Date.now();
    w.claude.push({ blocks: [{ type: 'text', text: 'too late' }] });
    expect((await (await runBg(jobId)).json()).status).toBe('failed');
    expect(w.claudeRequests.length).toBe(0);
  });

  it('job-status marks a running job with no update for 16 minutes as "timed_out"; a fresh one is left alone', async () => {
    const jobId = await start();
    const job = await getJob(jobId);
    job.status = 'running';
    await putJob(job);
    later(10 * 60 * 1000);
    expect((await status(jobId)).status).toBe('running');
    later(16 * 60 * 1000 + 1000);
    expect(await status(jobId)).toMatchObject({ status: 'failed', error: 'timed_out' });
  });

  it('another user cannot read or run the job', async () => {
    const jobId = await start();
    w.roles[IDS.ADMIN] = 'super_admin'; // a second console account
    const other = mint(IDS.ADMIN);
    expect((await jobStatus(req(`/api/job-status?id=${jobId}`, { token: other }), ctx())).status).toBe(404);
    expect((await runBg(jobId, other)).status).toBe(403);
  });

  it('stops after 3 attempts', async () => {
    const jobId = await start();
    const job = await getJob(jobId);
    job.attempts = 3;
    await putJob(job);
    await runBg(jobId);
    expect((await getJob(jobId)).error).toBe('too_many_attempts');
  });
});
