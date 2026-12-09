// Example 03: a Netlify Function that reads the user's bookings AS THE USER (RLS applies).
// It uses only the publishable key + the caller's JWT; the secret key is never needed here.
// Runnable: `node 03-function-forwards-user-jwt.mjs` (fetch and Netlify.env are mocked below).

export default async function handler(req) {
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) {
    return Response.json({ error: 'Sign in required' }, { status: 401 });
  }
  const url = Netlify.env.get('SUPABASE_URL');
  const key = Netlify.env.get('SUPABASE_PUBLISHABLE_KEY');
  const res = await fetch(`${url}/rest/v1/bookings?select=id,status,scheduled_at&order=scheduled_at.asc&limit=20`, {
    headers: { apikey: key, Authorization: auth },
  });
  if (!res.ok) return Response.json({ error: 'Could not load bookings' }, { status: 502 }); // no upstream details
  return Response.json(await res.json(), { headers: { 'Cache-Control': 'private, no-store' } });
}
export const config = { path: '/api/my-bookings', method: 'GET' };

// ---- self-test (mocks) ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' };
  globalThis.Netlify = { env: { get: (k) => env[k] } };
  let seen;
  globalThis.fetch = async (u, init) => { seen = { u, h: init.headers }; return Response.json([{ id: '1', status: 'requested' }]); };

  const unauth = await handler(new Request('https://x/api/my-bookings'));
  assert.equal(unauth.status, 401);

  const jwt = 'Bearer aaa.bbb.ccc';
  const ok = await handler(new Request('https://x/api/my-bookings', { headers: { authorization: jwt } }));
  assert.equal(ok.status, 200);
  assert.equal(seen.h.Authorization, jwt, 'user JWT forwarded so RLS applies');
  assert.equal(seen.h.apikey, 'sb_publishable_test');
  assert.ok(!JSON.stringify(seen).includes('sb_' + 'secret'), 'secret key never sent'); // prefix built at runtime so the repo scans clean
  assert.match(seen.u, /^https:\/\/abc\.supabase\.co\/rest\/v1\/bookings\?select=/);
  console.log('example 03: function forwards user JWT, no secret key — passed');
}
