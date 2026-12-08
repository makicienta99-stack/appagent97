---
name: apple-hig
description: "Apply Apple Human Interface Guidelines to CleanConnect's web app: navigation, tab bars, sheets, controls, touch targets, platform conventions, accessibility. Use when designing interactions or layouts."
---

# Apple Human Interface Guidelines (for a web PWA)

- **Navigation:** a bottom tab bar with 3–5 top-level destinations (Home, Book, Bookings, Messages, Account; cleaners: Jobs, Schedule, Earnings, Account). Use push navigation within a tab, with a clear back affordance.
- **Modality:** use sheets for focused tasks (booking flow steps, review, approve proposal). Always offer Cancel; confirm destructive actions.
- **Controls:** one primary action per screen; place it in the thumb zone at the bottom.
- **Feedback:** show progress for anything longer than about 1 s, and success states with clear next steps.
- **Layout:** respect safe areas, support Dynamic Type-like scaling (use `rem` and allow 200% zoom), and support portrait first.
- **Platform conventions:** pull-to-refresh on lists; swipe actions must have visible button alternatives (WCAG 2.5.7).
- **Clarity, deference, depth:** content is the hero; chrome (Liquid Glass) stays light; hierarchy comes from layering.
- **Accessibility is built in:** VoiceOver labels, contrast, Reduce Motion, Reduce Transparency.
