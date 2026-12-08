# Example 01: a good orchestrator plan — "Customers can reschedule a booking"

| # | Task | Owner | Files (exclusive) | Depends on | Acceptance |
|---|---|---|---|---|---|
| 1 | Flow + copy EN/ES, sheet behavior | ux-designer-apple-hig | `docs/flows/reschedule.md`, `public/i18n/*.json` | – | Flow spec with criteria; strings pass parity check |
| 2 | Visual spec for the sheet | ui-designer-apple-liquid-glass | `docs/design/reschedule.md` | – | Tokens only; contrast ≥ 4.5:1 |
| 3 | Ruling: DB policy vs Function for the 24 h rule | software-architect | `docs/decisions.md` (D-005 draft) | – | Decision with consequences |
| 4 | Migration + policy + pgTAP | supabase-integration-expert | `supabase/migrations/*reschedule*`, `supabase/tests/reschedule.test.sql` | 3 | `with check`, column grants, tests green |
| 5 | Sheet UI | mobile-pwa-expert | `public/js/reschedule.js`, `public/css/reschedule.css` | 1, 2 | Matches spec; 44 px targets |
| 6 | Security review | security-expert | read-only | 4, 5 | PASS |
| 7 | E2E + a11y tests on Deploy Preview | qa-engineer | `tests/e2e/reschedule.spec.ts` | 4, 5 | PASS on Pixel 7 / iPhone 15 / desktop |

**Waves:** {1, 2, 3} in parallel → {4, 5} in parallel → {6, 7} in parallel → report to the leader → one commit to main (one production deploy).
