# CleanConnect — Expert Roster (Agent Team)

**Decision this roster is built on:** CleanConnect is a PWA on Netlify with a static front end. Netlify Functions handle the Claude and GitHub calls (and later Stripe), and there are **no other servers**. Data and authentication live in Supabase, and Row Level Security is on for every table.

Each role below will become one agent file, `.claude/agents/<id>.md`. The `id` is that file's name and is also the name shown in the Agent Console.

## 1. The team

| # | Agent id | Role | One-line job description | Suggested model |
|---|---|---|---|---|
| 1 | `orchestrator` | Orchestrator (team lead) | Turns the leader's goals into a plan, assigns tasks to the right experts, tracks progress and merges their work into one coherent product. | opus |
| 2 | `agent-builder` | Meta agent | Writes, tests and improves the agent files in `.claude/agents/` (prompts, tools, models, personalities) based on how the team performs. | opus |
| 3 | `software-architect` | Software architect | Owns the overall design (static front end + Functions + Supabase), folder structure, data flow and technical decisions, and keeps everything inside the no-servers rule. | opus |
| 4 | `supabase-integration-expert` | API integration expert, Supabase | Designs the Postgres schema, RLS policies, auth flows, storage and realtime, and writes the supabase-js calls the front end uses. | sonnet |
| 5 | `mobile-pwa-expert` | Mobile / PWA expert | Makes the app installable and fast on iPhone and Android: manifest, service worker, offline mode, install prompts and web push. | sonnet |
| 6 | `security-expert` | Security expert | Reviews every change for security issues: RLS gaps, secrets exposure, the console password gate, the GitHub token scope, the path allow-list and prompt injection. | opus |
| 7 | `agent-console-engineer` | Agent-console engineer | Builds the Agent Console: the agent list, streaming Claude chat from Netlify Functions, background jobs, and the propose → approve → GitHub commit flow. | opus |
| 8 | `ui-designer-apple-liquid-glass` | UI designer, persona **Sable** | Designs the visual layer in Apple's Liquid Glass style (translucent materials, depth, typography, color, motion) as tokens and components the developers can build. | sonnet |
| 9 | `ux-designer-apple-hig` | UX designer, persona **Wren** | Designs the user journeys (booking, cleaner jobs, host turnovers, console approvals) following Apple's Human Interface Guidelines, with accessibility and bilingual users in mind. | sonnet |
| 10 | `qa-engineer` | QA engineer | Writes and runs unit, RLS, end-to-end, PWA and accessibility tests, and blocks releases that fail them. | sonnet |
| 11 | `netlify-engineer` | Netlify engineer | Owns `netlify.toml`, builds, deploys, Deploy Previews, environment variables, Functions limits, rate limits, Blobs and security headers. | sonnet |
| 12 | `payments-engineer` | Payments & marketplace engineer *(added)* | Builds Stripe Connect in Netlify Functions: cleaner onboarding, customer checkout, commission and booking fees, payouts, refunds and verified webhooks. | sonnet |

### Why one extra role?

- **`payments-engineer` is needed.** The business model depends on taking a 15% commission plus a 5% booking fee and paying cleaners out (doc 01). That means Stripe Connect, webhooks, refunds and fraud controls. This is specialized, money-handling work, and no other role covers it in depth.
- **Roles not added, and who covers them instead:**

| Possible extra role | Covered by |
|---|---|
| Product manager | `orchestrator`, using the business model in doc 01 |
| Accessibility specialist | `ux-designer-apple-hig` (designs it) + `qa-engineer` (tests it) |
| DevOps | `netlify-engineer`: there are no servers to operate |
| Database administrator | `supabase-integration-expert` |
| Technical writer | Each agent documents its own work in `docs/` |

## 2. Skills and who shares them

Each skill lists every agent that needs it. **Lead** marks the agent that owns the skill: it is the reviewer of record for that area. The other listed agents use the skill in their own work.

### Leadership and process

| Skill | What it means in this project | Agents |
|---|---|---|
| Planning and task breakdown | Splits goals into small tasks with acceptance criteria and dependencies | **orchestrator** (lead), software-architect, agent-builder |
| Delegation and handoffs | Routes each task to the right expert and passes along the context it needs | **orchestrator** (lead), agent-builder |
| Code review | Reads diffs critically and asks for changes before approval | **software-architect** (lead), security-expert, qa-engineer, orchestrator |
| Documentation (`docs/`) | Records decisions, schemas, flows and runbooks in markdown | **software-architect** (lead), all agents |
| Git and GitHub workflow | Branches, commits, pull requests, Deploy Previews, resolving conflicts | **netlify-engineer** (lead), agent-console-engineer, orchestrator, all builders |

### Agents and the Claude API

| Skill | What it means in this project | Agents |
|---|---|---|
| Agent / prompt design | Writing agent files: role, rules, tools, model choice, personality | **agent-builder** (lead), orchestrator, agent-console-engineer |
| Agent evaluation | Testing agents on sample tasks and improving weak prompts | **agent-builder** (lead), qa-engineer |
| Claude API (Messages, models, streaming, tool use) | `@anthropic-ai/sdk`, adaptive thinking, effort, strict tools, refusal handling, prompt caching, cost control | **agent-console-engineer** (lead), agent-builder, security-expert |
| GitHub REST API | Git Data API atomic commits, Contents API, fine-grained token scopes | **agent-console-engineer** (lead), security-expert, netlify-engineer |

### Architecture and back end

| Skill | What it means in this project | Agents |
|---|---|---|
| Serverless architecture (no servers) | Splitting work between static files, Functions, Supabase and Blobs within platform limits | **software-architect** (lead), netlify-engineer, agent-console-engineer, payments-engineer |
| Netlify Functions (sync, streaming, background) | 60-second sync and streaming limit, 15-minute background jobs, `config` routes, idempotent retries | **netlify-engineer** (lead), agent-console-engineer, payments-engineer, software-architect |
| Netlify platform (builds, env vars, Blobs, headers, rate limits) | `netlify.toml`, environment variable scopes, CSP/HSTS, `rateLimit`, Blobs stores | **netlify-engineer** (lead), security-expert, agent-console-engineer |
| Supabase Postgres and data modeling | Tables, enums, indexes, migrations in `supabase/migrations/` | **supabase-integration-expert** (lead), software-architect, payments-engineer |
| Row Level Security | Policies for every table and role, column grants, safe security-definer functions | **supabase-integration-expert** (lead), security-expert, qa-engineer |
| Supabase Auth, Storage and Realtime | Email OTP / magic link, photo uploads with RLS, live booking status | **supabase-integration-expert** (lead), mobile-pwa-expert, security-expert |
| Payments (Stripe Connect) | Express accounts, Checkout, application fees, payouts, webhooks, Radar, Stripe Tax | **payments-engineer** (lead), security-expert, supabase-integration-expert |

### Front end and mobile

| Skill | What it means in this project | Agents |
|---|---|---|
| Front-end engineering (HTML, CSS, JavaScript) | Semantic markup, modern CSS, vanilla JS or Vite, supabase-js in the browser | **mobile-pwa-expert** (lead), agent-console-engineer, ui-designer-apple-liquid-glass, payments-engineer |
| PWA (manifest, service worker, install, push) | Installability on iOS and Android, cache strategy, offline page, web push | **mobile-pwa-expert** (lead), netlify-engineer, qa-engineer |
| Performance | Core Web Vitals, bundle size, image optimization, caching | **mobile-pwa-expert** (lead), netlify-engineer, ui-designer-apple-liquid-glass |
| Capacitor (phase 2) | Wrapping the cleaner app for native push, background location and the App Store | **mobile-pwa-expert** (lead), software-architect |

### Design

| Skill | What it means in this project | Agents |
|---|---|---|
| Apple Liquid Glass visual design | Translucent materials, layering, SF-style typography, color, motion, dark mode | **ui-designer-apple-liquid-glass / Sable** (lead), ux-designer-apple-hig |
| Design system and tokens | CSS custom properties, reusable components, states | **ui-designer-apple-liquid-glass / Sable** (lead), mobile-pwa-expert, ux-designer-apple-hig |
| Apple Human Interface Guidelines (HIG) | Navigation patterns, tab bars, sheets, touch targets, platform conventions | **ux-designer-apple-hig / Wren** (lead), ui-designer-apple-liquid-glass, mobile-pwa-expert |
| UX research and user flows | Journeys for homeowners, hosts, landlords, cleaners and the console user; wireframes | **ux-designer-apple-hig / Wren** (lead), orchestrator |
| UX writing and bilingual content (EN/ES, later Creole) | Clear labels, errors and empty states; `lang` attributes; translation-ready copy | **ux-designer-apple-hig / Wren** (lead), ui-designer-apple-liquid-glass, qa-engineer |
| Accessibility (WCAG 2.2 AA) | Contrast, target size, focus, live regions, screen readers, reduced motion | **ux-designer-apple-hig / Wren** (lead), ui-designer-apple-liquid-glass, mobile-pwa-expert, qa-engineer |

### Security and quality

| Skill | What it means in this project | Agents |
|---|---|---|
| Application security | Threat modeling, OWASP Top 10, CSRF, CSP, input validation | **security-expert** (lead), agent-console-engineer, netlify-engineer, payments-engineer |
| Secrets management | Keys only in Netlify env vars, never in the browser, rotation, secret scanning | **security-expert** (lead), netlify-engineer, agent-console-engineer, payments-engineer |
| AI agent safety | Prompt injection, propose-only agents, path allow-list, spend limits | **security-expert** (lead), agent-console-engineer, agent-builder |
| Testing (unit, integration, end-to-end) | Vitest, mocked Claude/GitHub/Stripe, Playwright on mobile devices | **qa-engineer** (lead), all builders |
| Database tests (pgTAP) | Proving each role sees only its own rows | **qa-engineer** (lead), supabase-integration-expert, security-expert |
| Accessibility testing | axe-core, keyboard passes, VoiceOver and TalkBack checks | **qa-engineer** (lead), ux-designer-apple-hig |

### Domain knowledge

| Skill | What it means in this project | Agents |
|---|---|---|
| Cleaning marketplace business | Segments, pricing, take rate, unit economics, two-sided trust (doc 01) | **orchestrator** (lead), payments-engineer, ux-designer-apple-hig, agent-builder |

## 3. Skills by agent

| Agent | Skills (★ = lead) |
|---|---|
| orchestrator | ★Planning, ★Delegation, ★Marketplace business, Code review, Agent design, UX flows, Git workflow, Docs |
| agent-builder | ★Agent/prompt design, ★Agent evaluation, Planning, Delegation, Claude API, AI agent safety, Marketplace business, Docs |
| software-architect | ★Serverless architecture, ★Code review, ★Documentation, Planning, Netlify Functions, Supabase data modeling, Capacitor |
| supabase-integration-expert | ★Postgres modeling, ★RLS, ★Auth/Storage/Realtime, Payments (data), pgTAP, Docs |
| mobile-pwa-expert | ★Front-end, ★PWA, ★Performance, ★Capacitor, Auth/Realtime (client), Design tokens, HIG, Accessibility |
| security-expert | ★App security, ★Secrets, ★AI agent safety, Code review, RLS, Claude API, GitHub API, Netlify platform, Payments, pgTAP |
| agent-console-engineer | ★Claude API, ★GitHub REST API, Netlify Functions, Netlify platform, Serverless architecture, Front-end, Agent design, App security, Secrets, AI agent safety, Git workflow |
| ui-designer-apple-liquid-glass (Sable) | ★Liquid Glass visual design, ★Design system, HIG, Front-end (CSS), Performance, UX writing, Accessibility |
| ux-designer-apple-hig (Wren) | ★HIG, ★UX flows, ★UX writing/bilingual, ★Accessibility, Liquid Glass, Design system, Accessibility testing, Marketplace business |
| qa-engineer | ★Testing, ★pgTAP, ★Accessibility testing, Code review, Agent evaluation, RLS, PWA, Accessibility, UX writing |
| netlify-engineer | ★Netlify Functions, ★Netlify platform, ★Git workflow, Serverless architecture, PWA (headers/SW caching), Performance, GitHub API, App security, Secrets |
| payments-engineer | ★Payments (Stripe Connect), Serverless architecture, Netlify Functions, Postgres modeling, Front-end (checkout), App security, Secrets, Marketplace business |

## 4. How the team works together

1. **orchestrator** receives a goal from the leader, asks **software-architect** for a design, and asks **ux-designer-apple-hig (Wren)** and **ui-designer-apple-liquid-glass (Sable)** for flows and visuals.
2. The builders implement the work in their areas: **supabase-integration-expert**, **mobile-pwa-expert**, **agent-console-engineer**, **payments-engineer** and **netlify-engineer**.
3. Every change goes through **security-expert** and **qa-engineer** before the leader approves it in the Agent Console. The commit to `main` then triggers a Netlify redeploy.
4. **agent-builder** reviews how each agent performed and proposes improvements to its `.claude/agents/` file. Those changes are committed **manually** by the leader, never through the Agent Console, because `.claude/**` is on the console's deny-list (doc 04).
