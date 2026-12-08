// Example 02: approve flow — commit every file of a proposal to main in ONE commit with the Git
// Data API (ref -> commit -> tree -> commit -> ref with force:false).
// Runnable offline: `node 02-approve-atomic-commit.mjs` (GitHub is a fake fetch).
const GH = 'https://api.github.com';

export async function commitProposal({ token, owner, repo, branch = 'main', message, files, fetchImpl = fetch }) {
  const call = async (method, path, body) => {
    const res = await fetchImpl(`${GH}/repos/${owner}/${repo}${path}`, {
      method,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2026-03-10', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) { const err = new Error(`GitHub ${method} ${path} -> ${res.status}`); err.status = res.status; throw err; }
    return res.json();
  };
  const head = (await call('GET', `/git/ref/heads/${branch}`)).object.sha;
  const baseTree = (await call('GET', `/git/commits/${head}`)).tree.sha;
  const tree = await call('POST', '/git/trees', {
    base_tree: baseTree,
    tree: files.map((f) => (f.delete ? { path: f.path, mode: '100644', type: 'blob', sha: null } : { path: f.path, mode: '100644', type: 'blob', content: f.content })),
  });
  const commit = await call('POST', '/git/commits', { message, tree: tree.sha, parents: [head] });
  try {
    await call('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
  } catch (e) {
    if (e.status === 422) throw Object.assign(new Error('main moved since the proposal was made; re-run the proposal'), { code: 'STALE_BASE' });
    throw e;
  }
  return commit.sha;
}

// ---- self-test ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const calls = [];
  let headMoved = false;
  const fake = async (url, init) => {
    const path = url.replace(`${GH}/repos/o/r`, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ m: init.method, path, body, auth: init.headers.Authorization });
    const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (path === '/git/ref/heads/main') return j({ object: { sha: 'HEAD1' } });
    if (path === '/git/commits/HEAD1') return j({ tree: { sha: 'TREE1' } });
    if (path === '/git/trees') return j({ sha: 'TREE2' }, 201);
    if (path === '/git/commits') return j({ sha: 'COMMIT2' }, 201);
    if (path === '/git/refs/heads/main') return headMoved ? j({ message: 'Update is not a fast forward' }, 422) : j({ object: { sha: body.sha } });
    return j({}, 404);
  };
  const files = [{ path: 'public/i18n/es.json', content: '{}' }, { path: 'docs/old.md', delete: true }];
  const sha = await commitProposal({ token: 'github_pat_test', owner: 'o', repo: 'r', message: 'Agent: add ES strings', files, fetchImpl: fake });
  assert.equal(sha, 'COMMIT2');
  assert.deepEqual(calls.map((c) => `${c.m} ${c.path}`), ['GET /git/ref/heads/main', 'GET /git/commits/HEAD1', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main']);
  assert.equal(calls[2].body.base_tree, 'TREE1');
  assert.equal(calls[2].body.tree[1].sha, null, 'delete uses sha:null');
  assert.deepEqual(calls[3].body.parents, ['HEAD1']);
  assert.equal(calls[4].body.force, false);
  assert.ok(calls.every((c) => c.auth === 'Bearer github_pat_test'));

  headMoved = true;
  await assert.rejects(commitProposal({ token: 't', owner: 'o', repo: 'r', message: 'm', files, fetchImpl: fake }), { code: 'STALE_BASE' });
  console.log('example 02: five-call atomic commit and stale-base 422 handling — passed');
}
