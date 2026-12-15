// Approve -> one atomic commit to main (D-002, D-006, D-007, D-010, D-017, D-018). All-or-nothing: every check runs
// before the first GitHub write, and any failure commits nothing. Proposals are always reloaded from Blobs.
import { audit } from './audit.mts';
import { env } from './env.mts';
import { deps } from './deps.mts';
import { fail, json, onlyKeys } from './http.mts';
import type { GateOk } from './auth.mts';
import { BATCH_MAX_FILES, validateProposal } from './allowlist.mts';
import { getProposal, updateProposal, isExpired, reviewState, ID_RE, type Proposal } from './proposals.mts';
import { lockStatus, recordTotpFailure, claimTotpCode, clearTotpFailures } from './limits.mts';
import { verifyTotp, CODE_RE } from './totp.mts';
import { touchesCustomerBuild, getDeployCount, incrementDeployCount, checkDeployGate, deploySummary } from './deploys.mts';
import { githubConfig, getHead, getBlobShas, commitAtomic, commitUrl, GitHubError } from './github.mts';

const oneLine = (s: string, max: number) => {
  const t = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** D-006 commit message: one line per proposal with agent and id, plus the Approved-by trailer (user id, never an email). */
export function commitMessage(ps: Proposal[], userId: string): string {
  const subject = ps.length === 1 ? `agent(${ps[0].agent}): ${oneLine(ps[0].summary, 60)}` : `agent(batch): ${ps.length} approved proposals`;
  const lines = ps.map((p) => `agent(${p.agent}): ${oneLine(p.summary, 72)} [${p.id}]`);
  return [subject, '', ...lines, '', `Approved-by: console super_admin ${userId}`, `Proposals: ${ps.map((p) => p.id).join(', ')}`].join('\n');
}

export interface ApproveBody { proposalIds: string[]; totpCode: string; acknowledgeWarning?: boolean; overridePhrase?: string }

export function parseApproveBody(v: Record<string, unknown>): ApproveBody | null {
  if (!onlyKeys(v, ['proposalIds', 'totpCode', 'acknowledgeWarning', 'overridePhrase'])) return null;
  const ids = v.proposalIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > BATCH_MAX_FILES) return null;
  if (!ids.every((x) => typeof x === 'string' && ID_RE.test(x)) || new Set(ids).size !== ids.length) return null;
  if (v.totpCode !== undefined && typeof v.totpCode !== 'string') return null;
  if (v.acknowledgeWarning !== undefined && typeof v.acknowledgeWarning !== 'boolean') return null;
  if (v.overridePhrase !== undefined && (typeof v.overridePhrase !== 'string' || v.overridePhrase.length > 100)) return null;
  return { proposalIds: ids as string[], totpCode: (v.totpCode as string | undefined) ?? '', acknowledgeWarning: v.acknowledgeWarning as boolean | undefined, overridePhrase: v.overridePhrase as string | undefined };
}

export async function approveBatch(gate: GateOk, raw: Record<string, unknown>, ip: string | null): Promise<Response> {
  const who = { user_id: gate.userId, session_id: gate.sessionId, ip };
  const body = parseApproveBody(raw);
  if (!body) return fail(400, 'bad_request');
  const refuse = async (status: number, code: string, extra: Record<string, unknown> = {}) => {
    await audit({ action: 'approve_refused', ...who, proposalIds: body.proposalIds, status, code });
    return fail(status, code, extra);
  };

  // 1) TOTP step-up before any other work (D-017). Lockout first, so a locked user cannot keep guessing.
  const lock = await lockStatus(gate.userId);
  if (lock.locked) return refuse(429, 'locked', { minutes: lock.minutes });
  if (!CODE_RE.test(body.totpCode)) return refuse(403, 'code_required');
  const gh = githubConfig();
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_PUBLISHABLE_KEY');
  if (!gh || !url || !key) return refuse(503, 'not_configured');
  // Vera G1 F43: each code works once. It is claimed atomically BEFORE verification, so two parallel Approves with
  // the same code cannot both pass. A reused code is refused without asking Supabase and without a lockout count.
  let claim: 'ok' | 'reused';
  try { claim = await claimTotpCode(gate.userId, body.totpCode); } catch { return refuse(503, 'unavailable'); }
  if (claim === 'reused') {
    await audit({ action: 'totp_reused', ...who, status: 403 });
    return refuse(403, 'code_reused');
  }
  const totp = await verifyTotp({ url, key, jwt: gate.jwt, factors: gate.factors, code: body.totpCode, fetch: deps.fetch });
  if (totp === 'wrong') {
    const f = await recordTotpFailure(gate.userId);
    await audit({ action: f.locked ? 'totp_locked' : 'totp_failed', ...who, status: f.locked ? 429 : 403 });
    return f.locked ? fail(429, 'locked', { minutes: f.minutes }) : fail(403, 'wrong_code');
  }
  if (totp === 'no_factor') return refuse(403, 'mfa_required');
  if (totp === 'unauthorized') return refuse(401, 'sign_in_required');
  if (totp === 'rate_limited') return refuse(429, 'rate_limited');
  if (totp !== 'ok') return refuse(503, 'unavailable');
  await clearTotpFailures(gate.userId);

  // 2) Reload every proposal from Blobs (never from the body) and run the batch rules.
  const ps: Proposal[] = [];
  for (const id of body.proposalIds) {
    const p = await getProposal(id);
    if (!p) return refuse(404, 'not_found', { proposalId: id });
    ps.push(p);
  }
  const fileCount = ps.reduce((n, p) => n + p.files.length, 0);
  if (fileCount > BATCH_MAX_FILES) return refuse(409, 'batch_too_large', { files: fileCount });
  const now = deps.now();
  for (const p of ps) {
    if (p.status !== 'pending') return refuse(409, 'not_pending', { proposalId: p.id });
    if (isExpired(p, now)) return refuse(409, 'expired', { proposalId: p.id });
  }
  const seen = new Map<string, string>();
  for (const p of ps) for (const f of p.files) {
    const k = f.path.toLowerCase();
    if (seen.has(k)) return refuse(409, 'same_file', { proposalId: p.id, path: f.path });
    seen.set(k, p.id);
  }
  for (const p of ps) {
    // Vera G1 F37: a verdict recorded by the proposing agent is refused outright, not just ignored.
    if (p.reviews.security?.by === p.agent || p.reviews.qa?.by === p.agent) return refuse(409, 'self_review', { proposalId: p.id });
    const g = reviewState(p);
    if (g.security !== 'pass' || g.qa !== 'pass') return refuse(409, 'checks_failed', { proposalId: p.id });
    if (!g.roleSqlOk) return refuse(409, 'role_sql_verdict_required', { proposalId: p.id });
  }
  for (const p of ps) {
    const v = validateProposal({ summary: p.summary, files: p.files });
    if (!v.ok) return refuse(409, 'validation_failed', { proposalId: p.id, errors: v.errors.slice(0, 5) });
    // D-018 flags are recomputed from content, never trusted from the stored record.
    const g = reviewState({ ...p, flags: v.flags });
    if (!g.roleSqlOk) return refuse(409, 'role_sql_verdict_required', { proposalId: p.id });
  }

  // 3) Deploy limit (D-007): only batches that build the customer site count.
  const allFiles = ps.flatMap((p) => p.files);
  const deploys = touchesCustomerBuild(allFiles.map((f) => f.path));
  const count = await getDeployCount(now);
  const dg = checkDeployGate({ count, deploys, acknowledgeWarning: body.acknowledgeWarning, overridePhrase: body.overridePhrase });
  if (!dg.ok) return refuse(dg.status, dg.code, { deploys: deploySummary(count, now) });

  // 4) Still applies to the current main, then ONE atomic commit with a non-force ref update.
  let sha: string;
  try {
    const head = await getHead(gh);
    const current = await getBlobShas(gh, allFiles.map((f) => f.path), head.commitSha);
    for (const p of ps) for (const f of p.files) {
      if ((p.base[f.path] ?? null) !== (current[f.path] ?? null)) return refuse(409, 'stale_base', { proposalId: p.id, path: f.path });
    }
    sha = await commitAtomic(gh, { headSha: head.commitSha, baseTreeSha: head.treeSha, files: allFiles, message: commitMessage(ps, gate.userId) });
  } catch (e) {
    if (e instanceof GitHubError && e.code === 'stale_base') return refuse(409, 'stale_base');
    console.error('approve: GitHub step failed', e instanceof GitHubError ? e.code : 'error');
    return refuse(502, 'commit_failed');
  }

  // 5) After the ref moved: counter, proposal status, audit.
  let used = count;
  try { if (deploys) used = await incrementDeployCount(now); } catch { console.error('approve: deploy counter not updated'); }
  const decidedAt = new Date(now).toISOString();
  for (const p of ps) {
    await updateProposal(p.id, (x) => ({ ...x, status: 'committed', commitSha: sha, decidedAt, decidedBy: gate.userId })).catch(() => {
      console.error('approve: proposal status not updated');
    });
  }
  if (dg.acknowledged && !dg.override) await audit({ action: 'deploy_warning_acknowledged', ...who, proposalIds: body.proposalIds, details: { count } });
  if (dg.override) await audit({ action: 'deploy_override', ...who, proposalIds: body.proposalIds, details: { count } });
  await audit({ action: 'approve_committed', ...who, proposalIds: body.proposalIds, commitSha: sha, details: { files: allFiles.length, deploys } });
  return json(200, { commitSha: sha, url: commitUrl(gh, sha), deploys, deployCount: deploySummary(used, now) });
}
