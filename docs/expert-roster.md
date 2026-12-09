# CleanConnect — Expert Roster (Agent Team)

**Decision this roster is built on:** CleanConnect is a PWA on Netlify with a static front end. Netlify Functions handle the Claude and GitHub calls (and later Stripe), and there are **no other servers**. Data and authentication live in Supabase, and Row Level Security is on for every table.

Each role below is a project subagent at `.claude/agents/<id>.md`. The `id` is that file's name and is also the name shown in the Agent Console. Each skill is a project skill at `.claude/skills/<skill>/SKILL.md`. See `CLAUDE.md` for how the team works. Decisions that bind the team are in [decisions.md](decisions.md). Each agent also has its own knowledge folder, `knowledge/<id>/` (official-doc notes in `docs/`, tested examples in `examples/`), which it reads before answering; see [knowledge/README.md](../knowledge/README.md). Names, models and personalities: [agent-brains.md](agent-brains.md).

## 1. The team

| # | Agent id | Role | One-line job description | Model |
|---|---|---|---|---|
| 1 | `orchestrator` | Orchestrator (team lead) | Turns the leader's goals into a plan, assigns tasks to the right experts, tracks progress and merges their work into one coherent product. | opus |
| 2 | `agent-builder` | Meta agent | Writes, tests and improves the agent files in `.claude/agents/` (prompts, tools, models, personalities) based on how the team performs. | sonnet |
| 3 | `software-architect` | Software architect | Owns the overall design (static front end + Functions + Supabase), folder structure, data flow and technical decisions, and keeps everything inside the no-servers rule. | opus |
| 4 | `supabase-integration-expert` | API integration expert, Supabase | Designs the Postgres schema, RLS policies, storage and realtime, and writes the supabase-js data calls the front end uses. Auth flows and roles belong to `supabase-auth-engineer`. | sonnet |
| 5 | `mobile-pwa-expert` | Mobile / PWA expert | Makes the app installable and fast on iPhone and Android: manifest, service worker, offline mode, install prompts and web push. | sonnet |
| 6 | `security-expert` | Security expert | Reviews every change for security issues: RLS gaps, secrets exposure, the console password gate, the GitHub token scope, the path allow-list and prompt injection. | opus |
| 7 | `agent-console-engineer` | Agent-console engineer | Builds the Agent Console: the agent list, streaming Claude chat from Netlify Functions, background jobs, and the propose → approve → GitHub commit flow. | opus |
| 8 | `ui-designer-apple-liquid-glass` | UI designer, persona **Sable** | Designs the visual layer in Apple's Liquid Glass style (translucent materials, depth, typography, color, motion) as tokens and components the developers can build. | sonnet |
| 9 | `ux-designer-apple-hig` | UX designer, persona **Wren** | Designs the user journeys (booking, cleaner jobs, host turnovers, console approvals) following Apple's Human Interface Guidelines, with accessibility and bilingual users in mind. | sonnet |
| 10 | `qa-engineer` | QA engineer | Writes and runs unit, RLS, end-to-end, PWA and accessibility tests, and blocks releases that fail them. | sonnet |
| 11 | `netlify-engineer` | Netlify engineer | Owns `netlify.toml`, builds, deploys, Deploy Previews, environment variables, Functions limits, rate limits, Blobs and security headers. | haiku |
| 12 | `payments-engineer` | Payments & marketplace engineer *(added)* | Builds Stripe Connect in Netlify Functions: cleaner onboarding, customer checkout, commission and booking fees, payouts, refunds and verified webhooks. | sonnet |
| 13 | `supabase-auth-engineer` | Auth engineer, Supabase *(added)* | Builds email + password and Continue with Google sign-in, sessions, the `profiles` table and roles (`user`, `super_admin`), and the token-and-role check every Netlify Function runs. | sonnet |

### Why two extra roles?

- **`payments-engineer` is needed.** The business model depends on taking a 15% commission plus a 5% booking fee and paying cleaners out (doc 01). That means Stripe Connect, webhooks, refunds and fraud controls. This is specialized, money-handling work, and no other role covers it in depth.
- **`supabase-auth-engineer` is needed.** Only the `super_admin` may open the Agents page, chat with agents or Approve. That means sign-up, log-in, Google OAuth, a `profiles` table whose `role` users can never change, and a token-and-role check in every Function. This is access-control code on the path to production, deeper than the data-access work of `supabase-integration-expert`, which keeps schema, general RLS, Storage and Realtime.
- **Roles not added, and who covers them instead:**

| Possible extra role | Covered by |
|---|---|
| Product manager | `orchestrator`, using the business model in doc 01 |
| Accessibility specialist | `ux-designer-apple-hig` (designs it) + `qa-engineer` (tests it) |
| DevOps | `netlify-engineer`: there are no servers to operate |
| Database administrator | `supabase-integration-expert` |
| Technical writer | Each agent documents its own work in `docs/` |

## 2. Skills and who shares them

Each skill is a project skill at `.claude/skills/<skill>/SKILL.md`. It is preloaded into every agent listed for it through that agent's `skills:` frontmatter field. **Lead** is the reviewer of record for that area. This table and section 3 are generated from the same mapping as the agent files, so they always agree.

| Skill | What it covers | Lead | Shared with |
|---|---|---|---|
| `planning-task-breakdown` | Break a CleanConnect goal into small, ordered tasks with owners, acceptance criteria and dependencies. | **orchestrator** | software-architect, agent-builder |
| `delegation-handoffs` | How the orchestrator delegates tasks to CleanConnect experts, runs them in parallel, and passes results between them. | **orchestrator** | agent-builder |
| `code-review` | Review a CleanConnect diff for correctness, clarity, architecture fit and project rules before it is proposed for approval. | **software-architect** | security-expert, qa-engineer, orchestrator |
| `documentation` | Write and maintain CleanConnect docs in docs/ (decisions, schemas, flows, runbooks). | **software-architect** | orchestrator, agent-builder, supabase-integration-expert, mobile-pwa-expert, security-expert, agent-console-engineer, ui-designer-apple-liquid-glass, ux-designer-apple-hig, qa-engineer, netlify-engineer, payments-engineer, supabase-auth-engineer |
| `git-github-workflow` | Git and GitHub conventions for CleanConnect: commits, messages, main-branch flow, conflict handling. | **netlify-engineer** | agent-console-engineer, orchestrator, supabase-integration-expert, mobile-pwa-expert, payments-engineer, supabase-auth-engineer |
| `agent-prompt-design` | Write or improve a Claude Code subagent (.claude/agents/*.md) or skill (.claude/skills/*/SKILL.md) for the CleanConnect team. | **agent-builder** | orchestrator, agent-console-engineer |
| `agent-evaluation` | Test CleanConnect agents and skills on sample tasks and turn failures into prompt improvements. | **agent-builder** | qa-engineer |
| `claude-api` | Call the Claude Messages API from Netlify Functions with the official @anthropic-ai/sdk: models, streaming, tool use, refusals, caching, cost control. | **agent-console-engineer** | agent-builder, security-expert |
| `github-rest-api` | Commit approved changes to the CleanConnect repo with the GitHub REST API and a fine-grained token: Git Data API atomic commits, Contents API, conflicts. | **agent-console-engineer** | security-expert, netlify-engineer |
| `serverless-architecture` | Design CleanConnect features within D-001: static files + Netlify Functions + Supabase + Netlify Blobs, no other servers. | **software-architect** | netlify-engineer, agent-console-engineer, payments-engineer |
| `netlify-functions` | Write Netlify Functions for CleanConnect: modern default-export handlers, config routes, streaming, background mode, limits, idempotency. | **netlify-engineer** | agent-console-engineer, payments-engineer, software-architect, supabase-auth-engineer |
| `netlify-platform` | Configure the Netlify platform for CleanConnect on the Free plan: netlify.toml, builds, ignore command, env vars, headers/CSP, Blobs, credits, rollbacks. | **netlify-engineer** | security-expert, agent-console-engineer |
| `supabase-postgres-modeling` | Design CleanConnect's Supabase Postgres schema and migrations: tables, enums, keys, indexes, server-side price computation. | **supabase-integration-expert** | software-architect, payments-engineer |
| `row-level-security` | Write and review Supabase Row Level Security policies for CleanConnect so the publishable key is safe in the browser. | **supabase-integration-expert** | security-expert, qa-engineer, supabase-auth-engineer |
| `supabase-auth-storage-realtime` | Implement Supabase Auth basics (email OTP / magic link), Storage (before/after photos) and Realtime (booking status) in the CleanConnect PWA with supabase-js. | **supabase-integration-expert** | mobile-pwa-expert, security-expert, supabase-auth-engineer |
| `supabase-auth-email-password` | Implement email + password auth in the CleanConnect PWA with supabase-js: sign up, log in, log out, forgot and reset password, email confirmation, redirect allow list, rate limits. | **supabase-auth-engineer** | (none) |
| `supabase-google-oauth` | Add Continue with Google to CleanConnect with Supabase Auth: Google Cloud OAuth client, Supabase callback URI, dashboard provider setup, signInWithOAuth, PKCE code exchange, redirect allow list. | **supabase-auth-engineer** | (none) |
| `role-based-access-supabase` | Roles for CleanConnect: profiles table linked to auth.users, role column the user cannot change, RLS and column grants, and verifying the Supabase access token plus the super_admin role in every Netlify Function with only the publishable key. | **supabase-auth-engineer** | agent-console-engineer, security-expert |
| `stripe-connect-payments` | Build CleanConnect payments with Stripe Connect in Netlify Functions: pro onboarding, checkout, 15% commission + 5% booking fee, payouts, refunds, webhooks. | **payments-engineer** | security-expert, supabase-integration-expert |
| `frontend-engineering` | Build the CleanConnect front end: semantic HTML, modern CSS, vanilla JS modules (optionally bundled with Vite), supabase-js in the browser. | **mobile-pwa-expert** | agent-console-engineer, ui-designer-apple-liquid-glass, payments-engineer |
| `pwa` | Make CleanConnect an installable PWA on iPhone and Android: manifest, service worker caching, install prompts, iOS Add to Home Screen hint, web push. | **mobile-pwa-expert** | netlify-engineer, qa-engineer |
| `web-performance` | Keep CleanConnect fast on mid-range phones: Core Web Vitals budgets, bundle size, images, caching. | **mobile-pwa-expert** | netlify-engineer, ui-designer-apple-liquid-glass |
| `capacitor` | Plan and build a Capacitor wrapper (phase 2) for the CleanConnect cleaner app: native push, background location, camera, App Store. | **mobile-pwa-expert** | software-architect |
| `liquid-glass-visual-design` | Apple Liquid Glass visual language for CleanConnect: translucent layered materials, depth, typography, color, motion, light and dark. | **ui-designer-apple-liquid-glass** | ux-designer-apple-hig |
| `design-system-tokens` | CleanConnect design tokens and component library as CSS custom properties: color, type, spacing, radius, elevation, glass, states. | **ui-designer-apple-liquid-glass** | mobile-pwa-expert, ux-designer-apple-hig |
| `apple-hig` | Apply Apple Human Interface Guidelines to CleanConnect's web app: navigation, tab bars, sheets, controls, touch targets, platform conventions, accessibility. | **ux-designer-apple-hig** | ui-designer-apple-liquid-glass, mobile-pwa-expert |
| `ux-research-flows` | Map CleanConnect user journeys and flows for homeowners, STR hosts, landlords, property managers, investors, cleaners and the console user; produce wireframes and acceptance criteria. | **ux-designer-apple-hig** | orchestrator |
| `ux-writing-bilingual` | Write clear CleanConnect interface copy in English and Spanish (Haitian Creole later): labels, errors, empty states, notifications, translation-ready strings. | **ux-designer-apple-hig** | ui-designer-apple-liquid-glass, qa-engineer |
| `accessibility-wcag` | Design and build CleanConnect to WCAG 2.2 AA: semantics, contrast, target size, focus, live regions, accessible authentication, reduced motion and transparency. | **ux-designer-apple-hig** | ui-designer-apple-liquid-glass, mobile-pwa-expert, qa-engineer |
| `application-security` | Threat-model and secure CleanConnect: OWASP Top 10, the console password gate, sessions, CSRF, CSP, input validation, safe errors. | **security-expert** | agent-console-engineer, netlify-engineer, payments-engineer, supabase-auth-engineer |
| `secrets-management` | Keep CleanConnect secrets out of the browser, the repo and the logs: Netlify env vars, rotation, secret scanning, leak response. | **security-expert** | netlify-engineer, agent-console-engineer, payments-engineer, supabase-auth-engineer |
| `ai-agent-safety` | Keep the CleanConnect Agent Console safe: propose-only agents, path allow-list and deny-list, prompt-injection defenses, size limits, spend caps, audit log. | **security-expert** | agent-console-engineer, agent-builder |
| `testing` | Test CleanConnect with Vitest (unit and integration with mocked Claude/GitHub/Stripe) and Playwright (mobile end-to-end against Deploy Previews or local netlify dev). | **qa-engineer** | supabase-integration-expert, mobile-pwa-expert, agent-console-engineer, payments-engineer, netlify-engineer, supabase-auth-engineer |
| `pgtap-database-tests` | Prove CleanConnect's RLS policies and database rules with pgTAP tests run by the Supabase CLI. | **qa-engineer** | supabase-integration-expert, security-expert, supabase-auth-engineer |
| `accessibility-testing` | Verify CleanConnect accessibility with axe-core in Playwright, keyboard passes, VoiceOver/TalkBack checks, zoom and contrast checks. | **qa-engineer** | ux-designer-apple-hig |
| `cleaning-marketplace-business` | CleanConnect business context: South Florida segments, pricing, 15% commission + 5% booking fee, memberships, unit economics, LTV/CAC, competitors and risks. | **orchestrator** | payments-engineer, ux-designer-apple-hig, agent-builder |

## 3. Skills by agent

| Agent | Model | Skills (★ = lead) |
|---|---|---|
| `orchestrator` | opus | ★planning-task-breakdown, ★delegation-handoffs, code-review, documentation, git-github-workflow, agent-prompt-design, ux-research-flows, ★cleaning-marketplace-business |
| `agent-builder` | sonnet | planning-task-breakdown, delegation-handoffs, documentation, ★agent-prompt-design, ★agent-evaluation, claude-api, ai-agent-safety, cleaning-marketplace-business |
| `software-architect` | opus | planning-task-breakdown, ★code-review, ★documentation, ★serverless-architecture, netlify-functions, supabase-postgres-modeling, capacitor |
| `supabase-auth-engineer` | sonnet | documentation, git-github-workflow, ★supabase-auth-email-password, ★supabase-google-oauth, ★role-based-access-supabase, supabase-auth-storage-realtime, row-level-security, pgtap-database-tests, secrets-management, application-security, netlify-functions, testing |
| `supabase-integration-expert` | sonnet | documentation, git-github-workflow, ★supabase-postgres-modeling, ★row-level-security, ★supabase-auth-storage-realtime, stripe-connect-payments, testing, pgtap-database-tests |
| `mobile-pwa-expert` | sonnet | documentation, git-github-workflow, supabase-auth-storage-realtime, ★frontend-engineering, ★pwa, ★web-performance, ★capacitor, design-system-tokens, apple-hig, accessibility-wcag, testing |
| `security-expert` | opus | code-review, documentation, claude-api, github-rest-api, netlify-platform, row-level-security, supabase-auth-storage-realtime, role-based-access-supabase, stripe-connect-payments, ★application-security, ★secrets-management, ★ai-agent-safety, pgtap-database-tests |
| `agent-console-engineer` | opus | documentation, git-github-workflow, agent-prompt-design, ★claude-api, ★github-rest-api, serverless-architecture, netlify-functions, netlify-platform, frontend-engineering, application-security, secrets-management, ai-agent-safety, role-based-access-supabase, testing |
| `ui-designer-apple-liquid-glass` | sonnet | documentation, frontend-engineering, web-performance, ★liquid-glass-visual-design, ★design-system-tokens, apple-hig, ux-writing-bilingual, accessibility-wcag |
| `ux-designer-apple-hig` | sonnet | documentation, liquid-glass-visual-design, design-system-tokens, ★apple-hig, ★ux-research-flows, ★ux-writing-bilingual, ★accessibility-wcag, accessibility-testing, cleaning-marketplace-business |
| `qa-engineer` | sonnet | code-review, documentation, agent-evaluation, row-level-security, pwa, ux-writing-bilingual, accessibility-wcag, ★testing, ★pgtap-database-tests, ★accessibility-testing |
| `netlify-engineer` | haiku | documentation, ★git-github-workflow, github-rest-api, serverless-architecture, ★netlify-functions, ★netlify-platform, pwa, web-performance, application-security, secrets-management, testing |
| `payments-engineer` | sonnet | documentation, git-github-workflow, serverless-architecture, netlify-functions, supabase-postgres-modeling, ★stripe-connect-payments, frontend-engineering, application-security, secrets-management, testing, cleaning-marketplace-business |

## 4. How the team works together

1. **orchestrator** receives a goal from the leader and **runs experts in parallel**: first a design wave (**software-architect**, **ux-designer-apple-hig (Wren)** and **ui-designer-apple-liquid-glass (Sable)**).
2. Then a build wave, in parallel on separate files: **supabase-integration-expert**, **mobile-pwa-expert**, **agent-console-engineer**, **payments-engineer** and **netlify-engineer**.
3. Then a gate wave: **security-expert** and **qa-engineer** in parallel. Both must PASS before the leader approves in the Agent Console. Approval commits straight to `main` (D-002) and triggers a production deploy, which costs 15 of the Free plan's 300 monthly credits (D-003), so changes are batched.
4. **agent-builder** reviews how each agent performed and proposes improvements to its `.claude/agents/` file. Those changes are committed **manually** by the leader, never through the Agent Console, because `.claude/**` is on the console's deny-list (doc 04).
5. **All handoffs go through the orchestrator.** Only it has the `Agent` tool (every other agent has `disallowedTools: Agent`). Experts end with `Handoff → <agent-id>: …`, and the orchestrator briefs the next agent.
