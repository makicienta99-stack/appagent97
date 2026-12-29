// Agent Console screens with the backend STUBBED (no database, no Claude, no GitHub): a fake aal2 super_admin session is
// placed in sessionStorage, Supabase Auth/REST answers at the network layer, and every console /api/* call is stubbed.
// Every test title says [stubbed]; the chat is labelled FAKE CHAT. A pass proves the UI, not the server.
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect } from '@playwright/test';
import { CONSOLE_URL } from '../helpers/env.mjs';
import { cen } from '../helpers/i18n.mjs';
import { fakeConsoleSession, stubConsoleApi, agentsFixture, DEPLOYS, PROPOSALS } from '../helpers/console-stubs.mjs';

const test = base.extend({ baseURL: CONSOLE_URL });
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const axe = async (page) => (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
const open = async (page, path, api = {}) => { await fakeConsoleSession(page); const calls = await stubConsoleApi(page, api); await page.goto(path); return calls; };
const approveBtn = (page) => page.getByRole('button', { name: cen('console.approve.cta'), exact: true });

test.describe('agents (stubbed session + /api/agents)', () => {
  test('[stubbed] lists all 13 agents with model, personality and knowledge', async ({ page }) => {
    await open(page, '/agents');
    const agents = agentsFixture();
    expect(agents.length).toBe(13);
    await expect(page.getByRole('heading', { level: 1, name: cen('console.agents.title') })).toBeVisible();
    await expect(page.locator('.agent-card')).toHaveCount(13);
    for (const a of agents) {
      // The card's accessible name is its visible text (WCAG 2.5.3), which starts with "First (agent-id)".
      const card = page.getByRole('button', { name: `${a.firstName} (${a.name})` });
      await expect(card, a.name).toBeVisible();
      await expect(card).toContainText(a.model);                 // model badge
      await expect(card).toContainText(a.personality.slice(0, 30)); // one-line personality
    }
    expect(await axe(page)).toEqual([]);
  });

  test('[stubbed] agent detail shows role, personality, model and a collapsible knowledge list', async ({ page }) => {
    await open(page, '/agents');
    const qa = agentsFixture().find((a) => a.name === 'qa-engineer');
    await page.getByRole('button', { name: `${qa.firstName} (${qa.name})` }).click();
    await expect(page).toHaveURL(/\/agents\/qa-engineer/);
    await expect(page.getByText(cen('console.agent.personality')).first()).toBeVisible();
    await expect(page.getByText(qa.personality).first()).toBeVisible();
    const details = page.locator('details').filter({ hasText: cen('console.agent.knowledge') });
    await expect(details).toBeVisible();
    
    await details.locator('summary').click();
    await expect(details.locator('li').first()).toContainText('docs/');
    expect(await axe(page)).toEqual([]);
  });

  test('[stubbed] FAKE CHAT: streams the stubbed reply, keeps the log accessible, announces completion', async ({ page }) => {
    const calls = await open(page, '/agents/qa-engineer');
    const log = page.getByRole('log');
    await expect(log).toBeVisible();
    await page.getByLabel(cen('console.chat.input'), { exact: true }).fill('hello (fake chat)');
    await page.getByRole('button', { name: cen('console.chat.send'), exact: true }).click();
    await expect(log).toContainText('Stubbed reply: done.');
    expect(calls.chat.length).toBe(1);
    expect(calls.chat[0]).toMatchObject({ agent: 'qa-engineer' });
    await expect(log).toHaveAttribute('aria-live', 'polite'); // quiet while streaming, polite once finished
    expect(await axe(page)).toEqual([]);
  });

  test('[stubbed] FAKE CHAT: an empty message is refused locally and nothing is sent', async ({ page }) => {
    const calls = await open(page, '/agents/qa-engineer');
    await page.getByRole('button', { name: cen('console.chat.send'), exact: true }).click();
    await expect(page.getByText(cen('console.chat.error.empty'))).toBeVisible();
    expect(calls.chat.length).toBe(0);
  });
});

test.describe('proposals (stubbed session + /api/proposals)', () => {
  test('[stubbed] list: gates are text, deploy counter shows used of 20, no axe violations', async ({ page }) => {
    await open(page, '/proposals');
    await expect(page.getByRole('heading', { level: 1, name: cen('console.proposals.title') })).toBeVisible();
    await expect(page.getByText(cen('console.deploys.count', { used: 7 }))).toBeVisible();
    await expect(page.getByText(`${cen('console.proposals.gate.qa')}: ${cen('console.proposals.gate.waiting')}`)).toBeVisible();
    await expect(page.getByText(`${cen('console.proposals.gate.security')}: ${cen('console.proposals.gate.pass')}`).first()).toBeVisible();
    await expect(page.getByText(cen('console.proposals.flag.sql')).first()).toBeVisible(); // D-018 flagged SQL
    expect(await axe(page)).toEqual([]);
  });

  test('[stubbed] list: Approve is disabled with a text reason until a passed proposal is selected, and a waiting one keeps it disabled', async ({ page }) => {
    await open(page, '/proposals');
    await expect(approveBtn(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText(cen('console.approve.disabled'))).toBeVisible();
    await page.getByLabel(cen('console.proposals.select', { title: 'Add index' })).check(); // QA gate still waiting
    await expect(approveBtn(page)).toHaveAttribute('aria-disabled', 'true');
    await approveBtn(page).click({ force: true });
    await expect(page.getByRole('dialog')).toHaveCount(0); // a disabled Approve opens nothing
    await page.getByLabel(cen('console.proposals.select', { title: 'Add index' })).uncheck();
    await page.getByLabel(cen('console.proposals.select', { title: 'Trim ZIP input' })).check();
    await expect(approveBtn(page)).toHaveAttribute('aria-disabled', 'false');
  });

  test('[stubbed] list: selecting both shows the "Approve N proposals" label and stays blocked by the waiting gate', async ({ page }) => {
    await open(page, '/proposals');
    await page.getByLabel(cen('console.proposals.select', { title: 'Add index' })).check();
    await page.getByLabel(cen('console.proposals.select', { title: 'Trim ZIP input' })).check();
    await expect(page.getByRole('button', { name: cen('console.approve.cta.many', { count: 2 }) })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText(cen('console.proposals.selected', { count: 2 }))).toBeVisible();
  });

  test('[stubbed] detail: diff has +/- markers, accessible line labels, and an added/removed summary', async ({ page }) => {
    await open(page, '/proposals/p_aaaaaaaaaaaa01');
    await expect(page.getByRole('heading', { level: 1, name: 'Trim ZIP input' })).toBeVisible();
    await expect(page.getByText(cen('console.diff.summary', { added: 1, removed: 1 }))).toBeVisible();
    await expect(page.getByText(cen('console.diff.line.added')).first()).toBeAttached();
    await expect(page.getByText(cen('console.diff.line.removed')).first()).toBeAttached();
    // The +/- glyph is drawn by CSS; what assistive tech and colour-blind users get is the text label asserted above.
    await expect(page.locator('.diff__line--add .diff__mark')).toContainText(cen('console.diff.line.added'));
    await expect(page.locator('.diff__line--del .diff__mark')).toContainText(cen('console.diff.line.removed'));
    await expect(page.getByText('const z = el.value.trim();')).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test('[stubbed] detail: a proposal whose QA gate is waiting cannot be approved and says why in text', async ({ page }) => {
    await open(page, '/proposals/p_bbbbbbbbbbbb02');
    await expect(approveBtn(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#cc-approve-reason')).not.toBeEmpty();
    await expect(page.getByText(cen('console.proposals.flag.sql')).first()).toBeVisible();
  });

  test('[stubbed] approve asks for a code: empty is refused locally, a wrong code keeps the dialog open, the right code commits', async ({ page }) => {
    const calls = await open(page, '/proposals/p_aaaaaaaaaaaa01');
    await approveBtn(page).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('heading', { name: cen('console.approve.confirm.title') })).toBeVisible();
    await expect(dlg.getByText(cen('console.approve.confirm.deploy', { used: 8 }))).toBeVisible();
    const code = dlg.getByLabel(cen('console.approve.code.label'));
    await expect(code).toBeFocused(); // default focus is the code field, not the commit button
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    expect(await axe(page)).toEqual([]);
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(dlg.getByRole('alert')).toContainText(cen('console.mfa.error.code'));
    expect(calls.approve.length, 'no code means no request').toBe(0);
    await code.fill('000000');
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(dlg.getByRole('alert')).toContainText(cen('console.approve.error.code'));
    await expect(dlg).toBeVisible();
    await code.fill('123456');
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(dlg.getByText(cen('console.approve.success.title'))).toBeVisible();
    await expect(dlg.getByText(/abc1234/)).toBeVisible();
    expect(calls.approve.at(-1)).toMatchObject({ proposalIds: ['p_aaaaaaaaaaaa01'], totpCode: '123456' });
  });

  test('[stubbed] Cancel closes the approve dialog without any request and returns focus to Approve', async ({ page }) => {
    const calls = await open(page, '/proposals/p_aaaaaaaaaaaa01');
    await approveBtn(page).click();
    await page.getByRole('dialog').getByRole('button', { name: cen('console.approve.confirm.cancel') }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(approveBtn(page)).toBeFocused();
    expect(calls.approve.length).toBe(0);
  });

  test('[stubbed] Reject asks first, with Keep reviewing as the default focus', async ({ page }) => {
    const calls = await open(page, '/proposals/p_aaaaaaaaaaaa01');
    await page.getByRole('button', { name: cen('console.approve.reject'), exact: true }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('button', { name: cen('console.approve.reject.keep') })).toBeFocused();
    expect(calls.reject.length).toBe(0);
    await dlg.getByRole('button', { name: cen('console.approve.reject.confirm') }).click();
    await expect.poll(() => calls.reject.length).toBe(1);
  });

  for (const [used, state, textKey] of [[3, 'normal', 'console.deploys.ok'], [14, 'warning', 'console.deploys.warn'], [20, 'stop', 'console.deploys.stop']]) {
    test(`[stubbed] deploy banner state "${state}" (${used} of 20)`, async ({ page }) => {
      await open(page, '/proposals', { deploys: DEPLOYS(used, state) });
      await expect(page.getByText(cen('console.deploys.count', { used }))).toBeVisible();
      await expect(page.getByText(cen(textKey), { exact: true })).toBeVisible();
      const banner = page.getByLabel(cen('console.deploys.title'));
      if (state === 'normal') await expect(banner).not.toHaveAttribute('role', 'status');
      else await expect(banner).toHaveAttribute('role', 'status');
      await expect(page.getByRole('img', { name: cen('console.deploys.label', { used }) })).toBeVisible();
      expect(await axe(page)).toEqual([]);
    });
  }

  test('[stubbed] at 14+ deploys the acknowledgment is required before any approve request', async ({ page }) => {
    const calls = await open(page, '/proposals/p_aaaaaaaaaaaa01', { deploys: DEPLOYS(14, 'warning') });
    await approveBtn(page).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel(cen('console.approve.code.label')).fill('123456');
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(dlg.getByRole('alert')).toContainText(cen('console.deploys.warn'));
    expect(calls.approve.length).toBe(0);
    await dlg.getByLabel(cen('console.deploys.warn.ack')).check();
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect.poll(() => calls.approve.length).toBe(1);
    expect(calls.approve[0].acknowledgeWarning).toBe(true);
  });

  test('[stubbed] at 20 deploys the typed phrase and the code are both required', async ({ page }) => {
    const calls = await open(page, '/proposals/p_aaaaaaaaaaaa01', { deploys: DEPLOYS(20, 'stop') });
    await approveBtn(page).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel(cen('console.approve.code.label')).fill('123456');
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect(dlg.getByRole('alert')).toContainText(cen('console.deploys.override.error'));
    expect(calls.approve.length).toBe(0);
    await dlg.getByLabel(cen('console.deploys.override.phrase', { phrase: 'DEPLOY OVER LIMIT' })).fill('DEPLOY OVER LIMIT');
    await dlg.getByRole('button', { name: cen('console.approve.confirm.cta') }).click();
    await expect.poll(() => calls.approve.length).toBe(1);
    expect(calls.approve[0].overridePhrase).toBe('DEPLOY OVER LIMIT');
  });

  test('[stubbed] a docs-only proposal says it does not use a production deploy', async ({ page }) => {
    const docs = { ...PROPOSALS[0], id: 'p_cccccccccccc03', summary: 'Docs tweak', deploys: false, files: [{ path: 'docs/notes.md', action: 'update', content: 'x\n' }] };
    await open(page, '/proposals/p_cccccccccccc03', { proposals: [docs] });
    await approveBtn(page).click();
    await expect(page.getByRole('dialog').getByText(cen('console.approve.confirm.nodeploy'))).toBeVisible();
  });
});

test.describe('layout (stubbed)', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const path of ['/agents', '/agents/qa-engineer', '/proposals', '/proposals/p_aaaaaaaaaaaa01']) {
    test(`[stubbed] ${path} reflows at 320 px with no horizontal scroll`, async ({ page }) => {
      await open(page, path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(w[0], `scrollWidth ${w[0]} > ${w[1]}`).toBeLessThanOrEqual(w[1]);
    });
  }
});
