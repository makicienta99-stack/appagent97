// Agent Console (separate project, English only). The sign-in screen needs no backend. Everything behind sign-in is
// @live (real Supabase Auth + TOTP) and SKIPPED without E2E_CONSOLE_* variables. Behind sign-in, /api/agent-chat,
// /api/proposals and /api/proposal-approve are STUBBED at the network layer (labelled) so no Claude or GitHub call is made.
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect } from '@playwright/test';
import { CONSOLE_URL, ACCOUNTS, missing } from '../helpers/env.mjs';
import { cen } from '../helpers/i18n.mjs';
import { totp, freshTotp } from '../helpers/totp.mjs';
import { agentsFixture } from '../helpers/console-stubs.mjs';

const test = base.extend({ baseURL: CONSOLE_URL });
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const axe = async (page) => (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => `${v.id}: ${v.help}`);
const quiet = (page) => page.route(/\/(auth|rest)\/v1\//, (r) => r.request().method() === 'OPTIONS'
  ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
  : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));

async function consoleSignIn(page, path = '/') {
  const a = ACCOUNTS.console;
  await page.goto(path);
  await page.getByLabel(cen('console.signin.email'), { exact: true }).fill(a.email);
  await page.getByLabel(cen('console.signin.password'), { exact: true }).fill(a.password);
  await page.getByRole('button', { name: cen('console.signin.cta'), exact: true }).click();
  const code = page.getByLabel(cen('console.mfa.code'));
  await code.waitFor({ timeout: 15_000 });
  await code.fill(await freshTotp(a.totpSecret));
  await page.getByRole('button', { name: cen('console.mfa.verify.cta') }).click();
  await expect(page.getByRole('heading', { level: 1, name: path.startsWith('/proposals') ? cen('console.proposals.title') : cen('console.agents.title') })).toBeVisible({ timeout: 15_000 });
}
const live = () => test.skip(!ACCOUNTS.console, `SKIPPED @live: set ${missing('console')}`);

test.describe('sign-in screen (no session)', () => {
  test('[stubbed: Supabase] shows the sign-in form, not any console data', async ({ page }) => {
    await quiet(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(cen('console.signin.title'));
    await expect(page.getByLabel(cen('console.signin.email'), { exact: true })).toBeVisible();
    await expect(page.getByLabel(cen('console.signin.password'), { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: cen('console.signin.google') })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Chat with / })).toHaveCount(0); // no agent data before sign-in
  });
  test('[stubbed: Supabase] deep links to agents and proposals also require sign-in', async ({ page }) => {
    await quiet(page);
    for (const p of ['/agents/orchestrator', '/proposals', '/proposals/p-ready']) {
      await page.goto(p);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(cen('console.signin.title'));
    }
  });
  test('[stubbed: Auth 400] a wrong password shows one neutral message', async ({ page }) => {
    await page.route(/\/auth\/v1\/token/, (r) => r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error_code: 'invalid_credentials', msg: 'x' }) }));
    await page.goto('/');
    await page.getByLabel(cen('console.signin.email'), { exact: true }).fill('someone@example.test');
    await page.getByLabel(cen('console.signin.password'), { exact: true }).fill('wrong-password-123');
    await page.getByRole('button', { name: cen('console.signin.cta'), exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: cen('console.signin.error.invalid') })).toBeVisible();
  });
  test('[stubbed: Supabase] has no axe violations and no horizontal scroll at 320 px', async ({ page }) => {
    await quiet(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(w[0]).toBeLessThanOrEqual(w[1]);
  });
});

test.describe('signed in as the console account (real Supabase Auth + TOTP)', () => {
  test.describe.configure({ timeout: 120_000 }); // a TOTP code is single-use: a worker may wait for the next 30 s step
  test.beforeEach(live);

  test('@live real sign-in with a TOTP code lists all 13 agents from the real /api/agents', async ({ page }) => {
    await consoleSignIn(page);
    for (const a of agentsFixture()) await expect(page.getByRole('button', { name: new RegExp(a.firstName) }).first(), a.name).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test('@live real approve: with the real guard and TOTP sign-in, Approve fails closed and nothing reaches GitHub or Claude', async ({ page, request }) => {
    // Needs the local Functions harness (E2E_CONSOLE_FUNCTIONS=1): its in-memory store holds ONE seeded proposal that passed
    // security + QA, GITHUB_* and ANTHROPIC_* are unset, and every non-Supabase host is refused and recorded.
    test.skip(!process.env.E2E_CONSOLE_FUNCTIONS, 'SKIPPED @live: set E2E_CONSOLE_FUNCTIONS=1 (local console Functions harness)');
    await consoleSignIn(page, '/proposals');
    await expect(page.getByRole('heading', { level: 1, name: cen('console.proposals.title') })).toBeVisible();
    const approve = page.getByRole('button', { name: cen('console.approve.cta'), exact: true });
    await expect(approve).toHaveAttribute('aria-disabled', 'true'); // nothing selected yet
    await page.getByLabel(cen('console.proposals.select', { title: 'QA harness note' })).check();
    await expect(approve).toHaveAttribute('aria-disabled', 'false'); // both reviews PASS on the server
    await approve.click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByLabel(cen('console.approve.code.label'))).toBeFocused();
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(dlg.getByRole('alert')).toContainText(cen('console.mfa.error.code')); // no code: refused in the browser
    await dlg.getByLabel(cen('console.approve.code.label')).fill(totp(ACCOUNTS.console.totpSecret));
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    // The real server has no GitHub configuration, so it refuses (503 not_configured) before verifying the code or committing.
    await expect(dlg.getByRole('alert')).toContainText(cen('console.error.unavailable'));
    await expect(dlg.getByText(cen('console.approve.success.title'))).toHaveCount(0);
    const outbound = await (await request.get('/__harness/outbound')).json();
    expect(outbound, 'no call left the machine except to Supabase').toEqual([]);
  });
});
