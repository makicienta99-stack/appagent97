# Accessibility in flows and wireframes (Apple HIG + WCAG 2.2)

Sources:
- https://developer.apple.com/design/human-interface-guidelines/accessibility
- https://developer.apple.com/design/human-interface-guidelines/voiceover
- https://www.w3.org/TR/WCAG22/

## Facts
- Targets: iOS default **44×44 pt**, minimum 28×28 (HIG). WCAG 2.2 **2.5.8 Target Size (Minimum)** asks for 24×24 CSS px; CleanConnect uses 44.
- Contrast ≥ **4.5:1** for text up to 17 pt; 3:1 for 18 pt+ or bold (HIG); WCAG 1.4.3 uses the same 4.5:1 / 3:1 split.
- Support **≥ 200% text enlargement** (HIG; WCAG 1.4.4 Resize Text).
- **Convey information with more than color** (HIG; WCAG 1.4.1).
- **Describe the interface for VoiceOver**: every control has a label; images have descriptions or are hidden if decorative.
- Respect **Reduce Motion**.
- WCAG 2.2 additions that affect flows: **2.4.11 Focus Not Obscured** (sticky glass bars must not cover the focused field), **3.3.7 Redundant Entry** (don't ask for the address twice), **3.3.8 Accessible Authentication** (OTP code can be pasted; no puzzles), **3.2.6 Consistent Help** (Help in the same place on every screen).

## Wireframe annotation checklist
Every wireframe Wren hands off notes: reading/focus order, accessible name of each control, live-region messages (`role="status"`), error placement, what happens at 200% text, and what the screen reader announces after each step.
