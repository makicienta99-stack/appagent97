// public/js/lib/api.js error mapping per docs/07 sections 5 and 7.
// Supabase client and session are STUBBED (vi.mock): no network.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { specErrorCodes } from '../helpers/error-codes.mjs';
import { EN } from '../helpers/i18n.mjs';

const rpcMock = vi.fn();
vi.mock('../../public/js/lib/supabase-client.js', () => ({
  supabase: { rpc: (...a) => rpcMock(...a), from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) },
}));
vi.mock('../../public/js/lib/session.js', () => ({
  getAccessToken: async () => 'stub-token',
  getSession: async () => null,
}));

// api.js redirects with location.assign on mfa_required; Node has no `location`, so STUB one.
const assign = vi.fn();
globalThis.location = { assign, pathname: '/admin', search: '?view=users' };

const { rpc, callFunction } = await import('../../public/js/lib/api.js');

// Postgres raises `raise exception '<code>' using errcode = 'P0001'`; PostgREST puts the code in `message`.
const pgError = (code) => ({ data: null, error: { message: code, code: 'P0001', details: null, hint: null } });
const rows = specErrorCodes().filter((r) => !r.redirect && r.keys.length);
// A code may list several keys (search.error.zip / book.error.zip): any of them is acceptable.
const acceptable = (r) => r.keys.filter((k) => !k.endsWith('.*'));

describe('rpc(): maps server codes to { code, key }', () => {
  beforeEach(() => { rpcMock.mockReset(); assign.mockReset(); });

  it.each(rows.map((r) => [r.code, r]))('%s', async (_code, row) => {
    rpcMock.mockResolvedValue(pgError(row.code));
    const res = await rpc('some_rpc', {});
    expect(res.data ?? null).toBeNull();
    expect(res.error.code).toBe(row.code);
    const allowed = acceptable(row);
    if (allowed.length) {
      expect(allowed).toContain(res.error.key);
    } else {
      expect(res.error.key.startsWith(row.keys[0].slice(0, -1))).toBe(true); // wildcard family
    }
    expect(res.error.key in EN, `${res.error.key} must exist in EN`).toBe(true);
  });

  it('mfa_required redirects to /account/security?next=<current page> and keeps the code', async () => {
    rpcMock.mockResolvedValue(pgError('mfa_required'));
    const res = await rpc('admin_overview', {});
    expect(res.error.code).toBe('mfa_required');
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign.mock.calls[0][0]).toBe('/account/security?next=' + encodeURIComponent('/admin?view=users'));
  });

  it('an unknown server message falls back to error.generic.body and never leaks upstream text', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: 'relation "x" does not exist', code: '42P01' } });
    const res = await rpc('some_rpc', {});
    expect(res.error.key).toBe('error.generic.body');
    expect(JSON.stringify(res.error)).not.toMatch(/relation/);
  });

  it('a permission error (42501) maps to a message key that exists and does not leak table names', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: 'permission denied for table bookings', code: '42501' } });
    const res = await rpc('some_rpc', {});
    expect(res.error.key in EN).toBe(true);
    expect(JSON.stringify(res.error)).not.toMatch(/bookings/);
  });

  it('passes data through with error null on success', async () => {
    rpcMock.mockResolvedValue({ data: [{ cleaner_id: 'c1' }], error: null });
    const res = await rpc('search_cleaners', { p_zip: '33101' });
    expect(res).toEqual({ data: [{ cleaner_id: 'c1' }], error: null });
    expect(rpcMock).toHaveBeenCalledWith('search_cleaners', { p_zip: '33101' });
  });
});

describe('callFunction(): Bearer token and status mapping (fetch STUBBED)', () => {
  const origFetch = globalThis.fetch;
  const reply = (status, body) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  beforeEach(() => { globalThis.fetch = origFetch; assign.mockReset(); });

  it('sends Authorization: Bearer <token> and JSON body', async () => {
    const f = reply(501, { error: 'payments_not_enabled' });
    globalThis.fetch = f;
    await callFunction('/api/checkout', { bookingId: 'b1' });
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toContain('/api/checkout');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer stub-token');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ bookingId: 'b1' });
  });

  it.each([
    [401, { error: 'sign_in_required' }, 'sign_in_required', 'error.signin.required'],
    [403, { error: 'not_allowed' }, 'not_allowed', 'error.forbidden'],
    [403, { error: 'mfa_required' }, 'mfa_required', undefined],
    [501, { error: 'payments_not_enabled' }, 'payments_not_enabled', 'membership.soon.body'],
    [501, { error: 'background_checks_not_enabled' }, 'background_checks_not_enabled', undefined],
    [429, { error: 'rate_limited' }, 'rate_limited', 'error.rate'],
  ])('HTTP %i %j -> %s', async (status, body, code, key) => {
    globalThis.fetch = reply(status, body);
    const res = await callFunction('/api/x', {});
    expect(res.error.code).toBe(code);
    if (key) expect(res.error.key).toBe(key);
  });

  it('a network failure becomes a generic error, not a thrown exception', async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError('fetch failed'); });
    const res = await callFunction('/api/x', {});
    expect(res.error).toBeTruthy();
    expect(res.error.key).toBe('error.generic.body');
  });
});
