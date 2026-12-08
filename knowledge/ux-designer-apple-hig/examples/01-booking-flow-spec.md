# Example 01: "Book a clean" flow — a good flow spec with acceptance criteria

**Persona:** María, STR host in Fort Lauderdale, books turnovers between guests on her phone, often in Spanish.
**Job to be done:** "Get the unit cleaned before 3 PM check-in without phoning anyone."

## Flow (full-screen modal, 4 steps, Back on every step, progress "Step 2 of 4")
1. **Service** — Standard / Deep / Turnover (STR) cards with price-from and duration. Default: last used.
2. **Home** — saved property picker (address entered once, reused: WCAG 3.3.7), bedrooms/bathrooms, access notes.
3. **Time** — date + arrival window sheet (medium detent). Unavailable times are shown as unavailable with text, not just greyed.
4. **Review & pay** — line items: service price, booking fee (5%), **total** (computed server-side, shown to the cent); "Book for $168.00" button.
   → Confirmation screen: status "Requested", what happens next, "Add to calendar", and the install prompt (Android) / Add-to-Home-Screen hint (iOS) *here*, after the critical journey.

## Acceptance criteria (testable)
- [ ] From Home, a signed-in customer reaches confirmation in ≤ 4 screens and ≤ 8 taps with a saved property.
- [ ] The total on Review equals the server quote; the client never sends a price (QA asserts the request body).
- [ ] Leaving mid-flow with changes asks "Discard this booking?" with **Keep editing** / **Discard**.
- [ ] Every control has an accessible name; after each step VoiceOver announces the new step title.
- [ ] Errors appear next to the field and say how to fix it (strings `booking.error.*`).
- [ ] At 200% text the primary button stays visible above the keyboard and is not covered by the glass bar (WCAG 2.4.11).
- [ ] All strings exist in EN and ES (example 02 check passes).

Handoff → orchestrator: Sable for visual spec of the step cards and price summary; mobile-pwa-expert to build; qa-engineer to automate the criteria.
