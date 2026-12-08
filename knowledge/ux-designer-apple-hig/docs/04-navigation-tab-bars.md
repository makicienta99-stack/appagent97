# Navigation and tab bars (Apple HIG)

Sources:
- https://developer.apple.com/design/human-interface-guidelines/tab-bars
- https://developer.apple.com/design/human-interface-guidelines/layout

## Guidance from the HIG
- Tab bars **navigate between top-level sections only** — not actions. Keep them **visible**; use an appropriate number of tabs; **avoid an overflow tab**; **don't disable or hide tabs** (show an empty state inside); **label tabs**.
- Layout must adapt to size classes, screen sizes, orientation, Dynamic Island and other system features, text-size changes, and locale features (direction, date/number formats, **text length** — Spanish runs ~20–30% longer than English).

## CleanConnect information architecture
- Customer tabs: Home · Bookings · Messages · Account. Cleaner tabs: Today · Jobs · Earnings · Account.
- Primary action "Book a clean" lives on Home (and empty Bookings state), opening the full-screen booking flow.
- Deep links (`/bookings/:id`) open inside the right tab with a Back path to the list.
