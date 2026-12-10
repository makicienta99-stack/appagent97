// Network-layer stubs for Playwright. Every stub is LABELLED in the test title ("[stubbed: ...]") so a green run
// never claims a backend was exercised when it was not.

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
export const DEFAULT_FLAGS = { signup_open: false, payments_enabled: false, background_checks_enabled: false, google_signin_enabled: true };

const json = (route, body, status = 200, extra = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { ...CORS, ...extra }, body: JSON.stringify(body) });

/** Answer CORS preflights for any stubbed cross-origin call. */
async function preflight(route) {
  if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: CORS }); return true; }
  return false;
}

/**
 * STUB: Supabase REST `app_flags` (and, optionally, named RPCs) at the network layer.
 * Anything else under /rest/v1 or /auth/v1 gets an empty 200 so a page never hangs on a dead host.
 * @param {import('@playwright/test').Page} page
 * @param {{flags?: Partial<typeof DEFAULT_FLAGS>, rpc?: Record<string, unknown | ((body:any)=>unknown)>, tables?: Record<string, unknown>}} [o]
 */
export async function stubSupabase(page, { flags = {}, rpc = {}, tables = {} } = {}) {
  const f = { ...DEFAULT_FLAGS, ...flags };
  const seen = { rpcCalls: [] };
  await page.route(/\/rest\/v1\//, async (route) => {
    if (await preflight(route)) return;
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/app_flags')) return json(route, Object.entries(f).map(([key, enabled]) => ({ key, enabled, note: null })));
    const rpcName = /\/rest\/v1\/rpc\/([\w]+)/.exec(u.pathname)?.[1];
    if (rpcName) {
      let body = null; try { body = route.request().postDataJSON(); } catch { /* none */ }
      seen.rpcCalls.push({ name: rpcName, body });
      const v = rpc[rpcName];
      // { __error: 'invalid_zip' } -> PostgREST-shaped error from `raise exception 'invalid_zip' using errcode = 'P0001'`
      if (v && typeof v === 'object' && '__error' in v) return json(route, { code: 'P0001', message: v.__error, details: null, hint: null }, 400);
      return json(route, typeof v === 'function' ? v(body) : v ?? []);
    }
    const table = u.pathname.split('/').pop();
    return json(route, tables[table] ?? []);
  });
  await page.route(/\/auth\/v1\//, async (route) => {
    if (await preflight(route)) return;
    return json(route, {}, 200);
  });
  return seen;
}

/** Set the UI language before any page script runs (localStorage key from docs/07 section 7). */
export const setLang = (page, lang) => page.addInitScript((l) => { try { localStorage.setItem('cc.lang', l); } catch { /* blocked */ } }, lang);

