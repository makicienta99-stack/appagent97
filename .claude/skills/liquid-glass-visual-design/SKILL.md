---
name: liquid-glass-visual-design
description: "Apple Liquid Glass visual language for CleanConnect: translucent layered materials, depth, typography, color, motion, light and dark. Use when designing or styling any screen or component."
---

# Liquid Glass visual design

**Principles:** content first; glass is a functional layer *above* content (navigation, toolbars, sheets, floating controls), never behind body text. Layer with depth, not with heavy borders.

**Materials (CSS):**
```css
.glass { background: color-mix(in srgb, var(--surface) 62%, transparent);
  backdrop-filter: blur(24px) saturate(180%); -webkit-backdrop-filter: blur(24px) saturate(180%);
  border: 1px solid color-mix(in srgb, white 35%, transparent); border-radius: var(--radius-l);
  box-shadow: 0 8px 32px rgb(0 0 0 / .12), inset 0 1px 0 rgb(255 255 255 / .4); }
@supports not (backdrop-filter: blur(1px)) { .glass { background: var(--surface); } }
@media (prefers-reduced-transparency: reduce) { .glass { background: var(--surface); backdrop-filter: none; } }
```

**Typography:** system stack (SF Pro on Apple). Sizes 34/28/22/17/15/13 px; weights 700 for titles, 600 for headings, 400 for body.

**Color:**
- Brand teal `#0E7C86` for tint and primary actions; check every pairing reaches 4.5:1 for text.
- Neutral surfaces adapt to light and dark mode; avoid pure black and pure white behind glass.

**Shape and motion:**
- Continuous rounded corners (12/16/24 px).
- Spring-like easing `cubic-bezier(.2,.8,.2,1)`, 200–350 ms; respect `prefers-reduced-motion`.

**Legibility guardrail:** text on glass always reaches WCAG contrast. Add a scrim or raise opacity when the content behind is busy.
