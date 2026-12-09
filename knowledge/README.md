# Agent knowledge

Every agent in `.claude/agents/` has its own folder here, and each agent file has a **Before you answer** section telling it to read every file in its folder first and prefer it over memory.

- `docs/` holds reference notes taken from the official documentation. Each note names its source links and the date it was read (December 2026).
- `examples/` holds two or three small worked examples that show what good looks like. Every runnable example was run and passed before it was committed.

| Agent | Official sources | Docs | Example files |
|---|---|---|---|
| [`agent-builder`](agent-builder/) | Claude Code docs (subagents, skills), Anthropic prompting guidance | 3 | 3 |
| [`agent-console-engineer`](agent-console-engineer/) | Claude API docs (Messages, models, streaming, tool use), GitHub REST API (contents, Git Data commits) | 5 | 3 |
| [`mobile-pwa-expert`](mobile-pwa-expert/) | MDN, web.dev (manifest, service worker, install prompts on iOS and Android, web push) | 4 | 6 |
| [`netlify-engineer`](netlify-engineer/) | Netlify docs (functions, limits, environment variables, Blobs, headers, netlify.toml) | 5 | 4 |
| [`orchestrator`](orchestrator/) | Claude Code docs (subagents, agent teams), CleanConnect decisions | 3 | 3 |
| [`payments-engineer`](payments-engineer/) | Stripe docs (Connect destination charges, webhooks, onboarding, idempotency) | 3 | 3 |
| [`qa-engineer`](qa-engineer/) | Playwright docs (best practices, emulation, network mocking, accessibility testing) | 4 | 5 |
| [`security-expert`](security-expert/) | OWASP (Top 10:2025, LLM Top 10, session management), Supabase security, GitHub fine-grained tokens | 5 | 3 |
| [`software-architect`](software-architect/) | Twelve-Factor App, Netlify and Supabase platform docs, ADRs (adr.github.io, Nygard) | 4 | 3 |
| [`supabase-auth-engineer`](supabase-auth-engineer/) | Supabase docs (password auth, Google login, PKCE and redirect URLs, JWT verification, profiles trigger, rate limits), read through search excerpts only because supabase.com was blocked | 4 | 7 |
| [`supabase-integration-expert`](supabase-integration-expert/) | Supabase docs (Auth, RLS, Data REST API, Storage, Realtime), Netlify server-side integration | 6 | 7 |
| [`ui-designer-apple-liquid-glass`](ui-designer-apple-liquid-glass/) | Apple Human Interface Guidelines (materials/Liquid Glass, color, dark mode, accessibility, tab bars) | 4 | 4 |
| [`ux-designer-apple-hig`](ux-designer-apple-hig/) | Apple Human Interface Guidelines (writing, sheets and modality, accessibility, navigation) | 4 | 5 |

## Running the examples
Most examples are self-checking Node scripts: `node <file>.mjs` prints `passed` or throws. Others:
- **supabase-integration-expert:** `examples/run.sh` starts a throwaway local Postgres (needs `initdb`, run it as a non-root user) and runs the SQL with its pgTAP-style tests.
- **supabase-auth-engineer:** `examples/run.sh` runs the profiles SQL test on throwaway Postgres 16 and a Node unit test of `requireSuperAdmin` (real supabase-js, stubbed HTTP; needs npm access for `@supabase/supabase-js`). `03-browser-auth-snippets.js` is not executed.
- **mobile-pwa-expert:** `node examples/run.mjs` (needs Playwright with Chromium).
- **qa-engineer:** `npx playwright test -c examples/playwright.config.mjs` (set `CHROMIUM_ONLY=1` where WebKit isn't installed; CI should run all projects).
- **netlify-engineer:** `python3 examples/01-check-netlify-toml.py`.
- **agent-builder:** `python3 examples/03-validate-team.py .` from the repo root checks every agent, skill and knowledge folder.
- npm packages used: `@anthropic-ai/sdk`, `stripe`, `zod`, `@playwright/test`, `@axe-core/playwright`. No example calls a real API or uses a real key; network calls are replayed through fake `fetch` functions.

## Keeping it current
Platform limits and APIs change. When a note looks out of date, check its source link and ask `agent-builder` to update the note and its example (and re-run it).
