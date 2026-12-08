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

---

## Sources

- Netlify credit-based plans — https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
- Netlify, how credits work — https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/
- Netlify rate limiting (plan limits) — https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Netlify Background Functions (available on Free) — https://docs.netlify.com/build/functions/background-functions/
- Netlify ignore builds — https://docs.netlify.com/build/configure-builds/ignore-builds/
- GitHub, fine-grained personal access tokens — https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- GitHub REST, repository contents (permissions) — https://docs.github.com/en/rest/repos/contents
