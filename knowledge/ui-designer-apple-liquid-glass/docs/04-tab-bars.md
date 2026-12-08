# Tab bars (Apple HIG)

Source: https://developer.apple.com/design/human-interface-guidelines/tab-bars (read 2026-12-08)

## Guidance from the HIG
- A tab bar lets people **navigate between top-level sections**. Use it **only for navigation**, not for actions (actions belong in toolbars or buttons).
- **Keep it visible** while people navigate within the sections (hide only in modal or immersive views).
- Use an **appropriate number of tabs** and **avoid an overflow ("More") tab** where possible.
- **Don't disable or hide tab buttons** when a section is empty — show an empty state in the section instead.
- **Label every tab** (short noun) along with its symbol.
- On iOS 26 the tab bar is Liquid Glass and floats above content; content scrolls beneath it.

## CleanConnect tab bars
- Customer: **Home · Bookings · Messages · Account** (4 tabs).
- Cleaner: **Today · Jobs · Earnings · Account**.
- The "Book a clean" action is a prominent button on Home, not a tab.
- Selected state = accent-colored symbol + label + `aria-current="page"` (not color alone: the selected label is also bold).
