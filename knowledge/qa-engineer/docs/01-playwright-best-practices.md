# Playwright best practices

Sources:
- https://playwright.dev/docs/best-practices
- https://playwright.dev/docs/locators
- https://playwright.dev/docs/test-assertions

## Practices (from the Playwright docs)
- **Test user-visible behavior**, not implementation details (CSS classes, function names).
- **Make tests isolated**: each test gets a fresh browser context (storage, cookies); use `beforeEach` or fixtures for shared setup, not test order.
- **Avoid testing third-party dependencies**: mock them with `page.route()` (Supabase, Stripe, the Claude Function).
- **Use locators** with built-in auto-wait and retry; prefer user-facing ones: `page.getByRole('button', { name: 'Book' })`, `getByLabel`, `getByText`, `getByTestId` as a last resort. Chain and filter rather than XPath/CSS.
- **Use web-first assertions**: `await expect(locator).toBeVisible()` retries until timeout; don't `expect(await locator.isVisible()).toBe(true)`.
- **Soft assertions** (`expect.soft`) let a test report several failures.
- **Debug** with `--debug`, the UI mode, and the **trace viewer**; on CI record traces only on retry: `use: { trace: 'on-first-retry' }`.
- **Run in parallel** (`fullyParallel: true`); shard on CI if needed.
- **Lint** with `@typescript-eslint/no-floating-promises` so every `await` is present.
- Keep Playwright up to date; test across browsers via projects.

## Example
```js
test('customer books a clean', async ({ page }) => {
  await page.goto('/book');
  await page.getByLabel('Date').fill('2026-12-20');
  await page.getByRole('button', { name: 'Book' }).click();
  await expect(page.getByRole('status')).toHaveText('Booking requested');
});
```
