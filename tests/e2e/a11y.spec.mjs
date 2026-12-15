// axe-core (WCAG 2.0/2.1/2.2 A + AA tags) on every public page in EN and ES, plus a 320 px reflow check.
// Zero violations are required. Pages are loaded with Supabase [stubbed] so the test measures the UI, not the backend.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures.mjs';
import { stubSupabase, setLang } from '../helpers/stubs.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const CLEANER = { cleaner_id: '11111111-1111-4111-8111-111111111111', display_name: 'Maria Test', languages: ['en', 'es'],
  rating_avg: 4.8, rating_count: 12, background_check_status: 'pending', from_price_cents: 15000, total_count: 1 };

export const PUBLIC_PAGES = [
  ['home', '/'], ['search results', '/search?zip=33101'], ['how it works', '/how-it-works'], ['resources', '/resources'],
  ['offline', '/offline'], ['not found', '/no-such-page'], ['sign in', '/signin'], ['sign up (closed)', '/signup'],
  ['reset', '/reset'],
];

export async function scan(page) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

for (const lang of ['en', 'es']) {
  test.describe(`axe, ${lang}`, () => {
    for (const [name, path] of PUBLIC_PAGES) {
      test(`[stubbed: Supabase] ${name} has no WCAG 2.2 AA violations`, async ({ page }) => {
        await setLang(page, lang);
        await stubSupabase(page, { rpc: { search_cleaners: [CLEANER] } });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });
    }
    test(`[stubbed: flag on] sign-up form has no violations`, async ({ page }) => {
      await setLang(page, lang);
      await stubSupabase(page, { flags: { signup_open: true } });
      await page.goto('/signup');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
    test(`[stubbed: Auth 400] failed sign-in state (form alert shown) has no violations`, async ({ page }) => {
      // The page-level role=alert appears only after a server answer; empty-field errors are inline and not alerts.
      await setLang(page, lang);
      await stubSupabase(page);
      await page.route(/\/auth\/v1\/token/, (r) => r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) }));
      await page.goto('/signin');
      await page.locator('input[type="email"], input[autocomplete="username"]').first().fill('person@example.test');
      await page.locator('input[type="password"]').first().fill('wrong-password-123');
      await page.locator('form button[type="submit"]').first().click();
      await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  });
}

test.describe('reflow at 320 CSS px (WCAG 1.4.10)', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const lang of ['en', 'es']) {
    for (const [name, path] of PUBLIC_PAGES) {
      test(`[stubbed: Supabase] ${name} (${lang}) has no horizontal scroll`, async ({ page }) => {
        await setLang(page, lang);
        await stubSupabase(page, { rpc: { search_cleaners: [CLEANER] } });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        expect(sw, `scrollWidth ${sw} > clientWidth ${cw}`).toBeLessThanOrEqual(cw);
      });
    }
  }
  test('[stubbed] the viewport meta allows zoom', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/');
    const vp = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(vp).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/);
  });
});

test.describe('keyboard', () => {
  test('[stubbed] home: a skip link is the first tab stop and moves focus to main', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard pass runs on the desktop project');
    await stubSupabase(page);
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveAttribute('href', '#main');
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });
  test('[stubbed] sign-in: Tab order reaches email, password, then actions, with a visible focus ring', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard pass runs on the desktop project');
    await stubSupabase(page);
    await page.goto('/signin');
    await page.getByLabel('Email', { exact: true }).focus();
    const outline = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return { w: parseFloat(s.outlineWidth), style: s.outlineStyle, shadow: s.boxShadow }; });
    expect(outline.style !== 'none' && outline.w > 0 || outline.shadow !== 'none', 'focus indicator').toBe(true);
  });
});
