# 03 — Architecture: Static Netlify Site + Netlify Functions + Supabase

## 1. Principles

1. **Static first.** The PWA is static HTML/CSS/JS served from Netlify's CDN. No server renders pages.
2. **The browser talks straight to Supabase** using only the **project URL** and the **publishable key** (`sb_publishable_…`). Supabase's docs describe this key as safe for public clients *because* access is enforced by Postgres Row Level Security (RLS). **RLS is turned on for every table, with no exceptions.**
3. **Secrets live only in Netlify environment variables** and are read only inside Netlify Functions. The Claude API key and GitHub token live **only on the console project**, and the Stripe secret key (phase 2) only on the customer project. The Supabase **secret key** (`sb_secret_…`, which bypasses RLS) is **never used**: no project, Function, build or CI job holds it ([D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password)). There is no console password hash or session secret either (D-016 replaced the password gate).
4. **Free tiers for the MVP:** Supabase Free during development (500 MB database, 50,000 monthly active users, 2 active projects, pauses after 1 week of inactivity, no daily backups; [D-009](decisions.md#d-009--supabase-free-plan-during-development)) and Netlify's credit-based Free plan: 300 credits/month with a hard limit, 15 credits per production deploy, and 2 rate-limit rules per project ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)).
5. **Two Netlify projects from one repository ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)).** The **customer site** (repo root) serves the PWA and has no console code or secrets. The **console site** (base directory `console/`) serves the Agent Console from its own `<name>.netlify.app` origin, a different *site* from the customer app, with its own functions, environment variables, Blobs and rate-limit rules. Each project builds only when its own paths change, and always on its first build ([D-015](decisions.md#d-015--guarded-ignore-commands-the-deploy-counter-counts-successful-production-deploys-only)).
6. **One identity system: Supabase Auth ([D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password)).** Customers and the leader sign in with email + password or Google. The role lives in `profiles.role` (`user` by default). **Every Netlify Function verifies the caller's Supabase access token and reads their role on every request, and denies by default.** Only `super_admin` with MFA (`aal2`) gets into the Agent Console.

## 2. Diagram

```
 CUSTOMER SITE (Netlify project 1, root)       CONSOLE SITE (Netlify project 2, console/)
 customer domain; agent-writable public/**     <name>.netlify.app; leader-only code
 ┌──────────────────────────────────────┐       ┌────────────────────────────────────────┐
 │ CDN: index.html, login/signup/reset, │       │ CDN: index.html (sign-in + TOTP shell, │
 │ auth/callback, app.js, sw.js, icons  │       │ no data), js/console*.js, css/, config │
 └──────────────────────────────────────┘       └────────────────────────────────────────┘
             ▲ HTTPS                                        ▲ HTTPS
             │                                              │
    ┌──────────────────┐                                ┌──────────────────┐
    │ CleanConnect PWA │  different origin AND site:    │ Agent Console    │
    │ (service worker) │  separate Supabase session per │ no SW, COOP,     │
    │ session: local-  │  origin; separate sign-in      │ session: session-│
    │ Storage (aal1)   │                                │ Storage (aal2)   │
    └──────────────────┘                                └──────────────────┘
      │  │     │                                         │  │ fetch /api/* (same origin)
      │  │     │ /api/stripe-* (phase 2)                 │  │ Authorization: Bearer <access token>
      │  │     ▼                                         │  ▼
      │  │ ┌───────────────────────┐  ┌────────────────────────────────────────────┐
      │  │ │ Customer Functions    │  │ Console Functions (60 s / 15 min bg)       │
      │  │ │ none in MVP; phase 2: │  │ every function, first line: guard          │
      │  │ │ Stripe (guard: signed │  │  getClaims → getUser ∥ profiles.role       │
      │  │ │ -in user; webhook:    │  │  → super_admin AND aal2, else 401/403      │
      │  │ │ Stripe signature)     │  │ /api/agents         agent list (bundled)   │
      │  │ └───────────────────────┘  │ /api/agent-chat     Claude SSE stream      │
      │  │                            │ /api/agent-job      background → Blobs     │
      │  │                            │ /api/job-status     poll Blobs             │
      │  │                            │ /api/proposals      list + deploys N/20    │
      │  │                            │ /api/proposal-approve  + TOTP code → main  │
      │  │                            └────────────────────────────────────────────┘
      │  │                              │ ANTHROPIC_ │ GITHUB_TOKEN │ console Blobs   │ guard + TOTP
      │  │                              ▼ API_KEY    ▼              ▼ (jobs, proposals,│ verify (URL +
      │  │                       Claude Messages GitHub REST API  verdicts, counters, │ publishable
      │  │                       API             (one repo only)  audit log)         │ key + user's
      │  │                                           │ push to main                   │ own token)
      │  │                                           ▼                                │
      │  │        Netlify builds each project only if its own paths changed           │
      │  │        (disjoint `ignore` lists; an Approve touches only customer paths)   │
      │  │                                                                            │
      │  │ supabase-js auth: signUp / signInWithPassword / signInWithOAuth(google)    │
      │  │ / resetPasswordForEmail / mfa.*  (URL + publishable key; no Function hop)  │
      │  ▼                                                                            │
      │ data: supabase-js (URL + publishable key + user JWT) → RLS                    │
      ▼                                                                               ▼
   ┌────────────────────────────────────────────────────────────────────────────────────┐
   │ Supabase (Free plan)                                                               │
   │ Auth: email + password (email confirmation on), Google OAuth (PKCE), TOTP MFA,     │
   │       asymmetric JWT signing keys (public JWKS)                                    │
   │ Postgres + RLS on every table; profiles.role (user | super_admin), no role grant   │
   │ Storage (before/after photos, RLS) · Realtime (booking status updates)             │
   └────────────────────────────────────────────────────────────────────────────────────┘
          ▲ Google OAuth client (ID + secret only in the Supabase dashboard)
```

## 3. Repository layout

Paths marked *leader-only* are on the agent deny-list ([D-005](decisions.md#d-005--agents-may-not-change-the-files-that-protect-the-approval-process), [D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address), [04-agent-console.md](04-agent-console.md) §5) and change only through the leader's own Git commits. One repository and one `main` branch feed both Netlify projects (D-012).

```
/
├── public/                    # CUSTOMER site publish dir (agent-writable except below)
│   ├── index.html  book.html  bookings.html  pro.html
│   ├── login.html  signup.html  reset.html  auth/callback.html   # D-016 auth pages
│   ├── js/ (app.js, supabase-client.js, auth.js, install-prompt.js)
│   ├── css/
│   ├── manifest.webmanifest  offline.html
│   ├── sw.js                  # leader-only (D-005)
│   ├── _headers  _redirects   # leader-only (D-005), if used
│   └── icons/
│   # public/console.html, public/js/console*.js, public/css/console*.css must not exist; still denied (D-005, D-012)
├── netlify/functions/         # CUSTOMER functions, leader-only. Empty in the MVP; Stripe in phase 2
├── scripts/                   # CUSTOMER build scripts, leader-only
│   └── build-web.mjs          # esbuild bundle of front-end JS (incl. supabase-js) + public/config.js from env
├── netlify.toml               # CUSTOMER project config, leader-only
├── package.json  package-lock.json   # CUSTOMER dependencies, leader-only
├── console/                   # CONSOLE project (Netlify base directory), whole tree leader-only (D-012)
│   ├── netlify.toml           # console build, ignore, headers
│   ├── package.json  package-lock.json   # @anthropic-ai/sdk, @netlify/functions, @netlify/blobs
│   ├── public/                # console publish dir: index.html (sign-in + TOTP shell), js/console*.js,
│   │                          # css/console*.css, config.js (build: Supabase URL + publishable key)
│   ├── netlify/functions/     # agents, agent-chat, agent-job-start, agent-job (background), job-status,
│   │   │                      # file, proposals, proposal-approve, proposal-reject (no login/logout: D-016)
│   │   └── _lib/ (auth.ts = token + role guard, stepup.ts = TOTP verify + lockout, allowlist.ts,
│   │              claude.ts, github.ts, agents.ts, deploys.ts)
│   ├── scripts/build-agents.mjs   # parses ../.claude/agents/*.md → _generated/ (agent list + prompts)
│   └── tests/                 # console unit + function tests (Claude and GitHub mocked)
├── supabase/
│   ├── migrations/            # SQL schema + RLS policies (version-controlled; applied by hand, D-013),
│   │                          # incl. <timestamp>_profiles_auth.sql (D-016)
│   └── tests/                 # pgTAP RLS tests (`supabase test db` reads this folder)
├── tests/                     # customer unit + e2e (see doc 05)
├── .github/workflows/         # CI, committed by the leader by hand (D-008); leader-only
├── .claude/agents/            # agent definitions (name, model, personality), leader-only
└── docs/                      # this research
```

Build output is not committed: the customer bundles and `public/config.js` (from `build-web.mjs`), and `console/public/config.js` and `console/netlify/functions/_generated/` (from the console build scripts). The agent list is no longer a static `console/public/agents.json`: it is bundled into the `agents` function and served only after the auth guard (D-016).

**Shared auth guard:** each tree has its **own** small `_lib/auth.ts` (console now, customer in phase 2). Duplicating about 50 lines is the price of the module boundary below. Both copies must pass the same test table ([05-testing-accessibility.md](05-testing-accessibility.md) §1).

**Module boundary:** the two trees share **no code and no files** except `.claude/agents/`, which only the console reads. Nothing under `public/`, `netlify/` or `scripts/` may import from `console/`, and nothing under `console/` may import from them. That keeps the `ignore` lists disjoint, so a push deploys at most the project it changed.

### `netlify.toml` (customer project, repo root)

```toml
[build]
  publish = "public"
  # D-008: the build is the release gate. If any step fails, nothing is published and the
  # current production deploy stays live. test:netlify = lint + Vitest unit tests.
  command = "node scripts/build-web.mjs && npm run test:netlify"
  # Free plan: skip production builds (15 credits each) when nothing this site uses changed.
  # Exit code 0 = skip. Must share no path with console/netlify.toml (D-012).
  # D-015 guard: build when there is no cached ref (first build) or it equals COMMIT_REF.
  # Literal string ('…') so the inner double quotes need no escaping.
  ignore = '[ -n "$CACHED_COMMIT_REF" ] && [ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ] && git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- public/ netlify/ scripts/ netlify.toml package.json package-lock.json'

[functions]
  directory = "netlify/functions"
  node_bundler = "esbuild"

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; connect-src 'self' https://YOUR-PROJECT.supabase.co wss://YOUR-PROJECT.supabase.co; img-src 'self' data: https://YOUR-PROJECT.supabase.co; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'self'"
    Strict-Transport-Security = "max-age=63072000; includeSubDomains; preload"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "geolocation=(self), camera=(self), microphone=()"

[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
```

The customer CSP never lists the console origin, and nothing on the customer site links to it.

### `console/netlify.toml` (console project, base directory `console/`)

```toml
[build]
  publish = "public"                 # relative to the base directory → console/public
  # D-008 gate for the console: build agents.json, then run the console tests.
  command = "node scripts/build-agents.mjs && npm run test"
  # Runs inside console/. Builds only when the console tree or the agent definitions change (D-012),
  # and always on the first build or when the cached ref equals COMMIT_REF (D-015 guard).
  ignore = '[ -n "$CACHED_COMMIT_REF" ] && [ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ] && git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- . ../.claude/agents/'

[functions]
  directory = "netlify/functions"    # → console/netlify/functions
  node_bundler = "esbuild"

[[headers]]
  for = "/*"
  [headers.values]
    # D-016: the console browser talks to Supabase Auth directly (sign-in, refresh, MFA), so connect-src adds the Supabase origin.
    Content-Security-Policy = "default-src 'none'; connect-src 'self' https://YOUR-PROJECT.supabase.co; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    Strict-Transport-Security = "max-age=63072000"
    Cross-Origin-Opener-Policy = "same-origin"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "no-referrer"
    Permissions-Policy = "geolocation=(), camera=(), microphone=()"
    Cache-Control = "no-store"
```

Static headers don't apply to function responses (knowledge note: Netlify headers docs), so every console function sets its own `Cache-Control: no-store`, `X-Content-Type-Options` and, for HTML or SSE, the same CSP. The console has no service worker and no web app manifest.

**Routing ruling (architect):** every function declares its own route in code with `export const config = { path: "/api/agent-chat", method: "POST" }`. There is **no `/api/*` redirect** in either `netlify.toml` or in `public/_redirects`. Each route, method and rate limit then live in one file, and an endpoint exists only if a function explicitly claims its path. All console endpoints live **only on the console project**, so `/api/agent-chat`, `/api/proposal-approve` and the others return 404 on the customer domain. There is no login endpoint: sign-in goes from the browser straight to Supabase Auth (D-016). `console/**`, `netlify/functions/**` and the redirect files are on the deny-list (D-005, D-012), so agents can't add or reroute endpoints on either project.

**Tests in the build ([D-008](decisions.md#d-008--tests-run-in-the-netlify-build-github-actions-ci-is-added-by-hand)):** each project's build runs only its own fast, required tests (above). Playwright mobile, axe, Lighthouse and pgTAP (`supabase/tests/`) run in GitHub Actions on push to `main`, which reports problems but can't block the deploy ([05-testing-accessibility.md](05-testing-accessibility.md) §1). Neither `ignore` list contains `.github/`, `docs/`, `supabase/` or `tests/`, so commits that touch only those don't trigger a production build. Console secrets are Functions-scoped, so they are not visible to build commands or tests.

## 4. Netlify facts that shape the design

| Fact | Value | Design consequence |
|---|---|---|
| Synchronous function limit | **60 seconds** (not configurable) | Chat replies must stream, and long agent work goes to a background function |
| Streaming responses | Supported by returning a `ReadableStream`; 60-second limit, 20 MB response | `agent-chat` streams server-sent events (SSE) |
| Background functions | `config.background = true` (or a `-background` filename suffix); **15-minute** limit; client gets an immediate `202`; return value discarded; retries after 1 and 2 minutes on error; available on credit-based plans including Free | Long agent jobs write results to Blobs. Make them **idempotent**, because retries happen |
| Default memory | 1024 MB (configurable) | Enough |
| Rate limiting | `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip","domain"] }` in the function file (not `netlify.toml`); window up to 180 s; **Free plan: 2 rules per project** | Console project: platform rules on `agent-chat` and `proposal-approve` (D-016; `console-login` no longer exists); Blobs counters keyed by user id + IP hash elsewhere. Sign-in brute force is limited by Supabase Auth's own rate limits. Customer project: its own 2 rules, unassigned (D-012) |
| Credits (Free plan) | 300/month hard limit; production deploy 15; Deploy Previews 0; 2 per 10k requests; 20 per GB bandwidth. *Assumed* to be one pool per team, shared by both projects (to confirm, D-012) | Batch agent changes. Each project has its own `ignore` command, and the two path lists are disjoint, so one push never costs 2 deploys unless it changes both trees |
| Environment variables | Set in the Netlify UI/CLI and read at runtime via `Netlify.env.get("NAME")` or `process.env.NAME`. Variables declared only in `netlify.toml` are build-time and not available to functions at runtime | Put all secrets in the UI, scoped to Functions |
| Netlify Blobs | Key/value store via `getStore(name)`: `set/get/setJSON/get(key,{type:"json"})/list/delete`; eventual consistency by default, `consistency: "strong"` per store or call; site-wide stores are **per project** | On the console project only: job status, proposals (with review verdicts), rate counters, the monthly deploy counter (D-007, strong consistency), audit log. Customer-site code can't reach them |
| Multiple projects from one repo | A second project can use a **base directory** (`console/`) with its own `netlify.toml`, functions, env vars and domain ([monorepos](https://docs.netlify.com/build/configure-builds/monorepos/)) | The console gets its own origin, secrets and rate-limit rules without any new server (D-012) |

## 5. Supabase data model (MVP)

> **Superseded for the first full build by [07-app-spec.md](07-app-spec.md) §4–5 ([D-019](decisions.md#d-019--cleanconnect-sf-scope-of-the-first-full-build-the-role-model-and-the-admin-dashboard)):** roles are `customer`/`cleaner`/`admin`/`super_admin` (default `customer`), `pro_profiles` becomes `cleaner_profiles`, and bookings are written only through RPCs. The patterns below (grants, trigger, `(select auth.uid())`) still apply.

```sql
-- Everything lives in schema public; RLS is enabled on every table.
-- D-016: 'user' = every self-registered account (customers). 'super_admin' is set only by the
-- leader in the SQL editor. 'pro' is added later by the pro-onboarding migration (alter type … add value).
create type user_role as enum ('user','super_admin');
create type booking_status as enum ('requested','accepted','in_progress','completed','cancelled','disputed');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role user_role not null default 'user',
  full_name text, phone text, preferred_language text default 'en',
  created_at timestamptz not null default now()
);
create table pro_profiles (
  id uuid primary key references profiles(id) on delete cascade,
  bio text, hourly_rate_cents int, service_zip_codes text[] not null default '{}',
  verified boolean not null default false, rating numeric(3,2), is_active boolean default true
);
create table properties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  kind text check (kind in ('home','str','rental','investment')),
  address_line text, city text, zip text, bedrooms int, bathrooms numeric(3,1),
  ical_url text  -- STR calendar sync (phase 2)
);
create table services (
  id text primary key,          -- 'standard','deep','move_out','str_turnover'
  name text not null, base_price_cents int not null
);
create table bookings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references profiles(id),
  pro_id uuid references profiles(id),
  property_id uuid not null references properties(id),
  service_id text not null references services(id),
  scheduled_start timestamptz not null,
  price_cents int not null, fee_cents int not null, commission_cents int not null,
  status booking_status not null default 'requested',
  notes text, created_at timestamptz default now()
);
create table reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid unique not null references bookings(id),
  author_id uuid not null references profiles(id),
  rating int not null check (rating between 1 and 5), body text,
  created_at timestamptz default now()
);
create index on bookings (customer_id); create index on bookings (pro_id); create index on properties (owner_id);
```

### RLS policies (pattern from the Supabase docs: `to authenticated`, `(select auth.uid())`, and indexes on the columns policies filter by)

```sql
alter table profiles     enable row level security;
alter table pro_profiles enable row level security;
alter table properties   enable row level security;
alter table services     enable row level security;
alter table bookings     enable row level security;
alter table reviews      enable row level security;

-- profiles (D-016): people read and edit only their own row and can never set or change `role`.
-- Privileges first (Supabase's default grants give anon/authenticated everything on new public tables):
revoke all on profiles from anon, authenticated;
grant select on profiles to authenticated;
grant update (full_name, phone, preferred_language) on profiles to authenticated;  -- no role, no insert, no delete
create policy "own profile read"   on profiles for select to authenticated using ((select auth.uid()) = id);
create policy "own profile update" on profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
-- No policy reads `role`: super_admin has no extra database rights; only console Functions read it.
-- (A profiles policy that sub-selects profiles would also risk infinite recursion.)

-- Row creation: a trigger on auth.users, in a NON-exposed schema, inserting the id only.
-- Never copy role (or anything trusted) from raw_user_meta_data: the client sets it in signUp().
create schema if not exists private;
create function private.handle_new_user() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end $$;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create policy "public pro directory" on pro_profiles for select to anon, authenticated using (verified and is_active);
create policy "pro edits self"       on pro_profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "services readable" on services for select to anon, authenticated using (true);

create policy "owner manages properties" on properties for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

create policy "participants read bookings" on bookings for select to authenticated
  using ((select auth.uid()) in (customer_id, pro_id));
create policy "customer creates booking" on bookings for insert to authenticated
  with check ((select auth.uid()) = customer_id and status = 'requested');
-- Prices, fees and status transitions should be enforced by a SECURITY DEFINER function
-- in a NON-exposed schema with `set search_path = ''` (per Supabase docs), not by client updates.

create policy "reviews public" on reviews for select to anon, authenticated using (true);
create policy "customer reviews completed booking" on reviews for insert to authenticated
  with check ((select auth.uid()) = author_id and exists (
    select 1 from bookings b where b.id = booking_id and b.customer_id = (select auth.uid()) and b.status = 'completed'));
```

**Price integrity:** the browser must never be trusted to set `price_cents` or `fee_cents`. Use a trigger or an RPC function that computes them from `services` and the property size.

### Browser client

```js
import { createClient } from '@supabase/supabase-js';   // bundled by build-web.mjs (CSP script-src 'self')
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
// Public by design. Safe ONLY because every table has RLS.
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { flowType: 'pkce' } });

await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
await supabase.auth.signInWithPassword({ email, password });
await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } });
await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/reset` }); // then updateUser({ password })
await supabase.auth.signOut();
const { data } = await supabase.from('bookings').select('*, services(name)').order('scheduled_start');
```

## 6. Authentication and authorization ([D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password))

**Placement.** Sign-up, sign-in, Google OAuth, password reset and MFA run **browser → Supabase Auth** with the publishable key: no Function, no secret, no Netlify credits. Authorization lives in the database (RLS + column grants) and, for the console, in one guard that every console Function calls first.

### Flows (customer site; the console offers only sign-in, TOTP and sign-out)

| Flow | Calls | Notes |
|---|---|---|
| Sign up | `signUp({ email, password })` → confirmation email (link + 6-digit code) → `verifyOtp({ email, token, type: 'email' })` or the link | Email confirmation **on**. The trigger creates `profiles` with `role = 'user'`. Neutral copy ("check your email"), so the page doesn't reveal whether an account exists |
| Log in | `signInWithPassword({ email, password })` | Supabase Auth rate-limits per IP. Generic error text |
| Continue with Google | `signInWithOAuth({ provider: 'google', options: { redirectTo: origin + '/auth/callback' } })` → Google → Supabase `/auth/v1/callback` → our `/auth/callback?code=…` → `exchangeCodeForSession` (PKCE) | Google client ID and secret only in the Supabase dashboard. The two exact redirect URLs (customer, console) are set only in the dashboard (D-014). **Risk:** in an installed iOS PWA the OAuth round-trip can come back in Safari rather than the app, where the PKCE verifier isn't stored. Test on a device. Email + password always works in the app |
| Forgot password | `resetPasswordForEmail(email, { redirectTo: origin + '/reset' })` → email (link + code) → `verifyOtp({ email, token, type: 'recovery' })` → `updateUser({ password })` | The code keeps installed-PWA users in the app. "Secure password change" is on (that is where `reauthenticate()` is used) |
| Log out | `signOut()` | Ends the session. The console uses it for its dedicated admin account |

### The guard (every Netlify Function, every request)

```
request ──► Authorization: Bearer <access token>?          no ─► 401
            │ (state-changing: Origin == context.site.url?) no ─► 403
            ▼
        getClaims(token)  signature + exp via public JWKS (asymmetric keys)   bad ─► 401
            ▼
        ┌── getUser(token)  Auth server: user exists, not banned, session not signed out ─► 401
        └── profiles.select('role').eq('id', sub)  with the CALLER's token (RLS: own row) ─► no row 403
            ▼ (both in parallel)
        console: role == 'super_admin' AND aal == 'aal2'?   no ─► 403
        customer (phase 2): signed-in user; RLS decides ownership
            ▼
        handler runs.  Supabase unreachable / any exception ─► 503 (fail closed). Generic bodies, no-store.
```

- **Why both `getClaims` and `getUser`:** `getClaims` gives verified claims (`sub`, `aal`, `session_id`) cheaply. A locally verified JWT stays valid until it expires (default 1 h), so `getUser` adds the revocation check (sign-out, ban). Cost: about 2 Supabase round trips per request, far below the 60 s limit, and no extra Netlify credits.
- **Role freshness:** the role is read from the table on every request, never from JWT claims. Demotion (`update profiles set role = 'user'`, leader by hand) takes effect on the next request.
- **CSRF:** there is no cookie and no ambient credential. A cross-origin `Authorization` header needs a CORS preflight, which console Functions never approve. So CSRF tokens aren't needed. The `Origin` check is a cheap second layer.
- **Step-up at Approve:** `proposal-approve` also verifies a fresh TOTP code (see [04-agent-console.md](04-agent-console.md) §4).
- **Token isn't origin-bound:** a Supabase token from the customer site is valid for the whole project. The console's `aal2` requirement is what stops a token stolen there (by agent-written JS, F7) from opening the console.
- **Background functions** receive the caller's bearer token from `agent-job-start` and run the same guard. A retry after the token expired fails closed.

### First `super_admin` (leader only, by hand, D-013)

```sql
-- Supabase SQL editor, after the leader has signed up and confirmed the email. Never in a migration, seed, Function or file.
update public.profiles set role = 'super_admin'
where id = (select id from auth.users where email = '<leader email>');
-- Demote:  update public.profiles set role = 'user' where id = '<uuid>';
-- Optional: sign that account out everywhere:  delete from auth.sessions where user_id = '<uuid>';
```

Then the leader signs in on the console, enrols **two** TOTP factors (`mfa.enroll` → `mfa.challengeAndVerify`) and from then on gets `aal2` sessions.

## 7. Environment variables

Each variable lives on **exactly one** Netlify project ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)). Set them at project level, never as team-shared variables, because team variables reach every project. Secrets are set for the **Production context only**, with Functions scope and "Contains secret values" ticked ([D-014](decisions.md#d-014--the-github-repository-stays-public)).

| Name | Project | Where used | Secret? |
|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Customer | Injected into `public/config.js` at build (Builds scope). Functions scope added in phase 2, when the first customer Function needs the guard | No (public by design) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Console (D-016) | `console/public/config.js` at build (Builds scope) and the auth guard + TOTP verify in every console Function (Functions scope) | No (public by design) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (phase 2) | Customer | Stripe functions | **Yes**, Functions only |
| `ANTHROPIC_API_KEY` | Console | `agent-chat`, `agent-job` | **Yes**, Functions only |
| `GITHUB_TOKEN` (fine-grained, one repo, D-004) | Console | `proposal-approve`, `file` | **Yes**, Functions only |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | Console | `proposal-approve`, `file` | No |
| `AGENT_DAILY_TOKEN_BUDGET` | Console | Claude endpoints | No |

**Never set on either project (D-016):** `SUPABASE_SECRET_KEY` / `sb_secret_…` (bypasses RLS), the legacy JWT secret (the guard uses the public JWKS), `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` (the password gate was replaced before it was built). The Google OAuth client secret lives only in the Supabase dashboard. `netlify-engineer` checks this list every release.

The console hostname is **not** an environment variable or a file entry (D-014). Console functions take their own origin from `context.site.url` for the `Origin` check.

Rules: never prefix secrets with anything a bundler exposes to the client (e.g. `VITE_`); never `console.log` secrets; rotate on any suspected leak. The customer project must hold **no** console variable. `netlify-engineer` checks this every release.

## 8. Payments (phase 2)

Stripe Connect with Express accounts for pros. A Checkout Session charges the customer, payment is captured when the job completes (or authorized at booking), and the platform keeps the commission as an application fee. All Stripe calls and webhooks run in Netlify Functions, and webhook signatures are verified with `STRIPE_WEBHOOK_SECRET`.

## Sources

- Netlify Functions overview — https://docs.netlify.com/build/functions/overview/
- Netlify Functions API (config, streaming, background, rate limits) — https://docs.netlify.com/build/functions/api/
- Netlify function configuration (defaults: 1024 MB, 60 s sync) — https://docs.netlify.com/build/functions/configuration/
- Netlify Background Functions — https://docs.netlify.com/build/functions/background-functions/
- Netlify rate limiting — https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Netlify environment variables and functions — https://docs.netlify.com/build/functions/environment-variables/
- Netlify Blobs — https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Netlify monorepos (base directory, one repo → several projects) — https://docs.netlify.com/build/configure-builds/monorepos/
- Netlify ignore builds — https://docs.netlify.com/build/configure-builds/ignore-builds/
- Netlify custom headers (not applied to function responses) — https://docs.netlify.com/manage/routing/headers/
- Public Suffix List (`netlify.app`) — https://publicsuffix.org/list/
- MDN, `Set-Cookie` (`__Host-` prefix, `SameSite`) — https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- Supabase API keys (publishable vs. secret) — https://supabase.com/docs/guides/api/api-keys
- Supabase, JWT signing keys and `getClaims` — https://supabase.com/docs/guides/auth/signing-keys · https://supabase.com/docs/reference/javascript/auth-getclaims
- Supabase, password auth and reset — https://supabase.com/docs/guides/auth/passwords · Login with Google — https://supabase.com/docs/guides/auth/social-login/auth-google · redirect URLs — https://supabase.com/docs/guides/auth/redirect-urls
- Supabase, MFA (TOTP, `aal`) — https://supabase.com/docs/guides/auth/auth-mfa
- Supabase, managing user data (profiles trigger; don't trust `raw_user_meta_data`) — https://supabase.com/docs/guides/auth/managing-user-data
- Supabase, column-level privileges — https://supabase.com/docs/guides/database/postgres/column-level-security
- Supabase Row Level Security — https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase pricing / Free plan pausing — https://supabase.com/pricing · https://supabase.com/docs/guides/platform/free-project-pausing
- Stripe Connect — https://docs.stripe.com/connect
