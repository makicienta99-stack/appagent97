// Sign-in, no-access, MFA enrol and MFA verify screens (ux-flows §10). UX only: the Functions enforce everything.
import { el, clear, announce, focusFirst } from '../dom.js';
import { t } from '../i18n.js';
import { signInWithPassword, signInWithGoogle, enrollTotp, verifyCode, signOut } from '../auth.js';

function field({ id, label, hint, input }) {
  const err = el('p', { class: 'field__error', id: `${id}-err`, role: 'alert' });
  input.id = id;
  input.setAttribute('aria-describedby', [hint ? `${id}-hint` : null, `${id}-err`].filter(Boolean).join(' '));
  const node = el('div', { class: 'field' },
    el('label', { class: 'field__label', for: id, text: label }),
    hint ? el('p', { class: 'field__hint', id: `${id}-hint`, text: hint }) : null,
    input, err);
  return {
    node,
    setError(msg) {
      err.textContent = msg ?? '';
      node.classList.toggle('field--error', !!msg);
      if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    },
  };
}

function busy(btn, on, label) {
  btn.disabled = on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
  if (label) btn.textContent = label;
}

function codeInput() {
  return el('input', { class: 'input input--code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', pattern: '[0-9]{6}', required: true, spellcheck: 'false' });
}
const cleanCode = (v) => v.replace(/\D/g, '').slice(0, 6);

export function renderSignIn(main, { onSignedIn, expired = false }) {
  clear(main);
  const h = el('h1', { text: t('console.signin.title') });
  const formErr = el('p', { class: 'banner banner--error', role: 'alert', hidden: true });
  const email = field({ id: 'cc-email', label: t('console.signin.email'), input: el('input', { class: 'input', type: 'email', autocomplete: 'username', required: true }) });
  const pass = field({ id: 'cc-pass', label: t('console.signin.password'), input: el('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true }) });
  const submit = el('button', { type: 'submit', class: 'btn btn--primary btn--block', text: t('console.signin.cta') });
  const google = el('button', { type: 'button', class: 'btn btn--block', text: t('console.signin.google') });
  const showErr = (key) => { formErr.textContent = t(key); formErr.hidden = false; };

  const form = el('form', { class: 'card stack', novalidate: true }, email.node, pass.node, formErr, submit, google);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formErr.hidden = true;
    const ev = form.querySelector('#cc-email').value.trim();
    const pv = form.querySelector('#cc-pass').value;
    email.setError(ev ? null : t('console.signin.error.invalid'));
    pass.setError(pv ? null : t('console.signin.error.invalid'));
    if (!ev || !pv) return;
    busy(submit, true, t('console.signin.working'));
    const key = await signInWithPassword(ev, pv);
    busy(submit, false, t('console.signin.cta'));
    if (key) { showErr(key); form.querySelector('#cc-pass').value = ''; return; }
    onSignedIn();
  });
  google.addEventListener('click', async () => {
    busy(google, true);
    const key = await signInWithGoogle();
    if (key) { busy(google, false); showErr(key); }
  });

  main.append(el('section', { class: 'stack', 'aria-labelledby': 'cc-signin-h' },
    Object.assign(h, { id: 'cc-signin-h' }),
    expired ? el('p', { class: 'banner', role: 'status', text: t('console.session.expired') }) : null,
    el('p', { class: 'text-2', text: t('console.signin.body') }),
    form));
  focusFirst(h);
}

export function renderNoAccess(main, { onSignedOut }) {
  clear(main);
  const h = el('h1', { text: t('console.noaccess.title') });
  main.append(el('section', { class: 'stack card' }, h,
    el('p', { text: t('console.noaccess.body') }),
    el('button', { type: 'button', class: 'btn btn--primary', text: t('console.noaccess.cta'), onclick: async () => { await signOut(); onSignedOut(); } })));
  focusFirst(h);
}

function codeForm({ factorId, ctaKey, onVerified }) {
  const code = field({ id: 'cc-code', label: t('console.mfa.code'), hint: t('console.mfa.code.hint'), input: codeInput() });
  const submit = el('button', { type: 'submit', class: 'btn btn--primary btn--block', text: t(ctaKey) });
  const form = el('form', { class: 'stack', novalidate: true }, code.node, submit);
  const input = form.querySelector('#cc-code');
  input.addEventListener('input', () => { input.value = cleanCode(input.value); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = cleanCode(input.value);
    if (v.length !== 6) { code.setError(t('console.mfa.error.code')); input.focus(); return; }
    busy(submit, true);
    const key = await verifyCode(factorId(), v);
    busy(submit, false);
    if (key) { code.setError(t(key)); input.value = ''; input.focus(); return; }
    code.setError(null);
    onVerified();
  });
  return form;
}

export async function renderEnroll(main, { onVerified, onSignedOut }) {
  clear(main);
  const h = el('h1', { text: t('console.mfa.enroll.title') });
  const section = el('section', { class: 'stack card' }, h, el('p', { class: 'skeleton', 'aria-hidden': 'true' }));
  main.append(section);
  focusFirst(h);
  const r = await enrollTotp();
  section.lastChild.remove();
  if (r.error) {
    section.append(el('p', { class: 'banner banner--error', role: 'alert', text: t('console.error.generic') }),
      el('button', { type: 'button', class: 'btn', text: t('console.nav.signout'), onclick: async () => { await signOut(); onSignedOut(); } }));
    return;
  }
  // The QR is an SVG data URL from Supabase Auth; it needs `img-src data:` in the console CSP. The key below
  // is always shown so enrolment still works if the image is blocked.
  const img = el('img', { src: r.qr, alt: t('console.mfa.enroll.qr.alt'), width: '200', height: '200' });
  img.addEventListener('error', () => { img.hidden = true; });
  const secret = el('code', { text: r.secret });
  const copy = el('button', { type: 'button', class: 'btn btn--ghost', text: t('console.mfa.enroll.copy'), onclick: async () => {
    try { await navigator.clipboard.writeText(r.secret); announce(t('console.mfa.enroll.copied')); } catch { /* user can select the text */ }
  } });
  section.append(
    el('p', { text: t('console.mfa.enroll.body') }),
    img,
    el('details', {}, el('summary', { text: t('console.mfa.enroll.secret') }), el('p', {}, secret), copy),
    codeForm({ factorId: () => r.factorId, ctaKey: 'console.mfa.verify.cta', onVerified }));
}

export function renderVerify(main, { factorId, onVerified }) {
  clear(main);
  const h = el('h1', { text: t('console.mfa.verify.title') });
  main.append(el('section', { class: 'stack card' }, h, codeForm({ factorId: () => factorId, ctaKey: 'console.mfa.verify.cta', onVerified })));
  focusFirst(h);
  main.querySelector('#cc-code')?.focus();
}
