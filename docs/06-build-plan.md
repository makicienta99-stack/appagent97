# 06 — Build Plan: Supabase Auth and the `super_admin` Console Gate

**Status: planned — not built.** Nothing in this plan has been implemented. It turns [D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password) into tasks the orchestrator can hand out in parallel waves.

**Goal (one sentence):** customers sign up and sign in with email + password or Google, every account gets a `profiles` row with `role = 'user'` that no client can change, and only a `super_admin` with MFA can use the Agent Console, with every Netlify Function checking the token and role on every request.

**Touches:** [03-architecture.md](03-architecture.md) §5–7, [04-agent-console.md](04-agent-console.md) §2, §4, §5 and §7, [05-testing-accessibility.md](05-testing-accessibility.md) §1–2, and [decisions.md](decisions.md) D-016.

## 1. Decision check

| Decision | Fit |
|---|---|
| D-001 no servers | Auth runs browser → Supabase. The guard runs in existing Netlify Functions. No new runtime |
| D-002 / D-006 straight to `main` | The customer auth pages ship as one reviewed batch. Console code is a leader commit (`console/**` is deny-listed, D-012) |
| D-003 / D-007 credits | **2 production deploys (30 credits):** 1 customer + 1 console. Migration, pgTAP and docs cost 0 (ignored paths) |
| D-005 / D-012 deny-list | `console/**`, `netlify/**`, `netlify.toml` and `public/sw.js` change only through leader commits. Builders prepare them in team sessions, and the leader commits them |
| D-013 migrations | The leader applies `<timestamp>_profiles_auth.sql` by hand **before** the customer deploy |
| D-014 public repo | No hostnames, emails or user ids in any file. Redirect URLs, the Google client secret and the `super_admin` SQL stay in dashboards |
| D-016 open items | T7c builds the TOTP step-up, which is **awaiting leader confirmation**. T1 de-risks it, and its fallback is designed in |

**Conflict flagged:** none blocking. The step-up method (TOTP instead of a password) waits for the leader's confirmation. Until then, T7c is built behind the same interface, so switching to the fallback touches one file (`_lib/stepup.ts`).

## 2. Tasks

Each task is at most half a day. "Leader" tasks are manual dashboard or Git actions that no agent can do.

| id | task | owner | depends on | parallel group | acceptance criteria |
|---|---|---|---|---|---|
| T0 | Dashboard prerequisites: asymmetric JWT signing keys (ES256); Google Cloud OAuth client and consent screen (redirect URI = Supabase `/auth/v1/callback`), client ID + secret entered in Supabase → Providers → Google; Site URL + 2 exact redirect URLs; email confirmation on; minimum password length 10; "Secure password change" on; TOTP MFA on; choose a custom SMTP provider (a decision) | leader (checklist by `supabase-auth-engineer`) | — | W1 | The JWKS endpoint returns an ES256 key; a Google sign-in on a local or dev build reaches `/auth/callback`; no value from this step is in any repo file |
| T1 | **Spike** on a local stack (`supabase start`): (a) `getClaims` verifies locally with ES256; (b) `getUser` fails after `signOut`; (c) server-side MFA challenge + verify with only the user's bearer token and the publishable key; (d) `aal`/`amr` contents after `challengeAndVerify`; (e) which features are Free vs Pro (session time-box, leaked-password check). Output: a short findings note for the architect (in the handoff, not a file) | `supabase-auth-engineer` | — | W1 | Each of (a)–(e) answered yes/no with the call used. If (c) is no, T7c uses the `amr` fallback (≤ 120 s) |
| T2 | Migration `supabase/migrations/<ts>_profiles_auth.sql`: enum `user_role ('user','super_admin')`, `profiles`, revokes and grants, 2 policies, `private.handle_new_user()` trigger (per [03](03-architecture.md) §5) | `supabase-auth-engineer` (schema consistency review: `supabase-integration-expert`) | — | W1 | Applies cleanly on a fresh local stack; RLS on; no `role` update or insert grant; trigger never reads `raw_user_meta_data`; function in a non-exposed schema with `search_path = ''` |
| T3 | pgTAP `supabase/tests/profiles_rls.test.sql`, cases P1–P10 ([05](05-testing-accessibility.md) §1), written test-first from the spec | `qa-engineer` | — (runs against T2) | W1 | All 10 cases fail before T2 and pass after it on `supabase test db` |
| T4 | Auth flows and copy (EN/ES): sign up, confirm with code, log in, forgot password with code, Google button, log out, errors with neutral wording; console sign-in, TOTP enrol (2 factors), TOTP verify, Approve-code dialog, "no access", idle-timeout warning | `ux-designer-apple-hig` | — | W1 | Every screen has its states (empty, loading, error, success) and EN/ES strings; meets the 3.3.8 row in [05](05-testing-accessibility.md) §2; nothing reveals whether an email has an account |
| T5 | Visual design of the auth forms and the "Continue with Google" button (follows Google's branding rules), customer and console | `ui-designer-apple-liquid-glass` | — | W1 | Tokens and components specified; contrast 4.5:1 text and 3:1 UI; targets ≥ 44×44; dark mode |
| T6 | Customer auth UI: `public/login.html`, `signup.html`, `reset.html`, `auth/callback.html`, `public/js/auth.js`, `public/css/auth.css`; `supabase-client.js` set to `flowType: 'pkce'` | `mobile-pwa-expert` (auth calls reviewed by `supabase-auth-engineer`) | T4, T5 (T2 applied before deploy) | W2 | Flows from T4 work against a local stack; no secret or hostname in files; `sw.js` never caches `/auth/callback` or Supabase responses (if `sw.js` must change, that is a leader commit) |
| T7a | Console guard `console/netlify/functions/_lib/auth.ts` (`requireSuperAdmin`: Bearer → `getClaims` → `getUser` ∥ `profiles.role` → `super_admin` + `aal2`; 401/403/503) with unit tests | `agent-console-engineer` | T1 | W2 | Every row of the guard table in [05](05-testing-accessibility.md) §1 passes with injected fakes; no secret key, no cookie |
| T8 | Console UI (`console/public/**`): sign-in (password and Google), TOTP enrol/verify, `sessionStorage` session, Bearer header on every `/api/*` call, Approve dialog with code, 15-minute idle sign-out, `console/public/config.js` build step | `agent-console-engineer` | T4, T5 | W2 | Works against a local stack; no sign-up or reset on the console; axe clean |
| T9 | Netlify config: console CSP `connect-src` adds the Supabase origin; console build writes `config.js` from env; env vars per [03](03-architecture.md) §7 (console adds `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`; neither project has `SUPABASE_SECRET_KEY`, `CONSOLE_PASSWORD_HASH` or `SESSION_SECRET`); `ignore` lists unchanged | `netlify-engineer` | T0 | W2 | `netlify env:list` on both projects matches the table; the D-015 ignore tests still pass |
| T7b | Wire the guard into every console function; move the agent list into the `agents` function bundle; `agent-job-start` forwards the Bearer token and `agent-job` re-runs the guard (HMAC removed); rate-limit rules on `agent-chat` and `proposal-approve`; audit entries carry `user_id` | `agent-console-engineer` | T7a | W3 | The static "every function calls the guard" test passes; no `Set-Cookie` or `Access-Control-Allow-*`; `console/public/agents.json` no longer exists |
| T7c | Step-up `console/netlify/functions/_lib/stepup.ts` plus its use in `proposal-approve` (TOTP verify before any other work, 5-failure / 15-minute lockout in Blobs, D-007 override = code + typed phrase). **Awaiting leader confirmation** of D-016 item 5 | `agent-console-engineer` | T7a, T1 | W3 (parallel with T7b: different files) | Approve cases in the [05](05-testing-accessibility.md) §1 table pass; a wrong code never reaches GitHub |
| T10 | E2E + axe: `tests/e2e/auth.spec.ts` (customer flows) and console role-gate tests; CI picks up `supabase/tests/` | `qa-engineer` | T6, T7b, T7c, T8 | Gate | All E2E bullets in [05](05-testing-accessibility.md) §1 pass on iPhone and Pixel projects; axe has 0 violations |
| T11 | Security review: migration (grants, trigger, `security definer`), guard, step-up, CSP, env vars, dashboard checklist; number the cross-origin token-replay finding; check identity linking and the 2026 AAL findings | `security-expert` | T2, T6, T7b, T7c, T8, T9 | Gate (parallel with T10) | Recorded PASS, or FAIL with findings |
| T12 | Architecture code review of the whole change set (`code-review` checklist) | `software-architect` | T6, T7b, T7c, T8, T9 | Gate (parallel with T10, T11) | Zero blockers |
| T13 | Release: apply the migration by hand (D-013) → run pgTAP → sign up, then SQL `super_admin` → **console deploy** (leader commit of `console/**`) → enrol 2 TOTP factors, test the console → **customer deploy** (one batch or leader commit of `public/**`) → manual device checks (iOS Google round trip) | leader (`netlify-engineer` supports) | T10, T11, T12 PASS | Release | Exactly 2 production deploys; the console refuses a `user` account and an `aal1` session; a customer can sign up, log in, reset and sign out |
| T14 | Credit and env report after release; reconcile the D-007 counter (successful deploys only, D-015) | `netlify-engineer` | T13 | Release | Report shows +30 credits and both env lists clean |

## 3. Waves (what the orchestrator starts together)

```
W1 (parallel):  T0 leader · T1 spike · T2 migration · T3 pgTAP · T4 UX · T5 UI
                        │        │          │            │       └──┬──┘
W2 (parallel):  T9 ◄────┘   T7a ◄┘     (T3 ✓ T2)        T6 ◄────────┤
                                                        T8 ◄────────┘
W3 (parallel):  T7b ◄── T7a        T7c ◄── T7a + T1
Gate (parallel): T10 QA · T11 security · T12 architect review
Release:        T13 leader (migration → super_admin → console deploy → customer deploy) → T14
```

No two tasks in the same wave write the same file. The file split:

- `supabase-auth-engineer`: `supabase/migrations/`
- `qa-engineer`: `supabase/tests/`, `tests/e2e/`
- `mobile-pwa-expert`: `public/` auth pages and JS
- `agent-console-engineer`: `console/netlify/functions/` and `console/public/`. T7b and T7c split by file; `proposal-approve.mts` is only in T7c.
- `netlify-engineer`: `console/netlify.toml`, the console build script, env vars

## 4. Deploys and credits

- **Target: 2 production deploys = 30 of 300 credits.** That is 1 console deploy (only `console/**` changes) and 1 customer deploy (only `public/**` changes). A single commit that touches both trees still builds both projects (30 credits), so splitting the commits saves nothing, but the order matters: the console goes first so that the leader can test `super_admin` before customers see the new pages.
- **0 credits:** the migration, pgTAP, E2E specs and docs (`supabase/`, `tests/`, `docs/` are outside both `ignore` lists, D-015).
- Don't push partial `public/**` or `console/**` work to `main`. Every push to those paths costs 15 credits. Hold everything until the gate wave passes.
- Abuse doesn't cost Netlify credits: sign-up and login traffic goes straight to Supabase. Watch Supabase Auth email rate limits and the SMTP provider's quota instead.

## 5. Risks

| Risk | Mitigation |
|---|---|
| Server-side TOTP verify with a bearer token isn't supported | T1 first; the `amr` freshness fallback sits behind the same `stepup.ts` interface |
| iOS installed PWA: the Google OAuth return lands in Safari | Manual device test in T13. Email + password and code-based flows always work in the app |
| Built-in Supabase email can't serve real users | Custom SMTP decision in T0 before public sign-up |
| The leader loses the authenticator | 2 TOTP factors at enrolment; last resort is removing the factor by hand in the dashboard |
| A careless future `grant update on profiles` | pgTAP P7 checks the column privilege directly |
