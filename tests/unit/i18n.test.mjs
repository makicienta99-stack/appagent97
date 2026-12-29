// i18n contract: EN/ES parity, placeholder parity, error-code keys exist (docs/07 section 5, section 12 risk row).
import { describe, it, expect } from 'vitest';
import { EN, ES, placeholders } from '../helpers/i18n.mjs';
import { specErrorCodes } from '../helpers/error-codes.mjs';
import { walk, read } from '../helpers/paths.mjs';

const enKeys = Object.keys(EN);
const esKeys = Object.keys(ES);

describe('i18n key parity (public/i18n)', () => {
  it('has the same keys in EN and ES', () => {
    expect(enKeys.filter((k) => !(k in ES)), 'in EN, missing in ES').toEqual([]);
    expect(esKeys.filter((k) => !(k in EN)), 'in ES, missing in EN').toEqual([]);
  });

  it('has no empty strings', () => {
    expect(enKeys.filter((k) => !String(EN[k]).trim())).toEqual([]);
    expect(esKeys.filter((k) => !String(ES[k]).trim())).toEqual([]);
  });

  it('uses the same {placeholders} in EN and ES for every key', () => {
    const bad = enKeys
      .filter((k) => k in ES && placeholders(EN[k]).join() !== placeholders(ES[k]).join())
      .map((k) => `${k}: EN ${placeholders(EN[k])} vs ES ${placeholders(ES[k])}`);
    expect(bad).toEqual([]);
  });

  it('does not leave long copy untranslated (ES identical to EN, over 40 chars)', () => {
    const same = enKeys.filter((k) => EN[k] === ES[k] && EN[k].length > 40);
    expect(same).toEqual([]);
  });

  it('keys are flat dot-keys (no nested objects)', () => {
    expect(enKeys.filter((k) => typeof EN[k] !== 'string')).toEqual([]);
  });
});

describe('new key families are present and in parity (cleaner.*, account.security.*, admin.*, auth.*)', () => {
  it.each(['cleaner.', 'account.security.', 'admin.', 'auth.', 'book.', 'bookings.', 'review.'])('%s keys exist in both languages with equal key sets', (prefix) => {
    const e = enKeys.filter((k) => k.startsWith(prefix)).sort();
    const o = esKeys.filter((k) => k.startsWith(prefix)).sort();
    expect(e.length, `no ${prefix} keys in EN`).toBeGreaterThan(0);
    expect(o).toEqual(e);
  });
});

describe('copy matches the build spec', () => {
  // docs/07 section 3: sign-up minimum password is 10 (D-016 item 8); ux-flows still says 8.
  it.each(['auth.signup.password.hint', 'auth.signup.error.password', 'auth.reset.new.error.password'])(
    '%s states a 10-character minimum, in EN and ES',
    (key) => {
      expect(EN[key], `EN ${key}`).toMatch(/\b10\b/);
      expect(ES[key], `ES ${key}`).toMatch(/\b10\b/);
    },
  );
});

describe('server error codes (docs/07 section 5) map to existing i18n keys', () => {
  const rows = specErrorCodes();

  it('parses the whole table (23 codes, G3 additions included)', () => {
    expect(rows.map((r) => r.code).sort()).toEqual([
      'already_reviewed', 'area_not_served', 'background_checks_not_enabled', 'invalid_input', 'invalid_price',
      'invalid_rating', 'invalid_transition', 'invalid_zip', 'mfa_required', 'network', 'not_allowed', 'not_found',
      'payments_not_enabled', 'price_changed', 'profile_incomplete', 'rate_limited', 'request_taken',
      'service_unavailable', 'settings_missing', 'sign_in_required', 'slot_unavailable', 'too_soon', 'window_conflict',
    ].sort());
  });

  for (const row of specErrorCodes()) {
    if (row.redirect) {
      it(`${row.code} is a redirect, not a message`, () => expect(row.keys.every((k) => k.startsWith('/'))).toBe(true));
      continue;
    }
    for (const key of row.keys) {
      const exists = key.endsWith('.*') ? enKeys.some((k) => k.startsWith(key.slice(0, -1))) : key in EN;
      it(`${row.code} -> ${key} exists in EN`, () => expect(exists).toBe(true));
      it(`${row.code} -> ${key} exists in ES`, () => {
        const ok = key.endsWith('.*') ? esKeys.some((k) => k.startsWith(key.slice(0, -1))) : key in ES;
        expect(ok).toBe(true);
      });
    }
  }

  it('the fallback key error.generic.body exists', () => {
    expect(EN['error.generic.body']).toBeTruthy();
    expect(ES['error.generic.body']).toBeTruthy();
  });

  it('every status.<enum> and cleaner.status.<enum> and county.<enum> key exists (enum values = key suffixes)', () => {
    const want = [
      ...['requested', 'accepted', 'declined', 'canceled', 'expired', 'completed'].map((v) => `status.${v}`),
      ...['draft', 'pending_review', 'changes_requested', 'approved', 'suspended'].map((v) => `cleaner.status.${v}`),
      ...['miami_dade', 'broward', 'palm_beach'].map((v) => `county.${v}`),
      ...['morning', 'afternoon'].map((v) => `book.time.window.${v}`),
      ...['none', 'pending', 'completed'].map((v) => `cleaner.badge.bg.${v}`),
      ...[1, 2, 3, 4].map((n) => `service.size.${n}`),
    ];
    expect(want.filter((k) => !(k in EN)), 'missing in EN (Wren follow-up)').toEqual([]);
    expect(want.filter((k) => !(k in ES)), 'missing in ES (Wren follow-up)').toEqual([]);
  });
});

describe('every literal key used by the pages exists', () => {
  const files = [
    ...walk('public', { filter: (f) => /\.(html)$/.test(f) }),
    ...walk('public/js', { filter: (f) => f.endsWith('.js') }),
  ];

  it('data-i18n, data-i18n-attr and t(\'...\') literals resolve in EN and ES', () => {
    const used = new Map(); // key -> first file
    for (const f of files) {
      const text = read(f);
      for (const m of text.matchAll(/data-i18n="([^"]+)"/g)) used.set(m[1], f);
      for (const m of text.matchAll(/data-i18n-attr="([^"]+)"/g)) {
        for (const pair of m[1].split(';')) { const k = pair.split(':')[1]?.trim(); if (k) used.set(k, f); }
      }
      for (const m of text.matchAll(/\bt\(\s*['"]([a-zA-Z][\w.]+)['"]/g)) used.set(m[1], f);
      for (const m of text.matchAll(/(?:titleKey|labelKey|textKey|i18nKey)\s*:\s*['"]([\w.]+)['"]/g)) used.set(m[1], f);
    }
    // A key ending in "." is a dynamic prefix (t('cleaner.status.' + status)): at least one key must carry it.
    const has = (L, k) => (k.endsWith('.') ? Object.keys(L).some((x) => x.startsWith(k)) : k in L);
    const missing = [...used].filter(([k]) => !has(EN, k) || !has(ES, k)).map(([k, f]) => `${k}  (${f})`);
    expect(missing).toEqual([]);
  });
});
