# Accessibility testing with axe in Playwright

Sources:
- https://playwright.dev/docs/accessibility-testing
- https://www.w3.org/TR/WCAG22/

## Facts (Playwright docs)
- Use `@axe-core/playwright`: `const results = await new AxeBuilder({ page }).analyze(); expect(results.violations).toEqual([]);`
- Scope with `.include('#booking-form')` / `.exclude(...)`; limit rules to WCAG levels with `.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])`.
- Known issues: `.disableRules([...])` only with a tracked ticket; prefer fixing.
- Automated tools find only part of the problems — keep manual checks: keyboard-only pass, VoiceOver (iOS) and TalkBack (Android), 200% zoom, reduced motion, reduced transparency.

## CleanConnect gate
Every screen in a change: axe scan with WCAG 2.2 AA tags = 0 violations, plus the manual checklist in `docs/05-testing-accessibility.md`. Liquid Glass screens must also pass contrast on the worst-case background.
