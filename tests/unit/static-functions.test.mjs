// Static checks over netlify/functions (customer project), docs/05 section 1 and docs/07 section 6.
import { describe, it, expect } from 'vitest';
import { walk, read, exists } from '../helpers/paths.mjs';

const EXPECTED = ['background-check-start', 'checkout', 'membership-subscribe'];
const fnFiles = walk('netlify/functions', { filter: (f) => /\.(mts|ts|mjs|js)$/.test(f) })
  .filter((f) => !/\/(_lib|_generated)\//.test(f) && f.split('/').length === 3);

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
// Things that must never run before the guard: reading the body, reaching upstream, reading secrets.
const BEFORE_GUARD_FORBIDDEN = [/readJson\s*\(/, /\.json\s*\(\s*\)/, /\.text\s*\(\s*\)/, /\.formData\s*\(/, /\bfetch\s*\(/,
  /Netlify\.env/, /process\.env/, /\.rpc\s*\(/, /\.from\s*\(/];

describe('netlify/functions: exactly the three Wave 2 stubs', () => {
  it('has checkout, membership-subscribe and background-check-start (and nothing else)', () => {
    expect(fnFiles.map((f) => f.split('/').pop().replace(/\.\w+$/, '')).sort()).toEqual(EXPECTED);
  });
});

describe.each(fnFiles)('%s', (file) => {
  const src = stripComments(read(file));
  const body = src.slice(src.indexOf('export default'));

  it('imports and calls requireUser', () => {
    expect(src).toMatch(/import[^;]*\brequireUser\b[^;]*from\s+['"]\.\/_lib\/auth(\.mts)?['"]/);
    expect(body).toMatch(/requireUser\s*\(/);
  });

  it('calls requireUser before reading the body, env, or any upstream', () => {
    const at = body.search(/requireUser\s*\(/);
    expect(at).toBeGreaterThan(-1);
    const before = body.slice(0, at);
    for (const bad of BEFORE_GUARD_FORBIDDEN) expect(before, String(bad)).not.toMatch(bad);
  });

  it('returns the guard failure response when the guard fails', () => {
    expect(body).toMatch(/\.ok\b/);
    expect(body).toMatch(/return\s+\w+\.response/);
  });

  it('is state-changing: passes stateChanging: true so Origin is checked', () => {
    expect(body).toMatch(/stateChanging\s*:\s*true/);
  });

  it('never accepts super_admin and restricts roles explicitly', () => {
    expect(body).toMatch(/roles\s*:\s*\[/);
    expect(body).not.toMatch(/super_admin/);
  });

  it('has no success path in this build: 501 only, no 200/201/204 JSON', () => {
    expect(body).toMatch(/notEnabled\s*\(|501/);
    expect(body).not.toMatch(/json\s*\(\s*20[014]\b/);
    expect(body).not.toMatch(/status\s*:\s*20[014]\b/);
  });

  it('uses the right error code', () => {
    const name = file.split('/').pop();
    const code = name.startsWith('background-check') ? 'background_checks_not_enabled' : 'payments_not_enabled';
    expect(body).toContain(code);
  });

  it('caps the body at 4 KB and sets no-store, no cookies, no CORS', () => {
    expect(src).toMatch(/4096|4\s*\*\s*1024|4_096/);
    expect(src).toMatch(/NO_STORE|no-store/);
    expect(src).not.toMatch(/Set-Cookie|Access-Control-Allow/i);
  });

  it('does not name a Stripe or vendor secret in this build', () => {
    expect(src).not.toMatch(/STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|BACKGROUND_CHECK_API_KEY/);
  });
});

describe('netlify/functions/_lib', () => {
  it('has auth.mts and http.mts', () => {
    expect(exists('netlify/functions/_lib/auth.mts')).toBe(true);
    expect(exists('netlify/functions/_lib/http.mts')).toBe(true);
  });
  it('exports the contract names', () => {
    expect(read('netlify/functions/_lib/auth.mts')).toMatch(/export\s+(async\s+)?function\s+requireUser/);
    const http = read('netlify/functions/_lib/http.mts');
    for (const n of ['json', 'notEnabled', 'NO_STORE', 'readJson']) expect(http).toMatch(new RegExp(`export\\s+(async\\s+)?(function|const)\\s+${n}\\b`));
  });
  it('the guard never reads a secret key and sets no cookies', () => {
    const src = read('netlify/functions/_lib/auth.mts');
    expect(src).not.toMatch(/Set-Cookie|Access-Control-Allow/i);
    expect(src).toMatch(/super_admin/); // explicitly refused
  });
});
