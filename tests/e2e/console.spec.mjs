// Agent Console (separate project, English only). The sign-in screen needs no backend. Everything behind sign-in is
// @live (real Supabase Auth + TOTP) and SKIPPED without E2E_CONSOLE_* variables. Behind sign-in, /api/agent-chat,
// /api/proposals and /api/proposal-approve are STUBBED at the network layer (labelled) so no Claude or GitHub call is made.
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect } from '@playwright/test';
import { CONSOLE_URL, ACCOUNTS, missing } from '../helpers/env.mjs';
import { cen } from '../helpers/i18n.mjs';
import { totp } from '../helpers/totp.mjs';
import { stubConsoleApi, agentsFixture, PROPOSALS } from '../helpers/console-stubs.mjs';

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
  await code.fill(totp(a.totpSecret));
  await page.getByRole('button', { name: cen('console.mfa.verify.cta') }).click();
  await expect(page.getByRole('heading', { level: 1, name: cen('console.agents.title') })).toBeVisible({ timeout: 15_000 });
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

test.describe('signed in as the console account', () => {
  test.beforeEach(live);

  test('@live agents list shows all 13 agents with model, personality and knowledge count (real /api/agents)', async ({ page }) => {
    await stubConsoleApi(page);
    await consoleSignIn(page);
    const expected = agentsFixture(); // derived from .claude/agents and knowledge/ in the repo
    expect(expected.length).toBe(13);
    for (const a of expected) {
      const card = page.getByRole('link', { name: new RegExp(a.firstName) }).first();
      await expect(card, a.name).toBeVisible();
    }
    await expect(page.getByText(/Model: (opus|sonnet|haiku)/i).first()).toBeVisible();
    await expect(page.getByText(/\d+ files/).first()).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test('@live agent detail shows role, personality, model and a collapsible knowledge list', async ({ page }) => {
    await stubConsoleApi(page);
    await consoleSignIn(page, '/agents/qa-engineer');
    await expect(page.getByText(cen('console.agent.personality'))).toBeVisible();
    await expect(page.locator('details').first()).toBeVisible();
  });

  test('@live [stubbed: /api/agent-chat SSE] chat streams a reply, announces completion once, keeps the log accessible', async ({ page }) => {
    const calls = await stubConsoleApi(page);
    await consoleSignIn(page, '/agents/qa-engineer');
    await page.getByLabel(cen('console.chat.input'), { exact: true }).fill('hello');
    await page.getByRole('button', { name: cen('console.chat.send') }).click();
    await expect(page.getByRole('log')).toContainText('Stubbed reply: done.');
    expect(calls.chat.length).toBe(1);
    expect(await axe(page)).toEqual([]);
  });

  test('@live [stubbed: /api/proposals] proposal list shows gates as text, deploy counter and multi-select', async ({ page }) => {
    await stubConsoleApi(page);
    await consoleSignIn(page, '/proposals');
    await expect(page.getByText(cen('console.deploys.count', { used: 7 }))).toBeVisible();
    await expect(page.getByText('Trim ZIP input')).toBeVisible();
    await expect(page.getByText(cen('console.proposals.gate.waiting')).first()).toBeVisible(); // text, not colour only
    expect(await axe(page)).toEqual([]);
  });

  test('@live [stubbed: /api/proposals] diff view carries + and - markers and accessible line labels; flagged SQL is announced', async ({ page }) => {
    await stubConsoleApi(page);
    await consoleSignIn(page, '/proposals/p-ready');
    await expect(page.getByText(cen('console.diff.summary', { added: 1, removed: 1 }))).toBeVisible();
    await expect(page.getByText(cen('console.diff.line.added')).first()).toBeAttached();
    await expect(page.getByText(cen('console.diff.line.removed')).first()).toBeAttached();
    await expect(page.getByText('const z = el.value.trim();')).toBeVisible();
    expect(await page.locator('main').innerText()).toMatch(/^\s*\+/m);
    expect(await page.locator('main').innerText()).toMatch(/^\s*[-−]/m);
    expect(await axe(page)).toEqual([]);
    await page.goto('/proposals/p-waiting');
    await expect(page.getByText(cen('console.proposals.flag.sql'))).toBeVisible();
  });

  test('@live [stubbed: /api/proposal-approve] Approve is disabled with a text reason until security and QA pass', async ({ page }) => {
    await stubConsoleApi(page);
    await consoleSignIn(page, '/proposals/p-waiting');
    await expect(page.getByRole('button', { name: cen('console.approve.cta') })).toBeDisabled();
    await expect(page.getByText(cen('console.approve.disabled'))).toBeVisible();
  });

  test('@live [stubbed: /api/proposal-approve] Approve needs a code: wrong code keeps the sheet open, right code commits', async ({ page }) => {
    const calls = await stubConsoleApi(page);
    await consoleSignIn(page, '/proposals/p-ready');
    const approve = page.getByRole('button', { name: cen('console.approve.cta') });
    await expect(approve).toBeEnabled();
    await approve.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText(cen('console.approve.confirm.title'))).toBeVisible();
    await expect(sheet.getByText(cen('console.approve.confirm.deploy', { used: 8 }))).toBeVisible();
    const code = sheet.getByLabel(cen('console.approve.code.label'));
    await expect(code).toBeFocused(); // default focus is the code field, not the destructive button
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await sheet.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    expect(calls.approve.length, 'no code means no request').toBe(0);
    await code.fill('000000');
    await sheet.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(page.getByText(cen('console.approve.error.code'))).toBeVisible();
    await expect(sheet).toBeVisible(); // wrong code does not close the sheet
    await code.fill('123456');
    await sheet.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(page.getByText(cen('console.approve.success.title'))).toBeVisible();
    expect(calls.approve.at(-1)).toMatchObject({ code: '123456' });
  });

  for (const [used, state] of [[3, 'ok'], [14, 'warn'], [20, 'stop']]) {
    test(`@live [stubbed: /api/proposals deploys=${used}] deploy banner state: ${state}`, async ({ page }) => {
      await stubConsoleApi(page, { proposals: { ...PROPOSALS, deploys: { used, limit: 20, resetsOn: '2027-01-01' } } });
      await consoleSignIn(page, '/proposals');
      await expect(page.getByText(cen('console.deploys.count', { used }))).toBeVisible();
      const msg = { ok: 'console.deploys.ok', warn: 'console.deploys.warn', stop: 'console.deploys.stop' }[state];
      await expect(page.getByText(cen(msg))).toBeVisible();
      if (state !== 'ok') await expect(page.getByRole('alert').filter({ hasText: cen(msg) })).toBeVisible();
    });
  }
});
