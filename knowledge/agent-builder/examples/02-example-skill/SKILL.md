---
name: booking-status-copy
description: "Write CleanConnect booking status messages (requested, confirmed, on the way, done, cancelled) in English and Spanish, with icon and screen-reader text. Use when adding or changing a booking status."
---
# Booking status copy

Each status needs four things: label, one-line explanation, icon name, and the text announced by screen readers.

| Status | EN label | ES label | Icon | Announce (EN) |
|---|---|---|---|---|
| requested | Requested | Solicitada | clock | "Booking requested. We'll confirm a cleaner soon." |
| confirmed | Confirmed | Confirmada | checkmark | "Booking confirmed with {cleanerName}." |
| on_the_way | On the way | En camino | car | "{cleanerName} is on the way." |
| done | Done | Completada | sparkles | "Cleaning done. Rate your cleaner." |
| cancelled | Cancelled | Cancelada | xmark | "Booking cancelled." |

Rules: never rely on color alone; keep labels ≤ 14 characters (Spanish runs longer); announcements go in a `role="status"` region.
