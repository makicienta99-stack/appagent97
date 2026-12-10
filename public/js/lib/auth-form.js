// Small helpers shared by the auth pages (owner: supabase-auth-engineer): accessible field errors, the password
// show/hide button, the "where to go next" memory, and the mapping from supabase-js errors to our i18n keys.
// Never put a password, a token or a full email into a log or a message here.
import { el, announce } from './dom.js';
import { t } from './i18n.js';
import { safeNext } from './guard.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MIN_PASSWORD = 10; // D-016 item 8

// ---------- field errors: message next to the field, aria-invalid, aria-describedby ----------
/** `field` is the `.field` wrapper holding one label, one control and optional `.field__hint` / `.field__error`. */
export function setFieldError(field, message) {
  const control = field.querySelector('input, select, textarea');
  let err = field.querySelector('.field__error');
  if (!err) { err = el('p', { class: 'field__error' }); field.append(err); }
  if (!err.id) err.id = `${control.id}-err`;
  err.textContent = message;
  field.classList.add('field--error');
  control.setAttribute('aria-invalid', 'true');
  const ids = new Set((control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
  ids.add(err.id);
  control.setAttribute('aria-describedby', [...ids].join(' '));
}

export function clearFieldError(field) {
  const control = field.querySelector('input, select, textarea');
  const err = field.querySelector('.field__error');
  field.classList.remove('field--error');
  control.removeAttribute('aria-invalid');
  if (err) {
    err.textContent = '';
    const ids = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== err.id);
    if (ids.length) control.setAttribute('aria-describedby', ids.join(' ')); else control.removeAttribute('aria-describedby');
  }
}

export function clearAllErrors(form) {
  form.querySelectorAll('.field').forEach(clearFieldError);
  const alert = form.querySelector('[data-form-alert]');
  if (alert) { alert.textContent = ''; alert.hidden = true; }
}

/** Page-level error (role="alert" region). Focus moves to it so screen reader and keyboard users land on the message. */
export function showFormAlert(form, message) {
  const box = form.querySelector('[data-form-alert]');
  box.textContent = message;
  box.hidden = false;
  box.focus();
}

/** Focus the first invalid control (WCAG 3.3.1). */
export function focusFirstInvalid(form) {
  const bad = form.querySelector('[aria-invalid="true"]');
  if (bad) bad.focus();
}

// ---------- password show/hide: a real button, aria-pressed, name stays "Show password" ----------
export function bindPasswordToggle(input, button) {
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(show));
  });
}

// ---------- "where next": stored in localStorage (a confirmation link may open in a new tab) for one hour ----------
const NEXT_KEY = 'cc.next';
const NEXT_TTL_MS = 60 * 60 * 1000;

export function rememberNext(next) {
  try { localStorage.setItem(NEXT_KEY, JSON.stringify({ next: safeNext(next, ''), at: Date.now() })); } catch { /* storage blocked */ }
}

/** One-shot read; returns a validated path or `fallback`. */
export function takeNext(fallback = '') {
  try {
    const raw = localStorage.getItem(NEXT_KEY);
    localStorage.removeItem(NEXT_KEY);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    if (!v || Date.now() - Number(v.at) > NEXT_TTL_MS) return fallback;
    return safeNext(v.next, fallback);
  } catch { return fallback; }
}

/** Default landing page for a role when nothing else was asked for. */
export function homeFor(profile) {
  if (!profile) return '/signin';
  if (profile.role === 'admin') return '/admin';
  if (profile.role === 'cleaner') return '/dashboard';
  return '/dashboard';
}

/** Where to send a freshly signed-in user: the account-type choice first, then `next` or the role's home. */
export function destinationAfterSignIn(profile, next) {
  const target = next || homeFor(profile);
  if (profile && profile.role === 'customer' && !profile.account_type_chosen_at) return `/welcome?next=${encodeURIComponent(target)}`;
  return target;
}

// ---------- supabase-js error -> kind ----------
/** kind: 'invalid' | 'unconfirmed' | 'rate' | 'network' | 'weak' | 'exists' | 'session' | 'aal' | 'other' */
export function authErrorKind(error) {
  if (!error) return null;
  const code = error.code || '';
  const status = error.status;
  if (error.name === 'AuthRetryableFetchError' || status === 0 || error instanceof TypeError) return 'network';
  if (status === 429 || code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || code === 'over_sms_send_rate_limit') return 'rate';
  if (code === 'invalid_credentials' || code === 'user_not_found' || code === 'validation_failed') return 'invalid';
  if (code === 'email_not_confirmed') return 'unconfirmed';
  if (code === 'weak_password' || code === 'same_password') return 'weak';
  if (code === 'user_already_exists' || code === 'email_exists') return 'exists';
  if (error.name === 'AuthSessionMissingError' || code === 'session_not_found' || code === 'refresh_token_not_found') return 'session';
  if (code === 'insufficient_aal') return 'aal';
  if (status >= 500) return 'network';
  return 'other';
}

/** Announce for screen readers and return the same text (used after a successful async step). */
export function say(key, params) {
  const text = t(key, params);
  announce(text);
  return text;
}
