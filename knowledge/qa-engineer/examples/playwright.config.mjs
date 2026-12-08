// Example 01: CleanConnect Playwright config — mobile-first projects, isolated tests, traces on retry.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:4173',   // CI: the Netlify Deploy Preview URL
    trace: 'on-first-retry',
    serviceWorkers: 'block',            // keep page.route mocks authoritative
    timezoneId: 'America/New_York',
  },
  projects: [
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    // WebKit approximates Safari's engine, not real iOS. CHROMIUM_ONLY=1 keeps the iPhone viewport,
    // touch and user agent but runs on Chromium (for machines without the WebKit build).
    { name: 'iphone-15', use: { ...devices['iPhone 15'], ...(process.env.CHROMIUM_ONLY ? { defaultBrowserType: 'chromium' } : {}) } },
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    command: 'node serve.mjs', url: 'http://127.0.0.1:4173/book.html', reuseExistingServer: !process.env.CI,
  },
});
