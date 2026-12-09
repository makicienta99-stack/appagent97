// Example 02 (rewritten for D-016): proposal-approve Function. Modern syntax, code-defined rate limit
// (one of the 2 Free-plan rules on the console project: agent-chat + proposal-approve), env via Netlify.env,
// method check, generic errors. The auth guard is mocked here: the real one verifies the Supabase JWT against
// the public JWKS and requires super_admin + aal2 (see the console-engineer examples). There is no console-login.
// Runnable: `node 02-rate-limited-login.mjs` (the platform enforces rateLimit).
export const config = {
  path: '/api/proposal-approve',
  method: ['POST'],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export const makeHandler = (guard) => async (req) => {
  const user = await guard(req);                                   // null = not signed in / not super_admin / not aal2
  if (!user) return Response.json({ error: 'Not allowed' }, { status: 401 });   // same message for every failure
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: 'Bad request' }, { status: 400 }); }
  if (typeof body.batchId !== 'string') return Response.json({ error: 'Bad request' }, { status: 400 });
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const handler = makeHandler(async (r) => (r.headers.get('authorization') === 'Bearer good' ? { id: 'u1' } : null));
  const post = (b, h = {}) => new Request('https://x/api/proposal-approve', { method: 'POST', headers: h, body: typeof b === 'string' ? b : JSON.stringify(b) });
  assert.equal((await handler(post({ batchId: 'b' }))).status, 401);
  assert.equal((await handler(post('not json', { authorization: 'Bearer good' }))).status, 400);
  assert.equal((await handler(post({ batchId: 'b' }, { authorization: 'Bearer good' }))).status, 200);
  assert.ok(config.rateLimit.windowSize <= 180 && config.rateLimit.aggregateBy.includes('ip'));
  console.log('example 02: proposal-approve function, rate-limit config — passed');
}
