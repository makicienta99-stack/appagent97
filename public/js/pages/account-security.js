// /account/security: enrol or verify a TOTP authenticator so an admin can reach aal2 (owner: supabase-auth-engineer).
// Skill: supabase-auth-email-password + role-based-access-supabase. Admin only (UX; the DB enforces aal2 on every admin RPC).
import { initPage } from '../lib/app-shell.js';
import { supabase } from '../lib/supabase-client.js';
import { getAal } from '../lib/session.js';
import { nextFromUrl } from '../lib/guard.js';
import { formatDate } from '../lib/format.js';
import { $, el, announce, setBusy, openSheet } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { setFieldError, clearAllErrors, showFormAlert, focusFirstInvalid, authErrorKind } from '../lib/auth-form.js';

const ctx = await initPage({ titleKey: 'account.security.title', nav: 'admin', guard: { roles: ['admin'], accountType: false } });
if (ctx) await main(); // initPage resolves to null while a redirect is in progress

async function main() {
  const next = nextFromUrl('/admin');
  const form = $('#code-form');
  let pending = null;            // { factorId } while a verify form is open
  let justEnrolled = false;

  const show = (id, on) => { $(id).hidden = !on; };

  /** Wrong code and expired code are both `mfa_verification_failed` in Supabase, so both show `error.wrong`. */
  function verifyErrorKey(error) {
    const code = error.code || '';
    if (code === 'mfa_challenge_expired') return 'account.security.error.expired';
    if (code === 'mfa_verification_failed' || code === 'mfa_verification_rejected') return 'account.security.error.wrong';
    if (authErrorKind(error) === 'rate') return 'account.security.error.locked';
    return 'account.security.error.generic';
  }

  async function load() {
    show('#sec-loading', true); show('#sec-error', false);
    const { data, error } = await supabase.auth.mfa.listFactors();
    show('#sec-loading', false);
    if (error) {
      const box = $('#sec-error');
      box.replaceChildren(el('p', { role: 'alert' }, t('account.security.error.generic')), el('button', { class: 'btn', type: 'button', onclick: load }, t('common.retry')));
      box.hidden = false;
      return;
    }
    const verified = data.totp || [];
    // Abandoned enrolments (never verified) block a new one with the same name: remove them.
    for (const f of data.all || []) if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const aal = await getAal();
    render(verified, aal.current === 'aal2');
  }

  function render(verified, isAal2) {
    pending = null;
    show('#sec-why', true);
    $('#sec-status').textContent = t(verified.length ? 'account.security.status.on' : 'account.security.status.none');
    show('#sec-enroll', false); show('#code-form', false); show('#sec-add', false); show('#sec-factors', false);
    show('#sec-success', false); show('#sec-continue', false);

    if (verified.length && !isAal2) {                       // step-up: prove the authenticator for this session
      pending = { factorId: verified[0].id };
      openCodeForm('account.security.verify.title');
      return;
    }
    if (isAal2) {
      show('#sec-continue', true);
      $('#sec-continue').href = next;
      if (justEnrolled) { const s = $('#sec-success'); s.textContent = t('account.security.success'); s.hidden = false; justEnrolled = false; }
      const list = $('#factor-list');
      list.replaceChildren(...verified.map((f) => {
        const label = t('account.security.factor.label', { date: formatDate(f.created_at) });
        return el('li', { class: 'list-row' },
          el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, label)),
          el('button', { class: 'btn btn--small', type: 'button', 'aria-label': `${t('account.security.remove')}: ${label}`, onclick: () => confirmRemove(f.id) }, t('account.security.remove')));
      }));
      show('#sec-factors', verified.length > 0);
    }
    show('#sec-add', isAal2 || verified.length === 0);       // a second authenticator needs aal2 first
  }

  function openCodeForm(titleKey) {
    $('#code-title').textContent = t(titleKey);
    clearAllErrors(form);
    $('#code').value = '';
    form.hidden = false;
    $('#code').focus();
  }

  async function startEnroll() {
    setBusy($('#add-factor'), true);
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `cc-${Date.now()}` });
    setBusy($('#add-factor'), false);
    if (error || !data?.totp) {
      const box = $('#sec-error');
      box.replaceChildren(el('p', { role: 'alert' }, t('account.security.error.generic')));
      box.hidden = false;
      return;
    }
    show('#sec-error', false); show('#sec-add', false); show('#sec-success', false);
    pending = { factorId: data.id };
    $('#enroll-qr').src = data.totp.qr_code;                 // data: URI, allowed by img-src 'self' data:
    $('#enroll-secret').textContent = data.totp.secret;
    show('#sec-enroll', true);
    openCodeForm('account.security.verify.title');
    $('#enroll-title').focus();
  }

  $('#add-factor').addEventListener('click', startEnroll);
  $('#enroll-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#enroll-secret').textContent); announce(t('account.security.enroll.copied')); } catch { /* the key stays selectable on screen */ }
  });

  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAllErrors(form);
    const code = $('#code').value.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) { setFieldError($('#code').closest('.field'), t('account.security.error.code')); focusFirstInvalid(form); return; }
    if (busy || !pending) return;
    busy = true; setBusy($('#code-submit'), true); announce(t('account.security.verify.working'));
    const wasEnrolling = !$('#sec-enroll').hidden;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: pending.factorId, code });
    busy = false; setBusy($('#code-submit'), false);
    if (error) {
      const key = verifyErrorKey(error);
      showFormAlert(form, t(key, { minutes: 5 }));
      return;
    }
    // The session token is now aal2. Step-up from /admin (a `next` was given): go straight back. A fresh enrolment stays here to confirm.
    if (!wasEnrolling && new URLSearchParams(location.search).has('next')) { location.replace(next); return; }
    justEnrolled = wasEnrolling;
    await load();
    announce(t('account.security.success'));
  });

  async function confirmRemove(factorId) {
    const { result } = openSheet({
      title: t('account.security.remove.title'),
      content: el('p', null, t('account.security.remove.body')),
      actions: [{ label: t('account.security.remove.confirm'), variant: 'destructive', value: 'remove', autofocus: false }],
      cancelLabel: t('account.security.remove.keep'),
      cancelFocus: true,
    });
    if ((await result) !== 'remove') return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) { const s = $('#sec-error'); s.replaceChildren(el('p', { role: 'alert' }, t('account.security.error.remove'))); s.hidden = false; return; }
    await supabase.auth.refreshSession();                     // the token must drop back to aal1 now
    announce(t('account.security.removed'));
    await load();
  }

  await load();
}
