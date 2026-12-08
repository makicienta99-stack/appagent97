// Example 03: automated WCAG 2.2 AA scan with axe (one part of the accessibility gate).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('booking page has no WCAG 2.2 AA violations axe can detect', async ({ page }) => {
  await page.goto('/book.html');
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
