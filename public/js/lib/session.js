// Session and profile helpers (owner: supabase-auth-engineer). supabase-js owns the tokens; nothing here stores one.
// The role is read from the database (profiles, RLS: own row) and kept in memory only for the current page.
// It is a UX hint: every Function and every RPC re-checks the role on the server.
import { supabase } from './supabase-client.js';

const PROFILE_COLS = 'id, role, full_name, phone, preferred_language, account_type_chosen_at';

let profileCache = null; // { userId, promise }
let userInitiatedSignOut = false;

export const wasUserSignOut = () => userInitiatedSignOut;

/** The current supabase-js session (refreshes an expired access token first) or null. */
export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session ?? null;
}

/** Access token for `Authorization: Bearer ...` to our Functions, or null. */
export async function getAccessToken() {
  return (await getSession())?.access_token ?? null;
}

/**
 * Own profile `{ id, role, full_name, phone, preferred_language, account_type_chosen_at }`, or null when there is no
 * session or no profile row. Throws on a network or server error so callers can tell "signed out" from "offline".
 */
export function getMyProfile() {
  const run = async () => {
    const session = await getSession();
    if (!session) return null;
    if (profileCache && profileCache.userId === session.user.id) return profileCache.promise;
    const promise = supabase.from('profiles').select(PROFILE_COLS).eq('id', session.user.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) throw new Error(error.code || 'profile_read_failed');
        return data ?? null;
      });
    profileCache = { userId: session.user.id, promise };
    promise.catch(() => { if (profileCache?.promise === promise) profileCache = null; });
    return promise;
  };
  return run();
}

export function clearProfileCache() { profileCache = null; }

/**
 * Current assurance level from the session token: 'aal1' | 'aal2' (no network call).
 * `next` is 'aal2' when the user has a verified authenticator factor, so a step-up is possible.
 */
export async function getAal() {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return { current: 'aal1', next: 'aal1' };
  return { current: data.currentLevel === 'aal2' ? 'aal2' : 'aal1', next: data.nextLevel === 'aal2' ? 'aal2' : 'aal1' };
}

/**
 * cb(event, session) for SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, USER_UPDATED, PASSWORD_RECOVERY, MFA_CHALLENGE_VERIFIED.
 * The callback runs on a later tick: supabase-js can deadlock if its own methods are called inside its listener.
 * Returns an unsubscribe function.
 */
export function onAuthChange(cb) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') clearProfileCache();
    setTimeout(() => cb(event, session), 0);
  });
  return () => data.subscription.unsubscribe();
}

/** Sign out this device only. Passing the scope is deliberate: the library docs and defaults disagree. */
export async function signOut() {
  userInitiatedSignOut = true;
  clearProfileCache();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  return { error: error ? { code: error.code || 'sign_out_failed' } : null };
}

/**
 * First sign-in housekeeping. The sign-up form keeps two choices in user_metadata (user-editable, so only a
 * request, never an authority): `account_type` ('customer' | 'cleaner') and `full_name`. After the first sign-in we
 * replay them through the server: choose_account_type() is the only path that changes a role and it accepts only
 * customer or cleaner, once. A forged value gains nothing. Returns the fresh profile (or null).
 */
export async function applySignupIntent() {
  const session = await getSession();
  if (!session) return null;
  let profile = await getMyProfile();
  if (!profile) return null;
  const meta = session.user.user_metadata || {};
  if (profile.role === 'customer' && !profile.account_type_chosen_at && (meta.account_type === 'customer' || meta.account_type === 'cleaner')) {
    await supabase.rpc('choose_account_type', { p_type: meta.account_type });
    clearProfileCache();
    profile = await getMyProfile();
  }
  if (profile && !profile.full_name && typeof meta.full_name === 'string' && meta.full_name.trim()) {
    await supabase.from('profiles').update({ full_name: meta.full_name.trim().slice(0, 120) }).eq('id', profile.id);
    clearProfileCache();
    profile = await getMyProfile();
  }
  return profile;
}
