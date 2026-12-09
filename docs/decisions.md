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
