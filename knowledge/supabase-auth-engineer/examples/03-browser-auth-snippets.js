// Example 03: browser auth snippets for public/js/auth.js.
// NOT EXECUTED: no browser and no live Supabase project were available when this was written.
// Written from the official method shapes in ../docs/01-02; re-test in a browser before relying on them.
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY); // both public; never a secret key

const origin = window.location.origin; // each redirect target must be in the dashboard's Redirect URLs list

export const signUp = (email, password, fullName) =>
  supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/`, data: { full_name: fullName } } });
  // data -> user_metadata (user-editable): fine for a display name, NEVER for roles.

export const signIn = (email, password) => supabase.auth.signInWithPassword({ email, password });

export const signOut = () => supabase.auth.signOut({ scope: 'local' }); // pass the scope explicitly (docs conflict on the default)

export const forgotPassword = (email) =>
  supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/reset-password` });
  // Show the same message whether or not the email exists.

// On /reset-password, after the recovery link signed the user in:
export const setNewPassword = (password) => supabase.auth.updateUser({ password });

export const continueWithGoogle = () =>
  supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${origin}/` } });

// Keep the UI in sync; never call other supabase-js methods inside this callback.
supabase.auth.onAuthStateChange((event, session) => { /* update the UI from event + session */ });

// Send the token to a Function: fetch('/api/...', { headers: { Authorization: `Bearer ${session.access_token}` } })
