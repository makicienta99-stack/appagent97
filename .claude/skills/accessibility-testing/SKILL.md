---
name: accessibility-testing
description: "Verify CleanConnect accessibility with axe-core in Playwright, keyboard passes, VoiceOver/TalkBack checks, zoom and contrast checks. Use before any UI change is proposed for approval."
---

# Accessibility testing

1. **Automated:** `@axe-core/playwright` in every end-to-end test → `expect(results.violations).toEqual([])`; Lighthouse accessibility ≥ 95.
2. **Keyboard:** go through every flow with Tab, Shift+Tab, Enter, Space and Esc. Focus is visible, never obscured, and the order is logical.
3. **Screen readers:** VoiceOver on iOS (Safari and the installed PWA), TalkBack on Android, NVDA on desktop. Check names, roles and states; live announcements for booking status and agent replies.
4. **Visual:** 200% and 400% zoom; contrast of text on glass in light and dark mode; Reduce Motion and Reduce Transparency honored.
5. **Language:** with `lang="es"`, the screen reader switches voice.

Report issues as `screen — WCAG criterion — severity — fix`. Any AA failure blocks the proposal.
