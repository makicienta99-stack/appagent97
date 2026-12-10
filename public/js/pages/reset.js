// /reset: ask for a reset link, and (with ?step=new, reached from /auth/callback) choose a new password.
// Owner: supabase-auth-engineer. The "sent" message is identical for known and unknown emails (no enumeration).
import { initPage } from '../lib/app-shell.js';
import { supabase } from '../lib/supabase-client.js';
import { getSession, getMyProfile } from '../lib/session.js';
import { nextFromUrl } from '../lib/guard.js';
import { $, setBusy, announce } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import {
  EMAIL_RE, MIN_PASSWORD, setFieldError, clearAllErrors, showFormAlert, focusFirstInvalid, bindPasswordToggle,
  destinationAfterSignIn, authErrorKind,
} from '../lib/auth-form.js';

await initPage({ titleKey: 'auth.reset.title', nav: 'public' });

const requestForm = $('#request-form');
const newForm = $('#new-form');
const stepNew = new URLSearchParams(location.search).get('step') === 'new';

function showRequest(expired = false) {
  requestForm.hidden = false; newForm.hidden = true; $('#sent').hidden = true;
  $('#reset-title').textContent = t('auth.reset.title');
  if (expired) showFormAlert(requestForm, t('auth.reset.new.error.expired'));
}

// ---- 1. request a link ----
let busyReq = false;
requestForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAllErrors(requestForm);
  const email = $('#email');
  const addr = email.value.trim();
  if (!EMAIL_RE.test(addr)) { setFieldError(email.closest('.field'), t('auth.reset.error.email')); focusFirstInvalid(requestForm); return; }
  if (busyReq) return;
  busyReq = true; setBusy($('#request-submit'), true);
  const { error } = await supabase.auth.resetPasswordForEmail(addr, { redirectTo: `${location.origin}/auth/callback` });
  busyReq = false; setBusy($('#request-submit'), false);
  const kind = authErrorKind(error);
  if (kind === 'rate') { showFormAlert(requestForm, t('auth.reset.error.rate')); return; }
  if (kind === 'network') { showFormAlert(requestForm, t('auth.signin.error.network')); return; }
  // Anything else (including "no such user") looks exactly like success.
  requestForm.hidden = true;
  $('#sent-body').textContent = t('auth.reset.sent.body', { email: addr });
  $('#sent').hidden = false;
  $('#sent-title').focus();
});

// ---- 2. choose a new password (recovery session from the link) ----
if (stepNew) {
  let hasSession = false;
  try { hasSession = !!(await getSession()); } catch { /* offline */ }
  if (!hasSession) {
    showRequest(true);                      // link expired, already used, or opened in another browser
  } else {
    requestForm.hidden = true;
    newForm.hidden = false;
    $('#reset-title').textContent = t('auth.reset.new.title');
    const pwd = $('#password');
    bindPasswordToggle(pwd, $('#password-toggle'));
    let busy = false;
    newForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAllErrors(newForm);
      const value = pwd.value;
      if ([...value].length < MIN_PASSWORD) { setFieldError(pwd.closest('.field'), t('auth.reset.new.error.password')); focusFirstInvalid(newForm); return; }
      if (busy) return;
      busy = true; setBusy($('#new-submit'), true);
      const { error } = await supabase.auth.updateUser({ password: value });
      busy = false; setBusy($('#new-submit'), false);
      if (error) {
        const kind = authErrorKind(error);
        if (kind === 'weak') { setFieldError(pwd.closest('.field'), t('auth.reset.new.error.password')); focusFirstInvalid(newForm); }
        else if (kind === 'session') { newForm.hidden = true; showRequest(true); }
        else if (kind === 'aal') { location.assign(`/account/security?next=${encodeURIComponent('/reset?step=new')}`); }   // admin with an authenticator: verify first
        else if (kind === 'rate') showFormAlert(newForm, t('auth.reset.error.rate'));
        else showFormAlert(newForm, t(kind === 'network' ? 'auth.signin.error.network' : 'error.generic.body'));
        return;
      }
      pwd.value = '';
      newForm.hidden = true;
      let target = '/dashboard';
      try { target = destinationAfterSignIn(await getMyProfile(), nextFromUrl('')); } catch { /* keep default */ }
      $('#done-continue').href = target;
      $('#done').hidden = false;
      $('#done-title').focus();               // the heading text is the confirmation; the link follows it
      announce(t('auth.reset.new.done'));
    });
  }
}
