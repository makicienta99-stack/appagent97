// TOTP step-up at every Approve (D-016 item 5, D-017): challenge + verify a verified TOTP factor of the CALLER with
// Supabase Auth, using the caller's own access token and the publishable key. The session that verify returns is
// discarded (never stored, never returned). Uses the GoTrue REST endpoints that supabase-js mfa.challenge/verify call;
// the T1 spike must confirm them on the hosted project (fallback in docs/04 §4: require a fresh `totp` amr entry).
import type { Factor } from './auth.mts';

export type TotpResult = 'ok' | 'wrong' | 'no_factor' | 'unauthorized' | 'rate_limited' | 'unavailable';
export const CODE_RE = /^\d{6}$/;

export async function verifyTotp(o: { url: string; key: string; jwt: string; factors: Factor[]; code: string; fetch: typeof fetch }): Promise<TotpResult> {
  const factors = o.factors.filter((f) => f.factor_type === 'totp' && f.status === 'verified' && /^[0-9a-f-]{36}$/i.test(f.id)).slice(0, 3);
  if (factors.length === 0) return 'no_factor';
  const headers = { apikey: o.key, Authorization: `Bearer ${o.jwt}`, 'Content-Type': 'application/json' };
  const base = `${o.url.replace(/\/+$/, '')}/auth/v1/factors`;
  let sawWrong = false;
  // A leader may enrol two authenticators (D-016 item 7); the code is accepted if it matches either one.
  for (const f of factors) {
    let res: Response;
    try {
      res = await o.fetch(`${base}/${f.id}/challenge`, { method: 'POST', headers, body: '{}' });
      const outcome = classify(res.status);
      if (outcome !== 'ok') { if (outcome === 'wrong') { sawWrong = true; continue; } return outcome; }
      const challenge = (await res.json()) as { id?: string };
      if (!challenge?.id) return 'unavailable';
      res = await o.fetch(`${base}/${f.id}/verify`, { method: 'POST', headers, body: JSON.stringify({ challenge_id: challenge.id, code: o.code }) });
      const v = classify(res.status);
      try { await res.body?.cancel(); } catch { /* discard the new session */ }
      if (v === 'ok') return 'ok';
      if (v === 'wrong') { sawWrong = true; continue; }
      return v;
    } catch {
      return 'unavailable';
    }
  }
  return sawWrong ? 'wrong' : 'no_factor';
}

function classify(status: number): TotpResult {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limited';
  if (status >= 500 || status === 0) return 'unavailable';
  return 'wrong'; // 400 / 404 / 422 (mfa_verification_failed, expired challenge, unknown factor)
}
