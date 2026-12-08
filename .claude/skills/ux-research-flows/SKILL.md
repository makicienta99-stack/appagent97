---
name: ux-research-flows
description: "Map CleanConnect user journeys and flows for homeowners, STR hosts, landlords, property managers, investors, cleaners and the console user; produce wireframes and acceptance criteria. Use before building any user-facing feature."
---

# UX research and user flows

**Personas** (from `docs/01-business-model.md`):
- Homeowner (recurring)
- STR host (2+ listings, same-day turnovers)
- Landlord (move-outs)
- Property manager (many units)
- Investor (post-construction)
- Cleaner (one-handed, on the go, bilingual)
- Console user (the leader)

**Core flows:**
1. Book a clean: service → home size → date/time → address → price review → sign in (OTP) → confirm.
2. Recurring setup and changes.
3. Host turnover from a calendar checkout (phase 2, iCal).
4. Cleaner: accept job → navigate → check-in → photo checklist → complete → get paid.
5. Review and dispute.
6. Agent Console: log in → pick agent → chat → review proposal diff → approve or reject.

**For each flow, deliver:**
- steps, entry and exit points, empty/error/offline states
- a low-fi wireframe in markdown or ASCII
- the copy for each screen
- acceptance criteria that `qa-engineer` can test

Minimize steps and typing (WCAG 3.3.7: don't ask twice). Validate with 3–5 users per segment when possible.
