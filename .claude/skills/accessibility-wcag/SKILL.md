---
name: accessibility-wcag
description: "Design and build CleanConnect to WCAG 2.2 AA: semantics, contrast, target size, focus, live regions, accessible authentication, reduced motion and transparency. Use for every screen and component."
---

# Accessibility (WCAG 2.2 AA)

- **Semantics:** native elements, one `h1` per view, landmarks; label every input; link errors with `aria-describedby`.
- **Contrast:** 4.5:1 for text, 3:1 for UI components and focus rings, including text on Liquid Glass.
- **Zoom and reflow:** never disable zoom; reflow at 320 CSS px; text resizes to 200%.
- **Targets:** at least 24×24 px (2.5.8); aim for 44×44.
- **Focus:** visible, and never hidden behind sticky bars (2.4.11). Modals trap focus and return it on close.
- **Alternatives:** dragging always has a tap alternative (2.5.7); a help link sits in the same place on every screen (3.2.6).
- **Authentication:** OTP or magic link; allow paste and password managers; no puzzles (3.3.8). Don't ask for the same data twice (3.3.7).
- **Announcements:** status messages via `aria-live="polite"`, errors via `role="alert"`. Agent streaming text goes in `role="log"` and announces once on completion.
- **Motion and transparency:** respect `prefers-reduced-motion` and `prefers-reduced-transparency`.
- **Color:** never the only signal (diffs use +/- markers and text, not just green/red).
- Set `lang` correctly for EN/ES.
