# 07 — App Spec: CleanConnect SF (first full build)

**Status:** design for Wave 2 (build). Owner: `software-architect`. Binding context: [D-019](decisions.md#d-019--cleanconnect-sf-scope-of-the-first-full-build-the-role-model-and-the-admin-dashboard) and D-001…D-020. **Updated after G3 (2026-12-15):** §4, §5, §6, §7 and §8 now record the builder deviations the architect accepted at code review. Each one is marked *(G3)*. UX flows and copy: [design/ux-flows.md](design/ux-flows.md) (Wren). Visual classes: [design/visual-spec.md](design/visual-spec.md) (Sable). Where this spec and the design docs disagree about **data or security**, this spec wins. On **copy or visuals**, the design docs win.

**Goal (one sentence):** South Florida customers find, compare and request bookings with cleaners. Cleaners onboard and answer requests, and admins review cleaners. All of it runs on static pages + Supabase (RLS, SQL fees) + 3 stub Functions, with the Agent Console on its own project.

## 1. Decision check

| Decision | How this build fits |
|---|---|
| D-001 | Static `public/` + `netlify/functions/` (3 stubs) + Supabase. Booking expiry uses `pg_cron` **inside** Supabase, so there is no new server |
| D-003 / D-007 / D-015 | 2 production deploys (console, then customer) = 30 credits. Flags live in the DB, so flipping one costs 0 |
| D-005 / D-012 / D-019 | New generated paths are deny-listed. Admin pages are agent-writable, but the authority is the DB |
| D-013 | The leader applies the 5 migrations by hand before the customer deploy |
| D-014 | No hostnames in files: CSP is generated at build, and the console host comes from `context.site.url` |
| D-016 / D-017 / D-018 / D-019 | Role enum `customer, cleaner, admin, super_admin`. No secret key. Role-guarding tests use the `profiles_*` / `roles_*` prefixes |

## 2. Front-end stack (ruling)

**Vanilla ES modules + supabase-js, bundled by esbuild. No framework.**

*Why:* the site is about 25 form and list pages. A framework would add a toolchain and abstractions that the console's agents would later have to edit through diffs, and it doesn't fit the 150 KB-gzip JS budget ([05](05-testing-accessibility.md)). esbuild is one dev dependency with a sub-second build.

| Item | Rule |
|---|---|
| Source | `public/js/**` (agent-writable later). One entry per page: `public/js/pages/<page>.js` |
| Output | `scripts/build-web.mjs` → esbuild `bundle, splitting, format: esm, minify, target es2022` → `public/dist/` (gitignored). HTML loads `<script type="module" src="/dist/<page>.js">` |
| Generated at build | `public/js/config.js`, `public/dist/**`, `public/sw-manifest.js`, `public/_headers` (CSP from `SUPABASE_URL`). All are gitignored and deny-listed (D-019) |
| DOM | Build nodes with `textContent` / `el()` from `lib/dom.js`. **`innerHTML` is banned** outside `lib/dom.js` (ESLint `no-restricted-properties`). No inline scripts or `style=""` (CSP) |
| CSS | Sable's `public/css/tokens.css` then `public/css/app.css`. Use only classes from [visual-spec.md](design/visual-spec.md) |
| Strings | Wren's `public/i18n/en.json`, `es.json` (flat dot-keys). No literal UI text in JS. HTML may hold the EN text as a no-JS fallback next to `data-i18n` |
| Console | Its own copy of everything under `console/` (no imports across trees, [03](03-architecture.md) §3). English only (`console/public/i18n/en.json`) |

## 3. Routes (customer site)

Netlify serves `x.html` at `/x` (pretty URLs). Path parameters are **200 rewrites in `netlify.toml`** (Nico). Pages read the id from `location.pathname`.

| Route | File | Entry module | Access (UX guard; the DB enforces) | Owner |
|---|---|---|---|---|
| `/` | `index.html` | `pages/home.js` | public | Kai |
| `/search?zip=&service=&lang=&bg=&sort=` *(G3: no size filter, as in ux-flows; `p_home_size` stays null and "from" is the lowest active price)* | `search.html` | `pages/search.js` | public | Kai |
| `/cleaners/:id` → `cleaner.html` | `cleaner.html` | `pages/cleaner.js` | public | Kai |
| `/book/:cleanerId` → `book.html` | `book.html` | `pages/book.js` | public until step 4 (sign-in sheet) | Kai |
| `/bookings` | `bookings.html` | `pages/bookings.js` | customer | Kai |
| `/bookings/:id` → `booking.html` | `booking.html` | `pages/booking.js` | customer | Kai |
| `/dashboard` | `dashboard.html` | `pages/dashboard.js` (role switch: customer → `js/dashboard/customer.js`, cleaner → `js/dashboard/cleaner.js`, admin → redirect `/admin`) | signed in | Kai (customer) / Kai-B (cleaner) |
| `/jobs` · `/jobs/:id` → `job.html` | `jobs.html`, `job.html` | `pages/jobs.js`, `pages/job.js` | cleaner | Kai-B |
| `/schedule` | `schedule.html` | `pages/schedule.js` | cleaner | Kai-B |
| `/earnings` | `earnings.html` | `pages/earnings.js` | cleaner | Kai-B |
| `/onboarding` | `onboarding.html` | `pages/onboarding.js` | cleaner | Kai-B |
| `/account` | `account.html` | `pages/account.js` | signed in | Kai |
| `/membership` | `membership.html` | `pages/membership.js` | signed in (coming-soon state) | Marisol |
| `/signin` `/signup` `/reset` | `signin.html` `signup.html` `reset.html` | `pages/signin.js` … | public | Alma |
| `/auth/callback` | `auth/callback.html` | `pages/auth-callback.js` | public (PKCE exchange) | Alma |
| `/welcome` | `welcome.html` | `pages/welcome.js` | signed in, account type not chosen | Alma |
| `/account/security` | `account/security.html` | `pages/account-security.js` | admin (TOTP enrol/verify) | Alma |
| `/admin` (`?view=overview\|users\|cleaners\|bookings\|fees`) | `admin.html` | `pages/admin.js` + `js/admin/*.js` | admin + `aal2` | Alma |
| `/how-it-works` · `/resources` | `how-it-works.html` · `resources.html` | `pages/how-it-works.js` · `pages/resources.js` | public | Kai |
| `/offline` · 404 | `offline.html` · `404.html` | `pages/offline.js` · `pages/notfound.js` | public | Kai |

**Changes to Wren's IA (Wren to adjust copy, no new screens):** admin lives at `/admin` (not inside `/dashboard`). Cleaner tabs map to `/dashboard` (Today), `/jobs`, `/schedule`, `/earnings`, `/account`. The sign-up minimum password is **10** characters (D-016 item 8; the ux-flows text says 8). There is no waitlist form. These are out of this build, so the UI hides them: frequency/recurring discounts, add-ons, "Change date or time", photos, distance ("1.2 mi").

## 4. Data model (Supabase, schema `public` unless noted)

Conventions: `uuid` keys (`gen_random_uuid()`), `timestamptz`, money in integer **cents**, `created_at`/`updated_at default now()`. **RLS on every table in the same migration**: `revoke all … from anon, authenticated`, then explicit grants. Every FK and every RLS-filtered column is indexed. Time zone for windows: `America/New_York`.

### Enums (values equal the i18n key suffixes)

| Enum | Values | i18n |
|---|---|---|
| `user_role` | `customer, cleaner, admin, super_admin` | — |
| `cleaner_status` | `draft, pending_review, changes_requested, approved, suspended` | `cleaner.status.*` (Wren to add if missing) |
| `time_window` | `morning` (08:00–12:00), `afternoon` (12:00–16:00) | `book.time.window.<v>` |
| `booking_status` | `requested, accepted, declined, canceled, expired, completed` | `status.<v>` |
| `payment_status` | `not_collected, pending, authorized, captured, refunded, failed` | — (only `not_collected` used now) |
| `bg_check_status` | `none, pending, completed` | `cleaner.badge.bg.<v>` |
| `membership_status` | `active, past_due, canceled, expired` | — |
| `county` | `miami_dade, broward, palm_beach` | `county.<v>` (Wren to add) |
| home size | `smallint` 1–4 (check), not an enum | `service.size.<n>` |

### Tables

| Table (migration owner) | Key columns | RLS intent (clients; admins only via RPC) |
|---|---|---|
| `profiles` (Alma) | `id` pk → `auth.users` cascade, `role user_role default 'customer'`, `full_name` ≤120, `phone` ≤32, `preferred_language` `en\|es`, `account_type_chosen_at` | select/update **own row only**. Grant `update (full_name, phone, preferred_language)` only. No insert/delete. Trigger creates the row (D-016) |
| `app_flags` (Rafael) | `key text pk`, `enabled bool`, `note` | select: anon + authenticated. No writes (leader via SQL editor). Rows: `signup_open=false, payments_enabled=false, background_checks_enabled=false, google_signin_enabled=true` |
| `services` (Rafael) | `id text pk` (`standard, deep, moveout, str, postconstruction`), `sort_order`, `bookable bool` (`postconstruction=false`) | select all. No writes |
| `service_price_guides` (Rafael) | pk (`service_id`, `home_size`), `guide_cents` (from [01](01-business-model.md) §2) | select all. Used to prefill cleaner prices |
| `zip_codes` (Rafael) | `zip text pk` (`^\d{5}$`), `city`, `county` | select all. Seeded tri-county ZIPs (main cities, with source cited in the migration comment). Grows by migration |
| `cleaner_profiles` (Rafael) | `id` pk → `profiles` cascade, `display_name` 2–60, `bio` ≤1500, `years_experience` 0–60, `languages text[]` ⊆ {en,es,ht}, `status cleaner_status default 'draft'`, `is_listed bool default false`, `background_check_status default 'none'`, `rating_avg numeric(3,2)`, `rating_count int default 0`, `submitted_at`, `approved_at` | public select where `status='approved' and is_listed`. Owner selects own (any status). Insert own only if `private.app_role()='cleaner'`. Grant `update (display_name, bio, years_experience, languages, is_listed)` own. A booking participant can read the cleaner's row |
| `cleaner_review_notes` (Rafael) *(G3)* | `cleaner_id` pk → cleaner_profiles cascade, `note` ≤500, `updated_at` | the cleaner selects its own row only. No client writes. Written (and deleted on approve) only by `admin_set_cleaner_status`. *Why a table:* `cleaner_profiles` rows are readable by anon (public cleaners) and by any customer with a booking (any status), so a note on a `changes_requested` or `suspended` cleaner in that row would leak |
| `cleaner_services` (Rafael) | `id`, `cleaner_id` → cleaner_profiles cascade, `service_id` → services, `home_size` 1–4, `price_cents` 2500–200000, `is_active`, unique (`cleaner_id`,`service_id`,`home_size`) | public select when the cleaner is public. Owner insert/update(`price_cents`,`is_active`)/delete |
| `cleaner_zips` (Rafael) | pk (`cleaner_id`, `zip` → zip_codes) | public select when the cleaner is public. Owner insert/delete |
| `availability_rules` (Rafael) | pk (`cleaner_id`, `weekday` 0–6, `time_window`) — a row means "open" | public select when the cleaner is public. Owner insert/delete |
| `availability_blocks` (Rafael) | pk (`cleaner_id`, `block_date`) | owner only (customers see availability through the RPC) |
| `properties` (Rafael) — "saved addresses" | `id`, `owner_id` → profiles cascade, `label`, `address_line`, `unit`, `city`, `zip` → zip_codes, `access_notes` ≤500 | owner all (customer) |
| `bookings` (Rafael) | `id`, `customer_id` → profiles, `cleaner_id` → cleaner_profiles, `service_id`, `home_size`, `zip`, `service_date date`, `time_window`, `starts_at`, `ends_at`, `reply_by`, `status default 'requested'`, `price_cents`, `booking_fee_bps`, `booking_fee_cents`, `commission_bps`, `commission_cents`, `total_cents`, `cleaner_payout_cents`, `payment_status default 'not_collected'`, `cancel_reason`. Checks: `total = price + fee`, `payout = price − commission`. **Partial unique** (`cleaner_id`,`service_date`,`time_window`) where status in (`requested`,`accepted`,`completed`) | select where `auth.uid()` in (`customer_id`,`cleaner_id`). **No insert/update/delete grants**: RPC only. *(G3, accepted)* Both participants can read every column, so the customer can read `commission_*` and `cleaner_payout_cents` of their own booking. The rates are public (docs/01, public repo). The UI shows the customer only price, fee and total. If commission must be hidden, a later change adds a per-role view |
| `booking_addresses` (Rafael) | `booking_id` pk → bookings cascade, `address_line`, `unit`, `city`, `zip`, `access_notes`, `contact_name`, `contact_phone`, `customer_notes` ≤1000 *(G3: moved from `bookings`, so the notes follow the address rule)* | customer: select. Cleaner: select **only when the booking status is in (`accepted`,`completed`)** (Wren 5.3: no address before accept). No client writes |
| `booking_events` (Rafael) | `id bigint identity`, `booking_id`, `actor_id` (null = system), `from_status`, `to_status`, `reason`, `created_at` | select by participants. Written by RPCs |
| `reviews` (Rafael) | `id`, `booking_id` unique, `customer_id`, `cleaner_id`, `rating` 1–5, `body` ≤2000 | public select. Written only by `submit_review`. Trigger updates `cleaner_profiles.rating_*` |
| `admin_audit` (Rafael) | `id bigint identity`, `actor_id`, `action`, `target_type`, `target_id`, `details jsonb`, `created_at` | **no grants**. Written by `admin_*` RPCs |
| `marketplace_settings` (Marisol) | `key text pk`, `value_int int`, `note` | select all. No writes. Rows: `commission_bps 1500`, `commission_pro_boost_bps 1200`, `booking_fee_bps 500`, `booking_fee_plus_bps 0`, `min_lead_hours 24`, `reply_window_hours 24`, `reply_before_start_hours 2`, `free_cancel_hours 24` |
| `membership_plans` (Marisol) | `id text pk` (`plus` 999, `host` 1500 per property, `pro_boost` 1900), `audience` (`customer`\|`cleaner`), `price_cents`, `per_property`, `active` | select all |
| `memberships` (Marisol) | `id`, `user_id` → profiles, `plan_id`, `status`, `source` (`stripe`), `current_period_end`, `provider_ref`; partial unique (`user_id`,`plan_id`) where status in (`active`,`past_due`) | select own. **No client or admin writes** (future provider path only) |
| `background_checks` (Marisol) | `id`, `cleaner_id` → cleaner_profiles, `provider`, `status bg_check_status`, `provider_ref`, `requested_at`, `completed_at` | cleaner selects own. **No client or admin writes** (future vendor path only) |

**Reference data** *(G3)*: `app_flags`, `services`, `service_price_guides`, `zip_codes` (migration 0100) and `marketplace_settings`, `membership_plans` (0200) are inserted **by the migrations**, not by `seed.sql`, because hosted projects get no seed (§9) and production needs them. `seed.sql` holds only local demo customers and cleaners.

Not in this build: photos/Storage, Realtime (pages refresh on focus and on pull-to-refresh), recurring series, add-ons, messaging.

## 5. Server-side logic: SQL functions and RPCs

All `security definer` functions use `set search_path = ''` and fully qualified names, raise errors as `raise exception '<code>' using errcode = 'P0001'`, and `revoke execute … from public` before granting to the roles listed.

### Helpers (`private` schema, not exposed; Alma's migration)

```sql
private.app_role() returns public.user_role          -- role of auth.uid(), null if none
private.is_admin() returns boolean                   -- app_role() = 'admin' and auth.jwt()->>'aal' = 'aal2'
private.assert_admin() returns void                  -- raises 'not_allowed' or 'mfa_required'
private.handle_new_user() trigger                    -- inserts (id) only (D-016)
```
Grant `usage on schema private` and `execute` on `app_role`, `is_admin`, `assert_admin` to `authenticated`. `handle_new_user` stays revoked (P9).

### Fees (Marisol): the only fee math in the system

```sql
private.compute_fees(p_price_cents int, p_customer_id uuid, p_cleaner_id uuid)
  returns table (booking_fee_bps int, booking_fee_cents int, commission_bps int, commission_cents int,
                 total_cents int, cleaner_payout_cents int, platform_fee_cents int)
```
- `booking_fee_bps`: `booking_fee_plus_bps` (0) if the customer has an active `plus` membership, otherwise `booking_fee_bps` (500).
- `commission_bps`: `commission_pro_boost_bps` (1200) if the cleaner has an active `pro_boost`, otherwise `commission_bps` (1500).
- Rounding is half up on integer cents: `(p * bps + 5000) / 10000` (integer division). That matches `knowledge/payments-engineer/examples/01-fees.mjs`.
- Invariant: `total = payout + platform_fee`. Example: $160 → fee 800, commission 2400, total 16800, payout 13600 ([01](01-business-model.md) §4).
- **There is no fee math in JS.** The UI shows server numbers only.

### Public RPCs (PostgREST `supabase.rpc`)

| RPC (owner) | Args → returns | Callers | Rules |
|---|---|---|---|
| `choose_account_type` (Alma) | `(p_type user_role)` → `user_role` | authenticated | Only `customer`/`cleaner`. Only while `account_type_chosen_at is null` and role = `customer`. Else `not_allowed` |
| `quote_booking` (Marisol) | `(p_cleaner_id uuid, p_service_id text, p_home_size smallint)` → `(price_cents, booking_fee_bps, booking_fee_cents, total_cents, member_fee_waived bool)` | anon, authenticated | Price from `cleaner_services` (active, cleaner public). Anon gets the standard fee. Never returns commission to the customer. *(G3)* Every "can't quote" reason raises the same `service_unavailable`, so the answer reveals nothing about unlisted cleaners |
| `preview_cleaner_payout` (Marisol) | `(p_price_cents int)` → `(commission_bps, commission_cents, payout_cents)` | cleaner | For the onboarding "You receive" line (debounced). Price outside 1…10,000,000 cents → `invalid_price` |
| `search_cleaners` (Rafael) | `(p_zip text, p_service_id text default null, p_home_size smallint default null, p_language text default null, p_bg_completed_only bool default false, p_sort text default 'rating', p_limit int default 20, p_offset int default 0)` → `(cleaner_id, display_name, languages, rating_avg, rating_count, background_check_status, from_price_cents, total_count)` | anon, authenticated | Approved + listed + serves `p_zip`. `p_limit` ≤ 50. Unknown ZIP → `area_not_served`. Bad ZIP → `invalid_zip` |
| `get_cleaner_availability` (Rafael) | `(p_cleaner_id uuid, p_from date, p_days int default 28)` → `(service_date, time_window, available bool)` | anon, authenticated | rules − blocks − taken windows − earlier than `min_lead_hours`. Exposes no booking data |
| `create_booking` (Rafael) | `(p_cleaner_id uuid, p_service_id text, p_home_size smallint, p_service_date date, p_time_window time_window, p_property_id uuid default null, p_address jsonb default null, p_save_address bool default false, p_contact_name text default null, p_contact_phone text default null, p_notes text default null, p_expected_total_cents int default null)` → `uuid`. *(G3)* The last three defaults exist only because Postgres requires defaults after the first defaulted parameter: they are still **required** (null → `invalid_input`). `p_address` keys: `address_line` (3–200), `unit` (≤40), `city` (2–80), `zip`, `access_notes` (≤500), optional `label` (used when `p_save_address`) | customer with chosen account type | Checks the cleaner (approved, listed, serves the ZIP, open window, not blocked), lead time ≥ 24 h, the window is free (unique index → `slot_unavailable`). At most 10 open requests per customer (`rate_limited`). Calls `compute_fees`. If the computed total ≠ `p_expected_total_cents` → `price_changed` (nothing stored; the client value is **only compared, never stored**). Sets `reply_by = least(now()+24h, starts_at−2h)`. Snapshots the address and `p_notes` into `booking_addresses`, optionally saves the address to `properties` (max 10 per customer). Writes a `booking_events` row |
| `transition_booking` (Rafael) | `(p_booking_id uuid, p_to booking_status, p_reason text default null)` → `booking_status` | participants | Matrix below. Runs the expiry check first. Writes a `booking_events` row. `select … for update` on the booking |
| `submit_review` (Rafael) | `(p_booking_id uuid, p_rating int, p_body text default null)` → `uuid` | the booking's customer | Status must be `completed`. One per booking (`already_reviewed`) |
| `submit_cleaner_profile` (Rafael) | `()` → `cleaner_status` | cleaner | From `draft`/`changes_requested` to `pending_review`. Needs ≥1 active service, ≥1 ZIP, ≥1 availability rule (`profile_incomplete`) |
| `admin_overview`, `admin_list_users(p_search, p_limit, p_offset)`, `admin_list_cleaners(p_status, p_limit, p_offset)`, `admin_list_bookings(p_status, p_from, p_to, p_limit, p_offset)` (Rafael) | read-only rows (names, roles, dates, totals; **no emails, no addresses**) | admin + aal2 | `private.assert_admin()` first. `p_limit` ≤ 100 |
| `admin_set_cleaner_status` (Rafael) | `(p_cleaner_id uuid, p_status cleaner_status, p_note text default null)` → `cleaner_status` | admin + aal2 | Only to `approved` (from `pending_review`/`suspended`), `changes_requested` (from `pending_review`/`approved`, note required) or `suspended` (from `pending_review`/`approved`/`changes_requested`, note required). Other target → `not_allowed`; other edge → `invalid_transition`; unknown id → `not_found`. The note goes to `cleaner_review_notes` (deleted on approve) and to the audit row. Writes an `admin_audit` row. **No admin RPC touches roles, prices, memberships or background checks** |

`private.expire_stale_bookings()` (Rafael) sets `requested` → `expired` where `reply_by < now()` and writes events. It is scheduled with `pg_cron` every 10 minutes (`cron.schedule('expire-bookings', '*/10 * * * *', …)`) and also called at the start of `create_booking` and `transition_booking`.

### Booking status machine

```
             cleaner accept (now < reply_by)         cleaner complete (now ≥ starts_at)
 requested ───────────────────────────────► accepted ─────────────────────────────► completed ─► review
   │  │  │                                     │
   │  │  └─ cleaner decline ──► declined       └─ customer or cleaner cancel (now < starts_at) ──► canceled
   │  └──── customer cancel ──► canceled
   └─────── system (now ≥ reply_by) ──► expired
```
Any other transition → `invalid_transition`. Accepting a request that is no longer `requested` → `request_taken`.

### Server error codes → i18n keys (mapping table lives in `public/js/lib/api.js`)

| Code | Key | Code | Key |
|---|---|---|---|
| `sign_in_required` | `error.signin.required` | `request_taken` | `cleaner.request.error.taken` |
| `not_allowed` | `error.forbidden` | `window_conflict` | `cleaner.request.error.conflict` (reserved: the unique window index makes it unreachable today) |
| `mfa_required` | → redirect `/account/security?next=` | `invalid_transition` | `error.generic.body` |
| `invalid_zip` | `search.error.zip` / `book.error.zip` (by `context`) | `already_reviewed` | `review.already` |
| `area_not_served` | `search.error.area` | `invalid_rating` | `review.error.rating` |
| `too_soon` | `book.error.date` | `profile_incomplete` | `cleaner.onboarding.error.incomplete` |
| `slot_unavailable` | `book.error.unavailable` | `payments_not_enabled` | `membership.soon.body` |
| `price_changed` | `book.error.price` | `background_checks_not_enabled` | `cleaner.onboarding.bg.body` |
| `rate_limited` | `error.rate` (also `create_booking`: more than 10 open requests) | `service_unavailable` *(G3)* | `book.review.quoteError` (`quote_booking`, every reason) |
| `invalid_price` *(G3)* | `error.generic.body` (`compute_fees` / `preview_cleaner_payout`) | `settings_missing` *(G3)* | `error.generic.body` (a `marketplace_settings` row is missing: misconfiguration, fail loudly) |
| `invalid_input` *(G3)* | `error.generic.body` (shape check failed; the UI validates first) | `not_found` *(G3)* | `error.generic.body` (`admin_set_cleaner_status`, PostgREST `PGRST116`) |
| `network` *(G3, client-only)* | `error.generic.body` (pages may show their own offline copy) | anything else, incl. `unknown` | `error.generic.body` |

**Transport mapping in `api.js`** *(G3)*: a message that is a bare `snake_case` word is the code itself (`raise exception '<code>'`). Otherwise: a fetch failure or status 0 → `network`; `PGRST301`, 401 or a JWT message → `sign_in_required`; **`42501` → `sign_in_required` only when there is no session, otherwise `not_allowed`** (an RLS or column-grant refusal for a signed-in user is a permission problem, not a sign-in problem); 403 → `not_allowed`; `PGRST116` → `not_found`; 429 → `rate_limited`.

**Function error bodies** (`{"error":"<code>"}`, customer stubs and guard) *(G3)*: 401 `sign_in_required`, 403 `not_allowed` / `mfa_required`, 400 `invalid_json`, 405 `method_not_allowed`, 413 `payload_too_large`, 501 `payments_not_enabled` / `background_checks_not_enabled`, 503 `unavailable`. `callFunction` uses the body's code when present, else derives it from the status. `payload_too_large`, `method_not_allowed`, `invalid_json` and `unavailable` all show `error.generic.body`.

## 6. Netlify Functions (customer project): integration-point stubs

| Endpoint (owner) | Auth | Response in this build |
|---|---|---|
| `POST /api/checkout` `{bookingId}` (Marisol) | `requireUser(req, ctx, { roles: ['customer'], stateChanging: true })` | `501 {"error":"payments_not_enabled"}` |
| `POST /api/membership-subscribe` `{planId}` (Marisol) | `requireUser(…, { roles: ['customer','cleaner'], stateChanging: true })` | `501 {"error":"payments_not_enabled"}` |
| `POST /api/background-check-start` (Marisol) | `requireUser(…, { roles: ['cleaner'], stateChanging: true })` | `501 {"error":"background_checks_not_enabled"}` |

- The stubs **always** return 501, whatever the flags say (the flags only drive UI copy).
- Each file carries a header comment naming the future integration and the open webhook decision (D-019).
- There is no Stripe webhook in this build.
- Each stub caps the body at 4 KB and sends `Cache-Control: private, no-store` on every response.
- The customer project's 2 rate-limit rules stay unassigned.

**Guard contract** (`netlify/functions/_lib/auth.mts`, Alma; same decision table as the console guard, [05](05-testing-accessibility.md) §1):

```ts
export type Role = 'customer' | 'cleaner' | 'admin' | 'super_admin';
export type AuthOk = { ok: true; userId: string; sessionId?: string; role: Role; aal: 'aal1' | 'aal2';
                       db: SupabaseClient /* publishable key + caller's token: RLS applies */ };
export type AuthFail = { ok: false; response: Response }; // 401 sign_in_required | 403 not_allowed | 403 mfa_required | 503 unavailable
export function requireUser(req: Request, context: Context, opts?: {
  roles?: Role[];            // default: any role except super_admin. super_admin is never accepted on the customer site
  aal2?: boolean;            // default false
  stateChanging?: boolean;   // true → Origin must equal new URL(context.site.url).origin, else 403
  deps?: { url?: string; key?: string; fetch?: typeof fetch };   // test injection
}): Promise<AuthOk | AuthFail>;
```
`netlify/functions/_lib/http.mts` (Alma): `json(status, body, extraHeaders?)`, `notEnabled(code)` → 501, `NO_STORE` headers (`Cache-Control: private, no-store`), `readJson(req, maxBytes)` → `{ ok: true, data } | { ok: false, response }` *(G3)*: 413 `payload_too_large` past the cap (even with a missing or false `Content-Length`), 400 `invalid_json` otherwise. `requireUser` also has `deps.timeoutMs` (test injection) and a 3 s total deadline → 503 `unavailable`, never a hang *(G3)*.

## 7. Shared front-end contracts (exact)

| Module (owner) | Exports |
|---|---|
| `public/js/config.js` (**generated** by Nico's `build-web.mjs`) | `export const SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `BUILD_ID` (short SHA or `"dev"`). Nothing else. Flags are **not** here |
| `lib/supabase-client.js` (Alma) | `export const supabase` = `createClient(URL, KEY, { auth: { flowType: 'pkce', persistSession: true, storageKey: 'cc.auth' } })` |
| `lib/session.js` (Alma) | `getSession()`, `getAccessToken()`, `getMyProfile()` → `{id, role, full_name, phone, preferred_language, account_type_chosen_at}` or `null`, `onAuthChange(cb)`, `signOut()` |
| `lib/guard.js` (Alma) | `requirePage({ roles = null, aal2 = false, accountType = true } = {})` → profile or redirect (`/signin?next=`, `/welcome?next=`, `/account/security?next=`, or `/` with a toast). **UX only** |
| `lib/i18n.js` (Kai) | `initI18n()`, `t(key, params)`, `getLang()`, `setLang('en'\|'es')`, `applyI18n(root = document)`. Uses `data-i18n="key"` (textContent) and `data-i18n-attr="aria-label:key;placeholder:key"`. Language: `localStorage['cc.lang']` → `profiles.preferred_language` → `navigator.language` → `en`. Sets `<html lang>`. Missing key → the key itself plus a `console.warn` (QA test fails on any) |
| `lib/format.js` (Kai) | `formatMoney(cents)`, `formatDate(isoOrDate)`, `formatDateTime(iso)`, `formatWindow(date, window)`. `Intl` with `en-US` / `es-US`, `America/New_York` |
| `lib/dom.js` (Kai) | `$`, `$$`, `el(tag, attrs, ...children)` (text children → text nodes), `clear(node)`, `announce(msg, politeness)` |
| `lib/api.js` (Kai) | `rpc(name, args)` → `{ data, error: null \| { code, key } }`, `select(table, query)` helper, `getFlags()` (reads `app_flags` once per page) → `{ signup_open, payments_enabled, background_checks_enabled, google_signin_enabled }`, `callFunction(path, body)` (Bearer token, maps 401/403/501) *(G3: also 405/413/429; see §5 transport mapping)*. Also exported: `ERROR_KEYS`, `ERROR_FALLBACK_KEY`, `errorKey(code, context)`, `mapError(err, context)`, `updateProfile(id, patch)`, `DEFAULT_FLAGS`. `rpc(name, args, { context })` picks the `invalid_zip` copy; an `mfa_required` answer redirects to `/account/security?next=` |
| `lib/app-shell.js` (Kai) | `initPage({ titleKey, nav: 'customer' \| 'cleaner' \| 'public' \| 'admin', guard, auth = true })` → `{ profile, flags, main }`, **or `null` when `guard` is set and a redirect or the offline error state took over** *(G3, accepted)*: every guarded page must write `const ctx = await initPage(…); if (ctx) { … }`. `auth: false` skips the session and flag reads (offline, 404). Also exports `mountInstall(container, { context })`. Renders Sable's `.app-shell` (topbar, sidenav, tabbar, offline banner, lang switch, Help link), registers `/sw.js`, applies i18n |

**HTML page skeleton:** Sable's app-shell markup (visual-spec §3). `<body data-page="<page>">`, `<main class="app-main" id="main" tabindex="-1">`, `<link rel="manifest">`, `<meta name="color-scheme" content="light dark">`, the two `theme-color` metas, CSS `/css/tokens.css` then `/css/app.css`, one module script `/dist/<page>.js`.

**Service worker contract:** `build-web.mjs` writes `public/sw-manifest.js` = `self.CC_BUILD = '<BUILD_ID>'; self.CC_PRECACHE = [ '/', '/offline', '/css/tokens.css', '/css/app.css', '/i18n/en.json', '/i18n/es.json', '/dist/…' ];`. `public/sw.js` (Kai) runs `importScripts('/sw-manifest.js')`, names the cache `cc-shell-${CC_BUILD}`, and deletes old caches on `activate`. Rules ([02](02-pwa-installability.md)): **network-only** for `/api/*`, every Supabase origin request and `/auth/callback`. Shell: stale-while-revalidate. Navigation failure → `/offline`.

**Manifest:** `name` "CleanConnect SF", `short_name` "CleanConnect", `id` "/", `start_url` "/?source=pwa", `scope` "/", `display` "standalone", `theme_color` `#0E7C86`, `background_color` from Sable's `--color-bg` (light), `lang` "en-US", icons 192/512 + maskable 512 + `apple-touch-icon` 180 (`public/icons/`, Kai, generated from Sable's brand color). `shortcuts`: Find a cleaner, Bookings.

**Resources page data:** `public/data/resources.json` (Kai) `[{ id, href, external: bool, group: 'docs'|'links' }]`. Titles and descriptions come from `resources.<id>.title|desc` (Wren). Docs link to the public repository's `docs/*.md` on GitHub (the repo is public, D-014). Suggested external links: Supabase, Netlify, the Florida DBPR license search, Miami-Dade/Broward/Palm Beach county sites, the CDC cleaning guidance.

## 8. Agent Console (`console/`, D-012; Ezra unless noted)

Structure (per [04](04-agent-console.md) §1–7, D-016/D-017):

```
console/
├── netlify.toml  package.json  package-lock.json  .env.example        # Nico
├── scripts/build-web.mjs        # Nico: config.js + esbuild bundle + _headers (CSP from SUPABASE_URL)
├── scripts/build-agents.mjs     # Ezra: ../.claude/agents/*.md frontmatter + ../knowledge/<name>/{docs,examples} listing
├── public/index.html  public/js/console-*.js                         # Ezra (single page, History API routes /, /agents/:id, /proposals, /proposals/:id)
├── public/css/tokens.css  public/css/console.css                     # Sable
├── public/i18n/en.json                                               # Wren
├── netlify/functions/*.mts  netlify/functions/_lib/*.mts             # Ezra
└── tests/**  vitest.config.mjs                                       # Ezra (gate tests, D-008)
```

- `build-agents.mjs` writes `netlify/functions/_generated/agents.public.json`: `[{ name, firstName, description, model, modelId, personality, skills: [..], knowledge: { docs: [{file,title}], examples: [{file,title}] }, canPropose, canReview }]`. It also writes `agents.server.json` (adds `systemPrompt` = agent body + its preloaded skills' `SKILL.md`, capped at 60 KB per agent). `firstName` is parsed from `personality` (`"Iris: …"`). `canPropose` = the agent has `Write`/`Edit` tools. `canReview` = `security-expert` or `qa-engineer` (D-010).
- Endpoints (all `requireSuperAdmin` first, `aal2`, `Cache-Control: no-store`): `GET /api/agents`, `POST /api/agent-chat` (SSE, platform rule 20/60 s; *(G3)* effort capped at `medium` for agents that can propose and `low` otherwise, 4 tool rounds, so a turn fits the 60 s sync limit; background jobs use the agent's own effort, 8 rounds, 14 min deadline), `POST /api/agent-job-start` → `/api/agent-job` (background; *(G3)* triggered with the caller's own bearer token and re-guarded inside, per D-016 item 6, so there is **no** job-signing secret), `GET /api/job-status`, `GET /api/file`, `GET /api/proposals`, `POST /api/proposal-approve` (TOTP, D-006/D-007/D-010/D-017/D-018 checks, platform rule 10/60 s), `POST /api/proposal-reject`.
- `validateProposal` enforces the D-005/D-012/D-018 deny-list **plus the D-019 additions** (`public/dist/**`, `public/js/config.js`, `public/sw-manifest.js`, `supabase/tests/profiles_*.test.sql`, `supabase/tests/roles_*.test.sql`).
- The console guard test table includes **role `admin` + `aal2` → 403** (D-019).
- Netlify rewrites `/agents/*` and `/proposals/*` to `/index.html` (200) in `console/netlify.toml`.

## 9. Local development

| Piece | How |
|---|---|
| Supabase, **option A (default for builders, CI, pgTAP)** | Local stack: `supabase start` (Docker). API `http://127.0.0.1:54321`, Studio `:54323`, mail catcher `:54324`. `supabase db reset` applies `supabase/migrations/*` + `supabase/seed.sql`. `supabase test db` runs `supabase/tests/`. Auth settings live in `supabase/config.toml` (Alma: email confirm on, min password 10, TOTP on, site_url `http://localhost:8888`, redirect URLs for `:8888/auth/callback` and `:8889/auth/callback`, Google via `env()` and off by default) |
| Supabase, **option B (device testing)** | A hosted **dev** project (Free allows 2 projects: dev + prod). The leader applies the migrations by hand (D-013). No seed in hosted projects |
| Customer site | `npm install` → `npm run dev` = build watch + `netlify dev` on `:8888` (static + Functions). Env from `.env` (gitignored; copy `.env.example`) |
| Console | `cd console && npm install && npm run dev` → `:8889`. `ANTHROPIC_API_KEY` / `GITHUB_TOKEN` are optional locally. Without them, chat and approve return 503 and the tests use mocks |
| Test users | `seed.sql` creates demo **customers and cleaners only** (local stack). `admin` / `super_admin` are set by hand with the SQL in the README, even locally (D-016 item 7, D-019). Playwright fixtures set roles through a direct Postgres connection in test setup |

npm scripts (root `package.json`, Nico): `build` (= `node scripts/build-web.mjs && npm run test:netlify`), `build:web`, `dev`, `lint`, `test:unit` (Vitest `tests/unit`), `test:netlify` (lint + unit; the D-008 gate), `test:e2e` (Playwright), `test:db` (`supabase test db`).

## 10. Environment variables

| Name | Project | Scope | Secret | Notes |
|---|---|---|---|---|
| `SUPABASE_URL` | customer, console | Builds + Functions | no | `config.js`, CSP, guard |
| `SUPABASE_PUBLISHABLE_KEY` | customer, console | Builds + Functions | no | `sb_publishable_…` |
| `ANTHROPIC_API_KEY` | console | Functions | **yes** | |
| `GITHUB_TOKEN` | console | Functions | **yes** | D-004 |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | console | Functions | no | |
| `AGENT_DAILY_TOKEN_BUDGET` | console | Functions | no | |
| `NETLIFY_BILLING_CYCLE_DAY` | console | Functions | no | 1–28, D-015 counter reset |
| *(phase 2, not set)* `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `BACKGROUND_CHECK_API_KEY`, `BACKGROUND_CHECK_WEBHOOK_SECRET` | customer | Functions | yes | Each needs its own decision first |

**Never set anywhere:** `SUPABASE_SECRET_KEY` / `sb_secret_…`, the JWT secret, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, *(G3)* `JOB_SIGNING_SECRET` (not used: the background job re-runs the guard on the forwarded token). Feature flags are **not** env vars (`app_flags` table).

## 11. Wave 2 file-ownership map

Rule: **one owner per path.** Design files are read-only in Wave 2. A builder who needs a new string or class lists it in their handoff, and the orchestrator runs Wren or Sable for a short follow-up. Every builder writes only inside their paths.

| Owner | Paths (exclusive) |
|---|---|
| **Wren** (`ux-designer-apple-hig`), read-only in W2 | `public/i18n/en.json`, `public/i18n/es.json`, `console/public/i18n/en.json`, `docs/design/ux-flows.md` |
| **Sable** (`ui-designer-apple-liquid-glass`), read-only in W2 | `public/css/tokens.css`, `public/css/app.css`, `console/public/css/tokens.css`, `console/public/css/console.css`, `docs/design/visual-spec.md`, `docs/design/contrast-check.mjs` |
| **Alma** (`supabase-auth-engineer`) | `supabase/migrations/20261210120000_profiles_roles.sql` · `supabase/tests/profiles_rls.test.sql` · `supabase/config.toml` · `netlify/functions/_lib/auth.mts`, `netlify/functions/_lib/http.mts` · `public/signin.html`, `signup.html`, `reset.html`, `welcome.html`, `auth/callback.html`, `account/security.html`, `admin.html` · `public/js/lib/supabase-client.js`, `session.js`, `guard.js` · `public/js/pages/{signin,signup,reset,welcome,auth-callback,account-security,admin}.js` · `public/js/admin/**` |
| **Rafael** (`supabase-integration-expert`) | `supabase/migrations/20261210120100_marketplace_schema.sql`, `…120300_marketplace_rpc.sql`, `…120400_admin_rpc.sql` · `supabase/seed.sql` · `supabase/tests/marketplace_rls.test.sql`, `booking_rpc.test.sql`, `roles_admin.test.sql` |
| **Marisol** (`payments-engineer`) | `supabase/migrations/20261210120200_money_trust.sql` · `supabase/tests/money_trust.test.sql` · `netlify/functions/checkout.mts`, `membership-subscribe.mts`, `background-check-start.mts` · `public/membership.html`, `public/js/pages/membership.js` |
| **Kai** (`mobile-pwa-expert`), run A: public, customer, PWA | `public/{index,search,cleaner,book,bookings,booking,dashboard,account,how-it-works,resources,offline,404}.html` · `public/js/pages/{home,search,cleaner,book,bookings,booking,dashboard,account,how-it-works,resources,offline,notfound}.js` · `public/js/dashboard/customer.js` · `public/js/lib/{i18n,format,dom,api,app-shell}.js` · `public/sw.js`, `public/manifest.webmanifest`, `public/icons/**`, `public/data/resources.json`, `public/robots.txt` |
| **Kai-B** (`mobile-pwa-expert`, second parallel run): cleaner area | `public/{jobs,job,schedule,earnings,onboarding}.html` · `public/js/pages/{jobs,job,schedule,earnings,onboarding}.js` · `public/js/dashboard/cleaner.js` · `public/js/cleaner/**` |
| **Ezra** (`agent-console-engineer`) | `console/**` **except** Sable's and Wren's console files and Nico's console build files (below) |
| **Nico** (`netlify-engineer`) | `netlify.toml` (build, functions, `ignore` per D-015 unchanged, 200 rewrites from §3, `/sw.js` no-cache) · `console/netlify.toml` · `package.json`, `package-lock.json`, `console/package.json`, `console/package-lock.json` · `scripts/build-web.mjs`, `console/scripts/build-web.mjs` · `eslint.config.mjs` · `.gitignore`, `.env.example`, `console/.env.example` · `README.md` (whole file: run locally, deploy both projects, env vars, leader-only SQL for `admin`/`super_admin`, migration order) |
| **Quinn** (`qa-engineer`) | `tests/**` (unit: i18n key parity EN/ES, `api.js` error map, `format.js`, guard decision table for `requireUser`, static "every function calls `requireUser` first" test; e2e + axe) · `playwright.config.mjs` · `vitest.config.mjs` |
| **Iris** (`software-architect`) | `docs/07-app-spec.md`, `docs/decisions.md`, `docs/03-architecture.md`, `docs/README.md` |

Dependencies (Nico puts these in `package.json`). Root: `@supabase/supabase-js`. Dev: `esbuild`, `vitest`, `eslint`, `@eslint/js`, `globals`, `@netlify/functions`, `@playwright/test`, `@axe-core/playwright`. Console: `@supabase/supabase-js`, `@anthropic-ai/sdk`, `@netlify/functions`, `@netlify/blobs`, `yaml`. Console dev: `esbuild`, `vitest`. Node 22.

### Tasks (Wave 2 runs in parallel, then the gate)

| id | task | owner | depends on | parallel group | acceptance criteria |
|---|---|---|---|---|---|
| B1 | profiles + roles migration, helpers, `choose_account_type`, `config.toml` | Alma | — | W2 | `supabase db reset` is clean. P1–P10 pass (P8 expects `customer`). New cases: choose once only; cannot choose `admin`/`super_admin`; `is_admin()` false for aal1 admin and for super_admin |
| B2 | Customer guard `_lib/auth.mts` + `http.mts` | Alma | — | W2 | Quinn's decision-table tests pass, including super_admin → 403 and a foreign Origin → 403 |
| B3 | Auth + welcome + MFA pages, session/guard libs | Alma | B1 contract | W2 | Flows in ux-flows §7 work on the local stack. Closed sign-up state when `signup_open=false`. No waitlist form |
| B4 | Admin page + views | Alma | B7 contract | W2 | `/admin` works only for admin + aal2. No role, price or background-check control in the DOM. Lists reflow at 320 px |
| B5 | Marketplace schema + RLS + reference data + seed | Rafael | B1 (helpers) | W2 | RLS on every table. `marketplace_rls.test.sql`: anon reads only public cleaners. The cleaner can't read the address before accept. No client write to `bookings` |
| B6 | Booking RPCs, search, availability, reviews, expiry cron | Rafael | B5, B8 | W2 | `booking_rpc.test.sql` covers every matrix edge, `price_changed`, double-book → `slot_unavailable`, expiry, review once |
| B7 | Admin RPCs + audit | Rafael | B5 | W2 | `roles_admin.test.sql`: customer, cleaner, aal1 admin and super_admin denied; admin aal2 allowed; each write audited |
| B8 | Fees, settings, memberships, background-check tables + `quote_booking` / `preview_cleaner_payout` | Marisol | B5 | W2 | `money_trust.test.sql`: the $160 example, half-up rounding, Plus waiver, Pro Boost 12%, the invariant, no client/admin writes |
| B9 | 3 stub Functions + membership page | Marisol | B2 contract | W2 | Each returns 501 with its code after the guard. Unauthenticated → 401. No success path exists |
| B10 | Public + customer pages, shared libs, PWA files | Kai | contracts §7 | W2 | ux-flows §4/§9 acceptance. sw never caches `/api/*`, Supabase or `/auth/callback`. JS < 150 KB gzip |
| B11 | Cleaner area pages | Kai-B | B10 libs (contract) | W2 | ux-flows §5. No address in DOM/response before accept |
| B12 | Console (UI, functions, build-agents, tests) | Ezra | — | W2 | [05](05-testing-accessibility.md) §1 guard table + admin-aal2 row. D-019 deny-list cases. Knowledge listing shown |
| B13 | Netlify config, build scripts, package files, README | Nico | — | W2 | `npm run build` passes on a clean clone. Generated `_headers` CSP holds the env Supabase origin. D-015 ignore tests unchanged |
| B14 | Unit + e2e + axe suites | Quinn | contracts | W2 | Run green against the W2 output. i18n parity. Every RPC error code maps to an existing key |
| G1 | Security review (migrations, D-018 flagged SQL, guards, admin aal2, cron, CSP, env) | Vera | W2 | Gate | Recorded PASS with an explicit role-SQL verdict |
| G2 | QA gate (`test:netlify`, `test:db`, e2e iPhone/Pixel, axe) | Quinn | W2 | Gate | All green |
| G3 | Architecture review (`code-review`) | Iris | W2 | Gate | Zero blockers |
| R1 | Release: apply migrations 0000→0400 (leader) → set `admin` by SQL → console deploy → customer deploy → credit report | leader + Nico | G1–G3 | Release | Exactly 2 production deploys |

**Contract-first parallelism:** B3/B4/B10/B11 code against §5 and §7 signatures and don't wait for the SQL. Migration order is fixed by timestamp (0000 Alma → 0100 Rafael → 0200 Marisol → 0300/0400 Rafael), so Rafael's 0300 may call Marisol's `private.compute_fees` by its §5 signature.

## 12. Risks

| Risk | Mitigation |
|---|---|
| Kai's load (about 20 pages) | Split into Kai and Kai-B on disjoint folders (§11) |
| Missing i18n keys or classes found mid-wave | Builders list them in their handoff, and one short Wren/Sable follow-up runs before the gate. Quinn's parity test catches gaps |
| `zip_codes` seed accuracy | Main-city ZIPs only, with the source cited. Unknown ZIP → `area_not_served` (honest). Extend by migration |
| `pg_cron` not enabled on the project | The leader enables the extension in the dashboard before applying 0300. Lazy expiry in the RPCs still works without it |
| An admin token stolen on the customer origin (F7) | aal2 + read-mostly RPCs + audit. Admins can't touch roles or money. The console rejects `admin` |
| *(G3)* D-016 item 8 (6-digit email codes via `verifyOtp` for confirm and reset) is **not built**: confirm and reset use the PKCE link only, so on the installed iOS PWA the link opens in Safari | Accepted **for this build only**, because public sign-up stays closed (D-017, D-019) and pilot accounts are created by the leader. **Gate before `signup_open = true`:** Alma builds the code entry on `/signup` (confirm) and `/reset`, with tests. Tracked as an open item in the G3 report |
