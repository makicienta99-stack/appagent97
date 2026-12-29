// public/js/lib/format.js (docs/07 section 7): Intl en-US / es-US, America/New_York.
// i18n.js is STUBBED so the language can be switched per test.
import { describe, it, expect, vi, beforeEach } from 'vitest';

let lang = 'en';
vi.mock('../../public/js/lib/i18n.js', () => ({
  getLang: () => lang,
  t: (key, params = {}) => `${key}${Object.keys(params).length ? JSON.stringify(params) : ''}`,
}));

const { formatMoney, formatDate, formatDateTime, formatWindow } = await import('../../public/js/lib/format.js');

beforeEach(() => { lang = 'en'; });

describe('formatMoney (integer cents, never floats)', () => {
  it('formats the $160 example total from docs/01 (16800 cents)', () => {
    expect(formatMoney(16800)).toBe('$168.00');
  });
  it.each([[0, '$0.00'], [5, '$0.05'], [99, '$0.99'], [100, '$1.00'], [2500, '$25.00'], [200000, '$2,000.00']])(
    '%i cents -> %s', (cents, out) => expect(formatMoney(cents)).toBe(out),
  );
  it('uses US dollars in Spanish too (es-US)', () => {
    lang = 'es';
    expect(formatMoney(16800)).toMatch(/168[.,]00/);
    expect(formatMoney(16800)).toContain('$');
  });
});

describe('dates use America/New_York, whatever the machine zone', () => {
  it('a date-only value does not shift to the previous day', () => {
    expect(formatDate('2026-12-10')).toMatch(/Dec(ember)?\s+10/);
  });
  it('a UTC instant after midnight UTC shows the previous evening in New York', () => {
    // 2026-12-10T03:00Z = Dec 9, 10:00 PM EST
    const s = formatDateTime('2026-12-10T03:00:00Z');
    expect(s).toMatch(/Dec(ember)?\s+9/);
    expect(s).toMatch(/10:00\s?PM/i);
  });
  it('summer time (EDT) is respected: 2026-07-01T16:00Z is 12:00 PM', () => {
    expect(formatDateTime('2026-07-01T16:00:00Z')).toMatch(/12:00\s?PM/i);
  });
  it('Spanish output differs from English and uses Spanish month names', () => {
    const en = formatDate('2026-12-10');
    lang = 'es';
    const es = formatDate('2026-12-10');
    expect(es).not.toBe(en);
    expect(es.toLowerCase()).toContain('dic');
  });
});

describe('formatWindow(date, window)', () => {
  it('combines the formatted date with the translated window label', () => {
    const s = formatWindow('2026-12-10', 'morning');
    expect(s).toMatch(/Dec(ember)?\s+10/);
    expect(s).toContain('book.time.window.morning');
  });
  it('afternoon uses its own label', () => {
    expect(formatWindow('2026-12-10', 'afternoon')).toContain('book.time.window.afternoon');
  });
});
