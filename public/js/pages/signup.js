// /signup: create an account (owner: supabase-auth-engineer). The form is built only while app_flags.signup_open is
// true; with the flag off the page shows the closed state and offers no account fields (D-017, D-019 item 4).
// The real control is the Supabase dashboard setting, which stays off until an SMTP provider is chosen.
import { initPage } from '../lib/app-shell.js';
import { supabase } from '../lib/supabase-client.js';
import { getSession, getMyProfile, applySignupIntent } from '../lib/session.js';
import { nextFromUrl } from '../lib/guard.js';
import { $, setBusy, announce } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import {
  EMAIL_RE, MIN_PASSWORD, setFieldError, clearAllErrors, showFormAlert, focusFirstInvalid, bindPasswordToggle,
  rememberNext, destinationAfterSignIn, authErrorKind,
} from '../lib/auth-form.js';

const { flags } = await initPage({ titleKey: 'auth.signup.title', nav: 'public' });

const form = $('#signup-form');
const next = new URLSearchParams(location.search).has('next') ? nextFromUrl('') : '';

if (!flags.signup_open) {
  $('#closed').hidden = false;      // closed state: no name, password or role field exists on the page
  // The closed title becomes the page h1 (no "Create your account" heading above it).
  const h1 = $('#signup-title'); const closedTitle = $('#closed h2');
  h1.dataset.i18n = 'auth.closed.title'; h1.textContent = closedTitle.textContent; closedTitle.remove();
  document.title = `${h1.textContent} \u00b7 ${document.title.split(' \u00b7 ').pop()}`;
  form.remove();
  $('#google-slot').remove();
} else {
  form.hidden = false;
  const email = $('#email');
  const password = $('#password');
  const submit = $('#signup-submit');
  bindPasswordToggle(password, $('#password-toggle'));
  if (new URLSearchParams(location.search).get('role') === 'cleaner') form.querySelector('input[value="cleaner"]').checked = true;

  try { if (await getSession()) { const p = await getMyProfile(); if (p) location.replace(destinationAfterSignIn(p, next)); } } catch { /* offline */ }

  if (flags.google_signin_enabled) {
    $('#google-slot').hidden = false;
    $('#google').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      setBusy(btn, true);
      rememberNext(next);
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } });
      if (error) { setBusy(btn, false); showFormAlert(form, t('auth.google.error')); }
    });
  } else {
    $('#google-slot').remove();
  }

  const showCheckEmail = (addr) => {
    form.hidden = true;
    const g = $('#google-slot'); if (g) g.hidden = true;
    $('#check-body').textContent = t('auth.signup.check.body', { email: addr });
    $('#check-email').hidden = false;
    $('#check-title').focus();
    $('#resend').onclick = async (e) => {
      setBusy(e.currentTarget, true);
      const { error } = await supabase.auth.resend({ type: 'signup', email: addr, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
      setBusy(e.currentTarget, false);
      announce(error && authErrorKind(error) === 'rate' ? t('auth.signin.error.rate') : t('auth.signup.check.resent'));
    };
  };

  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAllErrors(form);
    const name = $('#name').value.trim();
    const addr = email.value.trim();
    const pwd = password.value;                         // length only; no composition rules, paste is allowed
    const type = form.querySelector('input[name="role"]:checked')?.value === 'cleaner' ? 'cleaner' : 'customer';
    if (!name || name.length > 120) setFieldError($('#name').closest('.field'), t('auth.signup.error.name'));
    if (!EMAIL_RE.test(addr)) setFieldError(email.closest('.field'), t('auth.signup.error.email'));
    if ([...pwd].length < MIN_PASSWORD) setFieldError(password.closest('.field'), t('auth.signup.error.password'));
    if (form.querySelector('[aria-invalid="true"]')) { focusFirstInvalid(form); return; }

    if (busy) return;
    busy = true; setBusy(submit, true);
    rememberNext(next);
    // options.data lands in user_metadata, which the user can edit: it carries a display name and the account
    // type they ASKED for. Neither is trusted. choose_account_type() on the server applies the type, and only
    // customer or cleaner, once (D-019 item 5). No role is ever read from metadata.
    const { data, error } = await supabase.auth.signUp({
      email: addr,
      password: pwd,
      options: { emailRedirectTo: `${location.origin}/auth/callback`, data: { full_name: name, account_type: type } },
    });
    busy = false; setBusy(submit, false);
    if (error) {
      const kind = authErrorKind(error);
      if (kind === 'weak') setFieldError(password.closest('.field'), t('auth.signup.error.password')), focusFirstInvalid(form);
      else if (kind === 'exists') showFormAlert(form, t('auth.signup.error.exists'));
      else showFormAlert(form, t(kind === 'network' ? 'auth.signin.error.network' : kind === 'rate' ? 'auth.signin.error.rate' : 'error.generic.body'));
      return;
    }
    password.value = '';
    if (data.session) {        // email confirmation switched off (local development): signed in right away
      let profile = null;
      try { profile = await applySignupIntent(); } catch { /* guards sort it out */ }
      location.replace(destinationAfterSignIn(profile, next));
      return;
    }
    showCheckEmail(addr);      // the same screen whether the address is new or already registered (no enumeration)
  });
}
