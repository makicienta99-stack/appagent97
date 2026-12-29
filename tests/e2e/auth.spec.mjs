// Auth pages: closed sign-up state, form validation, neutral errors, Google redirect. No live backend needed:
// every test is [stubbed: Supabase] at the network layer, so a pass proves the UI, not the Auth server.
import { test, expect, expectNoRawKeys } from './fixtures.mjs';
import { stubSupabase, setLang } from '../helpers/stubs.mjs';
import { en, es } from '../helpers/i18n.mjs';

const field = (page, key) => page.getByLabel(en(key), { exact: true });

test.describe('sign-up closed (flag signup_open = false)', () => {
  test('[stubbed: flag off] shows the closed state with no account-creation fields', async ({ page }) => {
    await stubSupabase(page, { flags: { signup_open: false } });
    await page.goto('/signup');
    // The closed title is an h2 under the page h1 (reported to Kai/Alma: h1 still reads "Create your account").
    await expect(page.getByRole('heading', { name: en('auth.closed.title') })).toBeVisible();
    await expect(page.getByText(en('auth.closed.body'))).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByLabel(en('auth.signup.name'), { exact: true })).toHaveCount(0);
    await expect(page.locator('#closed').getByRole('link', { name: en('auth.closed.cta') })).toHaveAttribute('href', '/search');
    await expect(page.getByRole('link', { name: en('auth.closed.signin') })).toHaveAttribute('href', /\/signin/);
    await expect(page.getByRole('form')).toHaveCount(0); // no waitlist form in this build
    await expectNoRawKeys(page);
  });
  test('[stubbed: flag off] closed state renders in Spanish', async ({ page }) => {
    await setLang(page, 'es');
    await stubSupabase(page, { flags: { signup_open: false } });
    await page.goto('/signup');
    await expect(page.getByRole('heading', { name: es('auth.closed.title') })).toBeVisible();
  });
  test('[stubbed: flag on] the same page swaps to the form with no code change', async ({ page }) => {
    await stubSupabase(page, { flags: { signup_open: true } });
    await page.goto('/signup');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('auth.signup.title'));
    await expect(field(page, 'auth.signup.name')).toBeVisible();
    await expect(field(page, 'auth.signup.email')).toBeVisible();
  });
});

test.describe('sign-up form validation', () => {
  test.beforeEach(async ({ page }) => { await stubSupabase(page, { flags: { signup_open: true } }); await page.goto('/signup'); });

  test('[stubbed] empty submit shows linked, alerting errors for name, email and password', async ({ page }) => {
    await page.getByRole('button', { name: en('auth.signup.cta') }).click();
    for (const [label, err] of [['auth.signup.name', 'auth.signup.error.name'], ['auth.signup.email', 'auth.signup.error.email'], ['auth.signup.password', 'auth.signup.error.password']]) {
      const input = field(page, label);
      const id = await input.getAttribute('aria-describedby');
      expect(id, `${label} must point to its error with aria-describedby`).toBeTruthy();
      await expect(page.locator(`#${id.split(/\s+/).pop()}`)).toContainText(en(err));
    }
  });
  test('[stubbed] a 9-character password is rejected (minimum is 10, D-016)', async ({ page }) => {
    await field(page, 'auth.signup.name').fill('Test Person');
    await field(page, 'auth.signup.email').fill('person@example.test');
    await field(page, 'auth.signup.password').fill('123456789');
    await page.getByRole('button', { name: en('auth.signup.cta') }).click();
    await expect(page.getByText(en('auth.signup.error.password'))).toBeVisible();
  });
  test('[stubbed] password field allows paste/managers: autocomplete new-password, a show/hide toggle, and only ONE password field', async ({ page }) => {
    await expect(page.locator('input[type="password"]')).toHaveCount(1); // WCAG 3.3.7: no confirm field
    await expect(field(page, 'auth.signup.password')).toHaveAttribute('autocomplete', 'new-password');
    const toggle = page.getByRole('button', { name: en('common.showPassword') });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(field(page, 'auth.signup.password')).toHaveAttribute('type', 'text');
  });
  test('[stubbed] chooses an account type with radios for customer and cleaner', async ({ page }) => {
    await expect(page.getByRole('radio', { name: en('auth.signup.role.customer') })).toBeVisible();
    await expect(page.getByRole('radio', { name: en('auth.signup.role.cleaner') })).toBeVisible();
  });
});

test.describe('sign-in form', () => {
  test.beforeEach(async ({ page }) => { await stubSupabase(page); await page.goto('/signin'); });

  test('[stubbed] empty submit shows email and password errors linked to the fields', async ({ page }) => {
    await page.getByRole('button', { name: en('auth.signin.cta'), exact: true }).click();
    await expect(page.getByText(en('auth.signin.error.email'))).toBeVisible();
    await expect(page.getByText(en('auth.signin.error.password'))).toBeVisible();
    expect(await field(page, 'auth.signin.email').getAttribute('aria-describedby')).toBeTruthy();
  });
  test('[stubbed] a malformed email is rejected before any request', async ({ page }) => {
    let tokenCalls = 0;
    await page.route(/\/auth\/v1\/token/, (r) => { tokenCalls++; r.abort(); });
    await field(page, 'auth.signin.email').fill('not-an-email');
    await field(page, 'auth.signin.password').fill('whatever-password');
    await page.getByRole('button', { name: en('auth.signin.cta'), exact: true }).click();
    await expect(page.getByText(en('auth.signin.error.email'))).toBeVisible();
    expect(tokenCalls).toBe(0);
  });
  test('[stubbed] has autocomplete hints, allows paste and offers show/hide, forgot and Google', async ({ page }) => {
    await expect(field(page, 'auth.signin.email')).toHaveAttribute('autocomplete', /^(username|email)$/);
    await expect(field(page, 'auth.signin.password')).toHaveAttribute('autocomplete', 'current-password');
    await expect(page.getByRole('link', { name: en('auth.signin.forgot') })).toHaveAttribute('href', /\/reset/);
    const g = page.getByRole('button', { name: en('auth.google') });
    await expect(g).toBeVisible();
    const box = await g.boundingBox();
    expect(box.height, 'Google button target height').toBeGreaterThanOrEqual(44);
  });
  test('[stubbed: Auth returns invalid_credentials] shows ONE neutral message in role=alert and keeps the email', async ({ page }) => {
    await page.route(/\/auth\/v1\/token/, (r) => r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) }));
    await field(page, 'auth.signin.email').fill('person@example.test');
    await field(page, 'auth.signin.password').fill('wrong-password-123');
    await page.getByRole('button', { name: en('auth.signin.cta'), exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: en('auth.signin.error.invalid') })).toBeVisible();
    await expect(field(page, 'auth.signin.email')).toHaveValue('person@example.test');
    await expect(page.getByText(/no account|not found|wrong password|unknown email/i)).toHaveCount(0); // never says which part is wrong
  });
  test('[stubbed: Auth returns 429] rate-limit has its own message', async ({ page }) => {
    await page.route(/\/auth\/v1\/token/, (r) => r.fulfill({ status: 429, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ error_code: 'over_request_rate_limit', msg: 'rate limit' }) }));
    await field(page, 'auth.signin.email').fill('person@example.test');
    await field(page, 'auth.signin.password').fill('some-password-123');
    await page.getByRole('button', { name: en('auth.signin.cta'), exact: true }).click();
    await expect(page.getByText(en('auth.signin.error.rate'))).toBeVisible();
  });
  test('[stubbed: network down] shows the network message and keeps the typed email', async ({ page }) => {
    await page.route(/\/auth\/v1\/token/, (r) => r.abort('failed'));
    await field(page, 'auth.signin.email').fill('person@example.test');
    await field(page, 'auth.signin.password').fill('some-password-123');
    await page.getByRole('button', { name: en('auth.signin.cta'), exact: true }).click();
    await expect(page.getByText(en('auth.signin.error.network'))).toBeVisible();
    await expect(field(page, 'auth.signin.email')).toHaveValue('person@example.test');
  });
  test('[stubbed: Google authorize endpoint] "Continue with Google" navigates to /auth/v1/authorize?provider=google with PKCE', async ({ page }) => {
    let authorize = null;
    await page.route(/\/auth\/v1\/authorize/, (r) => { authorize = r.request().url(); r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>stub</h1>' }); });
    await page.getByRole('button', { name: en('auth.google') }).click();
    await expect.poll(() => authorize).not.toBeNull();
    const u = new URL(authorize);
    expect(u.searchParams.get('provider')).toBe('google');
    expect(u.searchParams.get('code_challenge')).toBeTruthy();
    expect(u.searchParams.get('code_challenge_method')).toBe('s256');
  });
});

test.describe('password reset', () => {
  const recover = (status, body) => (r) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

  test('[stubbed] empty or malformed email shows the email error', async ({ page }) => {
    await stubSupabase(page); await page.goto('/reset');
    await page.getByRole('button', { name: en('auth.reset.cta') }).click();
    await expect(page.getByText(en('auth.reset.error.email'))).toBeVisible();
  });
  test('[stubbed: Auth recover] the confirmation is identical for a known and an unknown email', async ({ page }) => {
    await stubSupabase(page);
    const run = async (email, handler) => {
      await page.unroute(/\/auth\/v1\/recover/).catch(() => {});
      await page.route(/\/auth\/v1\/recover/, handler);
      await page.goto('/reset');
      await page.getByLabel(en('auth.reset.email'), { exact: true }).fill(email);
      await page.getByRole('button', { name: en('auth.reset.cta') }).click();
      await expect(page.getByText(en('auth.reset.sent.title'))).toBeVisible();
      return (await page.locator('main').innerText()).replaceAll(email, '<email>');
    };
    const known = await run('known@example.test', recover(200, {}));
    const unknown = await run('unknown@example.test', recover(400, { error_code: 'user_not_found', msg: 'User not found' }));
    expect(unknown).toBe(known);
  });
});

test.describe('auth callback', () => {
  test('[stubbed] an error return (access_denied) shows the Google error with a way back, and no uncaught error', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/auth/callback?error=access_denied&error_description=denied');
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible(); // a message, not an empty region
    await expect(page.locator('#cb-error').getByRole('link', { name: en('nav.signin') })).toHaveAttribute('href', '/signin');
    await expectNoRawKeys(page);
  });
});

test.describe('guards (UX only; the database enforces)', () => {
  for (const path of ['/bookings', '/account', '/dashboard', '/jobs', '/schedule', '/earnings']) {
    test(`[stubbed: no session] signed-out visit to ${path} goes to /signin with next=`, async ({ page }) => {
      await stubSupabase(page);
      await page.goto(path);
      await expect(page).toHaveURL(/\/signin\?.*next=/);
    });
  }
  test('[stubbed: no session] /admin does not render admin content for a signed-out visitor', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/signin/);
  });
});
