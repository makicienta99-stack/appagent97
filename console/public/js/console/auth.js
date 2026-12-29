// Console sign-in (D-016/D-017): browser -> Supabase Auth directly with the publishable key. The session lives in
// sessionStorage on the console origin only (closing the tab drops it). No sign-up, no password reset here.
// Everything in this file is UX: every Function re-checks the token, the role and aal2 on every request.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.sessionStorage,
    storageKey: 'cc.console.auth',
  },
});

export async function getAccessToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Where the signed-in user stands: 'signed_out' | 'no_access' | 'enroll' | 'verify' | 'ready' | 'error'.
 * The role read uses the user's own token (RLS: own row only). It is a hint for the UI, never the control.
 */
export async function authState() {
  const { data: s } = await supabase.auth.getSession();
  const session = s.session;
  if (!session) return { state: 'signed_out' };
  try {
    const { data: prof, error } = await supabase.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
    if (error) return { state: 'error' };
    if (prof?.role !== 'super_admin') return { state: 'no_access' };
    const { data: aal, error: aalErr } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalErr) return { state: 'error' };
    if (aal.currentLevel === 'aal2') return { state: 'ready', userId: session.user.id };
    const { data: factors, error: fErr } = await supabase.auth.mfa.listFactors();
    if (fErr) return { state: 'error' };
    const verified = (factors.totp ?? []).filter((f) => f.status === 'verified');
    return verified.length ? { state: 'verify', factorId: verified[0].id } : { state: 'enroll' };
  } catch {
    return { state: 'error' };
  }
}

/** Map Supabase Auth errors to console.signin.error.* keys (no server text is shown). */
export function signInErrorKey(error) {
  if (!error) return null;
  if (error.status === 429) return 'console.signin.error.rate';
  if (!error.status || error.status >= 500 || error.name === 'AuthRetryableFetchError') return 'console.signin.error.network';
  return 'console.signin.error.invalid';
}

export async function signInWithPassword(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return signInErrorKey(error);
}

export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } });
  return signInErrorKey(error);
}

/** Start TOTP enrolment. Leftover unverified factors from an abandoned attempt are removed first. */
export async function enrollTotp() {
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Console ${new Date().toISOString().slice(0, 10)}` });
  if (error) return { error: true };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** Verify a 6-digit code for a factor (enrolment or sign-in step-up). Returns an i18n key on failure. */
export async function verifyCode(factorId, code) {
  if (!/^\d{6}$/.test(code)) return 'console.mfa.error.code';
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (!error) return null;
  if (error.status === 429) return 'console.signin.error.rate';
  if (!error.status || error.status >= 500) return 'console.signin.error.network';
  return 'console.mfa.error.wrong';
}

export async function signOut() {
  try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* local session is cleared regardless */ }
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('cc.')) sessionStorage.removeItem(k); } catch { /* ignore */ }
}
