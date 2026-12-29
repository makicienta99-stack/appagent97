// Shared test fixture: fails a test on uncaught page errors, missing-i18n warnings and raw i18n keys in the DOM.
import { test as base, expect } from '@playwright/test';
import { EN } from '../helpers/i18n.mjs';

const KEY_RE = /[A-Za-z]+(?:\.[A-Za-z0-9]+)+/g;
const KEYS = new Set(Object.keys(EN));

export const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'warning' && /i18n|missing (translation|key)|unknown key/i.test(m.text())) problems.push(`i18n warning: ${m.text()}`);
    });
    await use(page);
    expect(problems, 'uncaught errors or i18n warnings').toEqual([]);
  },
});
export { expect };

/** Fail if any visible text is an i18n key shown raw (a missing translation renders as the key itself). */
export async function expectNoRawKeys(page) {
  const text = await page.evaluate(() => document.body.innerText);
  const raw = [...new Set(text.match(KEY_RE) ?? [])].filter((s) => KEYS.has(s));
  expect(raw, 'raw i18n keys visible').toEqual([]);
}

/** Skip a test (reported as skipped, never as passed) when its prerequisite is missing. */
export const needs = (cond, why) => test.skip(!cond, `SKIPPED: ${why}`);
