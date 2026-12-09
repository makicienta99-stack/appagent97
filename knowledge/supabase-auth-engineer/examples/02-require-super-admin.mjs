// Example 02: requireSuperAdmin(req) for Netlify Functions (modern default-export handlers).
// 1) read the Bearer token  2) verify it with Supabase  3) read the caller's OWN profile row with the
// user's token (RLS decides what is visible)  4) answer 401 / 403 / 503.
// Only the project URL and the publishable key are used. There is no secret/service_role key anywhere.
import { createClient } from '@supabase/supabase-js';

const BEARER = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;
const json = (status, error) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

/**
 * @param {Request} req
 * @param {{url:string, key:string, verify?:'getUser'|'getClaims', fetch?:typeof fetch}} cfg
 *   url/key come from Netlify.env (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY).
 *   verify 'getUser' (default): asks the Auth server every call, so signed-out/deleted users are refused at once.
 *   verify 'getClaims': local JWKS check for asymmetric keys, no Auth round-trip, but a revoked session stays valid until exp.
 * @returns {Promise<{ok:true,userId:string,role:'super_admin'}|{ok:false,response:Response}>}
 */
export async function requireSuperAdmin(req, { url, key, verify = 'getUser', fetch: f } = {}) {
  const m = BEARER.exec(req.headers.get('authorization') ?? '');
  if (!m) return { ok: false, response: json(401, 'Sign in required') };
  const jwt = m[1];

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${jwt}` }, ...(f ? { fetch: f } : {}) }, // user's token, so RLS applies
  });

  let userId;
  try {
    if (verify === 'getClaims') {
      const { data, error } = await supabase.auth.getClaims(jwt);
      if (error || !data?.claims?.sub) return { ok: false, response: json(401, 'Sign in required') };
      userId = data.claims.sub;
    } else {
      const { data, error } = await supabase.auth.getUser(jwt);
      if (error || !data?.user?.id) return { ok: false, response: json(401, 'Sign in required') };
      userId = data.user.id;
    }

    const { data: profile, error } = await supabase
      .from('profiles').select('role').eq('id', userId).maybeSingle();
    if (error) return { ok: false, response: json(503, 'Try again later') };   // no upstream details
    if (profile?.role !== 'super_admin') return { ok: false, response: json(403, 'Not allowed') };
    return { ok: true, userId, role: 'super_admin' };
  } catch {
    return { ok: false, response: json(503, 'Try again later') };
  }
}

// Usage inside a Function:
//   export default async (req) => {
//     const gate = await requireSuperAdmin(req, { url: Netlify.env.get('SUPABASE_URL'), key: Netlify.env.get('SUPABASE_PUBLISHABLE_KEY') });
//     if (!gate.ok) return gate.response;
//     ...
//   };
