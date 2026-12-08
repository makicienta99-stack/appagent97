---
name: design-system-tokens
description: "CleanConnect design tokens and component library as CSS custom properties: color, type, spacing, radius, elevation, glass, states. Use when creating or changing any visual component."
---

# Design system and tokens

- Tokens live in `public/css/tokens.css` as CSS custom properties on `:root`, with `@media (prefers-color-scheme: dark)` overrides.
- Families:
  - `--color-*` (brand, surface, text, success, warning, danger)
  - `--font-*` and `--text-{xs..3xl}`
  - `--space-{1..8}` (4 px scale)
  - `--radius-{s,m,l,xl}`
  - `--shadow-{1..3}`
  - `--glass-{bg,blur,border}`
  - `--duration-*` and `--ease-*`
- Components (`public/css/components.css`): button (primary/secondary/destructive), input, select, card, list row, tab bar, sheet, toast, badge, rating, booking card, diff view (console).
- Every component documents its states: default, hover, focus-visible, active, disabled, loading, error.
- Touch targets are ≥ 44×44 px (never below 24×24, WCAG 2.5.8).
- Never hard-code a color or size in a component; use tokens. Changing a token is a design decision for Sable.
