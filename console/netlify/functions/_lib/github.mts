// GitHub REST with the fine-grained token (D-004: this repository only, Contents read/write, no Workflows).
// Reads: current files and blob shas on main. The ONLY write path is commitAtomic(), called only by proposal-approve
// after every re-validation (D-002, D-006). The token and upstream bodies are never logged or returned.
import { env } from './env.mts';
import { deps } from './deps.mts';

const API = 'https://api.github.com';
const VERSION = '2026-03-10';

export class GitHubError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function githubConfig() {
  const token = env('GITHUB_TOKEN');
  const owner = env('GITHUB_OWNER');
  const repo = env('GITHUB_REPO');
  const branch = env('GITHUB_BRANCH') ?? 'main';
  const ok = !!token && !!owner && !!repo && /^[A-Za-z0-9_.-]+$/.test(owner) && /^[A-Za-z0-9_.-]+$/.test(repo) && /^[A-Za-z0-9_./-]+$/.test(branch);
  return ok ? { token: token as string, owner: owner as string, repo: repo as string, branch } : null;
}
export type GitHubConfig = NonNullable<ReturnType<typeof githubConfig>>;

const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function call<T>(cfg: GitHubConfig, method: string, path: string, body?: unknown, okMissing = false): Promise<T | null> {
  let res: Response;
  try {
    res = await deps.fetch(`${API}/repos/${cfg.owner}/${cfg.repo}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cfg.token}`,
        'X-GitHub-Api-Version': VERSION,
        'User-Agent': 'cleanconnect-console',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GitHubError(0, 'github_unreachable');
  }
  if (okMissing && res.status === 404) return null;
  if (!res.ok) {
    try { await res.body?.cancel(); } catch { /* ignore */ }
    throw new GitHubError(res.status, `github_${res.status}`);
  }
  return (await res.json()) as T;
}

/** Head commit and its tree on the branch. */
export async function getHead(cfg: GitHubConfig) {
  const ref = await call<{ object: { sha: string } }>(cfg, 'GET', `/git/ref/heads/${encPath(cfg.branch)}`);
  const commitSha = ref!.object.sha;
  const commit = await call<{ tree: { sha: string } }>(cfg, 'GET', `/git/commits/${commitSha}`);
  return { commitSha, treeSha: commit!.tree.sha };
}

/** One file at a ref: blob sha (null = missing) and text content (≤ 1 MB via the contents API). */
export async function getFile(cfg: GitHubConfig, path: string, ref: string) {
  const r = await call<{ type: string; sha: string; content?: string; encoding?: string; size?: number }>(
    cfg, 'GET', `/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`, undefined, true,
  );
  if (!r) return { exists: false as const, sha: null, content: '' };
  if (r.type !== 'file') throw new GitHubError(422, 'not_a_file');
  const content = r.encoding === 'base64' && r.content ? Buffer.from(r.content, 'base64').toString('utf8') : '';
  return { exists: true as const, sha: r.sha, content, truncated: r.encoding !== 'base64' };
}

/** Blob sha of each path at a ref (parallel reads; null when the file does not exist). */
export async function getBlobShas(cfg: GitHubConfig, paths: string[], ref: string): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  await Promise.all(paths.map(async (p) => { out[p] = (await getFile(cfg, p, ref)).sha; }));
  return out;
}

export interface TreeChange { path: string; action: 'create' | 'update' | 'delete'; content: string }

/**
 * Steps 3-5 of the atomic commit (docs/04 §4): POST trees (base_tree; sha:null deletes) -> POST commits (parent = head)
 * -> PATCH ref with force:false. A 422 on the ref update means main moved: nothing changed, the batch is refused.
 */
export async function commitAtomic(cfg: GitHubConfig, o: { headSha: string; baseTreeSha: string; files: TreeChange[]; message: string }) {
  const tree = await call<{ sha: string }>(cfg, 'POST', '/git/trees', {
    base_tree: o.baseTreeSha,
    tree: o.files.map((f) => (f.action === 'delete'
      ? { path: f.path, mode: '100644', type: 'blob', sha: null }
      : { path: f.path, mode: '100644', type: 'blob', content: f.content })),
  });
  const commit = await call<{ sha: string }>(cfg, 'POST', '/git/commits', { message: o.message, tree: tree!.sha, parents: [o.headSha] });
  try {
    await call(cfg, 'PATCH', `/git/refs/heads/${encPath(cfg.branch)}`, { sha: commit!.sha, force: false });
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 422 || e.status === 409)) throw new GitHubError(409, 'stale_base');
    throw e;
  }
  return commit!.sha;
}

export const commitUrl = (cfg: GitHubConfig, sha: string) => `https://github.com/${cfg.owner}/${cfg.repo}/commit/${sha}`;
