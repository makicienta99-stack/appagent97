# 05 — Testing and Accessibility

## 1. Test pyramid

### Where tests run ([D-008](decisions.md#d-008--tests-run-in-the-netlify-build-github-actions-ci-is-added-by-hand))

| Where | What | Effect of a failure |
|---|---|---|
| **Netlify build** (every production build) | The required, fast tests: lint, Vitest unit tests, function tests with Claude and GitHub mocked (`npm run test:netlify`, see [03-architecture.md](03-architecture.md) §3) | The build fails, nothing is published, and the current production deploy stays live. **This is the release gate** |
| **GitHub Actions on push to `main`** | The full suite, including what is too heavy for the Netlify build: Playwright mobile + axe, PWA checks, Lighthouse CI, pgTAP (`supabase/tests/`), gitleaks | **Report-only.** Under D-002 the run starts at the same time as the deploy, so it can't block it. On failure: Netlify instant rollback to the previous deploy, then the fix goes into the next batch |

There are no pull requests or Deploy Previews in this flow (D-002). The leader commits `.github/workflows/*` by hand: the console token has no Workflows permission (D-004) and `.github/**` is on the agent deny-list (D-005). Open: `netlify-engineer` must confirm whether a failed production build still costs 15 credits (D-008).

| Layer | Tool | What to test | Runs |
|---|---|---|---|
| **Unit** | Vitest | Price/fee/commission calculation; `validateProposal` path allow-list (traversal, encoding, deny-wins); frontmatter parser and model mapping; session cookie sign/verify and expiry; secret-pattern detector; SSE encoder; batch approval (all-or-nothing, same-file conflict refused, PASS required per proposal, more than 20 files refused); deploy counter thresholds (14 warn, 20 stop, override audit-logged) | Netlify build (gate) + GitHub Actions |
| **Database / RLS** | Supabase CLI local stack (`supabase start`, `supabase test db`) with **pgTAP** | For each table and role (`anon`, customer A, customer B, pro, admin): who can select/insert/update/delete what. Example: customer B cannot read customer A's bookings; a user cannot change their own `role`; reviews only for completed bookings. Also run the Supabase **security advisor** to catch tables without RLS. Tests live in `supabase/tests/` | GitHub Actions on push to `main` (local Supabase stack in the runner) |
| **Function integration** | `netlify dev` + Vitest, with the Claude and GitHub clients mocked (MSW or injected fakes) | Login rate limit and lockout; 401 without a session; CSRF header required; proposal rejected for `netlify/functions/x.ts`; approve re-validates and reads from Blobs, not the request body; background job is idempotent on retry | Netlify build (gate) + GitHub Actions |
| **End-to-end** | Playwright (mobile projects: `devices['iPhone 15']`, `devices['Pixel 7']`; WebKit + Chromium) | Sign-up via OTP (test inbox or Supabase local Inbucket), book a clean, pro accepts, status updates in real time; offline page; Agent Console login → chat (mock function) → approve flow | GitHub Actions on push to `main`, against `netlify dev` + a local Supabase stack in the runner |
| **PWA checks** | Playwright + manual | Manifest fetchable with required members (name, 192/512 icons, `start_url`, `display`); service worker registers and controls the page; `/offline.html` served offline; `/api/*` and Supabase responses **never** in Cache Storage | GitHub Actions on push to `main` |
| **Performance** | Lighthouse CI (performance, accessibility, best practices, SEO) | Budgets: LCP < 2.5 s and INP < 200 ms on simulated mid-range mobile; JS < 150 KB gzip | GitHub Actions on push to `main` |
| **Security** | `npm audit` / Dependabot, gitleaks (secret scanning), ZAP baseline against the production URL | No secrets in the repo or bundle (grep the built `public/` for `sk-ant-`, `github_pat_`, `sb_secret_`); headers present (CSP, HSTS) | gitleaks + bundle grep on push to `main`; `npm audit` and ZAP weekly |
| **Manual device testing** | Real iPhone (Safari, iOS 26) and Android (Chrome) | Install flows (Share → Add to Home Screen; Chrome install prompt), push permission after install, standalone launch, safe-area insets | Before each release |

Note: Lighthouse 12 removed the dedicated "PWA" category, so installability is checked with the Playwright assertions above and Chrome DevTools → Application → Manifest.

### Example: allow-list unit tests

```ts
import { describe, it, expect } from "vitest";
import { validatePath } from "../netlify/functions/_lib/allowlist";

describe("validatePath", () => {
  it.each(["public/css/app.css", "docs/notes.md", "supabase/migrations/20270101_add_index.sql"])
    ("allows %s", (p) => expect(validatePath(p).ok).toBe(true));
  it.each([
    "netlify/functions/agent-chat.mts", ".claude/agents/x.md", "netlify.toml", "package.json",
    ".github/workflows/ci.yml", "public/../netlify.toml", "/etc/passwd", "public\\x.js",
    "public/%2e%2e/netlify.toml", ".env", "public/app.exe",
    // D-005: files that protect the approval process
    "public/console.html", "public/js/console-approve.js", "public/css/console.css",
    "public/sw.js", "public/_headers", "public/_redirects",
  ])("rejects %s", (p) => expect(validatePath(p).ok).toBe(false));
});
```

### Example: RLS test (pgTAP)

```sql
-- supabase/tests/bookings_rls.test.sql
begin;
select plan(2);
-- impersonate customer B
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
select is_empty($$ select * from bookings where customer_id = '00000000-0000-0000-0000-00000000000a' $$,
  'customer B cannot see customer A bookings');
select throws_ok($$ update profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000b' $$,
  '42501', null, 'cannot self-promote to admin');
select * from finish();
rollback;
```

## 2. Accessibility (target: WCAG 2.2 Level AA)

South Florida's audience includes older homeowners, many Spanish and Haitian Creole speakers, and cleaners who use the app on the go with one hand. Accessibility is part of the product, not a checkbox.

### Requirements checklist

| Area | Requirement (WCAG 2.2 criterion) | CleanConnect specifics |
|---|---|---|
| Semantics | Native elements, landmarks, headings (1.3.1, 4.1.2) | `<button>`, not clickable `<div>`s; one `<h1>` per view; `<main>`, `<nav>` |
| Forms | Labels and instructions, clear error identification and suggestions (3.3.1–3.3.3) | Visible `<label>` for every input; errors linked with `aria-describedby`; `autocomplete` (`email`, `tel`, `street-address`, `postal-code`) |
| Authentication | **Accessible Authentication (3.3.8, new in 2.2)** | Email OTP/magic link; allow paste and password managers on the console password; no CAPTCHA puzzles |
| Redundant entry | **3.3.7 (new)** | Remember property details; don't ask for the address twice |
| Contrast | 4.5:1 text, 3:1 UI components and focus indicators (1.4.3, 1.4.11) | Check the brand teal `#0E7C86` against white for text; use a darker shade if it falls short |
| Zoom / reflow | 200% text resize, reflow at 320 CSS px (1.4.4, 1.4.10) | Never disable pinch-zoom in the viewport meta |
| Touch targets | **Target Size (Minimum) 24×24 CSS px (2.5.8, new)**; aim for 44×44 | Booking time slots, star ratings, checklist items |
| Focus | Visible focus; **Focus Not Obscured (2.4.11, new)** | The sticky bottom nav and install banner must not cover the focused element |
| Dragging | **Dragging Movements (2.5.7, new)** | Any drag-to-reorder or slider needs tap alternatives |
| Keyboard | All functions work by keyboard, no traps (2.1.1, 2.1.2) | Date picker, modals (focus trapped *inside* while open, returned on close) |
| Dynamic content | Status messages announced (4.1.3) | Booking confirmation and agent streaming text in an `aria-live="polite"` region; errors in `role="alert"` |
| Motion | Respect `prefers-reduced-motion` (2.3.3 is AAA, but it costs nothing to do) | Disable skeleton shimmer and page transitions |
| Language | Page language and language of parts (3.1.1, 3.1.2) | `<html lang="es">` when Spanish is selected; Haitian Creole (`ht`) planned; translate, don't machine-mangle, legal and pricing text |
| Images | Alt text (1.1.1) | Cleaner photos: `alt="Photo of Maria G."`; before/after photos with a description field |
| Timeouts | Adjustable timing (2.2.1) | Warn before the console session expires; booking holds explain their countdown |
| Help | **Consistent Help (3.2.6, new)** | Help/WhatsApp link in the same place on every screen |

### Agent Console specifics

- The streaming reply container uses `role="log"` (or `aria-live="polite"`) and announces once the reply finishes, not on every token.
- The diff viewer uses a `<table>` or a list with text markers ("added", "removed"), not color alone (1.4.1).
- The Approve / Reject buttons have clear names (`aria-label="Approve and commit 2 proposals, 5 files"`) and Approve needs a confirmation step. When Approve is disabled (missing security or QA PASS, same-file conflict), the reason is shown as text, not only by the disabled state. The "deploys N/20" warning and the over-limit confirmation are announced with `role="alert"`.

### How to test accessibility

1. **Automated:** `@axe-core/playwright` in every E2E test (`expect(results.violations).toEqual([])`), plus Lighthouse accessibility ≥ 95. Automated tools catch only part of WCAG, so also:
2. **Manual keyboard pass** of every flow (Tab, Shift+Tab, Enter, Space, Esc).
3. **Screen readers:** VoiceOver on iPhone (Safari and the installed PWA), TalkBack on Android, and NVDA with Firefox or Chrome on desktop.
4. **Zoom to 200%/400%**, iOS Larger Text, and dark mode.
5. **Usability sessions** with at least one older homeowner, one Spanish-first user and one cleaner using the app one-handed.

## Sources

- W3C, WCAG 2.2 — https://www.w3.org/TR/WCAG22/ · What's new in WCAG 2.2 — https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/
- WAI-ARIA Authoring Practices — https://www.w3.org/WAI/ARIA/apg/
- MDN, ARIA live regions — https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Live_Regions
- Playwright, device emulation and accessibility testing — https://playwright.dev/docs/emulation · https://playwright.dev/docs/accessibility-testing
- axe-core — https://github.com/dequelabs/axe-core
- Lighthouse CI — https://github.com/GoogleChrome/lighthouse-ci · Lighthouse 12 release notes (PWA category removed) — https://github.com/GoogleChrome/lighthouse/releases/tag/v12.0.0
- Supabase, testing your database (pgTAP) — https://supabase.com/docs/guides/database/testing · Local development — https://supabase.com/docs/guides/local-development
- Netlify CLI, `netlify dev` — https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/
- Vitest — https://vitest.dev/
