// /auth/callback: finish an email link or Google sign-in (owner: supabase-auth-engineer).
// PKCE: the URL carries a one-time `code`. The client was created with detectSessionInUrl:false, so this is the ONLY
// place a code is exchanged. The code is removed from the address bar first. The service worker never caches this page.
import { initPage } from '../lib/app-shell.js';
import { supabase } from '../lib/supabase-client.js';
import { applySignupIntent, getSession, getMyProfile } from '../lib/session.js';
import { $ } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { takeNext, destinationAfterSignIn } from '../lib/auth-form.js';

await initPage({ titleKey: 'auth.signin.working', nav: 'public' });

// Read the parameters (query first, then the hash) and scrub them from the URL and history.
const q = new URLSearchParams(location.search);
const h = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : '');
const param = (k) => q.get(k) ?? h.get(k);
const code = param('code');
const oauthError = param('error');
const errorCode = param('error_code');
const flowId = q.get('sb_flow_id');
history.replaceState(null, '', location.pathname);

function fail(key) {
  $('#cb-status').hidden = true;
  $('#cb-error-body').textContent = t(key);
  $('#cb-error').hidden = false;
  $('#cb-title').textContent = t('auth.callback.error.title');
  $('#cb-title').focus();
}

async function go(recovery) {
  if (recovery) { location.replace('/reset?step=new'); return; }
  let profile = null;
  try { profile = await applySignupIntent(); } catch { /* the guards on the next page decide */ }
  if (!profile) { try { profile = await getMyProfile(); } catch { /* ignore */ } }
  location.replace(destinationAfterSignIn(profile, takeNext('')));
}

if (oauthError) {
  // access_denied without an otp code = the person cancelled at Google. An expired link has error_code otp_expired.
  fail(oauthError === 'access_denied' && !errorCode ? 'auth.google.error' : 'auth.callback.error.body');
} else if (code) {
  const { data, error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
  if (error || !data?.session) fail('auth.callback.error.body');   // expired, used twice, or opened in a different browser
  else await go(data.redirectType === 'recovery');
} else if (await getSession()) {
  await go(false);                  // opened with no parameters while signed in
} else {
  location.replace('/signin');
}
