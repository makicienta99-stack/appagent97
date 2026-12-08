# Accessibility numbers for visual design (Apple HIG)

Source: https://developer.apple.com/design/human-interface-guidelines/accessibility (read 2026-12-08)

## Control sizes
| Platform | Default control size | Minimum control size |
|---|---|---|
| iOS, iPadOS | **44×44 pt** | 28×28 pt |
| macOS | 28×28 pt | 20×20 pt |
| watchOS | 44×44 pt | 28×28 pt |
CleanConnect uses 44×44 CSS px as the minimum for every tappable target (also meets WCAG 2.2 2.5.8, which asks for 24×24).

## Contrast
| Text size | Weight | Minimum ratio |
|---|---|---|
| Up to 17 pt | All | **4.5:1** |
| 18 pt | All | 3:1 |
| All | Bold | 3:1 |
On glass, measure against the **worst-case background** that can scroll underneath, not the average.

## Text size
Support enlarging text by **at least 200%** (Dynamic Type on native; on the web, rem-based type and layouts that reflow at 200% zoom).

## Motion
With **Reduce Motion** on: reduce automatic and repetitive animation (zoom, scale, peripheral motion); tighten springs; track gestures directly; avoid animating depth (z-axis) changes; replace x/y/z transitions with fades; **avoid animating into and out of blurs** (important for glass). Web: `@media (prefers-reduced-motion: reduce)`.

## Color
Convey information with more than color alone; consider letting people customize colors.
