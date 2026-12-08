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
The console agent never writes files. Its only side-effecting tool is `propose_change`, whose result is stored as a **proposal** for the leader to approve. The server validates every path against the allow-list (`public/**`, `netlify/functions/**`, `supabase/migrations/**`, `docs/**`, `tests/**`) and the deny-list (`.claude/**`, `.github/**`, `netlify.toml`, `.env*`, `package*.json` changes need extra review), and caps size (e.g. 200 KB per file, 20 files).
