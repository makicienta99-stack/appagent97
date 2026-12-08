// Example 02: booking flow — user-facing locators, mocked backend, web-first assertions,
// and a check that the browser never sends a price (prices are computed server-side).
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/bookings', async (route) => {
    const body = route.request().postDataJSON();
    if (!body.date) return route.fulfill({ status: 422, json: { error: 'date required' } });
    await route.fulfill({ status: 201, json: { id: 'b1', total_cents: 16800 } });   // server computes total
  });
  await page.goto('/book.html');
});

test('customer requests a booking and sees the server total', async ({ page }) => {
  await page.getByLabel('Service').selectOption({ label: 'Standard clean' });
  await page.getByLabel('Date').fill('2026-12-20');
  const request = page.waitForRequest('**/api/bookings');
  await page.getByRole('button', { name: 'Book' }).click();
  const sent = (await request).postDataJSON();
  expect(sent).toEqual({ service_id: 1, date: '2026-12-20' });
  expect(sent).not.toHaveProperty('price_cents');
  await expect(page.getByRole('status')).toHaveText('Booking requested – total $168.00');
});

test('missing date is explained without calling the API', async ({ page }) => {
  let called = false;
  page.on('request', (r) => { if (r.url().includes('/api/bookings')) called = true; });
  await page.getByRole('button', { name: 'Book' }).click();
  await expect(page.getByRole('status')).toHaveText('Choose a date.');
  expect(called).toBe(false);
});

test('server error shows a friendly message', async ({ page }) => {
  await page.route('**/api/bookings', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await page.getByLabel('Date').fill('2026-12-20');
  await page.getByRole('button', { name: 'Book' }).click();
  await expect(page.getByRole('status')).toHaveText('Could not book. Please try again.');
});

test('touch targets are at least 44x44 CSS px', async ({ page }) => {
  for (const loc of [page.getByRole('button', { name: 'Book' }), page.getByLabel('Date'), page.getByLabel('Service')]) {
    const box = await loc.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
});
