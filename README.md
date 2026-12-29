# CleanConnect SF

CleanConnect SF is a South Florida cleaning marketplace. Customers search cleaners by ZIP, compare services and prices, and request bookings. Cleaners onboard, set their services and availability, and answer requests. Admins review cleaner profiles. The product is an installable PWA (English and Spanish).

The architecture is deliberately small (D-001): a static site in `public/`, three Netlify Functions in `netlify/functions/` (stubs for payments and background checks), and Supabase for data and authentication, with Row Level Security on every table. There are no other servers.

The **Agent Console** (`console/`) is a second Netlify project from the same repository (D-012). It is the leader's tool for chatting with the project's AI agents and approving their code changes. It is not part of the customer site.

Read these first: [`CLAUDE.md`](CLAUDE.md) (team guide), [`docs/decisions.md`](docs/decisions.md) (binding decisions), [`docs/07-app-spec.md`](docs/07-app-spec.md) (the build spec, including routes, data model and environment variables), [`docs/README.md`](docs/README.md) (index).

## Repository layout

| Path | What it is | Netlify project |
|---|---|---|
| `public/` | Customer site: HTML pages, CSS, i18n, the service worker, `public/js/pages/*.js` entry modules | Customer (base: repository root) |
| `netlify/functions/` | Customer Functions (`_lib/` shared guard and HTTP helpers) | Customer |
| `netlify.toml` | Customer build, ignore command, redirects, headers | Customer |
| `scripts/build-web.mjs` | Customer build: config, bundles, service-worker manifest, `_headers`, secret scan | Customer |
| `console/` | Agent Console: UI, Functions, build scripts, tests | Console (base directory `console/`) |
| `console/netlify.toml` | Console build, ignore command, redirects | Console |
| `console/scripts/` | `build-agents.mjs` (agent list) and `build-web.mjs` (console bundle, strict headers) | Console |
| `supabase/` | Migrations, `seed.sql` (local only), pgTAP tests | Not deployed by Netlify (applied by the leader, D-013) |
| `tests/` | Unit and end-to-end tests | Run in the build gate (unit) and in CI (e2e) |
| `knowledge/`, `.claude/` | Agent definitions and knowledge (the console reads them) | Console (agent definitions) |

Module boundary: nothing under `public/`, `netlify/` or `scripts/` imports from `console/`, and the reverse is also true (spec §3, D-012).

## Local development

Requirements: Node.js 22 or later, npm, and Git. For the local Supabase stack you also need Docker and the Supabase CLI.

### 1. Install

```sh
npm install
cd console && npm install && cd ..
```

### 2. Choose a Supabase backend

**Option A: local stack (default for builders, tests and pgTAP).** Requires Docker.

```sh
supabase start
supabase db reset        # applies supabase/migrations/* and supabase/seed.sql
supabase status          # prints the API URL and the publishable key
```

Use the printed API URL (`http://127.0.0.1:54321`) and the **publishable** key. Never copy the secret key anywhere. The local seed creates demo customers and cleaners only. Admin and super_admin roles are set by hand (see below), even locally.

**Option B: a hosted development project.** Create a separate Supabase project for development (the Free plan allows two projects: development and production, D-009). Apply the migrations by hand (the leader's process, D-013). There is no seed in hosted projects.

### 3. Set the environment

Copy the example files and fill in **your own** values. The `.env` files are gitignored.

```sh
cp .env.example .env
cp console/.env.example console/.env
```

Customer `.env` needs `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The console `.env` needs the same two values. The console also accepts `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`, which are optional locally. Without them, chat and approve return 503 and the tests use mocks.

The build refuses a secret-type key, a service-role JWT, an `http://` URL that is not local, and a URL that still holds the placeholder. Never put a secret key in any `.env` file.

### 4. Run

Customer site (port 8888): build watch plus `netlify dev`.

```sh
npm run dev
```

The first run downloads `netlify-cli` through `npx`. You can also install it once with `npm install -g netlify-cli`. The `dev` script runs `node scripts/build-web.mjs --watch` in the background and `netlify dev --port 8888` in the foreground.

Agent Console (port 8889):

```sh
cd console
npm run dev
```

### 5. Test

```sh
npm run lint          # ESLint: includes the innerHTML ban (spec §2)
npm run test:unit     # Vitest, tests/unit
npm run test:netlify  # lint + unit tests: the same gate that runs in the Netlify build (D-008)
npm run test:e2e      # Playwright (run `npx playwright install` once)
npm run test:db       # pgTAP through the Supabase CLI (needs the local stack)
cd console && npm test
```

Playwright, axe, pgTAP and Lighthouse run in GitHub Actions on push to `main`, which reports problems but cannot block a deploy (D-008).

### Test status of this release (CleanConnect SF first build)

All of the results below are from a hosted **development** Supabase project with the five migrations applied (D-020) and four QA accounts (customer, cleaner, admin with TOTP, console super_admin with TOTP). No production project exists yet.

| Suite | Result |
|---|---|
| Customer unit tests (vitest) | 277 passed, 0 failed |
| Console unit tests (vitest) | 295 passed, 0 failed |
| Lint | 0 errors |
| Playwright, full suite including `@live`, iPhone 15 / Pixel 7 / desktop (Chromium emulation), axe included | 404 passed, 0 failed, 7 skipped |
| Console signed-in screens, backend stubbed | 66 of 66 (included above) |
| pgTAP (`supabase/tests/`, 5 files) on the hosted dev project | 498 of 498 passed |

**The 7 skipped tests:**
- 4 are desktop-only keyboard tests, skipped on the two phone profiles by design.
- 3 are review tests. The review flow ran once and the review was submitted. Its follow-up checks need a fresh completed booking.

**Not yet exercised:**
- Real Safari/WebKit, because only Chromium emulation was available.
- The server-side TOTP check inside the console's Approve. Without GitHub configuration the Function answers `503 not_configured` before it verifies the code, and nothing reaches GitHub or Claude.

**Notes for running the tests:**
- `roles_admin`, `marketplace_rls` and `booking_rpc` assume an empty database. On a project that holds data, run them inside a transaction that first clears the rows and always rolls back, or use an empty project.
- Before the first production deploy, run `npm run test:db` and the `@live` suite again, against your production-like project, with test accounts in `E2E_*` variables (never committed).
- Keep sign-up closed until email-code login and SMTP are done.

## Deploying: two Netlify projects from one repository

Both projects use the same repository and branch `main`. The customer site and the console are **separate Netlify projects** in the same team, each with its own environment variables, Blobs and rate-limit rules (D-012).

**Why this order.** Netlify starts a project's first production build as soon as the project is imported, and D-015 guarantees that first build runs. So importing a project **is** its deploy. Set the environment variables on the import screen, before you click Deploy, and do the migrations before either import. In the wrong order, the first build can run before the database exists, and each extra build costs 15 credits. The release is **two production deploys (30 credits)**: the console first, then the customer site.

Free plan: 300 credits per month. Each production deploy costs 15 credits. Deploy Previews and branch deploys cost 0, but they are **off** for both projects (D-014). See "Credit notes" below.

### Step 1. Apply the migrations and set the roles (leader only, D-013)

Apply the migrations by hand, in this order, to the production Supabase project. Run `npm run test:db` locally first.

1. `supabase/migrations/20261210120000_profiles_roles.sql` (profiles, roles, helpers)
2. `supabase/migrations/20261210120100_marketplace_schema.sql` (tables, RLS, reference data)
3. `supabase/migrations/20261210120200_money_trust.sql` (fees, settings, memberships, background-check tables)
4. **Before** file 5 (`…120300_marketplace_rpc.sql`): in the Supabase dashboard, enable the `pg_cron` extension (Database → Extensions). The migration schedules the booking-expiry job with it. Lazy expiry in the RPCs still works without it.
5. `supabase/migrations/20261210120300_marketplace_rpc.sql` (booking RPCs, search, expiry job)
6. `supabase/migrations/20261210120400_admin_rpc.sql` (admin RPCs and audit)

Then do the Supabase dashboard setup below, and set the initial roles (see "Roles").

**Supabase dashboard (leader, by hand, before any real user signs in).** Replace `<customer-site>` and `<console-site>` with your own Netlify hostnames. Do not commit them.

| Setting | Value |
|---|---|
| Site URL | `https://<customer-site>` |
| Redirect URLs (exact, no wildcards) | `https://<customer-site>/auth/callback` and `https://<console-site>/auth/callback` |
| Minimum password length | 10 |
| Email confirmation | On |
| Secure password change | On (this is where re-authentication belongs) |
| TOTP multi-factor authentication | On |
| JWT signing keys | Asymmetric (ES256). `auth.getClaims` needs it. Migrate if the project still uses the legacy shared secret |
| Google provider | Configured in the dashboard only (Google OAuth client ID and secret). Never in a repository file |
| Public sign-up | **Closed** until a custom SMTP provider is chosen and recorded in a new decision (D-017). Supabase's built-in email is for testing only |

PKCE and `sb_flow_id`: the client uses `flowType: 'pkce'` and does not enable `experimental.appendPkceFlowIdToRedirects`, so the redirect carries no `sb_flow_id` parameter. The Supabase docs say that parameter is appended only when that option is on. If the option is ever enabled, first confirm on the local stack (`supabase start`) that the redirect allow list accepts the extra query string. This has not been verified against the hosted project.

### Step 2. Merge to main

Merge the release commit(s) to `main`. Both projects build from `main`. Do not import either project before this merge, so the first build runs the release code.

### Step 3. Create the console project (its first build is the console deploy)

1. In Netlify, choose **Add new project → Import an existing project**, and select this repository.
2. Set **Base directory** to `console`. Netlify reads `console/netlify.toml`, which sets the publish directory (`public`), the build and test command, and the ignore command. Leave those fields as they are.
3. **Before you click Deploy**, enter the console environment variables from the table below. Set the secret ones with **Contains secret values** ticked, **Functions** scope only, and the **Production** context only. The Supabase values use the **Builds** and **Functions** scopes.
4. Turn off Deploy Previews and branch deploys for this project, and do not create a build hook (D-014).
5. Let the first build run. It is the console production deploy.

**First deploy check.** The first build of each project runs the integrity step in its `build.command` (the `git status` check). If that step fails on the first build, Netlify may have created files under `.netlify/` before the build command ran. Report the exact path to the team, for example `.netlify/<file>`, and stop. Do not add `.netlify/` (including `.netlify/v1`) to the exemption list. That list exists only for the generated files, and an exemption would let anything under `.netlify/` reach the build (F36b, Vera). Re-run the build only after the team decides what to do.

### Step 4. Check the console

1. Sign in with the `super_admin` account, and enrol two TOTP factors.
2. Run one chat call, and check that the console CSP does not block the Supabase sign-in.
3. If a check fails, use Netlify's instant rollback to the previous deploy (see "Rollback"), then fix the issue in the next batch.

### Step 5. Create the customer project (its first build is the customer deploy)

1. Import the same repository again, as a second project.
2. Leave **Base directory** empty (repository root). Netlify reads the root `netlify.toml`, which sets `publish = "public"`, the build and test gate, the ignore command and the redirects.
3. **Before you click Deploy**, enter `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` with the **Builds** and **Functions** scopes, not secret, and the **Production** context only.
4. Turn off Deploy Previews and branch deploys, and do not create a build hook.
5. Leave the two platform rate-limit rules unassigned on the customer project (D-012).
6. Let the first build run. It is the customer production deploy.

### Step 6. Check the customer site

1. Check the install prompt, `/offline`, `/search`, and a sign-in with a customer account.
2. Confirm the closed sign-up state (`signup_open = false`).
3. Read the deploy count and the credits (see "Credit notes") and record them in the release notes. The release is 2 deploys (30 credits).

### Environment variables (set on the import screen)

The `ignore` commands (D-015) and the build gate are in the two `netlify.toml` files. Do not copy them into the UI.

| Name | Project | Scope | Secret | Purpose |
|---|---|---|---|---|
| `SUPABASE_URL` | Customer, console | Builds + Functions | No | Project URL (origin only). Used for `config.js`, the CSP `connect-src` and the console guard |
| `SUPABASE_PUBLISHABLE_KEY` | Customer, console | Builds + Functions | No | `sb_publishable_…` key, public by design (D-016) |
| `ANTHROPIC_API_KEY` | Console | Functions | **Yes** | Claude API for agent chat. Set a monthly spend limit in the Anthropic workspace |
| `GITHUB_TOKEN` | Console | Functions | **Yes** | Fine-grained token: this repository only, Contents read and write, no Workflows (D-004) |
| `GITHUB_OWNER` | Console | Functions | No | Repository owner for approved commits |
| `GITHUB_REPO` | Console | Functions | No | Repository name |
| `GITHUB_BRANCH` | Console | Functions | No | Target branch (`main`) |
| `AGENT_DAILY_TOKEN_BUDGET` | Console | Functions | No | Daily token budget for agent calls |
| `NETLIFY_BILLING_CYCLE_DAY` | Console | Functions | No | Day of the month (1 to 28) when the billing cycle starts. Resets the deploy counter (D-015) |
| *(phase 2, not set)* `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `BACKGROUND_CHECK_API_KEY`, `BACKGROUND_CHECK_WEBHOOK_SECRET` | Customer | Functions | Yes | Each needs its own decision first (D-019) |

**Never set anywhere:** `SUPABASE_SECRET_KEY` (or any `sb_secret_…` value), a JWT secret, `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` (replaced by Supabase Auth, D-016). Feature flags are **not** environment variables; they live in the `app_flags` table.

The build fails if a secret-type key reaches it, and it fails if any of the forbidden secret names is present in the Builds scope on Netlify (`NETLIFY=true`). It also scans the built `public/` folder for secret patterns and for the actual values of secret variables.

### Rollback

Use Netlify's instant rollback in the project's **Deploys** list first, because it needs no rebuild. Then revert the commit in Git (`git revert`). Failed builds and rollbacks do not count toward the deploy counter (D-015).

## Roles: the first admin and super_admin (leader only)

`admin` and `super_admin` are never set by a migration, a seed, a Function, an RPC, an agent or a repository file (D-013, D-016, D-019). The leader does it by hand in the Supabase SQL editor, after the account has signed up and confirmed its email.

```sql
-- Customer-site admin (/admin needs TOTP enrolled at /account/security). Placeholder email only.
update public.profiles set role='admin' where id=(select id from auth.users where email='<email>');

-- Agent Console (super_admin only). Use a dedicated account used only for the console (D-017).
update public.profiles set role='super_admin' where id=(select id from auth.users where email='<email>');

-- Demotion: set the role back to 'customer' the same way, then optionally sign the account out everywhere:
-- delete from auth.sessions where user_id = (select id from auth.users where email='<email>');
```
Enrol **two** TOTP factors for each privileged account, so that losing one device does not lock you out (a lost factor is removed by hand in the dashboard as a last resort). The console refuses any token without `aal2`.

The ZIP seed (`zip_codes`, migration `20261210120100`) is a third-party list of 186 USPS ZIPs, not an official feed. Check each ZIP against the USPS ZIP Code Lookup before launch. An unknown ZIP is shown as not served, so the gap is honest but visible.

## Feature flags (`app_flags`)

Flags are rows in `public.app_flags`. Everyone can read them, and only the leader changes them in the SQL editor. Switching a flag needs no deploy and costs no credits. Flags only change UI copy. The payment and background-check stubs return `501` whatever the flags say.

| Key | Default | Effect |
|---|---|---|
| `signup_open` | `false` | Shows the closed sign-up state. The real control is the Supabase sign-up setting (D-019). **Do not turn it on until the email-code login (D-016 item 8: 6-digit code via `verifyOtp` for confirm and reset) is built and tested, and a custom SMTP provider is chosen (D-017).** |
| `payments_enabled` | `false` | UI copy only. Payments are not connected (no fake success) |
| `background_checks_enabled` | `false` | UI copy only. No vendor is connected |
| `google_signin_enabled` | `true` | Shows the Google sign-in button |

```sql
update public.app_flags set enabled = true where key = 'signup_open';
```

## Credit notes

- Netlify Free: 300 credits per month, hard limit (D-003). Production deploy: 15 credits. Deploy Previews and branch deploys: 0 credits (and off here).
- The release is **two production deploys: 30 credits** (console, then customer). Migrations, pgTAP tests, docs and flag changes cost 0. A docs-only commit does not build either project (D-015).
- Monthly budget: 20 production deploys at most (D-007). The deploy counter warns from 14 and stops at 20. It counts only successful production deploys and resets with the billing cycle (`NETLIFY_BILLING_CYCLE_DAY`).
- Whether the 300 credits are shared by both projects is assumed and must be confirmed in the Netlify billing page (D-012). Whether failed builds and skipped builds use 0 credits is provisionally 0 and must be verified on Netlify's official "How credits work" page (D-015).
- Release report: record the credits used and remaining, and the deploy count, for every release.

## Security notes for operators

- The repository is public (D-014). No secret, hostname of a real project, or personal data goes into any file, commit, issue or log.
- Secrets exist only in Netlify, scoped to Functions, Production context, with "Contains secret values" ticked. The browser never holds a secret.
- Customer and console are different origins and different sites. Do not link the console from the customer site.
- Headers are generated at build: `public/_headers` for the customer site and `console/public/_headers` for the console. Netlify applies static headers only to files it serves itself, so every Function sets its own headers.
- Do not create Netlify build hooks, deploy hooks or extra contexts. Do not turn on Deploy Previews or branch deploys without a decision (D-014).

## References

- Decisions: [`docs/decisions.md`](docs/decisions.md) (D-001 to D-019)
- App spec and file ownership: [`docs/07-app-spec.md`](docs/07-app-spec.md)
- Architecture: [`docs/03-architecture.md`](docs/03-architecture.md)
- Netlify: [credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/), [ignore builds](https://docs.netlify.com/build/configure-builds/ignore-builds/), [monorepos and base directory](https://docs.netlify.com/build/configure-builds/monorepos/), [environment variables](https://docs.netlify.com/build/environment-variables/overview/)
- Supabase: [local development](https://supabase.com/docs/guides/local-development), [Auth MFA](https://supabase.com/docs/guides/auth/auth-mfa), [API keys](https://supabase.com/docs/guides/api/api-keys)
