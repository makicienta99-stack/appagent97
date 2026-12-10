// requireUser: the guard every customer-site Function calls first (D-016 item 3, D-019).
// Owner: supabase-auth-engineer. Separate copy from the console's requireSuperAdmin (03-architecture section 3).
//
// Order (deny by default):
//   0. state-changing call: Origin must equal this site's origin           -> 403 not_allowed
//   1. Authorization: Bearer <access token>                                 -> 401 sign_in_required
//   2. getClaims(jwt): signature + expiry; aud / role / iss checked         -> 401 sign_in_required
//   3. in parallel: getUser(jwt) (session still valid, user not banned) and the caller's OWN profile
//      row read with the caller's token (RLS applies)                       -> 401 / 503
//   4. role in the allowed list, else 403 not_allowed. super_admin is NEVER accepted here (D-019 item 6).
//   5. aal2 required and the token is aal1 -> 403 mfa_required (checked after the role, so a
//      non-member never learns about MFA)
// Any Supabase / network trouble answers 503 `unavailable` with no upstream detail (fail closed, not a logout).
// Only SUPABASE_URL and the publishable key are used. There is no secret / service_role key anywhere.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Context } from '@netlify/functions';
import { json } from './http.mts';

export type Role = 'customer' | 'cleaner' | 'admin' | 'super_admin';
export type AuthOk = {
  ok: true;
  userId: string;
  sessionId?: string;
  role: Role;
  aal: 'aal1' | 'aal2';
  /** publishable key + the caller's token: RLS applies. Use it for every data call. */
  db: SupabaseClient;
};
export type AuthFail = { ok: false; response: Response }; // 401 sign_in_required | 403 not_allowed | 403 mfa_required | 503 unavailable

export type RequireUserOptions = {
  /** Default: customer, cleaner, admin. `super_admin` is removed even if listed. */
  roles?: Role[];
  /** Default false. true: the token must be aal2, else 403 mfa_required. */
  aal2?: boolean;
  /** true: Origin must equal new URL(context.site.url).origin, else 403. Set it on every POST/PUT/PATCH/DELETE. */
  stateChanging?: boolean;
  /** Test injection only. */
  deps?: { url?: string; key?: string; fetch?: typeof fetch; timeoutMs?: number };
};

/** Total budget for token + session + role verification. Past it the caller gets 503, never a hang (Netlify's limit is far higher). */
const DEADLINE_MS = 3000;

const ROLES: readonly Role[] = ['customer', 'cleaner', 'admin', 'super_admin'];
const DEFAULT_ROLES: readonly Role[] = ['customer', 'cleaner', 'admin'];
const BEARER = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;

const fail = (status: number, error: string): AuthFail => ({ ok: false, response: json(status, { error }) });
const unauthorized = (): AuthFail => fail(401, 'sign_in_required');
const forbidden = (): AuthFail => fail(403, 'not_allowed');
const unavailable = (): AuthFail => fail(503, 'unavailable');

/** Auth / JWKS / database outage (not the caller's fault): 5xx, status 0, retryable fetch error, or a thrown network error. */
const isOutage = (e: unknown): boolean => {
  const x = e as { name?: string; status?: number } | null | undefined;
  return !!x && (x.name === 'AuthRetryableFetchError' || x instanceof TypeError || x.status === 0 || (x.status ?? 0) >= 500);
};

function envValue(name: string): string | undefined {
  const g = globalThis as { Netlify?: { env?: { get(n: string): string | undefined } } };
  return g.Netlify?.env?.get(name) || undefined;
}

/** Log the outcome and the user id only. Never the token, an email, or upstream text. */
function deny(result: AuthFail, reason: string, userId?: string): AuthFail {
  console.warn(JSON.stringify({ evt: 'auth_denied', status: result.response.status, reason, user: userId ?? null }));
  return result;
}

export async function requireUser(req: Request, context: Context, opts: RequireUserOptions = {}): Promise<AuthOk | AuthFail> {
  // 0. Origin check on state-changing calls (second layer; the bearer header is the real CSRF defence).
  if (opts.stateChanging) {
    let siteOrigin: string | null = null;
    try {
        siteOrigin = new URL(String((context as { site?: { url?: string } } | undefined)?.site?.url ?? '')).origin;
      } catch {
        siteOrigin = null;
      }
      const origin = req.headers.get('origin');
      if (!siteOrigin || !origin || origin !== siteOrigin) return deny(forbidden(), 'origin');
    }

    // 1. Bearer token
    const m = BEARER.exec(req.headers.get('authorization') ?? '');
    if (!m) return deny(unauthorized(), 'no_bearer');
    const jwt = m[1];

    // Config (public values only)
    const url = opts.deps?.url ?? envValue('SUPABASE_URL');
    const key = opts.deps?.key ?? envValue('SUPABASE_PUBLISHABLE_KEY');
    if (!url || !key) return deny(unavailable(), 'config');

    const allowed = (opts.roles ?? [...DEFAULT_ROLES]).filter((r) => r !== 'super_admin');
    const budget = opts.deps?.timeoutMs ?? DEADLINE_MS;
    // One controller for every request this check makes: when the budget is spent, all in-flight calls are aborted.
    const ctl = new AbortController();
    const baseFetch: typeof fetch = opts.deps?.fetch ?? ((input, init) => fetch(input, init));
    const timedFetch: typeof fetch = (input, init) =>
      baseFetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, ctl.signal]) : ctl.signal });
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      db: { retry: false }, // no 1s/2s/4s back-off on the profile read: fail fast, answer 503
      global: { headers: { Authorization: `Bearer ${jwt}` }, fetch: timedFetch }, // the user's token, so RLS applies
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<AuthFail>((resolve) => {
      timer = setTimeout(() => {
        ctl.abort();
        resolve(deny(unavailable(), 'timeout'));
      }, budget);
    });
    try {
      return await Promise.race([verify(), expired]);
    } finally {
      clearTimeout(timer);
    }

    async function verify(): Promise<AuthOk | AuthFail> {
      try {
      // 2. Signature + expiry, locally against the project's public JWKS (asymmetric signing keys).
      const { data, error } = await db.auth.getClaims(jwt);
      if (isOutage(error)) return deny(unavailable(), 'jwks');
      const c = data?.claims;
      if (error || !c?.sub) return deny(unauthorized(), 'bad_token');
      if (c.aud !== 'authenticated' || c.role !== 'authenticated' || c.iss !== `${url.replace(/\/+$/, '')}/auth/v1`) {
        return deny(unauthorized(), 'bad_claims', c.sub);
      }

      // 3. Session still valid (Auth server) alongside the role read (own token, RLS: only the caller's own row is visible).
      const [userRes, profRes] = await Promise.all([
        db.auth.getUser(jwt),
        db.from('profiles').select('role').eq('id', c.sub).maybeSingle(),
      ]);
      if (isOutage(userRes.error)) return deny(unavailable(), 'auth_server', c.sub);
      if (userRes.error || userRes.data?.user?.id !== c.sub) return deny(unauthorized(), 'session_gone', c.sub);
      if (profRes.error) return deny(unavailable(), 'profile_read', c.sub);

      // 4. Role: a missing profile row, an unknown role, super_admin or a role outside the list is 403.
      const role = profRes.data?.role as Role | undefined;
      if (!role || !ROLES.includes(role) || !allowed.includes(role)) return deny(forbidden(), 'role', c.sub);

      // 5. Step-up
      const aal: 'aal1' | 'aal2' = c.aal === 'aal2' ? 'aal2' : 'aal1';
      if (opts.aal2 && aal !== 'aal2') return deny(fail(403, 'mfa_required'), 'aal', c.sub);

      return { ok: true, userId: c.sub, sessionId: typeof c.session_id === 'string' ? c.session_id : undefined, role, aal, db };
    } catch {
      return deny(unavailable(), 'exception');
    }
  }
}
