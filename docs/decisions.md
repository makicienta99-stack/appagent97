# CleanConnect — Decision Log

Decisions made by the project leader. Each entry records what we chose, the reasoning, and what follows from it. Agents must follow these decisions. To change one, add a new entry that supersedes it; don't edit the old entry.

---

## D-001 — Architecture: static PWA on Netlify, Functions only, no other servers

- **Date:** 2026-12-08
- **Decision:** CleanConnect is a PWA on Netlify: a static front end, plus Netlify Functions for the Claude and GitHub calls (and later Stripe). There are no other servers. Data and auth live in Supabase, and RLS is on for every table.
- **Consequences:** See [03-architecture.md](03-architecture.md). Any proposal that adds a server, container or VM is out of scope unless a new decision supersedes this one.

## D-002 — Approved agent changes are committed straight to `main`

- **Date:** 2026-12-08
- **Decision:** When the leader clicks **Approve** in the Agent Console, the change is committed directly to `main` as one atomic commit (Git Data API: tree → commit → non-force ref update). That push triggers the production deploy. We are **not** using `agent/<id>` branches with Deploy Previews for now.
- **Why:** It is the simplest flow with the fewest moving parts, and the leader is the only approver.
- **Consequences / guardrails that become more important:**
  - The diff review in the console *is* the release gate. The console must show every file in full diff, and Approve asks for confirmation.
  - The server re-validates the path allow-list and size limits at approval time, and loads the proposal from Blobs rather than from the request body ([04-agent-console.md](04-agent-console.md) §4–5).
  - The ref update is **non-force**. If `main` moved after the diff was shown, the approval fails and the proposal must be refreshed and reviewed again.
  - **Rollback:** use Netlify's instant rollback to a previous deploy (no rebuild needed), then revert the commit in Git.
  - `security-expert` and `qa-engineer` review a proposal before it is presented for approval ([CLAUDE.md](../CLAUDE.md)).
- **Revisit when:** more than one person can approve, or production has paying customers. At that point, switch to branch + Deploy Preview + merge.

## D-003 — Stay on the Netlify Free plan for now

- **Date:** 2026-12-08
- **Decision:** Use Netlify's credit-based **Free** plan until traffic or deploy frequency requires an upgrade.
- **Free plan facts (from Netlify docs, December 2026):**
  - **300 credits per month, hard limit**, with no auto-recharge. If credits run out, nothing more is used until the next month.
  - **Production deploy = 15 credits.** Deploy Previews and branch deploys cost 0 credits.
  - Web requests cost 2 credits per 10,000; bandwidth costs 20 credits per GB; function compute is metered in GB-hours.
  - Background functions (15-minute limit) and Netlify Blobs **are available** on Free.
  - **Rate limiting:** code-based rules are available on Free, but only **2 rules per project**, aggregated per domain + IP, with a window of at most 180 s.
- **Consequences:**
  - **Every approved commit to `main` costs 15 credits** (D-002). Even with no traffic, that caps us at about **20 production deploys per month**. Agents must **batch related changes into one proposal**, and the leader should approve in batches.
  - Use a Netlify `ignore` build command so commits that touch only `docs/` (or other non-site files) don't trigger a production build. `netlify-engineer` owns this. Check in the Netlify usage dashboard that skipped builds aren't billed.
  - The 2 platform rate-limit rules go to **`/api/console-login`** and **`/api/agent-chat`**. Every other endpoint is limited by a counter in Netlify Blobs (per IP hash and per session) inside the function.
  - Keep images small and let the service worker cache the app shell, so bandwidth credits last.
  - `netlify-engineer` reports the credit balance as part of every release.
- **Revisit when:** monthly usage passes about 70% of the credits, or we need more than 2 rate-limit rules, more deploys, or team seats. The next step is Personal ($9/mo, 1,000 credits) or Pro.

## D-004 — GitHub access via a fine-grained personal access token

- **Date:** 2026-12-08
- **Decision:** The Agent Console commits to GitHub with a **fine-grained personal access token** (not a GitHub App and not a classic token).
- **Token settings:**
  - Repository access: **Only select repositories → this repository only**
  - Permissions: **Contents: Read and write**; Metadata: Read (granted automatically)
  - **No** Workflows, Administration, Secrets, Actions, Pull requests or Issues permissions
  - Expiration: **90 days**, with a calendar reminder to rotate
- **Storage:** the `GITHUB_TOKEN` Netlify environment variable, scoped to Functions only. It is never logged, never returned to the browser, and never committed.
- **Consequences:** Commits are attributed to the token owner's account. The commit message carries an `Approved-by:` trailer and the agent name. Without the Workflows permission, the token cannot change `.github/workflows/*`, which GitHub requires that permission for. That is a second layer behind the path allow-list.
- **Revisit when:** more people or repositories are involved. A GitHub App gives short-lived installation tokens and a bot identity.

## D-005 — Agents may not change the files that protect the approval process

- **Date:** 2026-12-08
- **Decision:** Agent proposals can never modify the Agent Console, the service worker, approval or security code, or any other file that could weaken the approval process. Only the leader changes these, through their own Git commits.
- **Added to the deny-list** (deny always wins, checked in `validateProposal` and again at approval):
  - `public/console.html`, `public/js/console*.js`, `public/css/console*.css`: the console UI, which could otherwise call Approve itself
  - `public/sw.js`: one bad service worker would serve stale or malicious content to every installed phone
  - `public/_headers`, `public/_redirects`: they could weaken the CSP or reroute `/api/*`
  - These stay denied: `netlify/functions/**` (auth, allow-list, approve, GitHub writer), `netlify.toml`, `scripts/**`, `package.json` and lockfiles, `.github/**`, `.claude/**`, `.env*` and dotfiles ([04-agent-console.md](04-agent-console.md) §5)
- **Consequences:** `supabase/migrations/**` stays allowed, but the security-expert must check every migration for RLS, grant and `security definer` changes before it is shown for approval. If a proposal touches a denied path, the whole proposal is rejected, not partly applied. When a new file can affect approval or security, add it to this list in a new decision.

## D-006 — One Approve can combine several proposals into one commit and one deploy

- **Date:** 2026-12-08
- **Decision:** The leader can select several pending proposals and approve them together. They are committed to `main` as **one atomic commit** (one tree with every file, non-force ref update), which means **one production deploy**. This refines D-002 and does not replace it.
- **Rules:**
  - At approval, the server reloads **each** proposal from Blobs and re-validates it: allow-list and deny-list (D-005), size limits, secret patterns, and that it still applies to the current `main`. If any proposal fails, nothing is committed.
  - If two proposals change the same file, the batch is refused until they are merged into one reviewed proposal.
  - **Approve stays disabled** until the security-expert and qa-engineer have both recorded PASS for every proposal in the batch. The server checks this too, so it doesn't depend on the button state.
  - The commit message lists every proposal id and agent, plus the `Approved-by:` trailer.

## D-007 — Monthly production deploy limit: warn at 14, stop at 20

- **Date:** 2026-12-08
- **Decision:** `proposal-approve` keeps a monthly count of production deploys in Netlify Blobs, resetting at the start of each billing month. The console shows "deploys N/20".
  - **From 14:** a soft warning on every Approve, which the leader must acknowledge.
  - **At 20:** a hard stop. Approve is refused unless the leader gives a separate manual authorization (a re-entered console password plus a typed confirmation), which is recorded in the audit log.
- **Why:** 300 credits ÷ 15 per deploy = 20 deploys (D-003). The six deploys between the warning and the stop are a reserve for hotfixes.
- **Consequences:**
  - On the Free plan, the 20th deploy uses up the month's credits. Going past it really means buying more credits or upgrading. The override exists for that case. It does not get around the plan limit.
  - Commits made outside the console (the leader's own pushes, agent-builder changes under `.claude/agents/`) also cost credits. `netlify-engineer` reconciles the counter with the Netlify usage dashboard every release.
  - Batch approved changes (D-006) and keep the `ignore` build command up to date so non-site commits cost 0.

## D-008 — Tests run in the Netlify build; GitHub Actions CI is added by hand

- **Date:** 2026-12-08
- **Decision:**
  - The **Netlify build runs the required tests** (lint, unit tests, function tests with mocked Claude and GitHub) before it publishes. If any test fails, the build fails and the current production deploy stays live. **This is the release gate.**
  - **GitHub Actions** also runs the test suite on every push to `main`, including Playwright mobile, axe and pgTAP, which are too heavy for the Netlify build. The leader commits `.github/workflows/*` by hand.
  - The Agent Console token **does not get the Workflows permission** (D-004 still holds), and `.github/**` stays on the deny-list (D-005).
- **Consequences:** Under D-002, a CI run on `main` starts at the same time as the deploy, so it reports problems but can't block that deploy. A CI failure means rollback (Netlify instant rollback) and a fix in the next batch. This replaces the "on PRs / against Deploy Preview" wording in [05-testing-accessibility.md](05-testing-accessibility.md).
- **Open:** `netlify-engineer` must confirm whether a failed production build still costs 15 credits.

## D-009 — Supabase Free plan during development

- **Date:** 2026-12-08
- **Decision:** Use the Supabase Free plan while CleanConnect is in development.
- **Consequences:** Free projects pause after about a week without activity, and Free has no daily backups or point-in-time recovery. That is acceptable during development.
- **Revisit when:** before the production launch, if CleanConnect needs to stay available all the time. Decide then whether to move to Supabase Pro.

## D-010 — Review verdicts, test files and batch size

- **Date:** 2026-12-08
- **Decision:**
  1. **Review verdicts are written only by the server.** `agent-chat` gives a `record_review` tool (`{proposalId, verdict: "PASS" | "FAIL", notes}`) to `security-expert` and `qa-engineer` only. It saves the verdict on the proposal in Blobs, and the browser can never set one. Approve (D-006) checks these stored verdicts.
  2. **Agents may propose pgTAP tests** under `supabase/tests/**`, so every migration can come with its tests (CLAUDE.md rule). It carries the same risk as the existing `tests/**` entry.
  3. **A batch is capped at 20 files** in total across all its proposals. `proposal-approve` refuses a larger batch before it does any work, so the commit stays within the function's 60 s limit.
- **Consequences:** A QA PASS given in the console is a diff review only, because the agent can't run tests there. The real test gates are the Netlify build and CI (D-008).

## D-011 — Password required at every Approve

- **Date:** 2026-12-09
- **Decision:** Every Approve, including a single proposal and the D-007 override, requires the leader to re-enter the console password, **even with an active session**. `proposal-approve` checks it against `CONSOLE_PASSWORD_HASH` on the server before any other work.
- **Why:** a stolen session cookie, or any script running in the leader's browser, must not be enough to push code to production (security review R5).
- **Consequences:** Wrong passwords at Approve count toward the same lockout as `console-login`. The password is sent only in the POST body over HTTPS, never stored in the browser, and never logged. The D-007 override additionally needs the typed confirmation.

## D-012 — The Agent Console is a separate Netlify project on its own web address

- **Date:** 2026-12-09
- **Decision:** The leader decided that the Agent Console gets its own web address, isolated from the customer app, with its own authentication and security controls. Architecture (software-architect):
  - **Two Netlify projects, one repository, one `main`.** The **customer site** builds from the repository root (`public/`, `netlify/functions/`, `netlify.toml`, root `package.json`) and contains **no console page, console function or console secret**. The **console site** is a second Netlify project in the same Netlify team with **base directory `console/`**: its own `console/netlify.toml`, `console/public/`, `console/netlify/functions/`, `console/package.json`, `console/tests/`, environment variables, Blobs stores and rate-limit rules.
  - **Address:** the console is served from its own `<name>.netlify.app` hostname, **not** from a subdomain of the customer domain. `netlify.app` is on the Public Suffix List, so the two sites are different origins **and different sites**: the browser never sends the console's `SameSite=Strict` cookie on any request a customer page starts. The hostname is never written in a repo file (D-014). Functions read their own origin from `context.site.url`.
  - **Session cookie:** `__Host-cc_console` (`Secure; HttpOnly; SameSite=Strict; Path=/`, no `Domain`), so it is bound to the console host only.
  - **Rejected:** (b) a subdomain alias on the same project, because the same deploy would serve the agent-writable `public/**` on the console host and the console functions and secrets on the customer host, so nothing is isolated. Also rejected for now: a `console.<customer-domain>` subdomain on the second project. It works, but it is *same-site* with the customer app, so `SameSite=Strict` no longer helps and only the Origin and custom-header checks remain. Using one later needs a new decision.
- **Why:** security review F7. The console shared an origin with agent-writable `public/**` JavaScript, so any agent-written script running while the leader was logged in could call `/api/*` with the leader's cookie. A separate project on a separate site removes that path in the browser and the platform, not only in our code. A second Netlify project is still static files plus Functions (D-001), so there is no new server, provider or paid service.
- **Consequences:**
  - **Deny-list additions (D-005 still applies; deny always wins):** `console/**`, the whole console project (UI, functions, `console/netlify.toml`, `console/package.json` and lockfile, build scripts, tests). The D-005 entries `public/console.html`, `public/js/console*.js` and `public/css/console*.css` stay denied, so nobody can rebuild a console look-alike on the customer site. Every agent-writable path is outside `console/` and `.claude/`, so **an approved proposal can never trigger a console build or change console code**.
  - **Secrets:** `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` exist **only on the console project**. They are set at project level (never as team-shared variables), for the Production context, with Functions scope and "Contains secret values" ticked (D-014). The customer project holds only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, plus the Stripe keys in phase 2.
  - **Rate limits:** each project has its own 2 rules (D-003 says "per project"). The console project uses them on `console-login` and `agent-chat`. The customer project's 2 rules are unassigned (a candidate is Stripe checkout in phase 2).
  - **Credits:** both projects draw from the same 300 monthly credits, which are assumed to be per team (to confirm). Each project therefore has its own `ignore` command, so that one push to `main` doesn't build both and cost 30 credits:
    - customer (`netlify.toml`): `git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- public/ netlify/ scripts/ netlify.toml package.json package-lock.json`
    - console (`console/netlify.toml`, runs in `console/`): `git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- . ../.claude/agents/`
    - The two lists share no path, so every commit deploys at most one project unless it touches both trees. An Approve deploys only the customer site. Leader commits under `console/` and `agent-builder` changes under `.claude/agents/` deploy only the console. The D-007 count and the `netlify-engineer` reconciliation cover **both** projects.
  - **Blobs are per project**, so proposals, verdicts, the deploy counter, rate counters and the audit log live on the console project, out of reach of customer-site code.
  - **Console site settings:** strict CSP (`connect-src 'self'`), `frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin`, `Cache-Control: no-store` on every function response, no service worker and no manifest (not installable). Deploy Previews and branch deploys are off for this project.
  - The checks inside the console stay as a second layer: the `Origin` check, the `X-CC-CSRF` header and the D-011 password at every Approve.
- **Open items (`netlify-engineer`):** confirm that the 300 credits are per team and shared by both projects; confirm that Free allows a second project with its own 2 rate-limit rules; confirm that base directory `console/` installs `console/package.json` and that `console/scripts/build-agents.mjs` can read `../.claude/agents/`; check what the `ignore` command does on a project's first build (trigger it by hand if it is skipped) and that skipped builds cost 0; verify Netlify's statement that failed production deploys use no credits, which closes the D-008 open item.

## D-013 — Database migrations are applied manually by the leader

- **Date:** 2026-12-09
- **Decision:** Agents may prepare migration files under `supabase/migrations/**` (and pgTAP tests, D-010) and explain the change, but **nothing applies a migration to the production Supabase database except the leader, by hand** (for example `supabase db push`), after reviewing it.
- **Consequences:**
  - No Netlify Function, build step, CI workflow or agent tool holds Supabase credentials that can change the schema. No Supabase access token or database password goes into Netlify or GitHub Actions.
  - A migration commit does not deploy (`supabase/` is in the `ignore` paths). Order: commit the migration → pgTAP passes → the leader applies it → then approve the UI that depends on it.
  - Agents with the Supabase MCP in development sessions do not run `apply_migration` or schema-changing SQL on production without the leader's explicit go-ahead in that session.

## D-014 — The GitHub repository stays public

- **Date:** 2026-12-09
- **Decision:** `makicienta99-stack/appagent97` stays public.
- **Consequences (required because it is public):**
  - Everything in the repo, including docs and agent prompts, is visible to anyone. No secrets, internal hostnames or personal data in any file.
  - Netlify: secrets are set for the **Production context only**, with Functions scope and "Contains secret values" ticked. Deploy Previews for fork pull requests are off or need approval, and branch deploys are off (D-002 doesn't use them).
  - GitHub: a ruleset on `main` blocks force pushes and deletion; secret scanning and push protection stay on; Dependabot security updates on. CI workflows use `permissions: contents: read`, hold no secrets, and never use `pull_request_target`.
- **Revisit when:** production has paying customers, or a file must hold something that cannot be public.

## D-015 — Guarded `ignore` commands; the deploy counter counts successful production deploys only

- **Date:** 2026-12-09
- **Decision:** The leader approved `netlify-engineer`'s fix. It **supersedes the two `ignore` command lines in D-012** (customer and console). Every other part of D-012 still applies. Both projects use a guarded command that builds whenever there is no earlier build to compare with:
  - customer (`netlify.toml`, runs at the repository root):
    ```sh
    [ -n "$CACHED_COMMIT_REF" ] && [ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ] && git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- public/ netlify/ scripts/ netlify.toml package.json package-lock.json
    ```
  - console (`console/netlify.toml`, runs in `console/`):
    ```sh
    [ -n "$CACHED_COMMIT_REF" ] && [ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ] && git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- . ../.claude/agents/
    ```
  - The path lists are unchanged from D-012 and still share no path. In `netlify.toml`, write each command as a TOML literal string in single quotes (`ignore = '…'`), so the double quotes need no escaping.
- **Why:** Netlify skips the build when the `ignore` command exits 0. On a project's first build, `$CACHED_COMMIT_REF` is empty. The unquoted variable then drops out, so `git diff` compares the working tree with the commit, finds no change in a clean clone, exits 0, and the build is **skipped**. A new project might never deploy. The same happens when `$CACHED_COMMIT_REF` equals `$COMMIT_REF` (for example, a redeploy of the same commit). With the guard, either case makes the command exit 1, so the project builds.
- **Tested** (scratch repository, `sh` and `bash`, commands parsed from the TOML literal strings, by `software-architect`. `netlify-engineer`'s separate test of the first-build, equal-ref, `public/` and `docs/`-only cases gave the same results):

  | Case | Customer | Console |
  |---|---|---|
  | `$CACHED_COMMIT_REF` unset (first build) | builds | builds |
  | equal refs | builds | builds |
  | `public/` change | builds | skips |
  | `console/` change | skips | builds |
  | `.claude/agents/` change | skips | builds |
  | `docs/`-only change | skips | skips |
  | cached ref missing from the clone (`git diff` exits 128) | builds | builds |

  The old, unguarded commands **skipped** both the unset and the equal-ref cases on both projects.
- **Deploy counter (refines D-007):** the D-007 count includes **only successful production deploys**. Failed builds and rollbacks don't count. The monthly reset follows the **Netlify billing cycle start**, not the calendar month.
- **D-008 open item (failed builds cost credits?):** **provisionally answered: failed builds and rollbacks cost 0 credits; verify on the official page.** Source: a search summary of Netlify's "How credits work" page (see Sources). Nobody has read the page itself yet. Until someone does, treat this as an assumption.
- **Consequences:**
  - A brand-new or reconnected project, a manual "Trigger deploy" and a redeploy of the same commit now build, and each costs 15 credits. That is intended: every one of them is a deliberate action.
  - If the cached commit is missing from the clone, `git diff` fails and the project builds. Failing safe costs one deploy and never leaves the site stale.
  - `proposal-approve` still increments the counter after the ref update, before the build result is known. That can overcount a failed build, which errs on the safe side. During reconciliation each release, `netlify-engineer` sets the counter to the number of successful production deploys shown in the Netlify dashboard for the current billing cycle.
  - The shared path constant in `console/netlify/functions/_lib/deploys.ts` (see [04-agent-console.md](04-agent-console.md)) still holds only the customer path list. Its test compares that list with the path list in the customer `ignore` command.
- **Open items:**
  - **Leader:** confirm the billing cycle start date in the Netlify billing UI. The counter's reset date is set from it.
  - **`netlify-engineer`:** read Netlify's official "How credits work" page to confirm that failed production deploys and rollbacks use 0 credits, then close the D-008 item. Also confirm that skipped builds cost 0 (still open from D-012).

## D-016 — Supabase Auth for everyone; the `super_admin` role replaces the console password

- **Date:** 2026-12-09
- **Status:** The leader decided the login model (request of 2026-12-09): Supabase Auth with email + password and Google, a `profiles` table with a `role` column, `super_admin`-only access to the Agent Console, a token and role check in every Netlify Function, and only the project URL and publishable key. The architecture below is by `software-architect`. Items marked **[awaiting leader confirmation]** change something the leader decided earlier and do not apply until the leader confirms them.
- **What this supersedes or refines.** The old entries stay as written. These parts of them no longer apply:
  - **D-011:** "re-enter the console password at every Approve" is replaced by "enter a fresh authenticator (TOTP) code at every Approve" (item 5). The intent stays: a stolen session alone must not be enough to push to production. **[awaiting leader confirmation]**
  - **D-007:** the hard-stop override's "re-entered console password" becomes a TOTP code. The typed confirmation stays. **[awaiting leader confirmation]**
  - **D-012:** these parts are replaced: the session-cookie bullet (`__Host-cc_console`); `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` in the secrets bullet; `console-login` in the rate-limit bullet; and the `X-CC-CSRF` header and password in the "second layer" bullet. Everything else in D-012 still applies: the separate project and origin, the deny-list, per-project Blobs, headers, no service worker. The console CSP gains the Supabase origin in `connect-src` (item 6).
  - **D-003:** the platform rate-limit rule reserved for `/api/console-login` goes to `/api/proposal-approve`, because `console-login` no longer exists (item 6).
  - **Docs only, no earlier decision:** [03-architecture.md](03-architecture.md) listed email OTP / magic link as the sign-in method. Email + password and Google now replace it. Emailed 6-digit codes are still used to confirm an email and reset a password.
  - The console password gate was designed but **never built** (there is no `console/` tree yet). So there is no live session to migrate: the console is built with Supabase Auth from the start.
- **Decision:**
  1. **Sign-in methods (customer site and console):**
     - Email + password: `signUp`, `signInWithPassword`, `signOut`, and `resetPasswordForEmail` followed by `updateUser({ password })`.
     - Google: `signInWithOAuth({ provider: 'google' })` with `flowType: 'pkce'`.
     - The browser holds only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. **No project, Function, build step or CI job ever holds `SUPABASE_SECRET_KEY`.**
  2. **`profiles` table** (`supabase/migrations/`, applied by the leader by hand, D-013):
     - One row per `auth.users` row, `role user_role not null default 'user'`, with the enum `user_role` = (`user`, `super_admin`). The `pro` value is added later by the pro-onboarding migration, which needs its own server-side path because clients can never set `role`.
     - The row is created by an `after insert on auth.users` trigger that calls a `security definer` function in a non-exposed schema with `set search_path = ''`. It inserts the id only, so the role is always the default. It **never reads `raw_user_meta_data`**, because that is user-controlled through `signUp`.
     - Privileges: `revoke all on profiles from anon, authenticated`, then `grant select` plus `grant update (full_name, phone, preferred_language)` to `authenticated`. There is no insert, delete or `role` update grant.
     - RLS: a user reads and updates only their own row.
     - `super_admin` grants **no database privileges**: no RLS policy reads `role`. Only console Functions read it.
  3. **Every Netlify Function authenticates every request (deny by default).** Each function calls the shared guard (`_lib/auth.ts`) on its first line. The guard returns `401` or `403` with a generic body on any failure, and fails closed (`503`) if Supabase can't be reached. Steps:
     1. Read `Authorization: Bearer <access token>`. No cookie is used.
     2. `auth.getClaims(token)`: verifies the signature and expiry locally against the project's public JWKS. This needs **asymmetric JWT signing keys** (ES256). With the legacy shared secret, supabase-js falls back to a network `getUser` call, and we never hold that secret.
     3. `auth.getUser(token)`: the Auth server confirms that the user exists, isn't banned and hasn't signed out that session. A locally verified JWT stays valid until it expires (default 1 h), so this step is what makes logout and revocation take effect at once.
     4. `select role from profiles where id = sub`, using a supabase-js client created with the publishable key and the **caller's own token**, so RLS applies. A missing row means `403`.
     5. Console functions require `role = 'super_admin'` **and** `aal = 'aal2'` (item 5). Customer functions (phase 2) require a signed-in user and rely on RLS for ownership. The only planned exception is the Stripe webhook, which is authenticated by its signature. **[awaiting leader confirmation]**

     Steps 3 and 4 run in parallel. That is about 2 network round trips per request, well inside the 60 s limit, and it costs no Netlify credits beyond the invocation itself.
  4. **Roles are never cached in claims.** The role is read from the table on every request, so a role change applies on the next request. There is no custom access-token hook. If one is ever added for the UI, Functions must still read the table, because a JWT claim stays stale until the token expires.
  5. **Step-up (keeps D-011's intent):**
     - `super_admin` must enrol a TOTP authenticator, which Supabase MFA supports on Free. Console functions refuse `aal1` tokens.
     - The **Approve** request carries a 6-digit TOTP code. Before any other work, `proposal-approve` verifies it with Supabase Auth (MFA challenge + verify for the caller's verified factor), using the caller's own token and the publishable key, and discards the session that comes back.
     - Wrong codes count toward a per-user lockout in Blobs: 5 failures lock Approve for 15 minutes, as D-011 had for the password. The D-007 override needs a code plus the typed confirmation. **[awaiting leader confirmation]**
     - Why TOTP and not the alternatives:
       - A password re-entry doesn't exist for Google users.
       - `reauthenticate()` only issues a nonce for `updateUser` password changes. Our Function can't verify that nonce, and it is sent by email, so an email compromise would be a bypass.
       - TOTP works the same for both sign-in methods, and the server can verify it.
     - **Fallback** if the spike (build plan T1) shows that a server-side verify with a bearer token isn't workable: the console calls `mfa.challengeAndVerify` just before Approve, and `proposal-approve` requires a `totp` entry in the token's `amr` claim no older than 120 s.
  6. **Console (D-012 stays: separate project, separate origin):**
     - The session is per origin, so the console has its own sign-in. Its supabase-js client keeps the session in `sessionStorage`, so closing the tab drops it. The console offers sign-in (password or Google), TOTP enrol/verify and sign-out, and **no sign-up and no password reset**.
     - The console's static shell holds no data. The agent list (`agents.json`) moves from `console/public/` into the `agents` Function bundle and is served only after the guard.
     - **CSRF:** there is no ambient credential. Browsers never attach an `Authorization` header by themselves. A cross-origin request that sets one triggers a CORS preflight, and console Functions send no `Access-Control-Allow-*` headers, so the preflight fails. The `X-CC-CSRF` header is therefore dropped as redundant. The `Origin` check stays on state-changing calls as a cheap second layer.
     - **Trade-off:** the main remaining browser risk is **XSS reading the token** from storage. Controls: the strict console CSP (`script-src 'self'`, no third-party scripts), console code is leader-only, `aal2` is required, and a TOTP code is required at Approve.
     - **The token isn't bound to an origin.** A Supabase access token is valid project-wide, so a token stolen on the customer site (where agent-written JavaScript runs, security finding F7) could be replayed against console Functions. `aal2` on every console function closes this path, because the customer site never steps up to `aal2`. Recommendation: the leader uses a **dedicated `super_admin` account only on the console**, and a normal account on the customer site. **[awaiting leader confirmation]**
     - Rate limits: the console's 2 platform rules go to `agent-chat` (20/60 s) and `proposal-approve` (10/60 s). Other endpoints use Blobs counters keyed by user id and IP hash. Password guessing is limited by Supabase Auth's own per-IP limits, because sign-in goes browser → Supabase.
     - Audit log: identity is the Supabase user id (`sub`) plus `session_id`. Never an email address or a token.
     - The background `agent-job` receives the caller's bearer token and runs the same guard. The internal HMAC (which needed `SESSION_SECRET`) is dropped. A Netlify retry after the token has expired fails closed, and the job is marked "sign in again".
  7. **The first `super_admin` is created only by the leader, by hand**:
     - The leader signs up normally, confirms the email, then runs `update public.profiles set role = 'super_admin' where id = (select id from auth.users where email = '<leader email>');` in the Supabase SQL editor.
     - This never happens through a migration, seed, Function, API, agent tool or repo file (D-013, D-014).
     - Demotion: the same update to `'user'`. The next console request is refused. Optionally also run `delete from auth.sessions where user_id = …` to sign that account out everywhere.
     - A lost authenticator: enrol two TOTP factors (for example a phone app and a password manager). As a last resort, the leader removes the factor by hand in the dashboard.
  8. **Registration:** open self-sign-up on the customer site for role `user`.
     - **Email confirmation is on.** The confirm and reset emails also carry a 6-digit code (`verifyOtp`), so users of the installed iOS PWA stay in the app.
     - Password policy: minimum 10 characters. Turn on "Secure password change" (that is where `reauthenticate()` belongs).
     - Google: the Google client ID and secret are entered **only in the Supabase dashboard**.
     - Redirect URLs: the Site URL is the customer origin. Two exact redirect URLs, the customer and console `/auth/callback`, with no wildcards. They are set in the Supabase dashboard, never in the repo (D-014).
- **Why:** one identity system for customers and the leader, authorization in the database (RLS + column grants), and no secret key anywhere. The console loses its custom password and cookie code, the session secret and the CSRF token, while keeping origin isolation and a step-up at Approve. Everything is still static files + Functions + Supabase (D-001).
- **Consequences:**
  - **Env vars:**
    - The console project **adds** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Builds scope for `config.js`, Functions scope for the guard; not secret) and **never gets** `CONSOLE_PASSWORD_HASH` or `SESSION_SECRET`.
    - The customer project adds Functions scope to the same two variables when its first Function ships (phase 2).
    - There is no `SUPABASE_SECRET_KEY` and no JWKS variable anywhere.
  - **Auth traffic goes browser → Supabase directly,** so sign-ups and logins cost no Netlify Function calls or credits. The cost of abuse lands on Supabase (Free: 50,000 MAU) and the email sender:
    - Supabase's built-in email is meant for testing and is tightly rate-limited (to verify: it may only deliver to project team addresses). **Custom SMTP** is needed before real users can register. That is a new provider and needs a leader decision.
    - CAPTCHA (Cloudflare Turnstile or hCaptcha, both supported by Supabase Auth) stays **off** until abuse appears. Turning it on adds a third-party script (a CSP change in leader-only files), and it must not be a puzzle (WCAG 3.3.8).
  - Features that need the secret key (deleting a user, admin password resets) are done by the leader in the Supabase dashboard. A self-service "delete my account" feature needs its own decision later.
  - Session time-box, inactivity timeout and leaked-password protection are Supabase **Pro** features (to verify). Review them at the D-009 Pro reassessment. Until then the console runs a client-side 15-minute idle sign-out (best-effort) on top of the per-request `getUser` check.
  - **Deny-list:** unchanged (D-005, D-012). Customer auth JavaScript stays in agent-writable `public/**`. On one origin every script can read the form and the session, so deny-listing one file would add no protection. The controls are the security + QA review, RLS, and `aal2` on the console.
  - **Deploys:** the feature ships in **2 production deploys (30 credits)**: one customer deploy (`public/**` auth pages) and one console deploy (`console/**`, a leader commit). Migrations, pgTAP and docs cost 0. See [06-build-plan.md](06-build-plan.md).
- **Open items:**
  - **Leader, decisions:** confirm the four items marked **[awaiting leader confirmation]**: TOTP at Approve instead of the password; TOTP + typed phrase for the D-007 override; the dedicated console-only `super_admin` account; the Stripe webhook exception (phase 2). Choose a custom SMTP provider before sign-up opens to the public.
  - **Leader, dashboard (by hand):**
    - Make sure the project uses asymmetric JWT signing keys (ES256), or migrate to them.
    - Create the Google OAuth client and consent screen, with redirect URI = the Supabase `/auth/v1/callback`.
    - Set the Site URL and the two redirect URLs.
    - Email confirmation on, minimum password length 10, "Secure password change" on, TOTP MFA on.
    - Then create `super_admin` by SQL and enrol 2 TOTP factors.
  - **`supabase-auth-engineer` (spike T1):** confirm server-side TOTP verify with a bearer token, `getClaims` with ES256, and the `aal`/`amr` claims on a local stack. Confirm which features are Free vs Pro.
  - **`security-expert`:** give the token-replay path above a finding number. Check how automatic identity linking handles an unconfirmed email/password account later signed into with Google (pre-account-takeover). Track the 2026 Supabase Auth AAL findings (stale `amr` re-promoting a session to `aal2`; replay of an `aal1` refresh token after MFA) and confirm the hosted Auth version is fixed. The per-Approve TOTP code doesn't depend on the session's `aal`, which is why it is the primary control.

## D-017 — Leader confirms the D-016 items; email provider deferred

- **Date:** 2026-12-09
- **Decision:** The leader confirms the four items D-016 marked **[awaiting leader confirmation]**. They now apply:
  1. **Every Approve needs a fresh authenticator (TOTP) code** instead of the console password. This supersedes D-011's password re-entry. The intent stays the same: a stolen session alone is not enough to push to production.
  2. **The D-007 hard-stop override needs a TOTP code plus the typed confirmation**, instead of the re-entered password.
  3. **A dedicated `super_admin` account is used only on the console.** The leader uses a separate normal account on the customer site.
  4. **The Stripe webhook (phase 2) is the only function without a user token.** It is authenticated by Stripe's signature.
- **Still open:** the custom email (SMTP) provider. The leader will choose it later. **Public sign-up stays closed until a provider is chosen and recorded in a new decision**, because Supabase's built-in email is meant only for testing.

## D-018 — Protect role security from agent proposals

- **Date:** 2026-12-09
- **Decision:** This closes security finding F22. Agents can write both `supabase/migrations/**` and `supabase/tests/**` (D-005, D-010), so one proposal could weaken role protection and delete the test that would catch it. Two controls apply, enforced in `validateProposal` at proposal time and again at approval:
  1. **The tests that protect roles are on the deny-list.** Agents can never change or delete `supabase/tests/profiles_rls.test.sql`, or any later test file that guards roles or `profiles`. Only the leader changes them, through their own Git commits.
  2. **SQL that touches roles is flagged.** A proposal is flagged if any `.sql` file in it mentions `profiles`, `role`, `user_role`, `auth.users`, `security definer`, `grant`, `revoke`, `alter default privileges`, `policy` or `row level security` (case-insensitive).
     - A flagged proposal shows a clear warning in the console and lists the matching lines.
     - Approve is refused unless the security-expert's stored verdict (D-010 `record_review`) explicitly says it reviewed the role-related SQL. A general PASS is not enough. The server checks this.
- **Consequences:**
  - Keyword matching flags more than it needs to (for example a policy on another table). That is intended: a false alarm only costs a closer review.
  - D-013 still applies: even an approved migration reaches the production database only when the leader applies it by hand.
  - `qa-engineer` adds tests: a proposal that changes `profiles_rls.test.sql` is rejected, flagged SQL without the explicit security verdict can't be approved, and unflagged SQL is not blocked.
- **Owners:** `agent-console-engineer` (the `validateProposal` and approve checks), `security-expert` (the verdict field), `qa-engineer` (tests).

## D-019 — CleanConnect SF: scope of the first full build, the role model and the admin dashboard

- **Date:** 2026-12-10
- **Status:** The leader requested this build on 2026-12-10: the app name, the feature scope, customer / cleaner / admin dashboards, EN + ES, How It Works and Resources pages, and that payments and the background-check vendor are **not** connected. The role model, the admin placement and the build rulings below are by `software-architect` within that request, aligned with the UX flows (`docs/design/ux-flows.md`). The full spec is [07-app-spec.md](07-app-spec.md).
- **Decision:**
  1. **Name.** The product is **CleanConnect SF** (manifest `name`; `short_name` "CleanConnect"). The repository and team name "CleanConnect" stay as they are.
  2. **Built in this build:**
     - Search cleaners by ZIP, filtered by service, language and background-check status. Compare services and prices.
     - Cleaner profiles with services, prices per home size, ZIPs served and reviews.
     - Booking requests on a cleaner's weekly availability (date + Morning/Afternoon window).
     - Managing reservations: cancel; accept or decline; mark complete. Requests the cleaner doesn't answer by the reply deadline expire.
     - Reviews after a completed booking.
     - Cleaner onboarding (profile, services and prices, ZIPs, availability, submit for review).
     - Customer / cleaner / admin dashboards, EN/ES, the How It Works, Resources, offline and not-found pages, the installable PWA, and the Agent Console (D-012, D-016, D-017).
     - **Out of this build:** recurring bookings and their discounts, add-ons, rescheduling (cancel and book again), messaging, photos, push, and post-construction (quote only).
  3. **Modeled but not connected (no fake success):**
     - Booking fees and commissions are computed and stored server-side in SQL.
     - Memberships and background checks are tables that **no client and no admin can write**. They will be written only by the future provider integrations.
     - The integration points are 3 customer Functions (`/api/checkout`, `/api/membership-subscribe`, `/api/background-check-start`). They run the auth guard, then return **`501 {"error":"<feature>_not_enabled"}`**.
     - Every booking is stored with `payment_status = 'not_collected'`. Every cleaner's background check reads `none` until a vendor exists.
     - **Feature flags live in the database** (`public.app_flags`: `signup_open`, `payments_enabled`, `background_checks_enabled`, `google_signin_enabled`). Everyone can read them and only the leader changes them (SQL editor), so **switching a flag needs no deploy and costs no credits**. Flags only change UI copy and gate the stubs. Turning `payments_enabled` on still returns 501 until the integration is built under a new decision.
  4. **Email (D-017 still applies):** the sign-up UI is built. With `signup_open = false`, `/signup` shows the closed state. **Sign-ups stay off in the Supabase dashboard** until an SMTP provider is chosen; that setting is the real control, and the flag is only UX. Pilot accounts are added by the leader in the dashboard. **There is no waitlist form or table:** it would collect emails nobody can send to yet, from an anonymous insert with no CAPTCHA (D-016).
  5. **Role model (supersedes the enum values of D-016 item 2; everything else in D-016 still applies):**
     - `user_role` = (`customer`, `cleaner`, `admin`, `super_admin`). `profiles.role` defaults to **`customer`** (it was `user`). The trigger still inserts the id only and never reads `raw_user_meta_data`.
     - **Customer or cleaner is chosen once, server-side,** with the RPC `choose_account_type('customer' | 'cleaner')`. The sign-up form's choice is replayed after the first sign-in; Google users pick on `/welcome`. The RPC succeeds only while `account_type_chosen_at` is null and the role is `customer`. It sets the role and the timestamp, and after that no client can change either (no column grant). `admin` and `super_admin` can never be chosen. One role per account.
     - **`admin` and `super_admin` are set only by the leader, by hand** in the SQL editor (D-013, D-016 item 7). Never by a migration, seed, Function, RPC or agent. No RPC or grant lets anyone change a role, except `choose_account_type` above.
     - D-016's "no RLS policy reads `role`" now applies to **`super_admin` only**. Customer, cleaner and admin rights are checked in the database through `security definer` helpers in the non-exposed `private` schema (`private.app_role()`, `private.is_admin()`, `private.assert_admin()`), which avoids policy recursion on `profiles`. `super_admin` still has **no** database privileges: `is_admin()` is true only for `role = 'admin'`.
  6. **Admin dashboard ruling: a separate `admin` role on the customer site, not `super_admin`.**
     - The admin area is `/admin` on the customer site. It needs role **`admin` + `aal2`** (TOTP enrolled on the customer site at `/account/security`).
     - Every admin read and write goes through `admin_*` RPCs (`security definer`, first statement `private.assert_admin()`, one `admin_audit` row per write). There are no admin RLS policies and no direct table grants for admins.
     - Admin powers: read-only lists of users, cleaners, bookings and fees; **approve, request changes or suspend a cleaner profile**. Admins can't change roles, prices, fees, payments, memberships or background-check status.
     - The **Agent Console stays `super_admin` only** (D-012, D-016, D-017). The two roles are **different accounts**, and the console guard requires `role = 'super_admin'` exactly, so an `aal2` admin token from the customer site can't open the console.
     - *Why not the console:* marketplace admin is a data job that Supabase already authorizes. Putting it in the console would widen the blast radius of the project that holds the Claude key and the GitHub token, and the console is leader-only code.
     - *Trade-off:* admin pages are agent-writable code on the customer origin (F7). The control is the database (RPC checks + `aal2` + audit), not the page.
  7. **Front-end stack:** vanilla ES modules in `public/js/**` and supabase-js, bundled by esbuild into `public/dist/` (gitignored), with no framework. A static multi-page site: one HTML file per route and one entry module per page. Path parameters (`/cleaners/:id`, `/book/:cleanerId`, `/bookings/:id`, `/jobs/:id`) are 200 rewrites in `netlify.toml`.
  8. **Security headers are generated at build** into the publish directory's `_headers` file, from `SUPABASE_URL` (customer and console), so no project hostname is written in the repository (D-014) and local dev gets the local Supabase origin. `netlify.toml` holds no CSP.
- **Consequences:**
  - **Deny-list additions (D-005; deny always wins).** These are generated at build and must never come from a proposal: `public/dist/**`, `public/js/config.js`, `public/sw-manifest.js` (imported by `public/sw.js`). `public/_headers` is already denied. **The D-018 role-test rule covers `supabase/tests/profiles_*.test.sql` and `supabase/tests/roles_*.test.sql`**, so role-guarding tests must use one of those prefixes (this build: `profiles_rls.test.sql`, `roles_admin.test.sql`). Owner: `agent-console-engineer` (`validateProposal`), tests by `qa-engineer`.
  - **Customer Functions ship now** (the 3 stubs), so the customer project adds Functions scope to `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (D-016 had planned this for phase 2). The customer guard is `netlify/functions/_lib/auth.mts` `requireUser`. It is a separate copy from the console's `requireSuperAdmin`, so the module boundary of [03](03-architecture.md) §3 holds.
  - **Request expiry runs inside Supabase** (`pg_cron` job every 10 minutes calling `private.expire_stale_bookings()`), plus the same check inside every booking RPC. That adds no server and no Netlify credits (D-001).
  - The `profiles` pgTAP case P8 and the role enum in [03](03-architecture.md) §5 and [05](05-testing-accessibility.md) §1 read `customer` instead of `user` from now on.
  - **The console lists each agent's knowledge files** (`knowledge/<agent>/docs|examples`), read at console build. The console `ignore` list (D-015) is **unchanged**: a knowledge-only commit doesn't rebuild the console, so the list refreshes on the next console build. This keeps D-015 intact and saves credits; the cost is a stale list in between.
  - **Deploys:** the build ships as **2 production deploys (30 credits)**: the console first, then the customer site, both as leader commits after the security + QA gate. Migrations, pgTAP, docs and tests cost 0 (D-015 paths).
- **Open items:**
  - **Leader:** how pilot bookings are paid while Stripe is off (the UI says no payment is taken and the cleaner confirms the price). Whether one person may hold both a customer and a cleaner account. The SMTP provider (D-017).
  - **Before payments or a vendor connect (next decision):** a Stripe or vendor webhook has no user token, so it can't write through RLS, and D-016 forbids the secret key. Choose either a webhook-secret-guarded `security definer` RPC or a narrowly scoped secret key in one Function (supersedes part of D-016).
  - **`security-expert`:** review admin `aal2` on the customer origin (F7 path), `choose_account_type`, the `private` helper grants and the `pg_cron` job (D-018 flags all of them).

---

## D-020 — One-time exception to D-013 for QA on the leader's development Supabase project

- **Date:** 2026-12-10. **Decided by:** the leader, when choosing "My Supabase project" as the QA backend for the CleanConnect SF build.
- **Decision:** for this build only, the orchestrator may apply the migrations `supabase/migrations/20261210120000` → `20261210120400` (and enable `pg_cron`) to the leader's **development** Supabase project through the Supabase connector, and create test accounts there (customer, cleaner, admin, super_admin) so QA can test in a real browser.
- **Limits:**
  - Development project only. Production migrations stay manual and leader-only (D-013 unchanged).
  - No test credentials, emails or passwords are written to any file in the repo (D-014). They live only in the session's scratch space and are deleted afterwards.
  - Roles above `cleaner` are set by hand SQL in this session, exactly as the README tells the leader to do (D-016); never through a migration or seed.
  - Agents (Rafael, Alma) still cannot apply migrations: their Supabase write tools stay disabled.
- **Why:** the local Supabase stack can't run in the build container (image pulls blocked), and QA must test auth, booking and the console against a real backend.
- **Amendment (2026-12-29, leader's choice "Use appagent97 project"):** the first development project's database refused every login through the connector (`28P01`, also for the read-only role, after a password reset and reconnects), with no failed attempts in its own logs. The leader chose their second, paused development project instead. The orchestrator:
  - restored that project;
  - removed an earlier empty scaffold there (`public.profiles` with 0 rows, its `on_auth_user_created` trigger and `private.handle_new_user()`; 0 auth users);
  - enabled `pg_cron`, then applied `20261210120000` → `20261210120400` and verified them;
  - created the four QA accounts with roles set by hand in SQL, and enrolled TOTP for the admin and console accounts through the real Auth API.

  The same limits apply. The first project still has `0000`–`0200` applied and is otherwise untouched.

---

## Sources

- Netlify credit-based plans — https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
- Netlify, how credits work — https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/
- Netlify rate limiting (plan limits) — https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Netlify Background Functions (available on Free) — https://docs.netlify.com/build/functions/background-functions/
- Netlify ignore builds — https://docs.netlify.com/build/configure-builds/ignore-builds/
- GitHub, fine-grained personal access tokens — https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- GitHub REST, repository contents (permissions) — https://docs.github.com/en/rest/repos/contents
- Netlify monorepos / base directory — https://docs.netlify.com/build/configure-builds/monorepos/
- Netlify credits and failed deploys (billing FAQ) — https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/
- Public Suffix List (`netlify.app` makes each project its own site) — https://publicsuffix.org/list/
- MDN, cookie prefixes (`__Host-`) and `SameSite` — https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- Supabase, JWT signing keys (asymmetric keys, JWKS, `getClaims`) — https://supabase.com/docs/guides/auth/signing-keys · https://supabase.com/blog/jwt-signing-keys
- Supabase JS, `getClaims` — https://supabase.com/docs/reference/javascript/auth-getclaims
- Supabase, Multi-Factor Authentication (TOTP, `aal`, `amr`) — https://supabase.com/docs/guides/auth/auth-mfa · https://supabase.com/docs/guides/auth/auth-mfa/totp
- Supabase, Login with Google — https://supabase.com/docs/guides/auth/social-login/auth-google
- Supabase, password-based auth and password reset — https://supabase.com/docs/guides/auth/passwords
- Supabase, redirect URLs — https://supabase.com/docs/guides/auth/redirect-urls
- Supabase, Auth rate limits — https://supabase.com/docs/guides/auth/rate-limits · custom SMTP — https://supabase.com/docs/guides/auth/auth-smtp · CAPTCHA — https://supabase.com/docs/guides/auth/auth-captcha
- Supabase Auth AAL findings (2026, red-team reports, not official Supabase docs) — https://red.anthropic.com/2026/cvd/findings/ANT-2026-96NHD13X · https://red.anthropic.com/2026/cvd/findings/ANT-2026-CT4ZXP4Z
- MDN, CORS preflight (non-safelisted `Authorization` header) — https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
