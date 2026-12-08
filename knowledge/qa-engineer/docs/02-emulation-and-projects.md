# Device emulation and projects

Sources:
- https://playwright.dev/docs/emulation
- https://playwright.dev/docs/test-projects
- https://playwright.dev/docs/test-configuration

## Facts
- `devices` from `@playwright/test` holds presets (viewport, user agent, `deviceScaleFactor`, `isMobile`, `hasTouch`). Use them in `projects`:
```js
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'Mobile Safari', use: { ...devices['iPhone 13'] } },
  ],
});
```
- Other `use` options: `viewport`, `locale` (e.g. `'es-US'`), `timezoneId` (`'America/New_York'` for South Florida), `colorScheme` (`'dark'`), `geolocation` + `permissions: ['geolocation']`, `offline`, `reducedMotion: 'reduce'`, `serviceWorkers: 'block' | 'allow'`.
- **WebKit emulates Safari's engine, not real iOS** — PWA install, Web Push and home-screen behavior must be checked on a real iPhone (manual checklist).
- `webServer` starts the app before tests (`command`, `url`, `reuseExistingServer`).
- Use `baseURL` so tests call `page.goto('/')`. Point it at a **Netlify Deploy Preview** URL on CI (Deploy Previews cost 0 credits on Free).

## CleanConnect project matrix
Pixel 7 (Chromium), iPhone 15 (WebKit), Desktop Chrome; one `es-US` locale project for Spanish copy.
