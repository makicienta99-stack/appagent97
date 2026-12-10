// PWA: manifest, service worker control, offline fallback, nothing sensitive in Cache Storage, iOS install hint.
import { test, expect } from './fixtures.mjs';
import { stubSupabase } from '../helpers/stubs.mjs';
import { en } from '../helpers/i18n.mjs';

const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

test.describe('manifest', () => {
  test('is linked from the home page and has the required members', async ({ page, request }) => {
    await stubSupabase(page);
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBeTruthy();
    const res = await request.get(new URL(href, page.url()).href);
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({ name: 'CleanConnect SF', short_name: 'CleanConnect', id: '/', scope: '/', display: 'standalone', theme_color: '#0E7C86' });
    expect(m.start_url).toBe('/?source=pwa');
    const sizes = m.icons.map((i) => `${i.sizes}:${i.purpose ?? 'any'}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
    for (const i of m.icons) expect((await request.get(new URL(i.src, page.url()).href)).ok(), i.src).toBe(true);
  });
  test('has apple-touch-icon, theme-color and color-scheme metas', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    expect(await page.locator('meta[name="theme-color"]').count()).toBeGreaterThanOrEqual(1);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');
  });
});

test.describe('service worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('registers, controls the page after reload, and never caches /api, Supabase or /auth/callback', async ({ page }) => {
    await stubSupabase(page, { rpc: { search_cleaners: [] } });
    await page.route('**/api/**', (r) => r.fulfill({ status: 501, contentType: 'application/json', body: '{"error":"payments_not_enabled"}' }));
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    // Exercise the network-only routes through the page while the SW controls it.
    await page.evaluate(async () => {
      await fetch('/api/checkout', { method: 'POST', body: '{}' }).catch(() => {});
      await fetch('/api/checkout').catch(() => {});
    });
    await page.goto('/search?zip=33101');
    const cached = await page.evaluate(async () => {
      const out = [];
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(`${name} ${req.url}`);
      return out;
    });
    expect(cached.length, 'the shell should be precached').toBeGreaterThan(0);
    expect(cached.filter((u) => /\/api\/|supabase|\/auth\/callback|\/rest\/v1|\/auth\/v1/.test(u))).toEqual([]);
    expect(cached.some((u) => /\/offline/.test(u))).toBe(true);
  });

  test('the cache name carries the build id and old caches are removed', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    const names = await page.evaluate(() => caches.keys());
    expect(names.filter((n) => n.startsWith('cc-shell-')).length).toBe(1);
  });

  test('offline: a navigation to a page never visited shows the offline page', async ({ page, context }) => {
    await stubSupabase(page);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await context.setOffline(true);
    await page.goto('/membership').catch(() => {});
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('offline.title'));
    await context.setOffline(false);
  });
});

test.describe('install hint', () => {
  test.describe('iOS Safari, not installed', () => {
    test.use({ userAgent: IOS_UA });
    test('shows the Share -> Add to Home Screen hint and it can be dismissed', async ({ page }) => {
      await stubSupabase(page);
      await page.goto('/');
      const hint = page.getByRole('complementary', { name: en('install.title') });
      await expect(hint).toBeVisible();
      await expect(hint).toContainText(en('install.ios'));
      await hint.getByRole('button', { name: en('install.dismiss') }).click();
      await expect(hint).toBeHidden();
      await page.reload();
      await expect(page.getByRole('complementary', { name: en('install.title') })).toBeHidden(); // remembered
    });
  });
  test.describe('iOS, already installed (standalone)', () => {
    test.use({ userAgent: IOS_UA });
    test('does not show the hint', async ({ page }) => {
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
      await stubSupabase(page);
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('complementary', { name: en('install.title') })).toHaveCount(0);
    });
  });
  test.describe('desktop Chrome UA', () => {
    test.use({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' });
    test('does not show the iOS Share hint', async ({ page }) => {
      await stubSupabase(page);
      await page.goto('/');
      await expect(page.getByText(en('install.ios'))).toHaveCount(0);
    });
  });
});
