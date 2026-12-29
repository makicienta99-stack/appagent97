// GET /api/file?path=<repo path>: the current file on main, for the diff view. Agent-writable paths only
// (the same checkPath as proposals), so this can never read console code, secrets files or dotfiles.
import type { Config, Context } from '@netlify/functions';
import { requireSuperAdmin } from './_lib/auth.mts';
import { fail, json } from './_lib/http.mts';
import { rateLimit } from './_lib/limits.mts';
import { checkPath } from './_lib/allowlist.mts';
import { githubConfig, getFile } from './_lib/github.mts';

export default async (req: Request, context: Context) => {
  const gate = await requireSuperAdmin(req, context);
  if (!gate.ok) return gate.response;
  const limited = await rateLimit('file', gate.userId, 60);
  if (limited) return limited;
  const path = new URL(req.url).searchParams.get('path') ?? '';
  if (checkPath(path)) return fail(400, 'path_not_allowed');
  const cfg = githubConfig();
  if (!cfg) return fail(503, 'not_configured');
  try {
    const f = await getFile(cfg, path, cfg.branch);
    return json(200, { path, exists: f.exists, sha: f.sha, content: f.content });
  } catch {
    return fail(502, 'upstream_failed');
  }
};

export const config: Config = { path: '/api/file', method: ['GET'] };
