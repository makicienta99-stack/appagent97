// Console guard (D-016 item 3, D-017, D-019). Ported from the reviewed example
// knowledge/supabase-auth-engineer/examples/02-require-super-admin.mjs; the decision logic is unchanged.
// Additions for the console: it also returns the caller's verified MFA factors (for the TOTP step-up at Approve),
// audits denials, checks Origin on state-changing calls, and fails closed (503) when the env is not configured.
// Only SUPABASE_URL and the publishable key are used. No secret (elevated) Supabase key exists anywhere (D-016).
import { createClient } from '@supabase/supabase-js';
import type { Context } from '@netlify/functions';
import { env } from './env.mts';
import { deps } from './deps.mts';
import { audit } from './audit.mts';
import { json } from './http.mts';

const BEARER = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;
const deny = (status: number, error: string) => json(status, { error });

export interface Factor { id: string; factor_type?: string; status?: string }
export type GateOk = { ok: true; userId: string; sessionId: string | undefined; role: 'super_admin'; jwt: string; factors: Factor[] };
export type GateFail = { ok: false; response: Response; status: number; reason: string };
export type Gate = GateOk | GateFail;

const isOutage = (e: unknown) => {
  const x = e as { name?: string; status?: number } | null;
  return !!x && (x.name === 'AuthRetryableFetchError' || e instanceof TypeError || x.status === 0 || (x.status ?? 0) >= 500);
};

const failWith = (status: number, error: string, reason: string): GateFail => ({ ok: false, response: deny(status, error), status, reason });

/** The reviewed decision table: 401 no/invalid token or revoked session, 403 not super_admin, 403 mfa_required, 503 outage. */
export async function checkSuperAdmin(req: Request, cfg: { url: string; key: string; fetch?: typeof fetch }): Promise<Gate> {
  const m = BEARER.exec(req.headers.get('authorization') ?? '');
  if (!m) return failWith(401, 'sign_in_required', 'no_token');
  const jwt = m[1];
  const { url, key } = cfg;
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${jwt}` }, ...(cfg.fetch ? { fetch: cfg.fetch } : {}) },
  });
  const unavailable = failWith(503, 'unavailable', 'outage');
  const unauthorized = (reason: string) => failWith(401, 'sign_in_required', reason);
  try {
    const { data, error } = await supabase.auth.getClaims(jwt);
    if (isOutage(error)) return unavailable;
    const c = data?.claims as Record<string, unknown> | undefined;
    if (error || !c?.sub) return unauthorized('bad_token');
    if (c.aud !== 'authenticated' || c.role !== 'authenticated' || c.iss !== `${url}/auth/v1`) return unauthorized('bad_claims');

    const [userRes, profRes] = await Promise.all([
      supabase.auth.getUser(jwt),
      supabase.from('profiles').select('role').eq('id', c.sub as string).maybeSingle(),
    ]);
    if (isOutage(userRes.error)) return unavailable;
    if (userRes.error || userRes.data?.user?.id !== c.sub) return unauthorized('session_revoked');
    if (profRes.error) return unavailable;

    // Role first (do not reveal MFA state to non-super_admins). admin + aal2 lands here too (D-019).
    if ((profRes.data as { role?: string } | null)?.role !== 'super_admin') return failWith(403, 'not_allowed', 'role');
    if (c.aal !== 'aal2') return failWith(403, 'mfa_required', 'aal1');
    const factors = ((userRes.data.user as { factors?: Factor[] }).factors ?? []).filter((f) => f && typeof f.id === 'string');
    return { ok: true, userId: c.sub as string, sessionId: c.session_id as string | undefined, role: 'super_admin', jwt, factors };
  } catch {
    return unavailable;
  }
}

/** Origin of this console deploy, from the platform (never hard-coded, D-012/D-014). */
export function siteOrigin(context: Context): string | null {
  try { return new URL((context as { site?: { url?: string } }).site?.url ?? '').origin; } catch { return null; }
}

/**
 * First call in EVERY console Function. `stateChanging` adds the Origin check (docs/04 §5, CSRF second layer).
 * Returns the gate; on failure `gate.response` is the generic 401/403/503 to return as-is.
 */
export async function requireSuperAdmin(req: Request, context: Context, opts: { stateChanging?: boolean } = {}): Promise<Gate> {
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_PUBLISHABLE_KEY');
  const ip = (context as { ip?: string }).ip ?? null;
  if (!url || !key) {
    console.error('guard: Supabase env not configured');
    return failWith(503, 'unavailable', 'not_configured');
  }
  const gate = await checkSuperAdmin(req, { url: url.replace(/\/+$/, ''), key, fetch: deps.fetch });
  if (!gate.ok) {
    await audit({ action: 'auth_denied', status: gate.status, code: gate.reason, ip, details: { path: new URL(req.url).pathname } });
    return gate;
  }
  if (opts.stateChanging) {
    const origin = req.headers.get('origin');
    const own = siteOrigin(context);
    if (!own || origin !== own) {
      await audit({ action: 'origin_denied', user_id: gate.userId, session_id: gate.sessionId, ip, status: 403 });
      return failWith(403, 'not_allowed', 'origin');
    }
  }
  return gate;
}
