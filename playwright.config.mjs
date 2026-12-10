// Playwright config (QA). Projects: iPhone 15 and Pixel 7 emulation plus desktop; always `--trace off` (trace: 'off').
//   E2E_BASE_URL     customer site, e.g. `netlify dev` on http://localhost:8888 (default: a static server of public/ on :4173)
//   E2E_CONSOLE_URL  console, e.g. http://localhost:8889            (default: a static server of console/public on :4174)
//   E2E_CHROMIUM_PATH  browser binary. If unset and /opt/pw-browsers/chromium exists it is used, because the preinstalled
//                      build may not match the version pinned by @playwright/test.
//   E2E_WEBKIT=1     run the iPhone 15 project on real WebKit (needs `npx playwright install webkit`).
//   Tests tagged @live need a real backend and accounts from env vars; they are SKIPPED (reported as skipped) when absent.
import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, CONSOLE_URL, OWN_SITE_SERVER, OWN_CONSOLE_SERVER } from './tests/helpers/env.mjs';

const chromePath = process.env.E2E_CHROMIUM_PATH
  || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const launchOptions = chromePath ? { executablePath: chromePath } : {};
const chromium = (device) => ({ ...device, defaultBrowserType: 'chromium', launchOptions });
const iphone = process.env.E2E_WEBKIT ? devices['iPhone 15'] : chromium(devices['iPhone 15']);

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './node_modules/.cache/pw-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // a flaky test is a bug to fix, not to retry away
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: BASE_URL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    serviceWorkers: 'block', // keep page.route stubs authoritative; the PWA spec opts in per describe
    timezoneId: 'America/New_York',
    locale: 'en-US',
    launchOptions,
  },
  projects: [
    { name: 'iphone-15', use: iphone },
    { name: 'pixel-7', use: chromium(devices['Pixel 7']) },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
  ],
  webServer: [
    ...(OWN_SITE_SERVER ? [{ command: 'node tests/helpers/static-server.mjs public 4173', url: `${BASE_URL}/css/tokens.css`, reuseExistingServer: !process.env.CI, timeout: 20_000 }] : []),
    ...(OWN_CONSOLE_SERVER ? [{ command: 'node tests/helpers/static-server.mjs console/public 4174 spa', url: `${CONSOLE_URL}/css/console.css`, reuseExistingServer: !process.env.CI, timeout: 20_000 }] : []),
  ],
});
