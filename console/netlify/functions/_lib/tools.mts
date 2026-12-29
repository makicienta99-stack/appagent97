// Tools the console offers to agents, and their server-side handlers. Tool input is model output: untrusted.
// propose_change only STORES a proposal (nothing is committed); record_review is the only way a verdict is written (D-010).
import { validateProposal, type ProposalFile } from './allowlist.mts';
import { audit } from './audit.mts';
import { githubConfig, getHead, getBlobShas } from './github.mts';
import { saveProposal, getProposal, updateProposal, newProposalId, publicView, ID_RE, type Proposal } from './proposals.mts';
import type { ServerAgent } from './agents.mts';
import { deps } from './deps.mts';

export const PROPOSE_CHANGE = {
  name: 'propose_change',
  description:
    'Propose file changes for the leader to review in the Agent Console. Nothing is written or committed until the leader approves after security and QA review. Give the FULL new content of every file (empty string for delete). Use repo-relative paths.',
  strict: true,
  eager_input_streaming: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'files'],
    properties: {
      summary: { type: 'string', description: 'One paragraph: what changes and why.' },
      files: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['path', 'action', 'content'],
          properties: {
            path: { type: 'string', description: 'Repo-relative path, e.g. public/css/app.css' },
            action: { type: 'string', enum: ['create', 'update', 'delete'] },
            content: { type: 'string', description: 'Full new file contents (empty for delete).' },
          },
        },
      },
    },
  },
} as const;

export const GET_PROPOSAL = {
  name: 'get_proposal',
  description: 'Read a pending proposal (summary, every file with its full proposed content, and the D-018 SQL flags) so you can review it.',
  strict: true,
  input_schema: {
    type: 'object', additionalProperties: false, required: ['proposal_id'],
    properties: { proposal_id: { type: 'string', description: 'Proposal id, e.g. p_1a2b3c4d5e6f7a8b' } },
  },
} as const;

export const RECORD_REVIEW = {
  name: 'record_review',
  description:
    'Record your review verdict on a proposal after reading it with get_proposal. PASS only if you found no blocking issue. Set role_sql_reviewed to true only if you are the security reviewer and you explicitly reviewed every flagged item: role-related SQL lines (D-018), every migration file, and any flagged server-API JavaScript under public/. You cannot review a proposal your own agent made.',
  strict: true,
  input_schema: {
    type: 'object', additionalProperties: false, required: ['proposal_id', 'verdict', 'notes', 'role_sql_reviewed'],
    properties: {
      proposal_id: { type: 'string' },
      verdict: { type: 'string', enum: ['PASS', 'FAIL'] },
      notes: { type: 'string', description: 'Findings with severity, or why it passes.' },
      role_sql_reviewed: { type: 'boolean' },
    },
  },
} as const;

export function toolsFor(agent: ServerAgent) {
  const tools: object[] = [];
  if (agent.canPropose) tools.push(PROPOSE_CHANGE);
  if (agent.canReview) tools.push(GET_PROPOSAL, RECORD_REVIEW);
  return tools;
}

export interface ToolCtx {
  agent: ServerAgent;
  userId: string;
  sessionId?: string;
  ip?: string | null;
  /** Deterministic id for the n-th proposal of this run (background retries), or a fresh one. */
  proposalId: (n: number) => string;
  emit: (event: string, data: unknown) => void;
}
export interface ToolOutcome { content: string; is_error?: boolean }

const err = (content: string): ToolOutcome => ({ content, is_error: true });

export async function handleProposeChange(input: unknown, ctx: ToolCtx, n: number): Promise<ToolOutcome> {
  if (!ctx.agent.canPropose) return err('This agent cannot propose changes.');
  const v = validateProposal(input);
  if (!v.ok) {
    await audit({ action: 'proposal_rejected_by_validator', user_id: ctx.userId, session_id: ctx.sessionId, ip: ctx.ip, agent: ctx.agent.name, details: { errors: v.errors.slice(0, 10) } });
    ctx.emit('proposal_rejected', { errors: v.errors.slice(0, 10) });
    return err(`Proposal rejected, nothing was saved:\n- ${v.errors.slice(0, 10).join('\n- ')}`);
  }
  const cfg = githubConfig();
  if (!cfg) return err('The console cannot read main right now, so the proposal was not saved. Tell the leader.');
  let head: { commitSha: string };
  let base: Record<string, string | null>;
  try {
    head = await getHead(cfg);
    base = await getBlobShas(cfg, v.value.files.map((f) => f.path), head.commitSha);
  } catch {
    return err('The console could not read the current files on main, so the proposal was not saved. Try again later.');
  }
  const mismatch = v.value.files.filter((f: ProposalFile) => (f.action === 'create') !== (base[f.path] === null));
  if (mismatch.length) {
    return err(`Action does not match main: ${mismatch.map((f) => `${f.path} (${f.action}, ${base[f.path] === null ? 'does not exist' : 'already exists'})`).join('; ')}. Use create for new files and update/delete for existing ones.`);
  }
  const p: Proposal = {
    id: ctx.proposalId(n), agent: ctx.agent.name, summary: v.value.summary, files: v.value.files,
    base, baseCommit: head.commitSha, flags: v.flags, createdAt: new Date(deps.now()).toISOString(),
    createdBy: ctx.userId, status: 'pending', reviews: {},
  };
  const saved = await saveProposal(p);
  if (saved.created) {
    await audit({ action: 'proposal_created', user_id: ctx.userId, session_id: ctx.sessionId, ip: ctx.ip, agent: ctx.agent.name, proposalIds: [p.id] });
  }
  const view = publicView(p);
  ctx.emit('proposal', { id: p.id, summary: p.summary, files: view.files, flags: p.flags });
  return { content: `Saved as proposal ${p.id}. It is pending review by security-expert and qa-engineer; the leader approves it in the console. Do not submit the same change again.` };
}

export async function handleGetProposal(input: unknown, ctx: ToolCtx): Promise<ToolOutcome> {
  if (!ctx.agent.canReview) return err('This agent cannot read proposals.');
  const id = (input as { proposal_id?: unknown } | null)?.proposal_id;
  const p = await getProposal(id);
  if (!p) return err('No proposal with that id.');
  const view = publicView(p, { withContent: true });
  return { content: JSON.stringify({ id: view.id, agent: view.agent, summary: view.summary, status: view.status, files: view.files, flags: view.flags, reviews: view.reviews }) };
}

export async function handleRecordReview(input: unknown, ctx: ToolCtx): Promise<ToolOutcome> {
  if (!ctx.agent.canReview) return err('Only security-expert and qa-engineer record verdicts.');
  const o = input as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || Object.keys(o).some((k) => !['proposal_id', 'verdict', 'notes', 'role_sql_reviewed'].includes(k))) return err('Malformed review.');
  if (typeof o.proposal_id !== 'string' || !ID_RE.test(o.proposal_id)) return err('Unknown proposal id.');
  if (o.verdict !== 'PASS' && o.verdict !== 'FAIL') return err('verdict must be PASS or FAIL.');
  if (typeof o.notes !== 'string' || o.notes.length > 4000) return err('notes must be text up to 4000 characters.');
  if (typeof o.role_sql_reviewed !== 'boolean') return err('role_sql_reviewed must be true or false.');
  const gate = ctx.agent.name === 'security-expert' ? 'security' : 'qa';
  // Vera G1 F37: no agent reviews its own proposal (qa-engineer can both propose and review).
  const target = await getProposal(o.proposal_id);
  if (target && target.agent === ctx.agent.name) {
    await audit({ action: 'review_refused', user_id: ctx.userId, session_id: ctx.sessionId, ip: ctx.ip, agent: ctx.agent.name, proposalIds: [target.id], details: { reason: 'self_review' } });
    return err('You cannot review a proposal your own agent made. Another reviewer must record this verdict.');
  }
  const updated = await updateProposal(o.proposal_id, (p) => {
    if (p.status !== 'pending' || p.agent === ctx.agent.name) return null;
    p.reviews[gate] = {
      verdict: o.verdict as 'PASS' | 'FAIL', notes: (o.notes as string).trim(),
      ...(gate === 'security' ? { roleSqlReviewed: o.role_sql_reviewed as boolean } : {}),
      at: new Date(deps.now()).toISOString(), by: ctx.agent.name, userId: ctx.userId,
    };
    return p;
  });
  if (!updated) return err('That proposal is not pending (or does not exist).');
  await audit({ action: 'review_recorded', user_id: ctx.userId, session_id: ctx.sessionId, ip: ctx.ip, agent: ctx.agent.name, proposalIds: [updated.id], details: { gate, verdict: o.verdict } });
  ctx.emit('review', { proposalId: updated.id, gate, verdict: o.verdict });
  return { content: `Recorded ${gate} verdict ${o.verdict} on ${updated.id}.` };
}

export const freshProposalId = () => newProposalId();
export const TOOL_NAMES = [PROPOSE_CHANGE.name, GET_PROPOSAL.name, RECORD_REVIEW.name];
