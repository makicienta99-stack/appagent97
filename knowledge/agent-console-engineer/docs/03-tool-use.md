# Tool use (the propose_change tool)

Sources:
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs

## Facts
- Define tools with `name`, `description`, `input_schema` (JSON Schema). **`strict: true`** (top-level on the tool) guarantees `tool_use.input` matches the schema; the schema must set `additionalProperties: false` and `required`.
- The model answers with `stop_reason: "tool_use"` and one or more `tool_use` blocks (`id`, `name`, `input`). You run them and reply with a **single user message** containing a `tool_result` for **every** `tool_use` (`tool_use_id`, `content`, optional `is_error: true`).
- **`tool_choice`** defaults to `auto`. Forcing (`{type:"any"}` / `{type:"tool"}`) returns **400 on Opus 5.5 and Sonnet 5.5** — steer from the system prompt instead and keep `strict: true`.
- Parse tool inputs as JSON objects; never string-match the serialized input (escaping can differ).
- Model-supplied paths are untrusted output: resolve and confine them before use.

## CleanConnect: propose-only
The console agent never writes files. Its only side-effecting tool is `propose_change`, whose result is stored as a **proposal** for the leader to approve. The server validates every path (at creation and again at Approve) against the allow-list (`public/`, `docs/`, `supabase/migrations/`, `supabase/tests/`, `tests/e2e/`; text extensions only) and a deny-list that always wins:
- `console/**` (D-012); `netlify/**` and `netlify.toml`, `scripts/**`, `package.json` and lockfiles, any dotfile or dot-directory (`.claude`, `.github`, `.env*`) (D-005).
- Console UI and security files: `public/console.html`, `public/js/console*.js`, `public/css/console*.css`, `public/sw.js`, `public/_headers`, `public/_redirects` (D-005).
- Generated files: `public/dist/**`, `public/js/config.js`, `public/sw-manifest.js` (D-019).
- `tests/unit/**` and `tests/helpers/**` (deny reason "runs in the Netlify build (D-005, D-008)"; the leader commits them, agents keep `tests/e2e/**`).
- Role-protecting tests: `supabase/tests/**/(profiles|roles)_*` (D-018, D-019).

Caps: 10 files, 100 KB per file, 200 KB per proposal; one Approve batch holds at most 20 files (D-010). One combined check, `needsSecurityVerdict(flags)` (`needsRoleSqlVerdict` is an alias), requires an explicit security verdict for: role/grant/policy/`profiles` SQL (D-018), any deleted SQL file, every `supabase/migrations/**` file, and `public/**` JS lines matching `/\bnode:|child_process|\brequire\s*\(|\bprocess\.|writeFile|globalThis\s*\[/` or a non-literal `import()` (including `import('./a' + n)`). The JS check runs line by line. Source of truth: `console/netlify/functions/_lib/allowlist.mts`; runnable mirror: `../examples/03-validate-proposal.mjs`. If they differ, the code wins; tell `agent-builder`.
