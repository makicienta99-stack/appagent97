# CleanConnect — Research Docs

**CleanConnect** is a mobile-first, installable Progressive Web App (PWA) marketplace where South Florida homeowners, Airbnb hosts, landlords, property managers and real estate investors find and book reliable cleaning professionals. It is deployed on **Netlify**, uses **Supabase** (database + auth, Free plan, publishable key in the browser, Row Level Security on every table), and includes an **Agent Console** for chatting with project agents and approving the code changes they propose.

These documents are the shared context for the team of expert agents that will build the product. Read them before starting work.

## Index

| # | Document | What's inside |
|---|---|---|
| 01 | [Business model](01-business-model.md) | Use case and segments, South Florida pricing, commissions and fees, memberships, unit economics per booking, LTV vs. CAC, 3-year projection, investment ask and valuation, competitors (Turno, Handy, Thumbtack…), risks |
| 02 | [PWA installability](02-pwa-installability.md) | Manifest and service worker requirements, iPhone vs. Android install behavior (incl. iOS 26 and web push), offline strategy, when to use Capacitor |
| 03 | [Architecture](03-architecture.md) | Static Netlify site + Functions + Supabase diagram, repo layout, `netlify.toml`, Netlify limits, Supabase schema and RLS policies (incl. `profiles.role`), authentication and the per-request function guard, environment variables, payments plan |
| 04 | [Agent Console](04-agent-console.md) | Listing `.claude/agents`, a streaming chat function calling the Claude API, propose → approve → commit → redeploy flow, security model (Supabase `super_admin` + MFA guard, TOTP at Approve, fine-grained token, path allow-list, rate limits), long jobs with background functions + Blobs |
| 05 | [Testing and accessibility](05-testing-accessibility.md) | Test pyramid (Vitest, pgTAP RLS tests, Playwright mobile, Lighthouse CI, security scans), auth tests (`profiles` role immutability, guard 401/403 matrix, login E2E), WCAG 2.2 AA checklist incl. accessible authentication |
| 06 | [Build plan: Supabase Auth](06-build-plan.md) | **Planned, not built.** Tasks, owners, waves, acceptance criteria and the 2-deploy credit plan for D-016 (email + password, Google, `profiles.role`, `super_admin` console gate) |
| 07 | [App spec: CleanConnect SF](07-app-spec.md) | **Wave 2 build spec (D-019).** Front-end stack, routes, data model + RLS intent, SQL fee computation, RPC and Function list, booking status machine, shared JS contracts, console structure, local dev, env vars, file-ownership map and tasks |
| — | [Decision log](decisions.md) | D-001 static PWA + Functions only · D-002 approve commits straight to `main` · D-003 Netlify Free plan (300 credits, 15 per deploy, 2 rate-limit rules) · D-004 fine-grained personal access token · D-005 agents can't change approval/security files · D-006 batch approval (one commit, one deploy) · D-007 deploy limit (warn 14, stop 20) · D-008 tests in the Netlify build, GitHub Actions report-only · D-009 Supabase Free during development · D-010 server-side review verdicts, 20-file batches · D-011 password at every Approve (step-up method refined by D-016) · D-012 console as a separate Netlify project · D-013 migrations applied by hand · D-014 public repo · D-015 guarded `ignore` commands · D-016 Supabase Auth (email + password, Google), `profiles.role`, `super_admin` + MFA console gate, no secret key · D-017 leader confirms TOTP at every Approve, console-only `super_admin` account; email provider deferred (public sign-up closed) · D-018 role-protecting tests deny-listed, role-related SQL flagged · D-019 CleanConnect SF build scope, roles `customer`/`cleaner`/`admin`/`super_admin`, admin on the customer site (aal2), stubs return 501, flags in the DB |
| — | [Expert roster](expert-roster.md) | The 13 agents that design, build, test, deploy and run CleanConnect, with one-line job descriptions and a shared-skills matrix. They are built as project subagents in `.claude/agents/` and 36 project skills in `.claude/skills/`; the team rules are in [`CLAUDE.md`](../CLAUDE.md) |
| — | [Agent brains](agent-brains.md) | Each agent's first name, model (opus / sonnet / haiku) and why, personality, and knowledge folder |
| — | [Agent knowledge](../knowledge/README.md) | Each agent's own `knowledge/<agent>/` folder: reference notes from the official docs (with source links) and tested worked examples. Agents read it before answering |

## Key decisions at a glance

- **Frontend:** a static PWA (HTML/CSS/JS, optionally bundled with Vite), installable on iOS and Android. A Capacitor wrapper for the cleaner app is planned for phase 2.
- **Data and auth:** Supabase. The browser uses only the project URL and the `sb_publishable_…` key, which is safe because **RLS is on for every table**. The `sb_secret_…` key is never shipped to the browser.
- **Auth (D-016):** Supabase Auth with email + password and Google. `profiles.role` defaults to `user` and no client can change it. Every Netlify Function verifies the Supabase access token and reads the role on every request. Only `super_admin` with MFA can use the Agent Console.
- **Server logic:** Netlify Functions. Secrets (Claude API key, GitHub token, Stripe key) live only in Netlify environment variables. The Supabase secret key is never used.
- **Time limits:** synchronous and streaming functions get 60 s; background functions get 15 min and return `202` immediately. Long agent jobs therefore run in background functions and report progress through Netlify Blobs.
- **Agent changes** (see the [decision log](decisions.md)): agents only *propose* changes. A human approves a diff, the server re-validates it against a path allow-list, commits **straight to `main`** through the GitHub API with a fine-grained personal access token limited to this one repository, and the push makes Netlify redeploy. The Netlify **Free** plan allows about 20 production deploys a month, so agents batch their changes.
- **Default Claude model:** `claude-opus-5-5`, with `sonnet` → `claude-sonnet-5-5` and `haiku` → `claude-haiku-5-5` for cheaper agents.
- **Business:** a 15% pro commission plus a 5% customer booking fee (≈ 20% take rate), memberships for homeowners, hosts and pros, ≈ $19 contribution per booking, an estimated ≈ 5–6× LTV:CAC, break-even in Year 3 in the base case, and a sample $1.5M seed at $10M post-money.

## Research notes and caveats

- Research date: **December 2026**. Platform limits (Netlify, Supabase, iOS) and prices change, so re-check the linked official pages before relying on a specific number.
- Market figures (cleaning prices, competitor fees, CAC) come from public listings and third-party estimates. Competitors don't publish complete fee schedules, and sources sometimes conflict; the docs note where. Rows labeled *assumption* in the financial model are inputs to replace with pilot data.
- Nothing here is legal, tax or investment advice. Worker classification, sales tax and insurance need review by a Florida employment lawyer and CPA before launch.
