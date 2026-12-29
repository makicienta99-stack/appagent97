// Authenticated flows. All @live: they need a real backend (local Supabase stack + seed.sql, or a dev project)
// and test accounts from env vars. Without them every test is SKIPPED (shown as skipped, never as passed).
//   E2E_CUSTOMER_EMAIL / _PASSWORD, E2E_CLEANER_EMAIL / _PASSWORD  (the cleaner must be the seeded cleaner who serves E2E_ZIP)
//   E2E_ADMIN_EMAIL / _PASSWORD / E2E_ADMIN_TOTP_SECRET             (role set by hand in SQL, MFA enrolled)
//   E2E_COMPLETED_BOOKING_ID  a completed, unreviewed booking of the test customer (the "now >= starts_at" rule
//                             means a UI-created booking cannot be completed during a test)
import { test, expect, expectNoRawKeys } from './fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { ACCOUNTS, SEEDED_ZIP, missing } from '../helpers/env.mjs';
import { en } from '../helpers/i18n.mjs';
import { freshTotp } from '../helpers/totp.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const axe = async (page) => (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => `${v.id}: ${v.help}`);
const MARK = `QA-ADDR-${Date.now()}`; // a unique street line to prove the address is not leaked before accept

async function signIn(page, acct, next = '/dashboard') {
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.waitForLoadState('networkidle'); // a real backend answers app_flags slowly; clicking before the handler is attached submits nothing
  await page.getByLabel(en('auth.signin.email'), { exact: true }).fill(acct.email);
  await page.getByLabel(en('auth.signin.password'), { exact: true }).fill(acct.password);
  await page.getByRole('button', { name: en('auth.signin.cta'), exact: true }).click();
  if (acct.totpSecret) {
    const code = page.getByLabel(/code/i).first();
    await code.waitFor({ timeout: 10_000 }).catch(() => {});
    if (await code.isVisible().catch(() => false)) { await code.fill(await freshTotp(acct.totpSecret)); await page.getByRole('button', { name: /verify|continue/i }).click(); }
  }
  await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15_000 });
}

/** Customer books the first listed cleaner. Returns the booking path. Asserts the pricing contract on the way. */
async function bookFirstCleaner(page, day) {
  const requests = [];
  page.on('request', (r) => { if (/rpc\/create_booking/.test(r.url())) requests.push(r.postDataJSON()); });
  await page.goto(`/search?zip=${SEEDED_ZIP}`);
  await page.getByRole('article').first().getByRole('link').click();
  await page.getByRole('link', { name: /^Book / }).click();
  // The real form has no defaults: choose a service, then the first size the cleaner offers for it.
  await page.getByLabel('Service', { exact: true }).selectOption('standard');
  const size = page.locator('#size');
  await expect(size).toBeEnabled();
  await size.selectOption({ index: 1 });
  await page.getByRole('button', { name: en('book.cta.next') }).click();
  // Earlier runs leave accepted bookings on a dev project: walk forward from `day` to the first date with a free window.
  const free = page.getByRole('radio', { name: /Morning|Afternoon/, disabled: false });
  for (let d = day; d < day + 8; d++) {
    await page.getByLabel(en('book.time.date')).fill(new Date(Date.now() + d * 864e5).toISOString().slice(0, 10));
    await page.waitForTimeout(1500);
    if (await free.count()) break;
  }
  await free.first().check();
  await page.getByRole('button', { name: en('book.cta.next') }).click();
  await page.getByLabel(en('book.address.street')).fill(MARK);
  await page.getByLabel(en('book.address.city')).fill('Miami');
  await page.getByLabel(en('book.address.zip'), { exact: true }).fill(SEEDED_ZIP);
  await page.getByLabel(en('book.contact.name'), { exact: true }).fill('QA Customer');
  await page.getByLabel(en('book.contact.phone'), { exact: true }).fill('305-555-0123');
  await page.getByRole('button', { name: en('book.cta.next') }).click();
  // review: price, fee and total together; the confirm label carries the total
  await expect(page.getByText(en('book.review.bookingfee'))).toBeVisible();
  await expect(page.getByText(en('book.review.paymentsSoon'))).toBeVisible(); // payments flag is off
  await expect(page.locator('input[autocomplete^="cc-"]')).toHaveCount(0); // no card form
  const confirm = page.getByRole('button', { name: /^Request booking for \$/ });
  await confirm.dblclick(); // a double tap creates ONE booking
  await expect(page.getByRole('heading', { name: en('book.success.title') })).toBeVisible();
  expect(requests.length, 'one create_booking call').toBe(1);
  const keys = Object.keys(requests[0]);
  expect(keys.filter((k) => /price|fee|commission|payout/i.test(k) && k !== 'p_expected_total_cents'), 'client sends no price fields').toEqual([]);
  await page.getByRole('link', { name: en('book.success.view') }).click();
  return new URL(page.url()).pathname;
}

test.describe.configure({ mode: 'serial', timeout: 120_000 }); // real network latency: several sign-ins per test

test.describe('customer and cleaner booking flow', () => {
  let bookingPath;
  test.beforeEach(() => { test.skip(!ACCOUNTS.customer || !ACCOUNTS.cleaner, `SKIPPED @live: set ${missing('customer')} and ${missing('cleaner')}`); });

  test('@live customer books a clean: total shown before confirm, no client price, status Requested', async ({ browser }) => {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    await signIn(page, ACCOUNTS.customer, '/bookings');
    bookingPath = await bookFirstCleaner(page, 3 + Math.floor(Math.random() * 10));
    await expect(page.getByText(en('status.requested'), { exact: true })).toBeVisible();
    await expectNoRawKeys(page);
    expect(await axe(page)).toEqual([]);
    await ctx.close();
  });

  test('@live cleaner sees the request with price and commission, no address before accept, then accepts', async ({ browser }) => {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    const bodies = [];
    page.on('response', async (r) => { if (/\/rest\/v1\//.test(r.url())) bodies.push(await r.text().catch(() => '')); });
    await signIn(page, ACCOUNTS.cleaner, '/jobs');
    test.skip(!bookingPath, 'SKIPPED: the booking step did not run');
    // Open THIS test's booking (earlier runs leave other pending requests on a dev project).
    await page.locator(`a[href="/jobs/${bookingPath.split('/').pop()}"]`).click();
    await expect(page.getByText(en('cleaner.request.price'))).toBeVisible();
    await expect(page.getByText(new RegExp('^CleanConnect commission'))).toBeVisible();
    await expect(page.getByText(en('cleaner.request.where.after'))).toBeVisible();
    expect(await page.content()).not.toContain(MARK);
    expect(bodies.join('\n')).not.toContain(MARK); // not in any API response either
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: en('cleaner.request.accept') }).click();
    await page.getByRole('dialog').getByRole('button', { name: en('cleaner.request.accept.confirm') }).click();
    await expect(page.getByText(en('cleaner.request.accepted'))).toBeVisible();
    await expect(page.getByText(MARK)).toBeVisible(); // address is shared only after accept
    await ctx.close();
  });

  test('@live customer sees the booking Accepted', async ({ browser }) => {
    test.skip(!bookingPath, 'SKIPPED: the booking step did not run');
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    await signIn(page, ACCOUNTS.customer, bookingPath);
    await expect(page.getByText(en('status.accepted'), { exact: true })).toBeVisible();
    await ctx.close();
  });

  test('@live cleaner declines a second request and the customer sees Declined with a way to find another cleaner', async ({ browser }) => {
    const cctx = await browser.newContext(); const cp = await cctx.newPage();
    await signIn(cp, ACCOUNTS.customer, '/bookings');
    const path = await bookFirstCleaner(cp, 14 + Math.floor(Math.random() * 8));
    const kctx = await browser.newContext(); const kp = await kctx.newPage();
    await signIn(kp, ACCOUNTS.cleaner, '/jobs');
    await kp.locator(`a[href="/jobs/${path.split('/').pop()}"]`).click();
    await kp.getByRole('button', { name: en('cleaner.request.decline') }).click();
    await kp.getByRole('dialog').getByRole('button', { name: en('cleaner.request.decline.confirm') }).click();
    await expect(kp.getByText(en('cleaner.request.declined'))).toBeVisible();
    await cp.goto(path);
    await expect(cp.getByText(en('status.declined')).first()).toBeVisible();
    await expect(cp.locator('main').getByRole('link', { name: en('bookings.empty.cta') })).toBeVisible();
    await cctx.close(); await kctx.close();
  });
});

test.describe('review after completion', () => {
  test('@live a completed booking can be reviewed once; the second attempt is refused', async ({ page }) => {
    test.skip(!ACCOUNTS.customer || !process.env.E2E_COMPLETED_BOOKING_ID, `SKIPPED @live: set ${missing('customer')} and E2E_COMPLETED_BOOKING_ID`);
    await signIn(page, ACCOUNTS.customer, `/bookings/${process.env.E2E_COMPLETED_BOOKING_ID}`);
    // One completed booking can be reviewed exactly once: after the first project's run the form is gone for good.
    const reviewBtn = page.getByRole('button', { name: /^Review / });
    await page.waitForLoadState('networkidle');
    test.skip(await reviewBtn.count() === 0, 'SKIPPED: this booking was already reviewed by an earlier run (the refusal of a second review is what the missing button shows)');
    await reviewBtn.click();
    await page.getByRole('button', { name: en('review.cta.submit') }).click(); // no rating yet
    await expect(page.getByText(en('review.error.rating'))).toBeVisible();
    const stars = page.getByRole('group', { name: en('review.stars') });
    await stars.getByRole('radio', { name: en('review.star', { count: 4 }) }).check();
    await page.getByRole('button', { name: en('review.cta.submit') }).click();
    await expect(page.getByText(en('review.success')).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: /^Review / })).toHaveCount(0);
  });
});

test.describe('admin views', () => {
  test('@live admin (aal2) sees overview, users, cleaners, bookings and fees with no role, price or background-check controls', async ({ page }) => {
    test.skip(!ACCOUNTS.admin, `SKIPPED @live: set ${missing('admin')}`);
    await signIn(page, ACCOUNTS.admin, '/admin');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('admin.title'));
    for (const view of ['overview', 'users', 'cleaners', 'bookings', 'fees']) {
      await page.goto(`/admin?view=${view}`);
      await expect(page.getByRole('tab', { selected: true })).toBeVisible();
      await expect(page.getByRole('tabpanel')).toBeVisible();
      await expect(page.getByRole('tabpanel')).not.toHaveAttribute('aria-busy', 'true');
      await expect(page.getByRole('tabpanel').getByRole('alert')).toHaveCount(0); // no error state
      const risky = await page.locator('select, input, button').evaluateAll((els) =>
        els.map((e) => (e.getAttribute('aria-label') || e.getAttribute('name') || e.textContent || '').trim()).filter((s) => /\b(role|price|set .*background|make admin|super_admin)\b/i.test(s)));
      expect(risky, `${view}: forbidden controls`).toEqual([]);
      expect(await axe(page)).toEqual([]);
    }
  });
  test('@live a customer cannot see admin content', async ({ page }) => {
    test.skip(!ACCOUNTS.customer, `SKIPPED @live: set ${missing('customer')}`);
    await signIn(page, ACCOUNTS.customer, '/dashboard');
    await page.goto('/admin');
    // The page shell keeps its static h1; what must be absent is any admin content, and the denial must be shown.
    await expect(page.getByRole('alert').getByRole('heading', { level: 2, name: en('admin.denied.title') })).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByRole('tabpanel')).toHaveCount(0);
  });
});

test.describe('signed-in pages pass axe and reflow', () => {
  for (const [role, paths] of [['customer', ['/dashboard', '/bookings', '/account']], ['cleaner', ['/dashboard', '/jobs', '/schedule', '/earnings', '/onboarding', '/account']]]) {
    for (const path of paths) {
      test(`@live ${role} ${path}: axe clean and no horizontal scroll at 320 px`, async ({ page }) => {
        test.skip(!ACCOUNTS[role], `SKIPPED @live: set ${missing(role)}`);
        await signIn(page, ACCOUNTS[role], path);
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        expect(await axe(page)).toEqual([]);
        const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(w[0]).toBeLessThanOrEqual(w[1]);
        await expectNoRawKeys(page);
      });
    }
  }
});
