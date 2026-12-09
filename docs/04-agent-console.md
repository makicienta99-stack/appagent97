# 04 — Agent Console: Design, Security, and Long-Running Jobs

The Agent Console is a password-protected web app on **its own Netlify project and its own web address** (`<name>.netlify.app`), separate from the customer site ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)). Its code lives under `console/` in this repository, and the customer site contains no console page, function or secret. The hostname is kept out of the repository ([D-014](decisions.md#d-014--the-github-repository-stays-public)). The console:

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

- `console/public/agents.json`, the agent list: name, description, model, personality. **No system prompts.** It is served only on the console origin.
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
POST /api/console-login ───────▶  verify scrypt hash, rate-limit
        ◀── Set-Cookie: __Host-cc_console=<HMAC-signed, 8h>; HttpOnly; Secure; SameSite=Strict; Path=/
GET  /api/agents ──────────────▶  require session → agents.json
POST /api/agent-chat (SSE) ────▶  require session, budget check ──────▶ Claude Messages API
        ◀── text deltas streamed                                        (stream: true)
        ◀── event: proposal {id, files, summary}   (Claude called propose_change tool;
                                                     function validated it and saved it to Blobs)
GET  /api/proposals ───────────▶  require session → pending proposals,
                                  review verdicts, "deploys N/20"
POST /api/proposal-approve ────▶  require session + CSRF header + Origin,
     {proposalIds[], password,    password re-entry (D-011),
      ...}                        deploy-limit check (D-007),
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
import { requireSession, checkBudget, recordUsage } from "./_lib/auth.ts";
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
  const session = await requireSession(req);           // 401 if missing/invalid
  if (!session) return new Response("Unauthorized", { status: 401 });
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

1. The UI lists pending proposals (`GET /api/proposals`) and shows each proposed file as a **diff** against the current file, fetched through a session-protected function that reads it from GitHub, plus the agent's summary. The leader selects one or more proposals ([D-006](decisions.md#d-006--one-approve-can-combine-several-proposals-into-one-commit-and-one-deploy)). Buttons: **Approve & commit**, **Reject**. The header shows **"deploys N/20"** ([D-007](decisions.md#d-007--monthly-production-deploy-limit-warn-at-14-stop-at-20)).
   - **Approve stays disabled** until `security-expert` and `qa-engineer` have both recorded **PASS** for every selected proposal, and while two selected proposals change the same file.
   - Verdicts are stored on the proposal record in Blobs and written **only server-side**: `agent-chat` gives those two agents a `record_review` tool (`{proposalId, verdict: "PASS" | "FAIL", notes}`) and saves the result. The browser can't set a verdict ([D-010](decisions.md#d-010--review-verdicts-test-files-and-batch-size)). A console QA verdict is a diff review only; the test gates are the Netlify build and CI (D-008).
2. `POST /api/proposal-approve {proposalIds: [...], acknowledgeWarning?, override?}`:
   - requires the session cookie **and** a custom header (`X-CC-CSRF` with the token from login), and checks that `Origin` equals the console's own origin (`new URL(context.site.url).origin`; no hostname is hard-coded, D-012);
   - checks the re-entered console password against `CONSOLE_PASSWORD_HASH` before any other work ([D-011](decisions.md#d-011--password-required-at-every-approve));
   - **deploy-limit check (D-007)** against the monthly counter (see below): from 14 the request must carry `acknowledgeWarning: true`; at 20 it is refused unless `override` carries the re-entered console password and the typed confirmation;
   - loads **every** proposal **from Blobs** (never from the request body, so the browser cannot change approved content) and checks that each is `pending` and younger than 24 hours;
   - checks **server-side** that each proposal has a recorded PASS from both `security-expert` and `qa-engineer` (it doesn't trust the button state);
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
3. Netlify's continuous deployment runs both projects' `ignore` commands on the push to `main`. Approved proposals only touch agent-allowed paths, which are never in the console's list, so **only the customer site builds** (or nothing, for a `docs/`, `supabase/` or `tests/`-only batch). The build runs the required tests and publishes only if they pass ([D-008](decisions.md#d-008--tests-run-in-the-netlify-build-github-actions-ci-is-added-by-hand)). The console can link to the deploy, or poll the Netlify API with a read-only token (optional).

**Monthly deploy counter ([D-007](decisions.md#d-007--monthly-production-deploy-limit-warn-at-14-stop-at-20), refined by [D-015](decisions.md#d-015--guarded-ignore-commands-the-deploy-counter-counts-successful-production-deploys-only)).** The counter tracks **successful production deploys only**. Failed builds and rollbacks don't count, because Netlify provisionally charges them 0 credits (D-015, still to verify on the official page). `proposal-approve` keeps the count in a Netlify Blobs store (`deploys`, one key per billing cycle, `consistency: "strong"`). The count resets at the start of each **Netlify billing cycle**, not on the first of the calendar month. The cycle start date is an open item: the leader is confirming it in the Netlify billing UI (D-015). The counter is incremented only after the ref update succeeds, and **only if the batch touches a customer build path**. That path list is the same as in the customer `ignore` command (D-015 guarded form) and is kept in one constant in `console/netlify/functions/_lib/deploys.ts`, with a test that compares it with the path list in `netlify.toml`. A `docs/`-only batch costs no credits and doesn't count. Because the counter is incremented before the build result is known, a failed build is overcounted until the next reconciliation, which errs on the safe side. The Blobs store lives on the console project (Blobs are per project, D-012).

| Count before Approve | Behavior |
|---|---|
| 0–13 | Normal Approve (with the usual confirmation) |
| 14–19 | Soft warning on every Approve; the leader must acknowledge it, and the server requires `acknowledgeWarning: true` |
| 20 or more | **Hard stop.** Refused unless the leader gives a separate manual authorization: the **console password re-entered** (checked like login, counting toward the same failure lockout) **plus a typed confirmation phrase**. Each override is written to the audit log |

The counter only sees console commits. The leader's own pushes, **console-project deploys** (leader commits under `console/`, `agent-builder` changes under `.claude/agents/`) and any push that changes both trees (2 deploys, 30 credits) also cost credits from the same team pool (assumed per team, to confirm), so `netlify-engineer` reconciles the counter with the Netlify usage dashboard every release (D-007). Reconciling means setting the counter to the number of **successful** production deploys in the current billing cycle across both projects. Failed builds and rollbacks are left out (D-015). Past 20 deploys, the Free plan's credits are used up: the override is for when the leader has bought more credits or upgraded, not a way around the plan limit.

**Simpler alternative for single-file changes:** `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, base64 `content`, the current blob `sha` (required when updating) and `branch`. GitHub warns that parallel create/update/delete calls on this endpoint conflict, so calls must be serial. A multi-file proposal would produce several commits and several deploys, which is why the Git Data API is preferred.

**Decided ([D-002](decisions.md#d-002--approved-agent-changes-are-committed-straight-to-main), refined by [D-006](decisions.md#d-006--one-approve-can-combine-several-proposals-into-one-commit-and-one-deploy) and [D-007](decisions.md#d-007--monthly-production-deploy-limit-warn-at-14-stop-at-20)):** Approve commits **straight to `main`**. Each approval is one production deploy, which costs 15 of the Free plan's 300 monthly credits ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)), so agents batch related changes into one proposal and the leader approves several proposals together. The branch + Deploy Preview variant (`agent/<proposal-id>`, Approve = merge) is deferred until there is more than one approver.

## 5. Security model

| Control | Implementation |
|---|---|
| **Origin isolation ([D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address))** | The console is a separate Netlify project on its own `<name>.netlify.app` host. `netlify.app` is on the Public Suffix List, so the console is a different **origin and site** from the customer app. Agent-writable customer JavaScript can't read the console's pages, can't share its service worker or storage, and can't send its `SameSite=Strict` cookie. The console has no service worker or manifest, and it sends `Cross-Origin-Opener-Policy: same-origin` and `frame-ancestors 'none'`. Console secrets, functions, Blobs and rate-limit rules exist only on the console project |
| **Password gate** | Only a **scrypt hash** of the password is stored (`CONSOLE_PASSWORD_HASH`, using Node's `crypto.scrypt` with a random salt). Compare with `crypto.timingSafeEqual`. On success, set an HMAC-signed cookie (`SESSION_SECRET`) named **`__Host-cc_console`**: `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`, with **no `Domain`** attribute (the `__Host-` prefix makes the browser enforce this), so it is bound to the console host only (D-012). Every console function verifies the signature and expiry server-side. The page must allow pasting and password managers (WCAG 2.2 *Accessible Authentication*). **Upgrade path:** replace the shared password with Supabase Auth plus an `admin` role check and TOTP MFA |
| **Brute-force protection** | `config.rateLimit` on `console-login` (e.g. 5 requests / 60 s per IP), plus a failure counter in Blobs that locks out for 15 minutes after 10 failures |
| **CSRF** | Cross-site `SameSite=Strict` cookie + a required custom header (`X-CC-CSRF`, which forces a CORS preflight; console functions never send `Access-Control-Allow-*`) + `Origin` equal to `context.site.url` on every state-changing call + password re-entry at Approve (D-011) |
| **No secrets in the browser** | Claude key, GitHub token and password hash exist only in Netlify environment variables scoped to Functions. The browser gets only `agents.json` (no prompts) and SSE text. Error messages are generic, and upstream error bodies are never relayed |
| **Fine-grained GitHub token** ([D-004](decisions.md#d-004--github-access-via-a-fine-grained-personal-access-token)) | Resource owner: you. **Repository access: "Only select repositories" → this one repository.** Permissions: **Contents: Read and write** (required by the contents/git endpoints) and Metadata: Read (mandatory). **No Workflows permission**, so the token cannot change `.github/workflows/*`, and **no** Administration, Secrets or Actions permissions. Expiration: 90 days, with a calendar reminder to rotate. Optionally add a branch ruleset that lets only this token's user push to `main` |
| **Path allow-list** (enforced in `validateProposal` and again at approval) | **Allow:** `public/**` (HTML/CSS/JS/images), `docs/**`, `supabase/migrations/**` (the security-expert checks every migration for RLS, grant and `security definer` changes before it is shown for approval, D-005), `supabase/tests/**` (pgTAP, D-010), `tests/**`. **Deny (always wins, [D-005](decisions.md#d-005--agents-may-not-change-the-files-that-protect-the-approval-process), [D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)):** **`console/**`** (the whole console project: UI, functions, `console/netlify.toml`, `console/package.json` and lockfile, build scripts, tests), `public/console.html`, `public/js/console*.js`, `public/css/console*.css` (the console no longer lives there, and these stay denied so no console look-alike can appear on the customer site), `public/sw.js` (a bad service worker reaches every installed phone), `public/_headers`, `public/_redirects` (they could weaken the CSP or reroute `/api/*`), `.claude/**` (agents can't rewrite themselves), `netlify/functions/**` (customer server code, Stripe in phase 2), `netlify.toml` (headers/CSP/redirects), `scripts/**` (they run at build time), `package.json` / lockfiles (supply chain), `.github/**`, `.env*`, any dotfile. A proposal that touches any denied path is rejected as a whole, never partly applied. Normalize each path first: reject absolute paths, `..`, backslashes, URL-encoded characters, NUL bytes and paths longer than 200 characters; reject a final path whose extension is not in `{.html,.css,.js,.mjs,.json,.md,.svg,.png,.webp,.sql,.txt}` |
| **Size limits** | At most 10 files and 200 KB per proposal, and 100 KB per file |
| **Content checks** | Reject proposals containing strings that look like secrets (`sk-ant-`, `github_pat_`, `sb_secret_`, private-key headers). Warn in the UI when `.js` changes add new external origins or `<script src=` |
| **Prompt injection** | Agent output is untrusted. The model can only *propose*; a human reviews the diff; deny-listed paths are enforced in code, not in the prompt. Don't give agents tools that fetch arbitrary URLs. Treat repo files fed to agents as data |
| **Rate limits and spend caps** | The Netlify Free plan allows only **2** `config.rateLimit` rules per project ([D-003](decisions.md#d-003--stay-on-the-netlify-free-plan-for-now)). The console project uses its 2 on `console-login` (5/min) and `agent-chat` (20/min) (D-012). Every other endpoint (approve 10/min, job start 5/min, …) uses a per-IP-hash and per-session counter in Blobs; a daily token budget counter in Blobs (`AGENT_DAILY_TOKEN_BUDGET`) checked before every call; set a monthly spend limit on the Anthropic Console workspace that holds the key; `max_tokens` capped per agent |
| **Audit log** | Append-only Blobs entries `{ts, ip_hash, action, agent, proposalIds, commitSha}` for logins, proposals, review verdicts, approvals (one entry per batch), rejections, deploy-limit warnings acknowledged and deploy-limit overrides (D-007) |
| **Transport and headers** | HTTPS only; HSTS; console CSP `default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` (the console never talks to Claude or GitHub directly); `Cross-Origin-Opener-Policy: same-origin`; `Referrer-Policy: no-referrer`; `Cache-Control: no-store` on every console page and function response (functions set their own headers, because `netlify.toml` headers don't apply to them). The customer site's CSP never lists the console origin, and its service worker never caches `/api/*` |
| **Least data** | Don't send customer personal data to agents. Console chats are stored only in the browser (sessionStorage) unless you choose to persist them |

## 6. Handling long agent jobs within Netlify's time limits

| Job length | Pattern |
|---|---|
| **< ~50 s** (most chat turns) | **Streaming synchronous function** (`agent-chat`). Text appears immediately; the 60-second limit covers the whole stream, so keep `effort` low for chat agents and cap `max_tokens` |
| **50 s – 15 min** (large refactors, multi-step tool loops) | **Background function** (`agent-job`, `config.background = true`):<br>1. The browser calls `POST /api/agent-job-start` (a sync function). It creates `jobId`, writes `{status:"queued"}` to Blobs (`jobs` store) and invokes `/api/agent-job` with the session-validated payload plus an internal HMAC signature (the background function rejects unsigned calls).<br>2. The background function runs the Claude loop (streaming to the SDK so the HTTP request never times out) and writes progress (`{status:"running", partialText, step}`) and the final result or proposal to Blobs, using `consistency: "strong"` for status reads.<br>3. The browser polls `GET /api/job-status?id=…` every 2–3 s and shows progress.<br>4. **Idempotency:** Netlify retries failed background invocations after 1 and 2 minutes, so the function checks for an existing result for `jobId` before starting and never commits anything itself. Approval is always a separate, human-triggered call |
| **> 15 min or multi-session** | Split into steps (plan → per-file edits), each its own background invocation that chains the next; or move the agent loop to Claude **Managed Agents**, where Anthropic hosts the loop and sandbox, and keep Netlify only for auth, the UI and the approve-and-commit step |

Prompt-caching the stable agent system prompts (`cache_control` on the system block) cuts cost and latency on repeated chats with the same agent.

## 7. Minimal endpoint list

Every endpoint below exists **only on the console project's origin** (`console/netlify/functions/`, D-012). On the customer domain these paths return 404. Rate limits marked *(platform)* use the console project's 2 Netlify rules on the Free plan. The customer project has its own 2, which are unassigned. The other limits are enforced by Blobs counters inside the function.

| Endpoint | Type | Auth | Rate limit |
|---|---|---|---|
| `POST /api/console-login` | sync | password | 5 / 60 s / IP *(platform)* |
| `POST /api/console-logout` | sync | session | — |
| `GET /api/agents` | sync | session | 60 / 60 s |
| `POST /api/agent-chat` | sync, streaming | session | 20 / 60 s *(platform)* |
| `POST /api/agent-job-start` → `/api/agent-job` | sync → background | session → internal HMAC | 5 / 60 s |
| `GET /api/job-status` | sync | session | 60 / 60 s |
| `GET /api/file?path=` (for diffs; allow-listed paths only) | sync | session | 60 / 60 s |
| `GET /api/proposals` (pending proposals, review verdicts, deploy count) | sync | session | 60 / 60 s |
| `POST /api/proposal-approve` (one or more `proposalIds`) / `-reject` | sync | session + CSRF + Origin + password re-entry on every Approve (D-011); a D-007 override also needs the typed confirmation | 10 / 60 s |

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
- OWASP Password Storage Cheat Sheet (scrypt) — https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
