# Color and dark mode (Apple HIG)

Sources:
- https://developer.apple.com/design/human-interface-guidelines/color
- https://developer.apple.com/design/human-interface-guidelines/dark-mode

## Facts from the HIG
- **Avoid using the same color to mean different things**; use color consistently for status and interactivity.
- **Make every color work in light, dark and increased-contrast contexts.** Custom colors need light and dark variants, each with an increased-contrast option. Provide both even for a single-appearance app, to support Liquid Glass adaptivity.
- **Test under varied lighting** (bright sun mutes colors; dim light saturates them) and on different devices.
- Translucency changes how nearby colors look — check colors behind toolbars.
- **Don't rely on color alone** to differentiate objects, show interactivity or convey essential information — add labels or glyph shapes.
- **Apply color sparingly to Liquid Glass and to symbols/text on it.** Reserve it for status or primary actions; to emphasize a primary action, **color the background** (like the prominent Done button), not the symbol or text. Don't tint the background of multiple controls.
- Over colorful content, prefer **monochrome toolbars and tab bars**; with mostly monochrome content, the brand color can be the accent.
- Keep resting states (top of a scroll view) legible; colorful content may only pass under controls intermittently.
- Don't redefine semantic colors (e.g. separator color as text).

## CleanConnect palette rules
- Accent: CleanConnect blue for primary actions only (filled button background).
- Status uses color **plus** icon and text: Requested (clock), Confirmed (check), On the way (car), Done (sparkle), Cancelled (x).
- Tokens defined for light, dark, and `prefers-contrast: more` (example 01).
