# 03 — Architecture: Static Netlify Site + Netlify Functions + Supabase

## 1. Principles

1. **Static first.** The PWA is static HTML/CSS/JS served from Netlify's CDN. No server renders pages.
2. **The browser talks straight to Supabase** using only the **project URL** and the **publishable key** (`sb_publishable_…`). Supabase's docs describe this key as safe for public clients *because* access is enforced by Postgres Row Level Security (RLS). **RLS is turned on for every table, with no exceptions.**
3. **Secrets live only in Netlify environment variables** and are read only inside Netlify Functions. The Claude API key, GitHub token, console password hash and session secret live **only on the console project**, and the Stripe secret key (phase 2) only on the customer project. The Supabase **secret key** (`sb_secret_…`, which bypasses RLS) is not needed for the MVP. If a function ever needs it, it stays server-side and is never sent to the browser.
4. **Free tiers for the MVP:** Supabase Free during development (500 MB database, 50,000 monthly active users, 2 active projects, pauses after 1 week of inactivity, no daily backups; [D-009](decisions.md#d-009--supabase-free-plan-during-development)) and Netlify's credit-based Free plan: 300 credits/month with a hard limit, 15 credits per production deploy, and 2 rate-limit rules per project ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)).
5. **Two Netlify projects from one repository ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)).** The **customer site** (repo root) serves the PWA and has no console code or secrets. The **console site** (base directory `console/`) serves the Agent Console from its own `<name>.netlify.app` origin, a different *site* from the customer app, with its own functions, environment variables, Blobs and rate-limit rules. Each project builds only when its own paths change, and always on its first build ([D-015](decisions.md#d-015--guarded-ignore-commands-the-deploy-counter-counts-successful-production-deploys-only)).

## 2. Diagram

```
 CUSTOMER SITE (Netlify project 1, root)       CONSOLE SITE (Netlify project 2, console/)
 customer domain; agent-writable public/**     <name>.netlify.app; leader-only
 ┌──────────────────────────────────────┐       ┌────────────────────────────────────────┐
 │ CDN: index.html, app.js, styles.css  │       │ CDN: index.html, js/console*.js,       │
 │ manifest.webmanifest, sw.js, icons   │       │ css/console*.css, agents.json (build)  │
 └──────────────────────────────────────┘       └────────────────────────────────────────┘
             ▲ HTTPS                                        ▲ HTTPS (leader only)
             │                                              │
    ┌──────────────────┐                                ┌──────────────────┐
    │ CleanConnect PWA │  different origin AND site:    │ Agent Console    │
    │ (service worker) │  the console cookie is never   │ no SW, COOP      │
    └──────────────────┘  sent from customer pages      └──────────────────┘
      │        │                                       │ fetch /api/* (same origin,
      │        │ /api/stripe-* (phase 2)               │ __Host-cc_console cookie)
      │        ▼                                       ▼
      │ ┌───────────────────────┐  ┌────────────────────────────────────────┐
      │ │ Customer Functions    │  │ Console Functions (60 s / 15 min bg)   │
      │ │ none in MVP; phase 2: │  │ /api/console-login  password → cookie  │
      │ │ Stripe onboarding,    │  │ /api/agents         agents.json        │
      │ │ checkout, webhooks    │  │ /api/agent-chat     Claude SSE stream  │
      │ │ env: STRIPE_* only    │  │ /api/agent-job      background → Blobs │
      │ └───────────────────────┘  │ /api/job-status     poll Blobs         │
      │                            │ /api/proposals      list + deploys N/20│
      │                            │ /api/proposal-approve  commit to main  │
      │                            └────────────────────────────────────────┘
      │                                │ ANTHROPIC_  │ GITHUB_TOKEN │ console Blobs
      │                                ▼ API_KEY     ▼              ▼ (jobs, proposals,
      │                         Claude Messages  GitHub REST API    verdicts, counters,
      │                         API              (one repo only)    audit log)
      │                                              │ push to main
      │                                              ▼
      │           Netlify builds each project only if its own paths changed
      │           (disjoint `ignore` lists; an Approve touches only customer paths → 1 deploy)
      │
      │ supabase-js (URL + publishable key + user JWT)
      ▼
   ┌────────────────────────────────────────┐
   │ Supabase (Free plan)                   │
   │ Auth (email OTP / magic link, Google)  │
   │ Postgres + RLS on every table          │
   │ Storage (before/after photos, RLS)     │
   │ Realtime (booking status updates)      │
   └────────────────────────────────────────┘
```

## 3. Repository layout

Paths marked *leader-only* are on the agent deny-list ([D-005](decisions.md#d-005--agents-may-not-change-the-files-that-protect-the-approval-process), [D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address), [04-agent-console.md](04-agent-console.md) §5) and change only through the leader's own Git commits. One repository and one `main` branch feed both Netlify projects (D-012).

```
/
├── public/                    # CUSTOMER site publish dir (agent-writable except below)
│   ├── index.html  book.html  bookings.html  pro.html
│   ├── js/ (app.js, supabase-client.js, install-prompt.js)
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
│   ├── public/                # console publish dir: index.html, js/console*.js, css/console*.css
│   ├── netlify/functions/     # console-login, agents, agent-chat, agent-job (background), job-status,
│   │   │                      # file, proposals, proposal-approve, proposal-reject, console-logout
│   │   └── _lib/ (auth.ts, allowlist.ts, claude.ts, github.ts, agents.ts, deploys.ts)
│   ├── scripts/build-agents.mjs   # parses ../.claude/agents/*.md → public/agents.json + _generated/
│   └── tests/                 # console unit + function tests (Claude and GitHub mocked)
├── supabase/
│   ├── migrations/            # SQL schema + RLS policies (version-controlled; applied by hand, D-013)
│   └── tests/                 # pgTAP RLS tests (`supabase test db` reads this folder)
├── tests/                     # customer unit + e2e (see doc 05)
├── .github/workflows/         # CI, committed by the leader by hand (D-008); leader-only
├── .claude/agents/            # agent definitions (name, model, personality), leader-only
└── docs/                      # this research
```

Build output is not committed: the customer bundles and `public/config.js` (from `build-web.mjs`), and `console/public/agents.json` and `console/netlify/functions/_generated/` (from `build-agents.mjs`).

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
    Content-Security-Policy = "default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    Strict-Transport-Security = "max-age=63072000"
    Cross-Origin-Opener-Policy = "same-origin"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "no-referrer"
    Permissions-Policy = "geolocation=(), camera=(), microphone=()"
    Cache-Control = "no-store"
```

Static headers don't apply to function responses (knowledge note: Netlify headers docs), so every console function sets its own `Cache-Control: no-store`, `X-Content-Type-Options` and, for HTML or SSE, the same CSP. The console has no service worker and no web app manifest.

**Routing ruling (architect):** every function declares its own route in code with `export const config = { path: "/api/agent-chat", method: "POST" }`. There is **no `/api/*` redirect** in either `netlify.toml` or in `public/_redirects`. Each route, method and rate limit then live in one file, and an endpoint exists only if a function explicitly claims its path. All console endpoints live **only on the console project**, so `/api/console-login`, `/api/agent-chat` and the others return 404 on the customer domain. `console/**`, `netlify/functions/**` and the redirect files are on the deny-list (D-005, D-012), so agents can't add or reroute endpoints on either project.

**Tests in the build ([D-008](decisions.md#d-008--tests-run-in-the-netlify-build-github-actions-ci-is-added-by-hand)):** each project's build runs only its own fast, required tests (above). Playwright mobile, axe, Lighthouse and pgTAP (`supabase/tests/`) run in GitHub Actions on push to `main`, which reports problems but can't block the deploy ([05-testing-accessibility.md](05-testing-accessibility.md) §1). Neither `ignore` list contains `.github/`, `docs/`, `supabase/` or `tests/`, so commits that touch only those don't trigger a production build. Console secrets are Functions-scoped, so they are not visible to build commands or tests.

## 4. Netlify facts that shape the design

| Fact | Value | Design consequence |
|---|---|---|
| Synchronous function limit | **60 seconds** (not configurable) | Chat replies must stream, and long agent work goes to a background function |
| Streaming responses | Supported by returning a `ReadableStream`; 60-second limit, 20 MB response | `agent-chat` streams server-sent events (SSE) |
| Background functions | `config.background = true` (or a `-background` filename suffix); **15-minute** limit; client gets an immediate `202`; return value discarded; retries after 1 and 2 minutes on error; available on credit-based plans including Free | Long agent jobs write results to Blobs. Make them **idempotent**, because retries happen |
| Default memory | 1024 MB (configurable) | Enough |
| Rate limiting | `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip","domain"] }` in the function file (not `netlify.toml`); window up to 180 s; **Free plan: 2 rules per project** | Console project: platform rules on `console-login` and `agent-chat`; Blobs counters elsewhere. Customer project: its own 2 rules, unassigned (D-012) |
| Credits (Free plan) | 300/month hard limit; production deploy 15; Deploy Previews 0; 2 per 10k requests; 20 per GB bandwidth. *Assumed* to be one pool per team, shared by both projects (to confirm, D-012) | Batch agent changes. Each project has its own `ignore` command, and the two path lists are disjoint, so one push never costs 2 deploys unless it changes both trees |
| Environment variables | Set in the Netlify UI/CLI and read at runtime via `Netlify.env.get("NAME")` or `process.env.NAME`. Variables declared only in `netlify.toml` are build-time and not available to functions at runtime | Put all secrets in the UI, scoped to Functions |
| Netlify Blobs | Key/value store via `getStore(name)`: `set/get/setJSON/get(key,{type:"json"})/list/delete`; eventual consistency by default, `consistency: "strong"` per store or call; site-wide stores are **per project** | On the console project only: job status, proposals (with review verdicts), rate counters, the monthly deploy counter (D-007, strong consistency), audit log. Customer-site code can't reach them |
| Multiple projects from one repo | A second project can use a **base directory** (`console/`) with its own `netlify.toml`, functions, env vars and domain ([monorepos](https://docs.netlify.com/build/configure-builds/monorepos/)) | The console gets its own origin, secrets and rate-limit rules without any new server (D-012) |

## 5. Supabase data model (MVP)

```sql
-- Everything lives in schema public; RLS is enabled on every table.
create type user_role as enum ('customer','pro','admin');
create type booking_status as enum ('requested','accepted','in_progress','completed','cancelled','disputed');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role user_role not null default 'customer',
  full_name text, phone text, preferred_language text default 'en',
  created_at timestamptz default now()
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

create policy "own profile read"   on profiles for select to authenticated using ((select auth.uid()) = id);
create policy "own profile update" on profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
-- Stop users promoting themselves to 'admin': allow updates only on safe columns.
-- (A policy that sub-selects from profiles inside a profiles policy risks infinite recursion.)
revoke update on profiles from authenticated;
grant update (full_name, phone, preferred_language) on profiles to authenticated;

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
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
// Public by design. Safe ONLY because every table has RLS.
const supabase = createClient('https://YOUR-PROJECT.supabase.co', 'sb_publishable_xxx');
await supabase.auth.signInWithOtp({ email });
const { data } = await supabase.from('bookings').select('*, services(name)').order('scheduled_start');
```

For production, bundle supabase-js with Vite or esbuild instead of loading it from a CDN, so the CSP `script-src 'self'` holds.

## 6. Environment variables

Each variable lives on **exactly one** Netlify project ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)). Set them at project level, never as team-shared variables, because team variables reach every project. Secrets are set for the **Production context only**, with Functions scope and "Contains secret values" ticked ([D-014](decisions.md#d-014--the-github-repository-stays-public)).

| Name | Project | Where used | Secret? |
|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Customer | Injected into `public/config.js` at build (Builds scope) | No (public by design) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (phase 2) | Customer | Stripe functions | **Yes**, Functions only |
| `ANTHROPIC_API_KEY` | Console | `agent-chat`, `agent-job` | **Yes**, Functions only |
| `GITHUB_TOKEN` (fine-grained, one repo, D-004) | Console | `proposal-approve`, `file` | **Yes**, Functions only |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | Console | `proposal-approve`, `file` | No |
| `CONSOLE_PASSWORD_HASH` (scrypt), `SESSION_SECRET` | Console | `console-login`, `proposal-approve` (D-011), all console functions | **Yes**, Functions only |
| `AGENT_DAILY_TOKEN_BUDGET` | Console | Claude endpoints | No |

The console hostname is **not** an environment variable or a file entry (D-014). Console functions take their own origin from `context.site.url` for the `Origin` check.

Rules: never prefix secrets with anything a bundler exposes to the client (e.g. `VITE_`); never `console.log` secrets; rotate on any suspected leak. The customer project must hold **no** console variable. `netlify-engineer` checks this every release.

## 7. Payments (phase 2)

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
- Supabase Row Level Security — https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase pricing / Free plan pausing — https://supabase.com/pricing · https://supabase.com/docs/guides/platform/free-project-pausing
- Stripe Connect — https://docs.stripe.com/connect
