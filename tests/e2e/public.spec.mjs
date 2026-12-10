// Public pages: home, search, profile, language switch, content pages, offline, 404.
// Tests titled [stubbed: ...] answer Supabase at the network layer (page.route) and do not prove the backend.
import { test, expect, expectNoRawKeys } from './fixtures.mjs';
import { stubSupabase, setLang } from '../helpers/stubs.mjs';
import { en, es, EN } from '../helpers/i18n.mjs';
import { readJson } from '../helpers/paths.mjs';
import { ACCOUNTS, SEEDED_ZIP } from '../helpers/env.mjs';

const CLEANER = { cleaner_id: '11111111-1111-4111-8111-111111111111', display_name: 'Maria Test', languages: ['en', 'es'],
  rating_avg: 4.8, rating_count: 12, background_check_status: 'pending', from_price_cents: 15000, total_count: 1 };

test.describe('home', () => {
  test('[stubbed: Supabase flags] renders h1, ZIP search and goes to /search?zip=', async ({ page }) => {
    await stubSupabase(page, { rpc: { search_cleaners: [CLEANER] } });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('home.title'));
    await page.getByLabel(en('home.zip.label')).fill('33101');
    await page.getByRole('button', { name: en('home.cta.search') }).click();
    await expect(page).toHaveURL(/\/search\?.*zip=33101/);
    await expectNoRawKeys(page);
  });
  test('[stubbed: Supabase flags] has a Join entry for cleaners and a how-it-works link', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/');
    await expect(page.getByRole('link', { name: en('home.cleaner.cta') })).toBeVisible();
    await expect(page.getByRole('link', { name: en('home.cta.how') })).toHaveAttribute('href', '/how-it-works');
  });
});

test.describe('search', () => {
  test('[stubbed: search_cleaners RPC] shows a card with one link, price, rating and an honest background badge', async ({ page }) => {
    const seen = await stubSupabase(page, { rpc: { search_cleaners: [CLEANER] } });
    await page.goto('/search?zip=33101');
    const card = page.getByRole('article').filter({ hasText: CLEANER.display_name });
    await expect(card).toBeVisible();
    await expect(card.getByRole('link')).toHaveCount(1); // one tab stop per card
    await expect(card).toContainText('$150');
    await expect(card).toContainText(en('cleaner.badge.bg.pending'));
    await expect(card).not.toContainText(en('cleaner.badge.bg.completed')); // never "completed" unless the data says so
    expect(seen.rpcCalls.find((c) => c.name === 'search_cleaners')?.body).toMatchObject({ p_zip: '33101' });
    await expectNoRawKeys(page);
  });
  test('[stubbed: search_cleaners RPC] empty result shows the empty state', async ({ page }) => {
    await stubSupabase(page, { rpc: { search_cleaners: [] } });
    await page.goto('/search?zip=33101');
    await expect(page.getByText(en('search.empty.title'))).toBeVisible();
  });
  test('[stubbed: search_cleaners RPC] invalid_zip shows search.error.zip next to the field', async ({ page }) => {
    await stubSupabase(page, { rpc: { search_cleaners: { __error: 'invalid_zip' } } });
    await page.goto('/search?zip=33101');
    await expect(page.getByText(en('search.error.zip'))).toBeVisible();
  });
  test('[stubbed: search_cleaners RPC] area_not_served shows search.error.area', async ({ page }) => {
    await stubSupabase(page, { rpc: { search_cleaners: { __error: 'area_not_served' } } });
    await page.goto('/search?zip=90210');
    await expect(page.getByText(en('search.error.area'))).toBeVisible();
  });
  test('[stubbed: search_cleaners RPC] Spanish renders Spanish copy', async ({ page }) => {
    await setLang(page, 'es');
    await stubSupabase(page, { rpc: { search_cleaners: [] } });
    await page.goto('/search?zip=33101');
    await expect(page.getByText(es('search.empty.title'))).toBeVisible();
  });
});

test.describe('cleaner profile', () => {
  test('@live opens a seeded cleaner profile from search and shows services and a Book link', async ({ page }) => {
    test.skip(!process.env.E2E_LIVE, 'SKIPPED: needs a live Supabase with seed.sql (set E2E_LIVE=1)');
    await page.goto(`/search?zip=${SEEDED_ZIP}`);
    await page.getByRole('article').first().getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: en('cleaner.services') })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Book / })).toBeVisible();
    await expectNoRawKeys(page);
  });
});

test.describe('language switch EN <-> ES', () => {
  test('[stubbed: Supabase flags] switches, sets <html lang>, persists across reload and back', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const group = page.getByRole('group', { name: en('app.language') });
    await group.getByRole('button', { name: en('app.language.es') }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(es('home.title'));
    await expectNoRawKeys(page);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(es('home.title'));
    await page.getByRole('group', { name: es('app.language') }).getByRole('button', { name: es('app.language.en') }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('home.title'));
  });
  test('[stubbed: Supabase flags] the pressed state is exposed (aria-pressed)', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: en('app.language.en') })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: en('app.language.es') })).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('content pages', () => {
  for (const [lang, t] of [['en', en], ['es', es]]) {
    test(`[stubbed: Supabase flags] How it works renders in ${lang}`, async ({ page }) => {
      await setLang(page, lang); await stubSupabase(page);
      await page.goto('/how-it-works');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('how.title'));
      await expect(page.getByRole('heading', { name: t('how.customers') })).toBeVisible();
      await expect(page.getByRole('heading', { name: t('how.cleaners') })).toBeVisible();
      await expect(page.getByRole('heading', { name: t('how.fees.title') })).toBeVisible();
      await expect(page.getByRole('heading', { name: t('how.faq.title') })).toBeVisible();
      await expectNoRawKeys(page);
    });
    test(`[stubbed: Supabase flags] Resources lists every item of resources.json in ${lang}`, async ({ page }) => {
      await setLang(page, lang); await stubSupabase(page);
      const items = readJson('public/data/resources.json');
      await page.goto('/resources');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('resources.title'));
      for (const r of items) await expect(page.getByRole('link', { name: new RegExp(t(`resources.${r.id}.title`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toBeVisible();
      for (const r of items.filter((x) => x.external)) {
        const link = page.locator(`a[href="${r.href}"]`).first();
        await expect(link).toHaveAttribute('rel', /noopener/); // external links must not leak opener
      }
      await expectNoRawKeys(page);
    });
  }
  test('How it works FAQ uses <details> that open by keyboard', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/how-it-works');
    const summary = page.locator('details > summary').first();
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('details').first()).toHaveAttribute('open', '');
  });
});

test.describe('offline page and 404', () => {
  test('/offline shows its title and a retry button', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/offline');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('offline.title'));
    await expect(page.getByRole('button', { name: en('offline.cta') })).toBeVisible();
  });
  test('an unknown path returns 404 with the not-found page', async ({ page }) => {
    await stubSupabase(page);
    const res = await page.goto('/this-page-does-not-exist');
    expect(res.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('notfound.title'));
    await expect(page.getByRole('link', { name: en('notfound.cta') })).toHaveAttribute('href', '/');
  });
  test('every key the offline page uses exists', () => {
    for (const k of ['offline.title', 'offline.cta', 'offline.banner']) expect(EN[k]).toBeTruthy();
  });
});
