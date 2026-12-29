// Supabase and Functions access. Server error codes map to i18n keys here (spec section 5). No fee math anywhere in JS.
import { supabase } from './supabase-client.js';
import { getAccessToken, getSession } from './session.js';

/** Code -> i18n key. `invalid_zip` is `search.error.zip` or `book.error.zip` by context. `mfa_required` redirects instead. */
export const ERROR_KEYS = {
  sign_in_required: 'error.signin.required',
  not_allowed: 'error.forbidden',
  invalid_zip: 'search.error.zip',
  area_not_served: 'search.error.area',
  too_soon: 'book.error.date',
  slot_unavailable: 'book.error.unavailable',
  price_changed: 'book.error.price',
  rate_limited: 'error.rate',
  request_taken: 'cleaner.request.error.taken',
  window_conflict: 'cleaner.request.error.conflict',
  invalid_transition: 'error.generic.body',
  already_reviewed: 'review.already',
  invalid_rating: 'review.error.rating',
  profile_incomplete: 'cleaner.onboarding.error.incomplete',
  payments_not_enabled: 'membership.soon.body',
  background_checks_not_enabled: 'cleaner.onboarding.bg.body',
  network: 'error.generic.body',
  service_unavailable: 'book.review.quoteError',   // quote_booking: every failure
  invalid_price: 'error.generic.body',
  invalid_input: 'error.generic.body',
  not_found: 'error.generic.body',
  payload_too_large: 'error.generic.body',        // 413
  method_not_allowed: 'error.generic.body',       // 405
};
export const ERROR_FALLBACK_KEY = 'error.generic.body';

export function errorKey(code, context) {
  if (code === 'invalid_zip' && context === 'book') return 'book.error.zip';
  return ERROR_KEYS[code] || ERROR_FALLBACK_KEY;
}

/** Turn a supabase-js / PostgREST error (or a thrown one) into { code, key }. */
export function mapError(err, context, { signedIn } = {}) {
  if (!err) return null;
  const msg = String(err.message || err).trim();
  let code = 'unknown';
  if (/^[a-z][a-z0-9_]*$/.test(msg)) code = msg;                                  // raise exception '<code>'
  else if (/failed to fetch|networkerror|network request|load failed/i.test(msg) || err.status === 0) code = 'network';
  else if (err.code === 'PGRST301' || err.status === 401 || /jwt/i.test(msg)) code = 'sign_in_required';
  else if (err.code === '42501') code = signedIn ? 'not_allowed' : 'sign_in_required'; // no session: ask to sign in; with one: forbidden
  else if (err.status === 403) code = 'not_allowed';
  else if (err.code === 'PGRST116') code = 'not_found';
  else if (err.status === 429) code = 'rate_limited';
  return { code, key: errorKey(code, context) };
}

/** Like mapError, but checks for a session when Postgres says 42501 (permission denied). */
async function mapErrorAuth(err, context) {
  let signedIn = false;
  if (err && err.code === '42501') { try { signedIn = Boolean(await getSession()); } catch { signedIn = false; } }
  return mapError(err, context, { signedIn });
}

function maybeRedirectMfa(e) {
  if (e && e.code === 'mfa_required') location.assign(`/account/security?next=${encodeURIComponent(location.pathname + location.search)}`);
}

/** rpc('quote_booking', {...}) -> { data, error: null | { code, key } }. `context` picks search/book copy for invalid_zip. */
export async function rpc(name, args, { context } = {}) {
  try {
    const { data, error } = await supabase.rpc(name, args || {});
    if (error) { const e = await mapErrorAuth(error, context); maybeRedirectMfa(e); return { data: null, error: e }; }
    return { data, error: null };
  } catch (e) {
    return { data: null, error: await mapErrorAuth(e, context) };
  }
}

/** select(table, { columns, eq, neq, in, gte, lte, order: {column, ascending}, limit, range: [from,to], single, maybeSingle }) */
export async function select(table, query = {}) {
  try {
    let q = supabase.from(table).select(query.columns || '*');
    for (const [k, v] of Object.entries(query.eq || {})) q = q.eq(k, v);
    for (const [k, v] of Object.entries(query.neq || {})) q = q.neq(k, v);
    for (const [k, v] of Object.entries(query.in || {})) q = q.in(k, v);
    for (const [k, v] of Object.entries(query.gte || {})) q = q.gte(k, v);
    for (const [k, v] of Object.entries(query.lte || {})) q = q.lte(k, v);
    for (const o of [].concat(query.order || [])) q = q.order(o.column, { ascending: o.ascending !== false, foreignTable: o.foreignTable });
    if (query.limit) q = q.limit(query.limit);
    if (query.range) q = q.range(query.range[0], query.range[1]);
    if (query.single) q = q.single(); else if (query.maybeSingle) q = q.maybeSingle();
    const { data, error } = await q;
    if (error) return { data: null, error: await mapErrorAuth(error) };
    return { data, error: null };
  } catch (e) {
    return { data: null, error: await mapErrorAuth(e) };
  }
}

/** Own-row profile update (RLS + column grants allow full_name, phone, preferred_language only). */
export async function updateProfile(id, patch) {
  try {
    const { error } = await supabase.from('profiles').update(patch).eq('id', id);
    return { error: error ? await mapErrorAuth(error) : null };
  } catch (e) { return { error: await mapErrorAuth(e) }; }
}

// ---- feature flags (app_flags), read once per page ----
export const DEFAULT_FLAGS = Object.freeze({ signup_open: false, payments_enabled: false, background_checks_enabled: false, google_signin_enabled: false });
let flagsPromise;
export function getFlags() {
  if (!flagsPromise) {
    flagsPromise = select('app_flags', { columns: 'key, enabled' }).then(({ data }) => {
      const flags = { ...DEFAULT_FLAGS };
      for (const r of data || []) if (r.key in flags) flags[r.key] = r.enabled === true;
      return flags;
    });
  }
  return flagsPromise;
}

/** callFunction('checkout', { bookingId }) -> { data, error }. Bearer token; 401/403/501/429 mapped to codes. */
export async function callFunction(path, body) {
  const url = path.startsWith('/') ? path : `/api/${path}`;
  try {
    const token = await getAccessToken();
    const res = await fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body || {}),
    });
    let payload = null;
    try { payload = await res.json(); } catch { /* empty body */ }
    if (res.ok) return { data: payload, error: null };
    let code = payload && typeof payload.error === 'string' ? payload.error : null;
    if (!code) code = res.status === 401 ? 'sign_in_required' : res.status === 403 ? 'not_allowed' : res.status === 429 ? 'rate_limited' : res.status === 501 ? 'payments_not_enabled' : res.status === 413 ? 'payload_too_large' : res.status === 405 ? 'method_not_allowed' : 'unknown';
    const e = { code, key: errorKey(code), status: res.status };
    maybeRedirectMfa(e);
    return { data: null, error: e };
  } catch (e) {
    return { data: null, error: mapError(e) };
  }
}
