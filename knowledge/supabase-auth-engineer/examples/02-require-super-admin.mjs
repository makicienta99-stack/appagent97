// Example 02: requireSuperAdmin(req) for Netlify Functions (modern default-export handlers).
// D-016 item 3 / D-017: 1) read the Bearer token  2) getClaims (signature, expiry, sub/aal/session_id) and check
// aud / role / iss  3) in parallel: getUser (session still valid, user not banned) and the caller's OWN profile row
// (user's token, RLS)  4) require role 'super_admin' AND aal 'aal2'  5) answer 401 / 403 / 503.
// Only the project URL and the publishable key are used. There is no secret/service_role key anywhere.
import { createClient } from '@supabase/supabase-js';

const BEARER = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;
const json = (status, error) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

/** Auth/JWKS/DB outage (not the caller's fault): 5xx, status 0, AuthRetryableFetchError, or a thrown network error. */
const isOutage = (e) =>
  !!e && (e.name === 'AuthRetryableFetchError' || e instanceof TypeError || e.status === 0 || e.status >= 500);

/**
 * @param {Request} req
 * @param {{url:string, key:string, fetch?:typeof fetch}} cfg
 *   url/key come from Netlify.env (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY).
 *   Needs asymmetric JWT signing keys (getClaims verifies against the JWKS). With a legacy secret supabase-js
 *   would fall back to getUser; the aal/iss checks below still apply.
 * @returns {Promise<{ok:true,userId:string,sessionId:string|undefined,role:'super_admin'}|{ok:false,response:Response}>}
 *   401 no/invalid/expired token or revoked session; 403 not super_admin; 403 'mfa_required' for aal1; 503 outage.
 */
export async function requireSuperAdmin(req, { url, key, fetch: f } = {}) {
  const m = BEARER.exec(req.headers.get('authorization') ?? '');
  if (!m) return { ok: false, response: json(401, 'Sign in required') };
  const jwt = m[1];

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${jwt}` }, ...(f ? { fetch: f } : {}) }, // user's token, so RLS applies
  });
  const unavailable = { ok: false, response: json(503, 'Try again later') };   // no upstream details
  const unauthorized = { ok: false, response: json(401, 'Sign in required') };

  try {
    // 1) signature + expiry, locally against the JWKS
    const { data, error } = await supabase.auth.getClaims(jwt);
    if (isOutage(error)) return unavailable;
    const c = data?.claims;
    if (error || !c?.sub) return unauthorized;
    if (c.aud !== 'authenticated' || c.role !== 'authenticated' || c.iss !== `${url}/auth/v1`) return unauthorized;

    // 2) session still valid (Auth server) alongside the role read (own token, RLS)
    const [userRes, profRes] = await Promise.all([
      supabase.auth.getUser(jwt),
      supabase.from('profiles').select('role').eq('id', c.sub).maybeSingle(),
    ]);
    if (isOutage(userRes.error)) return unavailable;
    if (userRes.error || userRes.data?.user?.id !== c.sub) return unauthorized;
    if (profRes.error) return unavailable;

    // 3) role first (do not reveal MFA state to non-admins), then aal2
    if (profRes.data?.role !== 'super_admin') return { ok: false, response: json(403, 'Not allowed') };
    if (c.aal !== 'aal2') return { ok: false, response: json(403, 'mfa_required') };
    return { ok: true, userId: c.sub, sessionId: c.session_id, role: 'super_admin' };
  } catch {
    return unavailable;
  }
}

// Usage inside a Function:
//   export default async (req) => {
//     const gate = await requireSuperAdmin(req, { url: Netlify.env.get('SUPABASE_URL'), key: Netlify.env.get('SUPABASE_PUBLISHABLE_KEY') });
//     if (!gate.ok) return gate.response;
//     ...
//   };
