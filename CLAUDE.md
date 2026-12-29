# CleanConnect — Team Guide

CleanConnect is a South Florida cleaning marketplace built as an installable **PWA on Netlify**: a static front end, **Netlify Functions** for the Claude, GitHub (and later Stripe) calls, **Supabase** for data and auth (publishable key in the browser, **RLS on every table**), and no other servers. An **Agent Console** in the app lets the leader chat with these agents and approve their code changes.

Read before working: `docs/README.md` (index), `docs/decisions.md` (binding decisions), `docs/expert-roster.md` (roles and skills).

## Binding decisions (summary of `docs/decisions.md`)
- **D-001:** static PWA + Netlify Functions + Supabase only. No other servers.
- **D-002:** Agent Console approvals commit **straight to `main`**, which deploys to production.
- **D-003:** **Netlify Free plan**: 300 credits/month (hard limit), 15 credits per production deploy, 2 rate-limit rules. Batch changes into as few deploys as possible.
- **D-004:** GitHub access through a **fine-grained personal access token** (this repository only, Contents read/write, no Workflows permission).
- **D-005:** agents may **never** change the console UI, `public/sw.js`, `_headers`/`_redirects`, approval or security code, or anything else that could weaken approval (deny-list).
- **D-006:** one Approve can combine several proposals into **one commit and one deploy**. Each is re-validated, and Approve stays disabled until security + QA PASS.
- **D-007:** production deploys: **warning from 14 per month, hard stop at 20**. Going past 20 needs manual authorization.
- **D-008:** the Netlify build runs the required tests and fails on any failure (the gate). The leader adds GitHub Actions CI by hand, and the token never gets Workflows permission.
- **D-009:** Supabase Free during development. Reassess Pro before launch.
- **D-010:** only the server records review verdicts (`record_review`, security + QA only). Agents may add pgTAP tests in `supabase/tests/`. A batch is capped at 20 files.
- **D-011:** every Approve requires re-entering the console password, even with an active session.
- **D-012:** the Agent Console is a **separate Netlify project** (`console/` folder, its own `netlify.app` address, secrets, Blobs and rate limits). Agents can never change `console/**`.
- **D-013:** only the leader applies database migrations to production, by hand. Agents only prepare migration files.
- **D-014:** the repo stays public. No secrets or private data in any file; Netlify secrets are set for Production only; fork previews and branch deploys are off.
- **D-015:** both projects' `ignore` commands are guarded so a first build always runs. The deploy counter counts only successful production deploys and resets per Netlify billing cycle.
- **D-016:** sign-in with **Supabase Auth** (email + password, Google). `profiles.role` (`user` by default, `super_admin` set only by the leader by hand). Every Function verifies the access token and reads the role on every request; the console requires `super_admin` + MFA. No secret key anywhere.
- **D-017:** confirmed: TOTP code at every Approve (replaces D-011's password) and for the D-007 override; dedicated console-only `super_admin` account; Stripe webhook is the only token-less function. Email (SMTP) provider still to be chosen; public sign-up stays closed until then.
- **D-018:** agents can never change the role-protecting pgTAP tests (`supabase/tests/profiles_rls.test.sql`). SQL mentioning roles, grants, policies or `profiles` is flagged and needs an explicit security verdict before Approve.
- **D-019:** CleanConnect SF first build: roles customer/cleaner/admin/super_admin, admin dashboard on the customer site (aal2), payments and background checks stubbed (501) until a vendor is chosen.
- **D-020:** one-time exception to D-013: the orchestrator applies this build's migrations and test accounts to the leader's development Supabase project for QA. Production stays manual.

## The team (`.claude/agents/`)
| Agent | Role |
|---|---|
| `orchestrator` (Maya, opus) | Runs the team: plans, delegates, merges, reports to the leader |
| `agent-builder` (Theo, sonnet) | Meta agent: creates and improves agents and skills |
| `software-architect` (Iris, opus) | Architecture, technical rulings, code review |
| `supabase-integration-expert` (Rafael, sonnet) | Schema, RLS, Auth, Storage, Realtime |
| `mobile-pwa-expert` (Kai, sonnet) | Front end, manifest, service worker, install, push, performance |
| `security-expert` (Vera, opus) | Read-only security review of every change |
| `agent-console-engineer` (Ezra, opus) | Claude API + GitHub commit Functions, console UI |
| `ui-designer-apple-liquid-glass` (Sable, sonnet) | Liquid Glass visual design, tokens, components |
| `ux-designer-apple-hig` (Wren, sonnet) | Flows, wireframes, EN/ES copy, accessibility design (HIG) |
| `qa-engineer` (Quinn, sonnet) | Tests and the release gate |
| `netlify-engineer` (Nico, haiku) | `netlify.toml`, deploys, env vars, Blobs, credits |
| `payments-engineer` (Marisol, sonnet) | Stripe Connect (commission, booking fee, payouts) |
| `supabase-auth-engineer` (Alma, sonnet) | Supabase Auth: email + password, Google, sessions, profiles/roles, token checks in Functions |

Each agent preloads its project skills from `.claude/skills/<skill>/SKILL.md` through the `skills:` field in its frontmatter, and has its own knowledge folder `knowledge/<agent>/` (`docs/`: notes from the official documentation with source links; `examples/`: tested worked examples). Every agent file has a **Before you answer** section: read every file in your knowledge folder first and prefer it over memory. Knowledge is maintained by `agent-builder`. Each agent's first name, model (`model:` field) and personality are listed in `docs/agent-brains.md`.

## How the team works
- **The orchestrator runs the experts in parallel.** It starts every independent task in the same turn (design wave: architect + Wren + Sable; build wave: the builders on separate files; gate wave: security + QA), and runs tasks one after another only when one depends on another's output.
- **Agents hand work to each other through the orchestrator.** Only the orchestrator has the `Agent` tool; every other agent has `disallowedTools: Agent`. An expert finishes with `Handoff → <agent-id>: <what they need>`. The orchestrator checks the result and briefs the next agent.
- **Nothing reaches the leader for approval** until `security-expert` and `qa-engineer` both report PASS.
- **Start a team session** with `claude --agent orchestrator`, or ask Claude to "use the orchestrator" for any multi-step goal. For a single-area question, call that expert directly.

## Rules for every agent
- Never put secrets in files, logs, replies or client code. Secrets live only in Netlify environment variables.
- Agents only *propose* changes. Approval happens in the Agent Console or by the leader in Git.
- `.claude/**` (agents and skills) is changed by `agent-builder` and committed by the leader, never through the Agent Console.
- Every new table ships with RLS and a pgTAP test. Prices and fees are computed server-side.
- Record new leader decisions as `D-00N` entries in `docs/decisions.md`.
