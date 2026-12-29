// Pure unit tests: D-007 thresholds and the D-015 "counts only customer-build changes" rule. No network.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkDeployGate, deployState, touchesCustomerBuild, CUSTOMER_BUILD_PATHS, WARN_AT, STOP_AT, OVERRIDE_PHRASE, cycleStart, nextCycleStart } from '../netlify/functions/_lib/deploys.mts';

const ROOT = join(import.meta.dirname, '..', '..');

describe('D-007 thresholds', () => {
  it('constants match the decision (warn 14, stop 20)', () => { expect([WARN_AT, STOP_AT]).toEqual([14, 20]); });
  it('states', () => {
    expect([0, 13, 14, 19, 20, 25].map(deployState)).toEqual(['normal', 'normal', 'warning', 'warning', 'stop', 'stop']);
  });
  it('13 used: no acknowledgement needed', () => { expect(checkDeployGate({ count: 13, deploys: true }).ok).toBe(true); });
  it('14 used: needs acknowledgement', () => {
    expect(checkDeployGate({ count: 14, deploys: true })).toMatchObject({ ok: false, status: 409, code: 'deploy_warning_ack_required' });
    expect(checkDeployGate({ count: 14, deploys: true, acknowledgeWarning: 'true' }).ok).toBe(false); // strictly boolean true
    expect(checkDeployGate({ count: 14, deploys: true, acknowledgeWarning: true })).toMatchObject({ ok: true, acknowledged: true, override: false });
  });
  it('19 used: still a warning', () => { expect(checkDeployGate({ count: 19, deploys: true, acknowledgeWarning: true }).ok).toBe(true); });
  it('20 used: hard stop; only the exact phrase overrides (TOTP is checked by approve before this)', () => {
    expect(checkDeployGate({ count: 20, deploys: true, acknowledgeWarning: true })).toMatchObject({ ok: false, code: 'deploy_limit_reached' });
    expect(checkDeployGate({ count: 20, deploys: true, overridePhrase: 'deploy over limit' })).toMatchObject({ ok: false, code: 'override_phrase_mismatch' });
    expect(checkDeployGate({ count: 20, deploys: true, overridePhrase: OVERRIDE_PHRASE })).toMatchObject({ ok: true, override: true });
  });
  it('docs-only batches never deploy and are never blocked, even at 20+', () => {
    expect(checkDeployGate({ count: 25, deploys: false })).toMatchObject({ ok: true, deploys: false });
  });
});

describe('D-015 what counts as a production deploy', () => {
  it('customer-site paths deploy; docs, migrations and tests do not', () => {
    expect(touchesCustomerBuild(['public/index.html'])).toBe(true);
    expect(touchesCustomerBuild(['docs/a.md', 'supabase/migrations/x.sql', 'supabase/tests/x.test.sql', 'tests/unit/a.test.mjs'])).toBe(false);
    expect(touchesCustomerBuild(['docs/a.md', 'public/a.css'])).toBe(true);
  });
  it('matches the customer project ignore command when netlify.toml is present', () => {
    const toml = join(ROOT, 'netlify.toml');
    if (!existsSync(toml)) return; // customer project not built yet in this checkout
    const text = readFileSync(toml, 'utf8');
    const ignore = /ignore\s*=\s*"([^"]*)"/.exec(text)?.[1] ?? '';
    if (!ignore.includes('git diff')) return;
    for (const p of CUSTOMER_BUILD_PATHS) expect(ignore).toContain(p.replace(/\/$/, ''));
  });
  it('billing cycle resets on the configured day (UTC)', () => {
    const now = Date.UTC(2026, 11, 10, 12);
    expect(new Date(cycleStart(now)).toISOString().slice(0, 10)).toBe('2026-12-01');
    expect(nextCycleStart(now).toISOString().slice(0, 10)).toBe('2027-01-01');
  });
});
