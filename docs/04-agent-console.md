# 04 — Agent Console: Design, Security, and Long-Running Jobs

The Agent Console is a web app open only to the **`super_admin` role, signed in with Supabase Auth and MFA** ([D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password)), on **its own Netlify project and its own web address** (`<name>.netlify.app`), separate from the customer site ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)). Its code lives under `console/` in this repository, and the customer site contains no console page, function or secret. The hostname is kept out of the repository ([D-014](decisions.md#d-014--the-github-repository-stays-public)). The console:

1. **lists every agent** in `.claude/agents/` with its name, model and personality;
2. lets the user **chat with any agent**; the Claude API is called **only from a Netlify Function**, with the key in an environment variable;
3. lets an agent **propose code changes**, which are committed to GitHub **only after the user clicks Approve**; the push to `main` triggers a Netlify redeploy. Several reviewed proposals can be approved together as one commit and one deploy ([D-006](decisions.md#d-006--one-approve-can-combine-several-proposals-into-one-commit-and-one-deploy)).

## 1. Agent definitions

Each agent is a Markdown file with YAML frontmatter, the same format Claude Code uses for subagents (`name`, `description`, `tools`, `model`). We add one custom field, `personality`. Claude Code ignores fields it doesn't know.

```markdown
---
name: pricing-analyst
description: Prices CleanConnect services for South Florida and checks unit economics.
model: sonnet            # sonnet | opus | haiku | inherit
personality: Precise, numbers-first, bilingual EN/ES, flags assumptions explicitly.
tools: Read, Grep
---
You are CleanConnect's pricing analyst. Read docs/01-business-model.md before answering...
```

**Build step.** `console/scripts/build-agents.mjs` runs during the **console project's** Netlify build. It parses every `../.claude/agents/*.md` file and writes:

- `console/netlify/functions/_generated/agents.public.json`, the agent list: name, description, model, personality. **No system prompts.** It is bundled into the `agents` function and returned **only after the auth guard** (D-016). It is no longer a static file, so the console's static shell holds no data.
- `console/netlify/functions/_generated/agents.server.json`, which contains the system prompts and is bundled only into console functions.

A change under `.claude/agents/` rebuilds only the console project (its `ignore` list), not the customer site.

This way functions don't need filesystem access to the repo at runtime, and the browser never sees agent prompts.

**Model mapping** (the `model` alias in frontmatter → Claude API model ID):

| Frontmatter | API model ID |
|---|---|
| `opus` / `inherit` / missing | `claude-opus-5-5` (default) |
| `sonnet` | `claude-sonnet-5-5` |
| `haiku` | `claude-haiku-5-5` |
| a full ID such as `claude-opus-5-5` | used as-is, if it is in an allow-list |

The Console displays the resolved ID. Prices per million input/output tokens are Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50. Use Haiku or Sonnet for cheap chat agents and Opus for code-proposing agents.

## 2. Request flow

```
Browser (console origin)          Console project Functions             External
────────────────────────          ─────────────────────────             ────────
supabase-js (publishable key) ─────────────────────────────────────────▶ Supabase Auth
  signInWithPassword / signInWithOAuth(google) → aal1                     (no Function hop)
  mfa.challengeAndVerify(TOTP) → aal2 session in sessionStorage
        every /api/* call: Authorization: Bearer <access token>
GET  /api/agents ──────────────▶  guard: getClaims → getUser ∥ ───────▶ Supabase Auth +
                                  profiles.role (caller's token, RLS)      PostgREST
                                  → super_admin AND aal2, else 401/403
                                  → agent list (bundled)
POST /api/agent-chat (SSE) ────▶  guard, budget check ────────────────▶ Claude Messages API
        ◀── text deltas streamed                                        (stream: true)
        ◀── event: proposal {id, files, summary}   (Claude called propose_change tool;
                                                     function validated it and saved it to Blobs)
GET  /api/proposals ───────────▶  guard → pending proposals,
                                  review verdicts, "deploys N/20"
POST /api/proposal-approve ────▶  guard + Origin,
     {proposalIds[], totpCode,    TOTP step-up verified with ─────────▶ Supabase Auth MFA
      ...}                        Supabase (D-016, replaces D-011 pwd),   (caller's token)
                                  deploy-limit check (D-007),
                                  reload every proposal from Blobs,
                                  check security + QA PASS on each,
                                  re-validate all ────────────────────▶ GitHub REST API
                                  one commit to main ◀───────────────── new commit SHA
                                                                         │ push to main
                                                                         ▼
                                                  customer project builds + deploys
                                                  (console project skips: its paths
                                                   are deny-listed for agents, D-012)
```

## 3. Calling Claude from a Netlify Function (TypeScript)

Key decisions, following the Claude API docs:

- Use the official SDK `@anthropic-ai/sdk` with `messages.stream(...)`. Streaming avoids HTTP timeouts and lets us relay tokens to the browser within Netlify's 60-second window.
- Use adaptive thinking (`thinking: { type: "adaptive" }`) and set `output_config.effort` explicitly. Opus 5.5 defaults to `medium`: use `low` for chat agents and `high` for code proposals.
- **Forced tool choice (`tool_choice: {type: "tool"}` / `"any"`) returns a 400 on Opus 5.5 and Sonnet 5.5.** Use `tool_choice: "auto"`, mark the tool `strict: true`, and tell the agent in the system prompt to use `propose_change` for any code change.
- Opt into the server-side **refusal fallback** (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`), and always check `stop_reason` (`refusal`, `max_tokens`) before acting on content.
- Parse tool input as JSON and **validate it against the schema ourselves** before using it.

```ts
// console/netlify/functions/agent-chat.mts
import Anthropic from "@anthropic-ai/sdk";
import type { Config, Context } from "@netlify/functions";
import { requireSuperAdmin } from "./_lib/auth.ts";            // D-016 guard: token + role + aal2
import { checkBudget, recordUsage } from "./_lib/budget.ts";
import { getAgent, resolveModel } from "./_lib/agents.ts";
import { validateProposal, saveProposal } from "./_lib/proposals.ts";

const client = new Anthropic({ apiKey: Netlify.env.get("ANTHROPIC_API_KEY") });

const proposeChange = {
  name: "propose_change",
  description: "Propose file changes for the human to review. Nothing is committed until they approve.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary", "files"],
    properties: {
      summary: { type: "string", description: "One-paragraph explanation of the change and why." },
      files: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["path", "action", "content"],
          properties: {
            path: { type: "string", description: "Repo-relative path, e.g. public/css/app.css" },
            action: { type: "string", enum: ["create", "update", "delete"] },
            content: { type: "string", description: "Full new file contents (empty for delete)." },
          },
        },
      },
    },
  },
} as const;

export default async (req: Request, context: Context) => {
  const auth = await requireSuperAdmin(req, context);  // first line in EVERY console function
  if (!auth.ok) return auth.response;                  // 401 / 403 / 503, generic body, no-store
  const { agentName, messages } = await req.json();    // messages: prior turns from the browser
  const agent = getAgent(agentName);                    // 404 if unknown
  if (!agent) return new Response("Unknown agent", { status: 404 });
  if (!(await checkBudget())) return new Response("Daily budget reached", { status: 429 });

  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        const stream = client.beta.messages.stream({
          model: resolveModel(agent.model),
          max_tokens: 32000,
          thinking: { type: "adaptive" },
          output_config: { effort: agent.canPropose ? "high" : "low" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: agent.systemPrompt,
          tools: agent.canPropose ? [proposeChange] : [],
          tool_choice: { type: "auto" },
          messages,
        });
        stream.on("text", (delta) => send("text", delta));
        const final = await stream.finalMessage();
        await recordUsage(final.usage);
        if (final.stop_reason === "refusal") { send("error", "The model declined this request."); return; }
        if (final.stop_reason === "max_tokens") send("warning", "Reply was cut off.");
        for (const block of final.content) {
          if (block.type === "tool_use" && block.name === "propose_change") {
            const result = validateProposal(block.input);          // schema + allow-list + size limits
            if (!result.ok) { send("proposal_rejected", result.errors); continue; }
            const id = await saveProposal({ agent: agent.name, ...result.value }); // Blobs, status "pending"
            send("proposal", { id, ...result.value });
          }
        }
        send("done", { stop_reason: final.stop_reason });
      } catch (err) {
        send("error", "Agent call failed.");  // never echo upstream error bodies or secrets
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
};

export const config: Config = {
  path: "/api/agent-chat",
  method: "POST",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
```

The browser reads the response with `fetch` plus a `ReadableStream` reader (`EventSource` only supports GET), and appends text to an `aria-live="polite"` region.

## 4. Approve → commit → redeploy

1. The UI lists pending proposals (`GET /api/proposals`) and shows each proposed file as a **diff** against the current file, fetched through a guarded function (`/api/file`) that reads it from GitHub, plus the agent's summary. The leader selects one or more proposals ([D-006](decisions.md#d-006--one-approve-can-combine-several-proposals-into-one-commit-and-one-deploy)). Buttons: **Approve & commit**, **Reject**. The header shows **"deploys N/20"** ([D-007](decisions.md#d-007--monthly-production-deploy-limit-warn-at-14-stop-at-20)).
   - **Approve stays disabled** until `security-expert` and `qa-engineer` have both recorded **PASS** for every selected proposal, and while two selected proposals change the same file.
   - Verdicts are stored on the proposal record in Blobs and written **only server-side**: `agent-chat` gives those two agents a `record_review` tool (`{proposal_id, verdict: "PASS" | "FAIL", notes, role_sql_reviewed}`) and saves the result. The browser can't set a verdict ([D-010](decisions.md#d-010--review-verdicts-test-files-and-batch-size)). **No agent reviews its own proposal** (Vera G1 F37; `qa-engineer` can both propose and review): `record_review` refuses it and audits `review_refused`, and Approve ignores and refuses such a verdict (`409 self_review`). A console QA verdict is a diff review only; the test gates are the Netlify build and CI (D-008).
2. `POST /api/proposal-approve {proposalIds: [...], acknowledgeWarning?, override?}`:
   - runs the auth guard (`Authorization: Bearer` token, `super_admin`, `aal2`, [D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password)) and checks that `Origin` equals the console's own origin (`new URL(context.site.url).origin`; no hostname is hard-coded, D-012);
   - **step-up before any other work (D-016, keeps the intent of [D-011](decisions.md#d-011--password-required-at-every-approve); awaiting leader confirmation):** the body carries `totpCode`. The function creates an MFA challenge for the caller's verified TOTP factor and verifies the code with Supabase Auth, using the caller's own token and the publishable key, then discards the session it gets back. A wrong code returns `403` and increments a per-user failure counter in Blobs; 5 failures lock Approve for 15 minutes. **Each code is single-use** (Vera G1 F43): before it is sent to Supabase the code is claimed in the `lockouts` store (a salted SHA-256 hash and its 30 s time step, kept for 3 steps, written with an etag); a repeat is refused with `403 code_reused`, audited as `totp_reused`, and never reaches Supabase. A code is used up even if the Approve is then refused, so a retry needs the next code. Fallback, if the T1 spike rules out server-side verify: the console runs `mfa.challengeAndVerify` just before Approve, and the function requires a `totp` entry in the token's `amr` claim no older than 120 s;
   - **deploy-limit check (D-007)** against the monthly counter (see below): from 14 the request must carry `acknowledgeWarning: true`; at 20 it is refused unless `override` carries the typed confirmation **and** the request's TOTP code verifies (D-016; previously the console password);
   - loads **every** proposal **from Blobs** (never from the request body, so the browser cannot change approved content) and checks that each is `pending` and younger than 24 hours;
   - checks **server-side** that each proposal has a recorded PASS from both `security-expert` and `qa-engineer`, neither recorded by the agent that made the proposal (it doesn't trust the button state); a proposal that needs the **explicit security verdict** (§5 flags) also needs `role_sql_reviewed: true` on the security PASS, recomputed from the content, not from stored flags;
   - refuses the batch if it touches more than **20 files** in total across all its proposals (D-010), so the commit fits in the function's 60 s limit;
   - refuses the batch if two proposals touch the same path; they must first be merged into one reviewed proposal;
   - **re-validates each proposal**: allow-list and deny-list (§5, D-005), size limits, secret patterns, and that it still applies to the current `main` (every file it updates or deletes is unchanged since the diff was shown, and every file it creates still doesn't exist);
   - **all-or-nothing:** if any check fails for any proposal, nothing is committed and the response names the failing proposal and rule (generic wording, no upstream bodies);
   - commits all files of all proposals as **one atomic commit** using the Git Data API:
     1. `GET /repos/{o}/{r}/git/ref/heads/main` → base commit SHA
     2. `GET /repos/{o}/{r}/git/commits/{sha}` → base tree SHA
     3. `POST /repos/{o}/{r}/git/trees` with `base_tree` and the changed paths of every proposal (inline `content`; `sha: null` deletes a file)
     4. `POST /repos/{o}/{r}/git/commits` with a message listing every proposal id and agent (`agent(<name>): <summary> [<proposal-id>]`, one line each), plus the `Approved-by:` trailer
     5. `PATCH /repos/{o}/{r}/git/refs/heads/main` with the new SHA (non-force, so the update fails if `main` moved; then the batch is refused and the proposals must be refreshed and reviewed again, per D-002)
   - increments the deploy counter, marks every proposal `committed` with the commit SHA, and writes one audit-log entry listing all proposal ids.
3. Netlify's continuous deployment runs both projects' `ignore` commands on the push to `main`. Approved proposals only touch agent-allowed paths, which are never in the console's list, so **only the customer site builds** (or nothing, for a `docs/`, `supabase/` or `tests/e2e/`-only batch). The build runs the required tests and publishes only if they pass ([D-008](decisions.md#d-008--tests-run-in-the-netlify-build-github-actions-ci-is-added-by-hand)). The console can link to the deploy, or poll the Netlify API with a read-only token (optional).

**Monthly deploy counter ([D-007](decisions.md#d-007--monthly-production-deploy-limit-warn-at-14-stop-at-20), refined by [D-015](decisions.md#d-015--guarded-ignore-commands-the-deploy-counter-counts-successful-production-deploys-only)).** The counter tracks **successful production deploys only**. Failed builds and rollbacks don't count, because Netlify provisionally charges them 0 credits (D-015, still to verify on the official page). `proposal-approve` keeps the count in a Netlify Blobs store (`deploys`, one key per billing cycle, `consistency: "strong"`). The count resets at the start of each **Netlify billing cycle**, not on the first of the calendar month. The cycle start date is an open item: the leader is confirming it in the Netlify billing UI (D-015). The counter is incremented only after the ref update succeeds, and **only if the batch touches a customer build path**. That path list is the same as in the customer `ignore` command (D-015 guarded form) and is kept in one constant in `console/netlify/functions/_lib/deploys.ts`, with a test that compares it with the path list in `netlify.toml`. A `docs/`-only batch costs no credits and doesn't count. Because the counter is incremented before the build result is known, a failed build is overcounted until the next reconciliation, which errs on the safe side. The Blobs store lives on the console project (Blobs are per project, D-012).

| Count before Approve | Behavior |
|---|---|
| 0–13 | Normal Approve (with the usual confirmation) |
| 14–19 | Soft warning on every Approve; the leader must acknowledge it, and the server requires `acknowledgeWarning: true` |
| 20 or more | **Hard stop.** Refused unless the leader gives a separate manual authorization: a **fresh TOTP code** (verified like every Approve, counting toward the same failure lockout; D-016, previously the console password) **plus a typed confirmation phrase**. Each override is written to the audit log with the user id |

The counter only sees console commits. The leader's own pushes, **console-project deploys** (leader commits under `console/`, `agent-builder` changes under `.claude/agents/`) and any push that changes both trees (2 deploys, 30 credits) also cost credits from the same team pool (assumed per team, to confirm), so `netlify-engineer` reconciles the counter with the Netlify usage dashboard every release (D-007). Reconciling means setting the counter to the number of **successful** production deploys in the current billing cycle across both projects. Failed builds and rollbacks are left out (D-015). Past 20 deploys, the Free plan's credits are used up: the override is for when the leader has bought more credits or upgraded, not a way around the plan limit.

**Simpler alternative for single-file changes:** `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, base64 `content`, the current blob `sha` (required when updating) and `branch`. GitHub warns that parallel create/update/delete calls on this endpoint conflict, so calls must be serial. A multi-file proposal would produce several commits and several deploys, which is why the Git Data API is preferred.

**Decided ([D-002](decisions.md#d-002--approved-agent-changes-are-committed-straight-to-main), refined by [D-006](decisions.md#d-006--one-approve-can-combine-several-proposals-into-one-commit-and-one-deploy) and [D-007](decisions.md#d-007--monthly-production-deploy-limit-warn-at-14-stop-at-20)):** Approve commits **straight to `main`**. Each approval is one production deploy, which costs 15 of the Free plan's 300 monthly credits ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)), so agents batch related changes into one proposal and the leader approves several proposals together. The branch + Deploy Preview variant (`agent/<proposal-id>`, Approve = merge) is deferred until there is more than one approver.

## 5. Security model

| Control | Implementation |
|---|---|
| **Origin isolation ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address))** | The console is a separate Netlify project on its own `<name>.netlify.app` host. `netlify.app` is on the Public Suffix List, so the console is a different **origin and site** from the customer app. Agent-writable customer JavaScript can't read the console's pages, can't share its service worker or storage, and can't read its Supabase session (storage is per origin). The console has no service worker or manifest, and it sends `Cross-Origin-Opener-Policy: same-origin` and `frame-ancestors 'none'`. Console secrets, functions, Blobs and rate-limit rules exist only on the console project |
| **Supabase role check (replaces the password gate, [D-016](decisions.md#d-016--supabase-auth-for-everyone-the-super_admin-role-replaces-the-console-password))** | The console signs in with Supabase Auth (email + password or Google) and then TOTP, from the browser straight to Supabase with the publishable key. The session lives in `sessionStorage` on the console origin (separate from the customer site's session), so closing the tab drops it. There is no sign-up or password reset on the console, and a 15-minute idle sign-out runs in the browser (best-effort; server-side session time-boxes are a Supabase Pro feature, to verify). **Every console function calls `requireSuperAdmin` first:** `Authorization: Bearer` token → `getClaims` (signature and expiry via the public JWKS, asymmetric keys) → `getUser` (session not signed out, user not banned) in parallel with `profiles.role` read with the caller's own token (RLS) → `role = 'super_admin'` **and** `aal = 'aal2'`. Anything else returns `401`/`403`, and a Supabase outage returns `503`: deny by default. No secret key, no JWT secret, no cookie. The role is read on every request, so a demotion applies on the next call. The sign-in form allows paste and password managers (WCAG 2.2 3.3.8) |
| **Step-up at Approve** | A fresh TOTP code in every Approve body, verified server-side with Supabase Auth before any other work (D-016, keeps D-011's intent; awaiting leader confirmation). It works for Google accounts, which have no password. A stolen token or a script running in the console can't produce the code |
| **Brute-force protection** | Password guessing at sign-in hits **Supabase Auth's own rate limits** (per IP, set in the dashboard), because sign-in never passes through our functions. TOTP guessing at Approve: the platform rule on `proposal-approve` (10 / 60 s) plus a per-user Blobs counter that locks Approve for 15 minutes after 5 wrong codes |
| **CSRF** | **Not applicable by construction (D-016):** no cookie and no ambient credential. Browsers never attach the `Authorization` header by themselves, a cross-origin request that sets it triggers a CORS preflight, and console functions never send `Access-Control-Allow-*`. The `X-CC-CSRF` header is dropped as redundant. `Origin` equal to `context.site.url` is still checked on every state-changing call as a cheap second layer |
| **Token theft (XSS)** | The trade-off of bearer tokens: the session is readable by scripts on the console origin. Controls: strict console CSP (`script-src 'self'`, no third-party scripts), console code is leader-only (D-012), `aal2` on every call, a TOTP code at Approve. **Cross-origin token replay:** a Supabase token isn't bound to an origin, so a token stolen on the customer site (agent-written JS, F7) would be valid project-wide. The `aal2` requirement blocks it, because the customer site never steps up to `aal2`. Recommended: a dedicated `super_admin` account used only on the console (awaiting leader confirmation) |
| **No secrets in the browser** | The Claude key and GitHub token exist only in Netlify environment variables scoped to Functions. The browser holds only the Supabase URL and publishable key (`config.js`), its own session, the guarded agent list (no prompts) and SSE text. Error messages are generic, and upstream error bodies are never relayed. `SUPABASE_SECRET_KEY` is never set on any project |
| **Fine-grained GitHub token** ([D-004](decisions.md#d-004--github-access-via-a-fine-grained-personal-access-token)) | Resource owner: you. **Repository access: "Only select repositories" → this one repository.** Permissions: **Contents: Read and write** (required by the contents/git endpoints) and Metadata: Read (mandatory). **No Workflows permission**, so the token cannot change `.github/workflows/*`, and **no** Administration, Secrets or Actions permissions. Expiration: 90 days, with a calendar reminder to rotate. Optionally add a branch ruleset that lets only this token's user push to `main` |
| **Path allow-list** (enforced in `validateProposal` and again at approval) | **Allow:** `public/**` (HTML/CSS/JS/images), `docs/**`, `supabase/migrations/**` (the security-expert checks every migration for RLS, grant and `security definer` changes before it is shown for approval, D-005), `supabase/tests/**` (pgTAP, D-010), `tests/e2e/**` (Playwright; it does not run in the Netlify build). **Deny (always wins, [D-005](decisions.md#d-005--agents-may-not-change-the-files-that-protect-the-approval-process), [D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)):** **`console/**`** (the whole console project: UI, functions, `console/netlify.toml`, `console/package.json` and lockfile, build scripts, tests), `public/console.html`, `public/js/console*.js`, `public/css/console*.css` (the console no longer lives there, and these stay denied so no console look-alike can appear on the customer site), `public/sw.js` (a bad service worker reaches every installed phone), `public/_headers`, `public/_redirects` (they could weaken the CSP or reroute `/api/*`), `.claude/**` (agents can't rewrite themselves), `netlify/functions/**` (customer server code, Stripe in phase 2), `netlify.toml` (headers/CSP/redirects), `scripts/**` (they run at build time), `package.json` / lockfiles (supply chain), `.github/**`, `.env*`, any dotfile, **`tests/unit/**` and `tests/helpers/**`** (they run inside the Netlify build through `npm run test:netlify`, D-005/D-008; Vera G1 F36), any other `tests/` path, `supabase/tests/profiles_rls.test.sql` and other role-protecting pgTAP files (D-018), `supabase/config.toml`, root files such as `README.md`, `knowledge/**`. A proposal that touches any denied path is rejected as a whole, never partly applied. Normalize each path first: reject absolute paths, `..`, backslashes, URL-encoded characters, NUL bytes and paths longer than 200 characters; reject a final path whose extension is not in `{.html,.css,.js,.mjs,.json,.md,.svg,.sql,.txt}` (text only: content is UTF-8, so images go through the leader). **Explicit security verdict** (D-018, Vera G1 F36/F38; Approve stays blocked until the security PASS carries `role_sql_reviewed: true`): **every** file under `supabase/migrations/**` (over-flagging is intended: keyword checks can be dodged with dynamic SQL), any SQL mentioning roles, grants, policies or `profiles` (and any deleted SQL file), and any `public/**` `.js`/`.mjs` line that could reach Node or server APIs when the leader's unit tests import it in the build (Vera G1 F36/F48): `node:`, `child_process`, `require(`, `process`, `Buffer`, `getBuiltinModule`, `writeFile`, `globalThis`, `global`, any `constructor` access (a class constructor definition line is exempt), `import.meta`, `eval`, `Function`, `prepareStackTrace`, a non-literal `import(…)`, or an import specifier that is not a relative path staying inside `public/` (bare names such as `'fs'`, `data:`/`https:`/`file:` URLs, absolute paths, `node_modules`, `#` subpaths and query strings are flagged; only `@supabase/supabase-js` is allowed bare). The flagged lines are shown in the proposal detail. This is a **review tripwire, not a sandbox**: code that rebuilds a name at run time (for example a computed key that spells `constructor`) cannot be caught by pattern matching, so the customer build must hold nothing worth stealing (no secret scoped to Builds, no GitHub token) and should not let test code rewrite build output or build scripts (open item for netlify-engineer and security-expert: run the unit tests under Node's permission model or before output is generated, then verify) |
| **Size limits** | At most 10 files and 200 KB per proposal, and 100 KB per file |
| **Content checks** | Reject proposals containing strings that look like secrets (`sk-ant-`, `github_pat_`, `sb_secret_`, private-key headers). Warn in the UI when `.js` changes add new external origins or `<script src=` |
| **Prompt injection** | Agent output is untrusted. The model can only *propose*; a human reviews the diff; deny-listed paths are enforced in code, not in the prompt. Don't give agents tools that fetch arbitrary URLs. Treat repo files fed to agents as data |
| **Rate limits and spend caps** | The Netlify Free plan allows only **2** `config.rateLimit` rules per project ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)). The console project uses its 2 on `agent-chat` (20/min) and `proposal-approve` (10/min) (D-016; `console-login` no longer exists). Every other endpoint (job start 5/min, …) uses a counter in Blobs keyed by **user id** and IP hash; a daily token budget counter in Blobs (`AGENT_DAILY_TOKEN_BUDGET`) checked before every call; set a monthly spend limit on the Anthropic Console workspace that holds the key; `max_tokens` capped per agent |
| **Audit log** | Append-only Blobs entries `{ts, user_id, session_id, ip_hash, action, agent, proposalIds, commitSha}`. The identity is the Supabase user id (`sub`), never an email address or a token (D-016). Logged: auth denials (401/403) on console functions, step-up failures and lockouts, proposals, review verdicts, approvals (one entry per batch), rejections, deploy-limit warnings acknowledged and deploy-limit overrides (D-007). Sign-ins themselves are in the Supabase Auth logs |
| **Transport and headers** | HTTPS only; HSTS; console CSP `default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` (the console never talks to Claude or GitHub directly); `Cross-Origin-Opener-Policy: same-origin`; `Referrer-Policy: no-referrer`; `Cache-Control: no-store` on every console page and function response (functions set their own headers, because `netlify.toml` headers don't apply to them). The customer site's CSP never lists the console origin, and its service worker never caches `/api/*` |
| **Least data** | Don't send customer personal data to agents. Console chats are stored only in the browser (sessionStorage) unless you choose to persist them |

## 6. Handling long agent jobs within Netlify's time limits

| Job length | Pattern |
|---|---|
| **< ~50 s** (most chat turns) | **Streaming synchronous function** (`agent-chat`). Text appears immediately; the 60-second limit covers the whole stream, so keep `effort` low for chat agents and cap `max_tokens` |
| **50 s – 15 min** (large refactors, multi-step tool loops) | **Background function** (`agent-job`, `config.background = true`):<br>1. The browser calls `POST /api/agent-job-start` (a sync function). It runs the guard, creates `jobId`, writes `{status:"queued"}` to Blobs (`jobs` store) and invokes `/api/agent-job`, forwarding the caller's `Authorization: Bearer` token. The background function runs **the same guard** (D-016). The old internal HMAC signature needed `SESSION_SECRET` and is dropped. If a Netlify retry arrives after the token expired, the guard fails closed and the job is marked `failed: sign in again`.<br>2. The background function runs the Claude loop (streaming to the SDK so the HTTP request never times out) and writes progress (`{status:"running", partialText, step}`) and the final result or proposal to Blobs, using `consistency: "strong"` for status reads.<br>3. The browser polls `GET /api/job-status?id=…` every 2–3 s and shows progress.<br>4. **Idempotency:** Netlify retries failed background invocations after 1 and 2 minutes, so the function checks for an existing result for `jobId` before starting and never commits anything itself. Approval is always a separate, human-triggered call |
| **> 15 min or multi-session** | Split into steps (plan → per-file edits), each its own background invocation that chains the next; or move the agent loop to Claude **Managed Agents**, where Anthropic hosts the loop and sandbox, and keep Netlify only for auth, the UI and the approve-and-commit step |

Prompt-caching the stable agent system prompts (`cache_control` on the system block) cuts cost and latency on repeated chats with the same agent.

## 7. Minimal endpoint list

Every endpoint below exists **only on the console project's origin** (`console/netlify/functions/`, D-012). On the customer domain these paths return 404. Rate limits marked *(platform)* use the console project's 2 Netlify rules on the Free plan. The customer project has its own 2, which are unassigned. The other limits are enforced by Blobs counters inside the function.

**Auth column (D-016):** "guard" means `Authorization: Bearer <Supabase access token>`, then `getClaims` + `getUser` + `profiles.role` read with the caller's token, then `super_admin` and `aal2`. Otherwise `401`/`403`, or `503` if Supabase can't be reached. There is no login or logout endpoint: sign-in and sign-out go from the browser straight to Supabase Auth.

| Endpoint | Type | Auth | Rate limit |
|---|---|---|---|
| `GET /api/agents` | sync | guard | 60 / 60 s |
| `POST /api/agent-chat` | sync, streaming | guard | 20 / 60 s *(platform)* |
| `POST /api/agent-job-start` → `/api/agent-job` | sync → background | guard → same guard on the forwarded token | 5 / 60 s |
| `GET /api/job-status` | sync | guard | 60 / 60 s |
| `GET /api/file?path=` (for diffs; allow-listed paths only) | sync | guard | 60 / 60 s |
| `GET /api/proposals` (pending proposals, review verdicts, deploy count) | sync | guard | 60 / 60 s |
| `POST /api/proposal-approve` (one or more `proposalIds`) | sync | guard + Origin + **TOTP code on every Approve** (D-016, replaces the D-011 password; awaiting leader confirmation); a D-007 override also needs the typed confirmation | 10 / 60 s *(platform)* + per-user lockout after 5 wrong codes |
| `POST /api/proposal-reject` | sync | guard + Origin | 10 / 60 s |

## Sources

- Claude API, Messages — https://platform.claude.com/docs/en/api/messages
- Claude API, Models overview — https://platform.claude.com/docs/en/about-claude/models/overview
- Claude API, Tool use — https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- Claude API, Streaming — https://platform.claude.com/docs/en/build-with-claude/streaming
- Claude API, Refusals and fallback — https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
- Claude Code subagents (frontmatter format) — https://code.claude.com/docs/en/sub-agents
- Netlify Functions API (streaming, background, rateLimit) — https://docs.netlify.com/build/functions/api/
- Netlify Background Functions — https://docs.netlify.com/build/functions/background-functions/
- Netlify rate limiting — https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Netlify Blobs — https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Netlify environment variables — https://docs.netlify.com/build/functions/environment-variables/
- Netlify monorepos (base directory, several projects from one repo) — https://docs.netlify.com/build/configure-builds/monorepos/
- Public Suffix List (`netlify.app`) — https://publicsuffix.org/list/
- MDN, `Set-Cookie` (`__Host-` prefix, `SameSite`) — https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- GitHub REST, repository contents (create/update file; serial-use warning) — https://docs.github.com/en/rest/repos/contents
- GitHub REST, Git database (trees, commits, refs) — https://docs.github.com/en/rest/git
- GitHub, managing fine-grained personal access tokens — https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- OWASP Top 10 for LLM Applications (prompt injection, excessive agency) — https://genai.owasp.org/llm-top-10/
- Supabase, JWT signing keys and `getClaims` — https://supabase.com/docs/guides/auth/signing-keys · https://supabase.com/docs/reference/javascript/auth-getclaims
- Supabase, MFA (TOTP, `aal`, `amr`) — https://supabase.com/docs/guides/auth/auth-mfa
- Supabase, Auth rate limits — https://supabase.com/docs/guides/auth/rate-limits
- MDN, CORS preflight — https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
- OWASP Session Management Cheat Sheet (idle and absolute timeouts) — https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
