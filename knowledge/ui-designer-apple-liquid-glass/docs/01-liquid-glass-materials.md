# Liquid Glass and materials (Apple HIG)

Source: https://developer.apple.com/design/human-interface-guidelines/materials (read 2026-12-08)

## Facts from the HIG
- **Liquid Glass** is a dynamic material forming a **distinct functional layer for controls and navigation** (tab bars, sidebars) that **floats above the content layer**. Content scrolls and peeks through beneath while controls stay legible.
- **Don't use Liquid Glass in the content layer.** Use standard materials there (e.g. app backgrounds). Exception: transient interactive controls like sliders and toggles take on glass while being touched.
- **Use Liquid Glass effects sparingly.** Limit them to the most important functional elements; overuse distracts from content.
- Two variants:
  - **Regular** — blurs and adjusts luminosity of background content; most system components use it. Use for components with a lot of text (alerts, sidebars, popovers) or where the background could hurt legibility. **Scroll edge effects** blur and fade content under bars.
  - **Clear** — highly translucent; **only over visually rich backgrounds** (photos, video). If the content underneath is bright, **add a dark dimming layer of 35% opacity**.
- Appearance changes with system settings: a preferred Liquid Glass look, **Reduce Transparency**, **Increase Contrast**.
- Standard materials for the content layer: **ultra-thin, thin, regular (default), thick**. Vibrant label levels: label (highest contrast), secondary, tertiary, quaternary — **avoid quaternary on thin and ultra-thin** (contrast too low).

## Web translation for CleanConnect
| HIG concept | CSS |
|---|---|
| Regular glass | `background: rgb(255 255 255 / .72); backdrop-filter: blur(24px) saturate(180%);` + 1px inner highlight |
| Clear glass | `background: rgb(255 255 255 / .18); backdrop-filter: blur(12px);` + 35% dark dim when the photo is bright |
| Reduce Transparency | `@media (prefers-reduced-transparency: reduce)` → opaque surface, no blur |
| Increase Contrast | `@media (prefers-contrast: more)` → opaque surface, stronger border, higher-contrast text |
| Scroll edge effect | gradient mask under the top bar / above the tab bar |
| No glass in content | cards, lists, booking details use solid surfaces |
Always provide a `@supports not (backdrop-filter: blur(1px))` fallback (opaque).
