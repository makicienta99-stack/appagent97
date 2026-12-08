# 03 — Architecture: Static Netlify Site + Netlify Functions + Supabase

## 1. Principles

1. **Static first.** The PWA is static HTML/CSS/JS served from Netlify's CDN. No server renders pages.
2. **The browser talks straight to Supabase** using only the **project URL** and the **publishable key** (`sb_publishable_…`). Supabase's docs describe this key as safe for public clients *because* access is enforced by Postgres Row Level Security (RLS). **RLS is turned on for every table, with no exceptions.**
3. **Secrets live only in Netlify environment variables** and are read only inside Netlify Functions: the Claude API key, GitHub token, Stripe secret key and console password hash. The Supabase **secret key** (`sb_secret_…`, which bypasses RLS) is not needed for the MVP. If a function ever needs it, it stays server-side and is never sent to the browser.
4. **Free tiers for the MVP:** Supabase Free during development (500 MB database, 50,000 monthly active users, 2 active projects, pauses after 1 week of inactivity, no daily backups; [D-009](decisions.md#d-009--supabase-free-plan-during-development)) and Netlify's credit-based Free plan: 300 credits/month with a hard limit, 15 credits per production deploy, and 2 rate-limit rules per project ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)).

## 2. Diagram

```
                         ┌──────────────────────────────────────────┐
  Phone / desktop        │ Netlify CDN (static)                      │
  ┌──────────────┐ HTTPS │  index.html, app.js, styles.css           │
  │ CleanConnect │──────▶│  manifest.webmanifest, sw.js, icons       │
  │ PWA          │       │  agents.json (generated at build)         │
  │ (SW cache)   │       └──────────────────────────────────────────┘
  └──────┬───┬───┘
         │   │ fetch /api/*  (same origin; session cookie; routes from config.path)
         │   ▼
         │  ┌─────────────────────────────────────────────────────┐
         │  │ Netlify Functions (Node, 60 s sync / 15 min background) │
         │  │  /api/console-login   password gate → signed cookie │
         │  │  /api/agents          list agents (from agents.json)│
         │  │  /api/agent-chat      streams Claude replies (SSE)  │
         │  │  /api/agent-job       background long jobs → Blobs  │
         │  │  /api/job-status      poll job result from Blobs    │
         │  │  /api/proposals       pending list + deploy count   │
         │  │  /api/proposal-approve  validate + commit to GitHub │
         │  │  /api/stripe-*        (phase 2) Connect onboarding,  │
         │  │                        checkout, webhooks           │
         │  └──────┬───────────────┬──────────────┬───────────────┘
         │         │ ANTHROPIC_    │ GITHUB_TOKEN │ Netlify Blobs
         │         ▼ API_KEY       ▼              ▼ (jobs, proposals,
         │   Claude Messages   GitHub REST API     rate + deploy counters,
         │   API               (one repo only)     audit log)
         │                          │ push to main
         │                          ▼
         │                   Netlify continuous deployment → new deploy
         │
         │ supabase-js (URL + publishable key + user JWT)
         ▼
  ┌──────────────────────────────────────────────┐
  │ Supabase (Free plan)                          │
  │  Auth (email OTP / magic link, Google)        │
  │  Postgres + RLS on every table                │
  │  Storage (before/after photos, RLS policies)  │
  │  Realtime (booking status updates)            │
  └──────────────────────────────────────────────┘
```

## 3. Repository layout

Paths marked *leader-only* are on the agent deny-list ([D-005](decisions.md#d-005--agents-may-not-change-the-files-that-protect-the-approval-process), [04-agent-console.md](04-agent-console.md) §5) and change only through the leader's own Git commits.

```
/
├── public/                    # static site (publish directory)
│   ├── index.html  book.html  bookings.html  pro.html
│   ├── console.html           # leader-only (D-005)
│   ├── js/ (app.js, supabase-client.js, install-prompt.js; console*.js leader-only)
│   ├── css/ (console*.css leader-only)
│   ├── manifest.webmanifest  offline.html
│   ├── sw.js                  # leader-only (D-005)
│   └── icons/
├── netlify/functions/         # serverless functions (TypeScript .mts), leader-only
│   ├── console-login.mts  agents.mts  agent-chat.mts  proposals.mts
│   ├── agent-job.mts (background)  job-status.mts  proposal-approve.mts
│   └── _lib/ (auth.ts, allowlist.ts, claude.ts, github.ts, agents.ts, deploys.ts)
├── scripts/                   # run at build time, leader-only
│   ├── build-agents.mjs       # parses .claude/agents/*.md → public/agents.json
│   └── build-web.mjs          # esbuild bundle of front-end JS (incl. supabase-js) + public/config.js from env
├── supabase/
│   ├── migrations/            # SQL schema + RLS policies (version-controlled)
│   └── tests/                 # pgTAP RLS tests (`supabase test db` reads this folder)
├── tests/                     # unit, function, e2e (see doc 05)
├── .github/workflows/         # CI, committed by the leader by hand (D-008); leader-only
├── .claude/agents/            # agent definitions (name, model, personality), leader-only
├── docs/                      # this research
├── netlify.toml               # leader-only
└── package.json               # leader-only
```

Files that `build-web.mjs` and `build-agents.mjs` generate (bundles, `public/config.js`, `public/agents.json`, `netlify/functions/_generated/`) are build output and are not committed.

### `netlify.toml`

```toml
[build]
  publish = "public"
  # D-008: the build is the release gate. If any step fails, nothing is published and the
  # current production deploy stays live. test:netlify = lint + Vitest unit + function tests
  # (Claude and GitHub mocked). It runs after the build scripts so it can check their output
  # (e.g. public/agents.json contains no system prompts).
  command = "node scripts/build-agents.mjs && node scripts/build-web.mjs && npm run test:netlify"
  # Free plan: skip production builds (15 credits each) when nothing the site uses changed.
  # Exit code 0 = skip the build. See docs/decisions.md D-003.
  ignore = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- public/ netlify/ scripts/ .claude/agents/ netlify.toml package.json package-lock.json"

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

**Routing ruling (architect):** every function declares its own route in code with `export const config = { path: "/api/agent-chat", method: "POST" }`. There is **no `/api/*` redirect** in `netlify.toml` or `public/_redirects`. Each route, method and rate limit then live in one file, and an endpoint exists only if a function explicitly claims its path. Both `netlify/functions/**` and the redirect files are on the deny-list (D-005), so agents can't reroute `/api/*`.

**Tests in the build ([D-008](decisions.md#d-008--tests-run-in-the-netlify-build-github-actions-ci-is-added-by-hand)):** the Netlify build runs only the fast, required tests (above). Playwright mobile, axe, Lighthouse and pgTAP (`supabase/tests/`) run in GitHub Actions on push to `main`, which reports problems but can't block the deploy ([05-testing-accessibility.md](05-testing-accessibility.md) §1). Because `.github/` is not in the `ignore` paths, a workflow-only commit doesn't trigger a production build.

## 4. Netlify facts that shape the design

| Fact | Value | Design consequence |
|---|---|---|
| Synchronous function limit | **60 seconds** (not configurable) | Chat replies must stream, and long agent work goes to a background function |
| Streaming responses | Supported by returning a `ReadableStream`; 60-second limit, 20 MB response | `agent-chat` streams server-sent events (SSE) |
| Background functions | `config.background = true` (or a `-background` filename suffix); **15-minute** limit; client gets an immediate `202`; return value discarded; retries after 1 and 2 minutes on error; available on credit-based plans including Free | Long agent jobs write results to Blobs. Make them **idempotent**, because retries happen |
| Default memory | 1024 MB (configurable) | Enough |
| Rate limiting | `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip","domain"] }` in the function file (not `netlify.toml`); window up to 180 s; **Free plan: 2 rules per project** | Platform rules on `console-login` and `agent-chat`; Blobs counters elsewhere |
| Credits (Free plan) | 300/month hard limit; production deploy 15; Deploy Previews 0; 2 per 10k requests; 20 per GB bandwidth | Batch agent changes; `ignore` builds for docs-only commits |
| Environment variables | Set in the Netlify UI/CLI and read at runtime via `Netlify.env.get("NAME")` or `process.env.NAME`. Variables declared only in `netlify.toml` are build-time and not available to functions at runtime | Put all secrets in the UI, scoped to Functions |
| Netlify Blobs | Key/value store via `getStore(name)`: `set/get/setJSON/get(key,{type:"json"})/list/delete`; eventual consistency by default, `consistency: "strong"` per store or call | Job status, proposals (with review verdicts), rate counters, the monthly deploy counter (D-007, strong consistency), audit log |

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

| Name | Where used | Secret? |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Injected into `public/config.js` at build | No (public by design) |
| `ANTHROPIC_API_KEY` | `agent-chat`, `agent-job` | **Yes**, Functions only |
| `GITHUB_TOKEN` (fine-grained, one repo) | `proposal-approve` | **Yes** |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | `proposal-approve` | No |
| `CONSOLE_PASSWORD_HASH` (scrypt), `SESSION_SECRET` | `console-login`, all console functions | **Yes** |
| `AGENT_DAILY_TOKEN_BUDGET` | Claude endpoints | No |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (phase 2) | Stripe functions | **Yes** |

Rules: never prefix secrets with anything a bundler exposes to the client (e.g. `VITE_`); never `console.log` secrets; rotate on any suspected leak.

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
- Supabase API keys (publishable vs. secret) — https://supabase.com/docs/guides/api/api-keys
- Supabase Row Level Security — https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase pricing / Free plan pausing — https://supabase.com/pricing · https://supabase.com/docs/guides/platform/free-project-pausing
- Stripe Connect — https://docs.stripe.com/connect
