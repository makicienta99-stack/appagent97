// /signin: email + password and Continue with Google (owner: supabase-auth-engineer). Skill: supabase-auth-email-password.
import { initPage } from '../lib/app-shell.js';
import { supabase } from '../lib/supabase-client.js';
import { getSession, getMyProfile, applySignupIntent } from '../lib/session.js';
import { nextFromUrl, safeNext } from '../lib/guard.js';
import { $, setBusy, announce } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import {
  EMAIL_RE, setFieldError, clearAllErrors, showFormAlert, focusFirstInvalid, bindPasswordToggle,
  rememberNext, destinationAfterSignIn, authErrorKind,
} from '../lib/auth-form.js';

const { flags } = await initPage({ titleKey: 'auth.signin.title', nav: 'public' });

const form = $('#signin-form');
const email = $('#email');
const password = $('#password');
const submit = $('#signin-submit');
const next = new URLSearchParams(location.search).has('next') ? nextFromUrl('') : '';
bindPasswordToggle(password, $('#password-toggle'));

// Already signed in: go on to where they were headed.
try {
  if (await getSession()) {
    const p = await getMyProfile();
    if (p) location.replace(destinationAfterSignIn(p, next));
  }
} catch { /* offline: show the form */ }

// Continue with Google (flag in app_flags; the provider itself is switched on in the Supabase dashboard).
if (flags.google_signin_enabled) {
  $('#google-slot').hidden = false;
  $('#google').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true);
    rememberNext(next);
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } });
    if (error) { setBusy(btn, false); showFormAlert(form, t(authErrorKind(error) === 'network' ? 'auth.signin.error.network' : 'auth.google.error')); }
  });
}

function showCheckEmail(addr) {
  form.hidden = true;
  $('#check-body').textContent = t('auth.signup.check.body', { email: addr });
  $('#check-email').hidden = false;
  $('#check-title').setAttribute('tabindex', '-1');
  $('#check-title').focus();
  $('#resend').onclick = async (e) => {
    setBusy(e.currentTarget, true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: addr, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
    setBusy(e.currentTarget, false);
    announce(error && authErrorKind(error) === 'rate' ? t('auth.signin.error.rate') : t('auth.signup.check.resent'));
  };
}

let busy = false;
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAllErrors(form);
  const addr = email.value.trim();
  const pwd = password.value;
  if (!EMAIL_RE.test(addr)) setFieldError(email.closest('.field'), t('auth.signin.error.email'));
  if (!pwd) setFieldError(password.closest('.field'), t('auth.signin.error.password'));
  if (form.querySelector('[aria-invalid="true"]')) { focusFirstInvalid(form); return; }

  if (busy) return;
  busy = true; setBusy(submit, true);
  announce(t('auth.signin.working'));
  const { error } = await supabase.auth.signInWithPassword({ email: addr, password: pwd });
  if (error) {
    busy = false; setBusy(submit, false);
    const kind = authErrorKind(error);
    if (kind === 'unconfirmed') { showCheckEmail(addr); return; }   // only reachable with the right password
    const key = kind === 'network' ? 'auth.signin.error.network' : kind === 'rate' ? 'auth.signin.error.rate'
      : kind === 'invalid' ? 'auth.signin.error.invalid' : 'error.generic.body';
    showFormAlert(form, t(key));   // one neutral message for a wrong email or a wrong password; the typed email stays
    return;
  }
  password.value = '';
  announce(t('auth.signin.success'));
  let profile = null;
  try { profile = await applySignupIntent(); } catch { /* the guards on the next page will sort it out */ }
  location.replace(destinationAfterSignIn(profile, safeNext(next, '')));
});
