// Page guard (owner: supabase-auth-engineer). UX ONLY: it decides where to send the visitor. The database (RLS, RPC
// checks) and the Functions (requireUser) are the real gate, and they run again on every request.
// Deny by default: anything unexpected sends the visitor to sign in or to the home page, never into the page.
import { getMyProfile, getAal, getSession, onAuthChange, wasUserSignOut } from './session.js';
import { has, t } from './i18n.js';
import { toast, errorState } from './dom.js';

const FLASH_KEY = 'cc.flash';
const DEFAULT_AFTER_SIGNIN = '/dashboard';

const hasControlChar = (str) => [...str].some((ch) => { const c = ch.charCodeAt(0); return c < 32 || c === 127; });

/** Only same-site paths survive: "/x?y=1". Anything else (absolute URL, "//host", backslashes, control characters) becomes the fallback. */
export function safeNext(raw, fallback = DEFAULT_AFTER_SIGNIN) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 500) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || hasControlChar(raw)) return fallback;
  try {
    const u = new URL(raw, location.origin);
    if (u.origin !== location.origin) return fallback;
    // never bounce between the auth pages themselves
    if (/^\/(signin|signup|auth\/callback)(\/|$)/.test(u.pathname)) return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/** `next` from the current URL, validated. */
export function nextFromUrl(fallback = DEFAULT_AFTER_SIGNIN) {
  return safeNext(new URLSearchParams(location.search).get('next'), fallback);
}

const here = () => location.pathname + location.search;
const withNext = (path) => `${path}?next=${encodeURIComponent(here())}`;

// ---- one-shot message shown on the next page (an i18n key, never user text) ----
export function setFlash(key) {
  try { sessionStorage.setItem(FLASH_KEY, key); } catch { /* storage blocked: the redirect still happens */ }
}

function showPendingFlash() {
  let key = null;
  try { key = sessionStorage.getItem(FLASH_KEY); sessionStorage.removeItem(FLASH_KEY); } catch { return; }
  if (!key || !/^[a-z][A-Za-z0-9_.]*$/.test(key)) return;
  // Strings load in initPage(); wait for them (max about 4 s) so the toast is never a raw key.
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    if (has(key)) { clearInterval(timer); toast(t(key), { kind: 'error' }); }
    else if (tries > 40) clearInterval(timer);
  }, 100);
}
if (typeof document !== 'undefined') showPendingFlash();

/**
 * Decide access without navigating. Returns { status, profile, to }:
 *  'ok'       allowed
 *  'signin'   no session or no profile row          -> to /signin?next=
 *  'welcome'  customer who has not chosen a type     -> to /welcome?next=
 *  'denied'   role not in `roles`                    -> to / (toast), or an inline denied state
 *  'security' aal2 needed and the token is aal1      -> to /account/security?next=
 *  'error'    could not reach the server (offline)   -> stay, show a retry
 */
export async function checkAccess({ roles = null, aal2 = false, accountType = true } = {}) {
  let profile;
  try {
    if (!(await getSession())) return { status: 'signin', profile: null, to: withNext('/signin') };
    profile = await getMyProfile();
  } catch {
    return { status: 'error', profile: null, to: null };
  }
  if (!profile) return { status: 'signin', profile: null, to: withNext('/signin') };
  // Admin and super_admin are set by hand and never "choose": only a customer without a choice goes to /welcome.
  if (accountType && profile.role === 'customer' && !profile.account_type_chosen_at) return { status: 'welcome', profile, to: withNext('/welcome') };
  // Role before MFA, so a non-member is never told about MFA.
  if (roles && !roles.includes(profile.role)) return { status: 'denied', profile, to: '/' };
  if (aal2) {
    try {
      if ((await getAal()).current !== 'aal2') return { status: 'security', profile, to: withNext('/account/security') };
    } catch {
      return { status: 'error', profile, to: null };
    }
  }
  return { status: 'ok', profile, to: null };
}

let watching = false;
function watchSessionEnd() {
  if (watching) return;
  watching = true;
  onAuthChange((event) => {
    if (event !== 'SIGNED_OUT' || wasUserSignOut()) return; // expiry, or sign-out in another tab
    setFlash('auth.session.expired');
    location.replace(withNext('/signin'));
  });
}

/**
 * requirePage({ roles = null, aal2 = false, accountType = true }) -> profile, or null when a redirect (or an error
 * state) took over and the caller must stop. app-shell's initPage({ guard }) calls this.
 */
export async function requirePage(opts = {}) {
  const r = await checkAccess(opts);
  if (r.status === 'ok') { watchSessionEnd(); return r.profile; }
  if (r.status === 'error') {
    const main = document.getElementById('main');
    if (main) main.replaceChildren(errorState({ onRetry: () => location.reload() }));
    return null;
  }
  if (r.status === 'denied') setFlash('error.forbidden');
  location.replace(r.to);
  return null;
}
